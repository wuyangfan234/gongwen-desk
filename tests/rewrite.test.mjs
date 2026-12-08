// #22 换模型重写（设计文档 §5.4）+ 设置页「用量与采纳」（§13 建议五）。
// 服务端走真 DraftRepo（临时 Git 仓库）+ 已构建的 dist/server.mjs；页面侧纯函数直接测 src/client/rewrite.mjs、settings-usage.mjs。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { paragraphs as serverParagraphs, relocate } from '../src/server/text.mjs'
import { rewriteRefusal, usageCounts } from '../src/server/repo.mjs'
import { paragraphs, anchorForSelection, extractRewrite, cleanRewrite, respondModelId, defaultRewriteModel, rewriteOnce, rewritePrompt, withTimeout, respondInput } from '../src/client/rewrite.mjs'
import { usageTable, rateText, UNKNOWN_MODEL } from '../src/client/settings-usage.mjs'

const contract = JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8'))
const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')

const BODY = '# 关于动漫节联动的汇报\n\n本次活动共吸引观众三万人次，同比增长两成。\n\n下一步拟扩大联动范围。\n\n本次活动共吸引观众三万人次，同比增长两成。\n'
const QWEN = { provider: 'custom:qwen', model: 'qwen4-max' }
const DS = { provider: 'deepseek', model: 'deepseek-v4-pro' }

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gd-rewrite-'))
  const rpc = new Map()
  const emitted = []
  const ctx = {
    config: {}, log: { warn() {}, info() {} },
    extensions: {
      rpc: { register(name, fn) { rpc.set(name, fn); return () => rpc.delete(name) } },
      tools: { register() { return () => {} } },
    },
  }
  apply(ctx, { root })
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit: (type, data) => emitted.push({ type, data }) }, host: { sessions: { create: async () => ({ session: { id: 's1' } }), archive: async () => ({}), get: async id => ({ session: { id, is_archived: 1 } }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  const log = () => git('log', '--format=%s').split('\n').filter(Boolean)
  const create = async (body = BODY, extra = {}) => (await call('doc.create', { title: '重写测试', preset: 'blank', start_mode: 'import', import_markdown: body, ...extra })).id
  return { root, call, git, log, create, emitted, done: () => rm(root, { recursive: true, force: true }) }
}
const roundsOf = async (s, id) => (await s.call('change.list', { id })).rounds
const LONE = '下一步拟扩大联动范围。'

// ---------- A. 换模型重写：落成修改 ----------

test('rewrite: the picked version becomes ONE pending change (by role/agent/provider/model + via=rewrite); draft.md untouched', async () => {
  const s = await setup()
  try {
    const id = await s.create()
    const ok = await s.call('change.rewrite_with', { id, para: 2, quote: LONE, check: true })
    assert.deepEqual([ok.status, ok.para, ok.role], ['ok', 2, 'draft'])
    const before = s.log().length
    await s.call('change.rewrite_with', { id, para: 2, quote: LONE, check: true })
    assert.equal(s.log().length, before, 'check writes nothing')
    const out = await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: '下一步拟进一步拓展联动范围。', model: QWEN })
    assert.equal(out.status, 'proposed')
    assert.equal(out.round, 1)
    assert.match(out.message, /换模型重写 · qwen4-max/)
    assert.match(s.log()[0], /^换模型重写：重写测试 第 1 轮 · 第 2 段 · qwen4-max$/)
    assert.deepEqual(s.emitted.find(e => e.type === 'changes.added').data, { doc_id: id, round: 1, count: 1 })
    const [round] = await roundsOf(s, id)
    assert.equal(round.by, 'rewrite:qwen4-max')
    assert.deepEqual(round.items[0], {
      id: 'c1', para: 2, quote: LONE, after: '下一步拟进一步拓展联动范围。', reason: '换模型重写（qwen4-max）', basis: '', status: 'pending', decided_at: '',
      by: { role: 'draft', agent: 'ekko', provider: 'custom:qwen', model: 'qwen4-max' }, via: 'rewrite',
    })
    // 落盘形态（changes/001.yaml）也带 via 与 by
    const file = YAML.parse(await readFile(join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'changes', '001.yaml'), 'utf8'))
    assert.equal(file.items[0].via, 'rewrite')
    assert.equal(file.items[0].by.model, 'qwen4-max')
    // R1：正文没动；接受走现有 change.decide
    assert.equal((await s.call('doc.get', { id })).body, BODY)
    const dec = await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    assert.match(dec.body, /下一步拟进一步拓展联动范围。/)
    assert.equal(dec.items[0].via, 'rewrite')
  } finally { await s.done() }
})

test('rewrite: two different models on the same paragraph land as two rounds, each with its own model name', async () => {
  const s = await setup()
  try {
    const id = await s.create()
    await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: 'A 版：下一步拟扩展联动范围。', model: QWEN })
    await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: 'B 版：下一步将扩大联动覆盖面。', model: DS })
    const rounds = (await s.call('doc.get', { id })).pending_changes
    assert.deepEqual(rounds.map(r => r.items[0].by.model), ['qwen4-max', 'deepseek-v4-pro'])
    assert.deepEqual(rounds.map(r => r.items[0].status), ['pending', 'pending'])
  } finally { await s.done() }
})

test('rewrite: missing model / empty or unchanged new version are refused, nothing written', async () => {
  const s = await setup()
  try {
    const id = await s.create()
    await s.call('roles.get', null) // 第一次读角色会建 roles.yaml 并提交「初始化角色配置」（#21 既有行为），先让它发生
    const n = s.log().length
    await assert.rejects(s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: 'x' }), /要写明新版出自哪个模型/)
    await assert.rejects(s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: '  ', model: QWEN }), /新版是空的/)
    await assert.rejects(s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: LONE, model: QWEN }), /一字不差/)
    assert.equal(s.log().length, n)
    assert.deepEqual(await roundsOf(s, id), [])
  } finally { await s.done() }
})

// ---------- A6. 闸门：冻结稿 / 核实阶段 / 只读角色（服务端判定，以 REFUSAL_MARK 开头） ----------

const refusedBoth = async (s, id, mark) => {
  const n = s.log().length
  for (const input of [{ id, para: 2, quote: LONE, check: true }, { id, para: 2, quote: LONE, after: '改写', model: QWEN }]) {
    const out = await s.call('change.rewrite_with', input)
    assert.equal(out.status, 'refused', JSON.stringify(out))
    assert.ok(out.message.startsWith(mark), out.message)
    assert.doesNotMatch(out.message, /请原样|不要建议|get_document/, 'user-facing wording only')
  }
  assert.equal(s.log().length, n, 'a refusal writes nothing')
  assert.deepEqual(await roundsOf(s, id), [])
}

test('gate: a frozen draft refuses 换模型重写 with 【已定稿，修改未提交】 and the 另起新稿 way on', async () => {
  const s = await setup()
  try {
    const id = await s.create()
    await s.call('doc.freeze', { id })
    await refusedBoth(s, id, '【已定稿，修改未提交】')
    const out = await s.call('change.rewrite_with', { id, para: 2, quote: LONE, check: true })
    assert.equal(out.error, 'stage_forbidden')
    assert.match(out.message, /另起新稿/)
    assert.doesNotMatch(out.message, /解冻后/)
  } finally { await s.done() }
})

test('gate: the verify stage (role 核实, permission read) refuses with 【核实阶段，修改未提交】', async () => {
  const s = await setup()
  try {
    const id = await s.create()
    await s.call('doc.set_stage', { id, to: 'verify' })
    await refusedBoth(s, id, '【核实阶段，修改未提交】')
  } finally { await s.done() }
})

test('gate: a session role set to read-only in 模型分工 refuses with 【只读角色，修改未提交】', async () => {
  const s = await setup()
  try {
    const { roles } = await s.call('roles.get', null)
    await s.call('roles.save', { roles: roles.map(r => (r.id === 'draft' ? { ...r, permission: 'read' } : r)) })
    const id = await s.create()
    await refusedBoth(s, id, '【只读角色，修改未提交】')
    const out = await s.call('change.rewrite_with', { id, para: 2, quote: LONE, check: true })
    assert.deepEqual([out.error, out.role], ['role_forbidden', 'draft'])
    assert.match(out.message, /「起草」/)
    // 润色阶段的角色仍可提修改：放行
    await s.call('doc.set_stage', { id, to: 'polish' })
    assert.equal((await s.call('change.rewrite_with', { id, para: 2, quote: LONE, check: true })).status, 'ok')
  } finally { await s.done() }
})

test('gate (pure): rewriteRefusal order is frozen → verify → role, null when allowed', () => {
  assert.match(rewriteRefusal({ stage: 'archived' }, 'read').message, /^【已定稿，修改未提交】/)
  assert.match(rewriteRefusal({ stage: 'verify' }, 'read').message, /^【核实阶段，修改未提交】/)
  assert.match(rewriteRefusal({ stage: 'draft' }, 'read', '起草').message, /^【只读角色，修改未提交】当前角色「起草」/)
  assert.equal(rewriteRefusal({ stage: 'new' }, 'propose'), null)
  assert.equal(rewriteRefusal({ stage: 'polish' }, 'propose'), null)
})

// ---------- A7. 锚点失效：选段后正文改过 ----------

test('anchor: body edited after the selection → the change is recorded as stale, the body is not touched, the user is told', async () => {
  const s = await setup()
  try {
    const id = await s.create()
    assert.equal((await s.call('change.rewrite_with', { id, para: 2, quote: LONE, check: true })).status, 'ok')
    // 模型还在写的时候，人把这一段改掉了
    const doc = await s.call('doc.get', { id })
    const edited = BODY.replace(LONE, '下一步研究联动方案。')
    await s.call('doc.save', { id, body: edited, base_hash: doc.body_hash })
    const out = await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: '下一步拟扩展联动范围。', model: QWEN })
    assert.equal(out.status, 'stale')
    assert.match(out.message, /选段之后正文改过.*已记为失效、没有写入正文/)
    assert.match(s.log()[0], /^换模型重写（失效）：/)
    const [round] = await roundsOf(s, id)
    assert.equal(round.items[0].status, 'stale')
    assert.ok(round.items[0].decided_at)
    assert.equal((await s.call('doc.get', { id })).body, edited, 'never guesses a position')
    // check 阶段对不上：只告诉，不写
    const n = s.log().length
    const chk = await s.call('change.rewrite_with', { id, para: 2, quote: LONE, check: true })
    assert.equal(chk.status, 'stale')
    assert.equal(s.log().length, n)
  } finally { await s.done() }
})

test('anchor: a paragraph inserted above → relocated by its unique text (para follows); a duplicated quote off its paragraph → stale', async () => {
  const s = await setup()
  try {
    const id = await s.create()
    const doc = await s.call('doc.get', { id })
    await s.call('doc.save', { id, body: BODY.replace('\n\n下一步', '\n\n新加的一段。\n\n下一步'), base_hash: doc.body_hash })
    const moved = await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: '下一步拟扩展联动范围。', model: QWEN })
    assert.deepEqual([moved.status, moved.para], ['proposed', 3])
    // 重复两次的原文：段号指向的段里没有它 → 全文不唯一 → 失效，不猜
    const dup = '本次活动共吸引观众三万人次，同比增长两成。'
    const out = await s.call('change.rewrite_with', { id, para: 2, quote: dup, after: '改写', model: QWEN })
    assert.equal(out.status, 'stale')
    // 段号对得上时，重复的原文也能定位到那一段
    const ok = await s.call('change.rewrite_with', { id, para: 4, quote: dup, after: '改写版', model: QWEN })
    assert.deepEqual([ok.status, ok.para], ['proposed', 4])
  } finally { await s.done() }
})

test('relocate (pure): paragraph first, then unique text, else an error', () => {
  const body = '# 题\n\n甲乙。\n\n丙丁。\n\n甲乙。\n'
  assert.deepEqual(relocate(body, '丙丁。', 2), { index: body.indexOf('丙丁。'), para: 2 })
  assert.deepEqual(relocate(body, '丙丁。', 1), { index: body.indexOf('丙丁。'), para: 2 })
  assert.deepEqual(relocate(body, '甲乙。', 3), { index: body.lastIndexOf('甲乙。'), para: 3 })
  assert.deepEqual(relocate(body, '甲乙。', 2), { error: 'anchor_ambiguous' })
  assert.deepEqual(relocate(body, '戊己。', 1), { error: 'anchor_not_found' })
})

// ---------- B. 用量与采纳 ----------

async function writeLegacyRound(s, id) {
  // #21 之前的历史形态：轮次 by 是字符串 assistant，条目没有 by（与生产仓库 001.yaml 同形）
  const dir = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'changes')
  await mkdir(dir, { recursive: true })
  const round = { round: 1, stage: 'draft', by: 'assistant', base_hash: 'x', created_at: '2026-12-01T00:00:00Z', items: [
    { id: 'c1', para: 1, quote: '甲', after: '乙', reason: 'r', basis: '', status: 'accepted', decided_at: '2026-12-01T00:01:00Z' },
    { id: 'c2', para: 1, quote: '丙', after: '丁', reason: 'r', basis: '', status: 'rejected', decided_at: '2026-12-01T00:01:00Z' },
    { id: 'c3', para: 1, quote: '戊', after: '己', reason: 'r', basis: '', status: 'pending', decided_at: '' },
    { id: 'c4', para: 1, quote: '庚', after: '辛', reason: 'r', basis: '', status: 'stale', decided_at: '2026-12-01T00:01:00Z', by: 'assistant' },
  ] }
  await writeFile(join(dir, '001.yaml'), YAML.stringify(round))
}

test('usage.stats: legacy string by / no by → the 未知模型 row (not dropped, no error); model × preset rows; rate = accepted ÷ decided', async () => {
  const s = await setup()
  try {
    const legacy = await s.create('甲丙戊庚\n', { title: '旧稿' })
    await writeLegacyRound(s, legacy)
    const id = await s.create(BODY, { preset: 'report' })
    await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: 'A 版', model: QWEN })
    await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: 'B 版', model: DS })
    const stats = await s.call('usage.stats', null)
    assert.equal(stats.docs, 2)
    assert.equal(stats.items, 6)
    const unknown = stats.rows.find(r => r.model === '')
    assert.deepEqual(unknown, { provider: '', model: '', preset: 'blank', total: 4, accepted: 1, rejected: 1, pending: 1, stale: 1, rewrite: 0, rate: 0.5 })
    assert.equal(stats.rows.at(-1).model, '', 'the unknown row sorts last')
    const q = stats.rows.find(r => r.model === 'qwen4-max')
    assert.deepEqual(q, { provider: 'custom:qwen', model: 'qwen4-max', preset: 'report', total: 1, accepted: 0, rejected: 0, pending: 1, stale: 0, rewrite: 1 })
    assert.equal('rate' in q, false, 'nothing decided yet → rate omitted (page shows —)')
    // 不另存一本账：仓库里没有统计文件
    assert.equal(s.git('ls-files').split('\n').some(f => /usage|stats/i.test(f)), false)
  } finally { await s.done() }
})

test('usage.stats: numbers follow accept / reject at once (cache invalidated by the changes file signature)', async () => {
  const s = await setup()
  try {
    const id = await s.create()
    await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: 'A 版', model: QWEN })
    await s.call('change.rewrite_with', { id, para: 2, quote: LONE, after: 'B 版', model: QWEN })
    const row = async () => (await s.call('usage.stats', null)).rows.find(r => r.model === 'qwen4-max')
    assert.deepEqual([(await row()).pending, (await row()).accepted, 'rate' in (await row())], [2, 0, false])
    await s.call('change.decide', { id, round: 2, item_ids: ['c1'], decision: 'reject' })
    let r = await row()
    assert.deepEqual([r.pending, r.rejected, r.rate], [1, 1, 0])
    await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    r = await row()
    assert.deepEqual([r.pending, r.accepted, r.rejected, r.rate], [0, 1, 1, 0.5])
  } finally { await s.done() }
})

test('usageCounts (pure): status buckets; blocked counts as 失效; by without a model is unknown', () => {
  const counts = usageCounts([{ items: [
    { status: 'blocked', by: { role: 'draft', agent: 'ekko', provider: 'x', model: '' } },
    { status: 'accepted', by: { role: 'draft', agent: 'ekko', provider: 'p', model: 'm' }, via: 'rewrite' },
  ] }], 'blank')
  assert.deepEqual([...counts.values()].map(c => [c.model, c.provider, c.stale, c.accepted, c.rewrite]), [['', '', 1, 0, 0], ['m', 'p', 0, 1, 1]])
})

test('contract: change.rewrite_with / usage.stats registered with their models; via is declared on every change item shape', () => {
  assert.deepEqual([contract.rpc['change.rewrite_with'].input, contract.rpc['change.rewrite_with'].output], ['changeRewriteInput', 'changeRewriteOutput'])
  assert.deepEqual([contract.rpc['usage.stats'].input, contract.rpc['usage.stats'].output], ['empty', 'usageStatsOutput'])
  // #45 加了 no_tools（无工具模式经 change.adopt 落成的条目）。
  assert.deepEqual(contract.models.changeItem.properties.via.enum, ['rewrite', 'no_tools'])
  assert.deepEqual(contract.models.changeRound.properties.items.items.properties.via.enum, ['rewrite', 'no_tools'])
  assert.deepEqual(contract.models.changeRewriteOutput.properties.status.enum, ['refused', 'ok', 'proposed', 'stale', 'blocked'])
})

// ---------- 页面侧纯函数 ----------

test('extractRewrite: real host shapes — reasoning + message, reasoning only, string content, output_text, refusal, failed', () => {
  const qwen = { status: 'completed', output: [
    { type: 'reasoning', summary: [{ type: 'summary_text', text: '思考过程不能当正文' }] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '此次活动累计吸引观众达三万人次。' }] },
  ] }
  assert.deepEqual(extractRewrite(qwen), { text: '此次活动累计吸引观众达三万人次。' })
  const reasoningOnly = { status: 'completed', output: [{ type: 'reasoning', summary: [{ type: 'summary_text', text: '只想了没说' }] }] }
  assert.match(extractRewrite(reasoningOnly).error, /模型没有返回正文/)
  assert.deepEqual(extractRewrite({ output: [{ type: 'message', role: 'assistant', content: '纯字符串内容' }] }), { text: '纯字符串内容' })
  assert.deepEqual(extractRewrite({ output: [], output_text: '顶层文字' }), { text: '顶层文字' })
  assert.match(extractRewrite({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'refusal', refusal: '不能' }] }] }).error, /拒绝了这次重写：不能/)
  assert.match(extractRewrite({ status: 'failed', error: { message: 'upstream 502' }, output: [] }).error, /upstream 502/)
  assert.match(extractRewrite(null).error, /没有返回内容/)
  assert.match(extractRewrite({}).error, /没有返回正文/)
})

test('cleanRewrite: strips code fences, 「改写后：」 labels and wrapping quotes (unless the original had them)', () => {
  assert.equal(cleanRewrite('```markdown\n新的一段。\n```'), '新的一段。')
  assert.equal(cleanRewrite('改写后：新的一段。'), '新的一段。')
  assert.equal(cleanRewrite('“新的一段。”', '原来的一段。'), '新的一段。')
  assert.equal(cleanRewrite('「新的一段」', '「原来的一段」'), '「新的一段」')
  assert.equal(cleanRewrite('  **加粗**保留。 '), '**加粗**保留。')
})

test('paragraphs: the page splits the body exactly like the server (same 段号 everywhere)', () => {
  for (const body of [BODY, '', '一\n二\n\n\n三', '# a\n\n## b\n\n- x\n- y\n\n> q\n\n|a|b|\n|-|-|\n|1|2|\n']) assert.deepEqual(paragraphs(body), serverParagraphs(body))
})

test('anchorForSelection: block text → paragraph; duplicates by ordinal; bold markup; headings and unmatched blocks refused', () => {
  assert.deepEqual(anchorForSelection(BODY, { blockText: LONE, selected: '扩大' }), { para: 2, quote: LONE })
  const dup = '本次活动共吸引观众三万人次，同比增长两成。'
  assert.deepEqual(anchorForSelection(BODY, { blockText: dup, ordinal: 1 }), { para: 3, quote: dup })
  assert.deepEqual(anchorForSelection(BODY, { blockText: dup, ordinal: 0 }), { para: 1, quote: dup })
  const md = '第一段有**加粗**和[链接](http://x)。\n\n- 列表项一\n- 列表项二\n'
  assert.deepEqual(anchorForSelection(md, { blockText: '第一段有加粗和链接。' }), { para: 1, quote: '第一段有**加粗**和[链接](http://x)。' })
  assert.deepEqual(anchorForSelection(md, { blockText: '列表项一\n列表项二' }), { para: 2, quote: '- 列表项一\n- 列表项二' })
  assert.match(anchorForSelection(BODY, { blockText: '关于动漫节联动的汇报', heading: true }).error, /标题行不做换模型重写/)
  assert.match(anchorForSelection(BODY, { blockText: '稿里没有的一段' }).error, /对不上/)
})

test('model choice: default skips the model the role is using; respond model id comes from the host catalogue', () => {
  const catalog = [{ provider: 'custom:qwen', model: 'qwen4-max' }, { provider: 'deepseek', model: 'deepseek-v4-pro' }]
  assert.deepEqual(defaultRewriteModel(catalog, QWEN), catalog[1])
  assert.deepEqual(defaultRewriteModel(catalog, { provider: '', model: '' }), catalog[0])
  assert.equal(defaultRewriteModel([QWEN], QWEN), null)
  const list = { data: [{ id: 'qwen/qwen4-max', owned_by: 'custom:qwen', display_name: 'qwen4-max' }, { id: 'relay-jp/claude/claude-opus-5-5', owned_by: 'custom:relay-jp', display_name: 'claude/claude-opus-5-5' }] }
  assert.equal(respondModelId(QWEN, list), 'qwen/qwen4-max')
  assert.equal(respondModelId({ provider: 'custom:relay-jp', model: 'claude/claude-opus-5-5' }, list), 'relay-jp/claude/claude-opus-5-5')
  assert.equal(respondModelId(DS, null), 'deepseek/deepseek-v4-pro')
  assert.deepEqual(respondInput('qwen/qwen4-max', 'p', 'high'), { model: 'qwen/qwen4-max', input: 'p', reasoning: { effort: 'high' } })
  assert.deepEqual(respondInput('qwen/qwen4-max', 'p'), { model: 'qwen/qwen4-max', input: 'p' })
})

test('rewritePrompt: only the paragraph, facts/numbers/names unchanged, no explanation, no wrapping', () => {
  const p = rewritePrompt(LONE, { title: '汇报稿' })
  for (const re of [/只输出重写后的这一段正文/, /不要解释/, /不要加引号/, /不要用代码块或 Markdown 围栏包裹/, /事实、数字、日期、人名、单位名、专有名词和口径一律保持不变/, /稿件标题：汇报稿/]) assert.match(p, re)
  assert.ok(p.endsWith(`原文：\n${LONE}`))
})

test('rewriteOnce: timeout, effort rejection retried without it, no text / unchanged text are failures (never silent)', async () => {
  await assert.rejects(rewriteOnce({ respond: () => new Promise(() => {}), modelId: 'm', prompt: 'p', timeoutMs: 20 }), /超过 0 秒没有返回，判为超时/)
  const calls = []
  const text = await rewriteOnce({ respond: async input => { calls.push(input); if (input.reasoning) throw new Error('400 reasoning effort unsupported'); return { output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '“新版。”' }] }] } }, modelId: 'm', prompt: 'p', effort: 'max', quote: '旧版。' })
  assert.equal(text, '新版。')
  assert.deepEqual(calls.map(c => Boolean(c.reasoning)), [true, false])
  await assert.rejects(rewriteOnce({ respond: async () => { throw new Error('upstream 500') }, modelId: 'm', prompt: 'p', effort: '' }), /upstream 500/)
  await assert.rejects(rewriteOnce({ respond: async () => ({ output: [{ type: 'reasoning' }] }), modelId: 'm', prompt: 'p' }), /模型没有返回正文/)
  await assert.rejects(rewriteOnce({ respond: async () => ({ output_text: '旧版。' }), modelId: 'm', prompt: 'p', quote: '旧版。' }), /一字不差/)
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7)
})

test('settings usage table: unknown row label, rate text, — when nothing decided', () => {
  assert.equal(rateText({ accepted: 0, rejected: 0 }), '—')
  assert.equal(rateText({ accepted: 2, rejected: 1, rate: 2 / 3 }), '66.7%')
  assert.equal(rateText({ accepted: 0, rejected: 3, rate: 0 }), '0.0%')
  const rows = usageTable({ rows: [
    { provider: 'custom:qwen', model: 'qwen4-max', preset: 'blank', total: 3, accepted: 2, rejected: 1, pending: 0, stale: 0, rewrite: 1, rate: 2 / 3 },
    { provider: '', model: '', preset: 'report', total: 1, accepted: 0, rejected: 0, pending: 1, stale: 0, rewrite: 0 },
  ] })
  assert.deepEqual(rows.map(r => [r.model, r.preset, r.total, r.rate, r.unknown]), [['qwen4-max', '通用（blank）', '3', '66.7%', false], [UNKNOWN_MODEL, 'report', '1', '—', true]])
})

// ---------- 页面接线（index.mjs 依赖 DOM/Milkdown，node 下加载不了：读源码锁不变量） ----------

test('page wiring/#22: selection toolbar → server check BEFORE the model call → models.respond via rewriteOnce → two columns → change.rewrite_with', () => {
  assert.match(src, /'data-act': 'rewrite'[^\n]*onmousedown: e => e\.preventDefault\(\), onclick: \(\) => startRewrite\(\) \}, ic\('spark'\), '换模型重写'\)/)
  assert.match(src, /pageDoc\.addEventListener\('selectionchange', onSel\)/)
  const start = src.indexOf('  async function startRewrite()')
  const body = src.slice(start, src.indexOf('  function rwHead('))
  const check = body.indexOf("ctx.rpc.call('change.rewrite_with', { id: rw.id, para: rw.para, quote: rw.quote, check: true })")
  assert.ok(check > 0, 'gate is asked server-side first')
  assert.ok(body.indexOf("if (check.status !== 'ok') { renderRwMessage(rw, 'bad', check.message)") > check, 'a refusal is shown as the server wrote it')
  assert.match(src, /rewriteOnce\(\{ respond: input => ctx\.host\.models\.respond\(input\), modelId: respondModelId\(ref, list\)/)
  assert.match(src, /'data-role': 'rewrite-cols'[\s\S]{0,300}'原文'[\s\S]{0,600}`新版（\$\{rwModelName\(r\.model\)\}）`/)
  assert.match(src, /ctx\.rpc\.call\('change\.rewrite_with', \{ id: rw\.id, para: rw\.para, quote: rw\.quote, after: rw\.result\.text, model: \{ provider: String\(m\.provider \|\| ''\), model: String\(m\.model\) \} \}\)/)
  // 失败按角色备用模型重试一次，否则如实提示
  assert.match(src, /state\.role\?\.fallback\?\.model[\s\S]{0,400}tried\.length === 1/)
  assert.match(src, /ctx\.ui\.notify\(`换模型重写失败：\$\{tried\.join\('；'\)\}`, 'error'\)/)
  // 不直接写正文：重写块里不出现 doc.save
  assert.doesNotMatch(src.slice(src.indexOf('  // ---------- #22 换模型重写'), src.indexOf('  renderChanges()\n  await loadList()')), /'doc\.save'/)
  // 修改卡片标出来源
  assert.match(src, /i\.via === 'rewrite' \? h\('span', \{ class: 'gd-via'/)
})

test('page wiring/#22: settings page mounts 用量与采纳 next to 模型分工 and re-reads usage.stats when shown again', async () => {
  assert.match(src, /await mountRoles\(rolesBox, ctx, \{ h, errText \}\)\n  await mountRuntime\(runtimeBox, ctx, \{ h, \.\.\.\(onRuntime \? \{ onResult: onRuntime \} : \{\}\) \}\)\n  const stopUsage = await mountUsage\(usageBox, ctx, \{ h, errText \}\)\n  const stop = async \(\) => \{ if \(typeof stopSources === 'function'\) stopSources\(\); if \(typeof stopUsage === 'function'\) await stopUsage\(\) \}[\s\S]*?\n  return stop\n\}/, '#24: the usage disposer is still returned (with the sources one)')
  const usage = await readFile(new URL('../src/client/settings-usage.mjs', import.meta.url), 'utf8')
  assert.match(usage, /ctx\.rpc\.call\('usage\.stats'\)/)
  assert.match(usage, /addEventListener\('visibilitychange', onVisible\)/)
})
