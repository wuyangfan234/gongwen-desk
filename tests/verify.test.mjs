// #25 第 6 期服务端往返：独立核实会话、核实清单（R2）、闸门与作废、自动校验任务、润色拦截、对照、台账、领导意见。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const sha = t => createHash('sha256').update(t, 'utf8').digest('hex')
/** 核实令牌：verify.start 只把它写进核实会话的运行指令。 */
const tok = v => /verify_token：([0-9a-f]{32})/.exec(v.instructions)[1]

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gd-verify-'))
  const rpc = new Map(), tools = new Map(), emitted = [], created = [], archived = [], logs = []
  let n = 0
  const ctx = {
    config: {}, log: { warn: m => logs.push(String(m)), info() {} },
    extensions: {
      rpc: { register(name, fn) { rpc.set(name, fn); return () => rpc.delete(name) } },
      tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } },
    },
  }
  apply(ctx, { root })
  const run = sessionId => ({
    identity: { userId: 1, profile: 'default', ...(sessionId ? { sessionId } : {}) },
    messages: { emit: (type, data) => emitted.push({ type, data }) },
    host: { sessions: { create: async input => { created.push(input); return { session: { id: `sess-${++n}` } } }, archive: async id => { archived.push(id) } } },
  })
  const call = (name, input, sid) => rpc.get(name)(input, run(sid))
  const tool = (name, input, sid) => tools.get(name).execute(input, run(sid))
  const waitTask = async task => { for (let i = 0; i < 200; i++) { const t = await call('task.get', { task }); if (t.state !== 'running') return t; await new Promise(r => setTimeout(r, 10)) } throw new Error('task timeout') }
  const docDir = id => join(root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  return { root, rpc, tools, emitted, created, archived, logs, call, tool, waitTask, docDir, git, done: () => rm(root, { recursive: true, force: true }) }
}

const BODY = '# 关于动漫节联动的汇报\n\n今年动漫节观展人次达118万人次，共设6个展馆。\n\n我司负责主场馆运营。\n'
async function newDoc(s, body = BODY, extra = {}) {
  const { id } = await s.call('doc.create', { title: '联动汇报', preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md', ...extra })
  return id
}
const setPresetGates = async (s, gates) => {
  await s.call('preset.list', null) // 建出厂空白
  const file = join(s.root, 'presets', 'blank', 'preset.yaml')
  const text = await readFile(file, 'utf8')
  await writeFile(file, text.replace(/gates:[\s\S]*?freeze_before_export: false/, `gates:\n  verify: ${gates.verify}\n  polish: ${gates.polish}\n  check: ${gates.check}\n  freeze_before_export: false`))
}

test('开核实：另起一条独立会话（不与起草会话共用）、写 verify_session_id、阶段转核实；指令只含正文、来源、台账、硬规则，不含起稿要求与修改记录', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '起稿测试', preset: 'blank', start_mode: 'brief', brief: '起稿要求：务必写成三段话' })
    const prep = await s.call('chat.prepare', { id })
    await s.call('doc.set_stage', { id, to: 'draft' })
    const got = await s.tool('get_document', { doc_id: id }, prep.session_id)
    await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: [{ para: 0, quote: '', after: '今年观展人次达118万人次。', reason: '起草' }] }, prep.session_id)
    await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    await s.tool('get_document', { doc_id: id }, prep.session_id).then(g => s.tool('propose_changes', { doc_id: id, base_hash: g.data.body_hash, items: [{ para: 1, quote: '今年', after: '修改记录里的待定文字', reason: '待定' }] }, prep.session_id))
    await mkdir(join(s.root, 'ledger'), { recursive: true })
    await writeFile(join(s.root, 'ledger', 'common.yaml'), 'items:\n  - key: 观展人次\n    value: "118"\n    unit: 万人次\n    source_ref: 年度总结\n    note: ""\n')
    await writeFile(join(s.docDir(id), 'sources.yaml'), '- id: s1\n  type: local\n  source: local\n  ref: 年度总结.md · 第 3 行\n  locator: 第 3 行\n  quote: 观展人次 118 万\n  mode: fts\n  fetched_at: x\n  layer: fact\n')
    const v = await s.call('verify.start', { id })
    assert.equal(s.created.length, 2, '新建了第二条会话')
    assert.notEqual(v.session_id, prep.session_id)
    assert.match(s.created[1].title, /起稿测试 · 核实/)
    assert.deepEqual(s.archived.includes(v.session_id), true, '核实会话也归档，不进 Studio 列表')
    assert.deepEqual([v.stage, v.role.role, v.role.permission], ['verify', 'verify', 'read'])
    const meta = await readFile(join(s.docDir(id), 'meta.yaml'), 'utf8')
    assert.match(meta, new RegExp(`verify_session_id: ${v.session_id}`))
    assert.match(meta, new RegExp(`session_id: ${prep.session_id}`), '起草会话绑定不动')
    for (const want of ['[1] 今年观展人次达118万人次。', 's1〔年度总结.md · 第 3 行〕观展人次 118 万', '观展人次：118万人次（出处：年度总结）', 'submit_review']) assert.ok(v.instructions.includes(want), want)
    for (const not of ['务必写成三段话', '修改记录里的待定文字', '起稿要求']) assert.ok(!v.instructions.includes(not), not)
    // 再开一次：又是新会话
    const v2 = await s.call('verify.start', { id })
    assert.notEqual(v2.session_id, v.session_id)
  } finally { await s.done() }
})

test('开核实拒绝：定稿（R5）与空正文；核实角色不能被配成可提修改（roles.yaml 硬校验）', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    await s.call('doc.freeze', { id })
    await assert.rejects(s.call('verify.start', { id }), /frozen: 本稿已定稿，不再核实/)
    const { id: empty } = await s.call('doc.create', { title: '空稿', preset: 'blank', start_mode: 'brief' })
    await assert.rejects(s.call('verify.start', { id: empty }), /正文为空/)
    const roles = await s.call('roles.get', null)
    const rows = roles.roles.map(r => (r.id === 'verify' ? { ...r, permission: 'propose' } : r))
    await assert.rejects(s.call('roles.save', { roles: rows }), /核实.*只能是 read/)
  } finally { await s.done() }
})

test('核实清单 submit_review：只写 review/NNN.yaml，正文、哈希、修改记录一字不动（R2）；逐条重新定位；页面收到 review.updated', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id })
    const before = { body: await readFile(join(s.docDir(id), 'draft.md'), 'utf8'), changes: await readdir(join(s.docDir(id), 'changes')) }
    const got = await s.tool('get_document', { doc_id: id }, v.session_id)
    assert.equal(got.ok, true, '核实会话能读正文')
    const r = await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: got.data.body_hash, summary: '核了 2 段', issues: [
      { para: 9, quote: '观展人次达118万人次', issue: '数字无出处', basis: '无出处', severity: 'high' },
      { para: 2, quote: '正文里没有的话', issue: '另一处', basis: '台账', severity: 'low' },
    ] }, v.session_id)
    assert.equal(r.ok, true, r.content)
    assert.match(r.content, /已提交第 1 份核实清单，共 2 条问题.*正文没有改动/)
    assert.deepEqual(s.emitted.at(-1), { type: 'review.updated', data: { doc_id: id, round: 1, count: 2 } })
    assert.equal(await readFile(join(s.docDir(id), 'draft.md'), 'utf8'), before.body)
    assert.deepEqual(await readdir(join(s.docDir(id), 'changes')), before.changes)
    const g = await s.call('verify.get', { id })
    assert.equal(g.body_hash, sha(BODY))
    const issues = g.rounds[0].issues
    assert.deepEqual(issues.map(i => [i.id, i.para, i.located, i.severity, i.status]), [['v1', 1, true, 'high', 'open'], ['v2', 2, false, 'low', 'open']], '段号按原文重定位；对不上的照记 located:false')
    assert.match(s.git('log', '-1', '--format=%s'), /核实清单：联动汇报 第 1 份（2 条）/)
    // 处理条目
    const ack = await s.call('verify.ack', { id, round: 1, issue_ids: ['v1'], status: 'resolved' })
    assert.equal(ack.review.issues[0].status, 'resolved')
    assert.equal(await readFile(join(s.docDir(id), 'draft.md'), 'utf8'), before.body)
  } finally { await s.done() }
})

test('submit_review 拒绝：起草会话来交、不在核实阶段、正文已变（文案以【…清单未提交】开头，不写文件）', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const prep = await s.call('chat.prepare', { id })
    const v = await s.call('verify.start', { id })
    const h = sha(BODY)
    const issue = [{ para: 1, quote: '今年', issue: 'x', basis: '', severity: 'low' }]
    const fromDraft = await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: h, issues: issue }, prep.session_id)
    assert.deepEqual([fromDraft.ok, fromDraft.error], [false, 'session_mismatch'])
    assert.match(fromDraft.content, /^【不是本稿的核实会话，清单未提交】/)
    const stale = await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: 'nope', issues: issue }, v.session_id)
    assert.match(stale.content, /^【正文已变化，清单未提交】/)
    await s.call('doc.set_stage', { id, to: 'draft' })
    const stage = await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: h, issues: issue }, v.session_id)
    assert.match(stage.content, /^【不在核实阶段，清单未提交】/)
    assert.equal((await s.call('verify.get', { id })).rounds.length, 0)
  } finally { await s.done() }
})

test('核实会话只读：它提的修改一律拒绝（哪怕阶段已切回起草）；核实阶段接受修改被拒、换模型重写被拒', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const prep = await s.call('chat.prepare', { id })
    const g0 = await s.tool('get_document', { doc_id: id }, prep.session_id)
    await s.tool('propose_changes', { doc_id: id, base_hash: g0.data.body_hash, items: [{ para: 2, quote: '我司', after: '本单位', reason: 'x' }] }, prep.session_id)
    const v = await s.call('verify.start', { id })
    const item = [{ para: 1, quote: '今年', after: '本年', reason: 'x' }]
    const r1 = await s.tool('propose_changes', { doc_id: id, base_hash: sha(BODY), items: item }, v.session_id)
    assert.deepEqual([r1.ok, r1.error], [false, 'stage_forbidden'])
    assert.match(r1.content, /^【核实阶段，修改未提交】这是本稿的独立核实会话/)
    await assert.rejects(s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' }), /stage_forbidden: 核实阶段不改稿/)
    const rw = await s.call('change.rewrite_with', { id, para: 1, quote: '今年', check: true })
    assert.match(rw.message, /^【核实阶段，修改未提交】/)
    await s.call('doc.set_stage', { id, to: 'draft' })
    const r2 = await s.tool('propose_changes', { doc_id: id, base_hash: sha(BODY), items: item }, v.session_id)
    assert.deepEqual([r2.ok, r2.error], [false, 'stage_forbidden'], '核实会话在起草阶段也不能提修改')
    assert.equal((await s.call('change.list', { id })).rounds.length, 1, '没有新一轮')
    assert.equal(await readFile(join(s.docDir(id), 'draft.md'), 'utf8'), BODY)
  } finally { await s.done() }
})

test('闸门：核实通过记当前哈希；改正文 → 核实闸作废、进润色被拒并写明缺哪一道；正文不变 → 闸门保持有效', async () => {
  const s = await setup()
  try {
    await setPresetGates(s, { verify: 'required', polish: 'optional', check: 'optional' })
    const id = await newDoc(s)
    await assert.rejects(s.call('doc.set_stage', { id, to: 'polish' }), /gate_required: 还不能进入「润色」：核实闸门还没通过/)
    await assert.rejects(s.call('gate.pass', { id, gate: 'verify' }), /没有按当前正文做的核实清单/)
    const v = await s.call('verify.start', { id })
    await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: sha(BODY), issues: [{ para: 1, quote: '今年', issue: '无出处', basis: '', severity: 'high' }] }, v.session_id)
    await assert.rejects(s.call('gate.pass', { id, gate: 'verify' }), /还有 1 条「严重」问题没处理（v1）/)
    await s.call('verify.ack', { id, round: 1, issue_ids: ['v1'], status: 'ack' })
    const passed = await s.call('gate.pass', { id, gate: 'verify' })
    assert.deepEqual([passed.gates.verify.state, passed.gates.verify.body_hash], ['valid', sha(BODY)])
    // 正文不变：保存返回 unchanged，闸门仍有效，可以进润色
    assert.equal((await s.call('doc.save', { id, body: BODY, base_hash: sha(BODY) })).status, 'unchanged')
    assert.equal((await s.call('verify.get', { id })).gates.verify.state, 'valid')
    await s.call('doc.set_stage', { id, to: 'polish' })
    // 改一处正文：闸门作废
    const body2 = BODY.replace('主场馆运营', '主场馆运营与票务')
    await s.call('doc.save', { id, body: body2, base_hash: sha(BODY) })
    const g = await s.call('verify.get', { id })
    assert.deepEqual([g.gates.verify.state, g.gates.verify.body_hash, g.body_hash], ['stale', sha(BODY), sha(body2)])
    await s.call('doc.set_stage', { id, to: 'draft' })
    await assert.rejects(s.call('doc.set_stage', { id, to: 'polish' }), /gate_required: 还不能进入「润色」：核实闸门已作废（正文在通过之后改过），需重过/)
    // optional 的闸作废了不拦（润色闸没要求）
    assert.equal(g.required.polish, false)
  } finally { await s.done() }
})

test('定稿前闸门：校验闸 required 时没过不能定稿；润色完成要润色阶段、无待处理修改、校验闸有效', async () => {
  const s = await setup()
  try {
    await setPresetGates(s, { verify: 'optional', polish: 'required', check: 'required' })
    const id = await newDoc(s, '# 标题\n\n今年观展人次达118万人次。\n')
    await assert.rejects(s.call('doc.freeze', { id }), /gate_required: 还不能定稿：润色闸门还没通过；校验闸门还没通过/)
    await s.call('doc.set_stage', { id, to: 'polish' })
    await assert.rejects(s.call('gate.pass', { id, gate: 'polish' }), /润色要先过校验/)
    const t = await s.waitTask((await s.call('check.run', { id })).task)
    assert.equal(t.check.passed, true)
    const p = await s.call('gate.pass', { id, gate: 'polish' })
    assert.equal(p.gates.polish.state, 'valid')
    const fz = await s.call('doc.freeze', { id })
    assert.equal(fz.meta.stage, 'frozen')
  } finally { await s.done() }
})

test('自动校验 check.run：后台任务；数字对台账不一致带段号与依据、专名不一致、check: program 规则；结果写 review/check.yaml 与校验闸；不通过时闸门记空', async () => {
  const s = await setup()
  try {
    await s.call('preset.list', null)
    const pf = join(s.root, 'presets', 'blank', 'preset.yaml')
    await writeFile(pf, (await readFile(pf, 'utf8')).replace('rules: []', 'rules:\n  - id: r1\n    text: 不用第一人称\n    level: must\n    check: program\n  - id: r2\n    text: 语气庄重\n    level: must\n    check: program'))
    const id = await newDoc(s, '# 标题\n\n今年动漫节观展人次达128万，共设六个展馆。\n\n我司负责主场馆，本公司负责票务，我们将继续努力。\n')
    await s.call('ledger.save', { id, items: [{ key: '观展人次', value: '118', unit: '万人次', source_ref: '年度总结第 3 段', note: '' }, { key: '展馆', value: '6', unit: '个', source_ref: '', note: '' }] })
    const { task } = await s.call('check.run', { id })
    const t = await s.waitTask(task)
    assert.equal(t.state, 'done', t.error)
    assert.equal(t.kind, 'check')
    const c = t.check
    assert.equal(c.passed, false)
    assert.deepEqual(c.numbers.map(i => [i.id, i.level, i.para]), [['n1', 'error', 1], ['n2', 'info', 1]])
    assert.match(c.numbers[0].message, /「观展人次」写的是「128万」，台账记的是「118万人次」/)
    assert.match(c.numbers[0].basis, /台账 ledger\/common\.yaml ·「观展人次」118万人次（出处：年度总结第 3 段）/)
    assert.deepEqual(c.names.map(i => [i.para, i.level]), [[2, 'warn']])
    assert.deepEqual(c.style.map(i => [i.rule_id, i.para, i.level]), [['r1', 2, 'error']])
    assert.deepEqual(c.skipped.map(x => x.rule_id), ['r2'])
    assert.equal(c.gate_written, true)
    assert.match(c.commit, /^[0-9a-f]{40}$/)
    assert.match(await readFile(join(s.docDir(id), 'review', 'check.yaml'), 'utf8'), /台账记的是「118万人次」/)
    const g = await s.call('verify.get', { id })
    assert.equal(g.gates.check.state, 'none', '有错误：校验闸记空')
    assert.equal(g.check.counts.error, 2)
    assert.equal(s.emitted.at(-1).type, 'task.done')
    // 改对后再校验：通过，闸门有效
    const body = (await s.call('doc.get', { id })).body
    const fixed = body.replace('128万', '118万人次').replace('六个', '6个').replace('本公司', '我司').replace('我们将继续努力', '将继续推进')
    await s.call('doc.save', { id, body: fixed, base_hash: sha(body) })
    const t2 = await s.waitTask((await s.call('check.run', { id })).task)
    assert.deepEqual([t2.check.passed, t2.check.counts.error], [true, 0])
    assert.equal((await s.call('verify.get', { id })).gates.check.state, 'valid')
  } finally { await s.done() }
})

test('自动校验：冻结稿只算不写（不写闸门、不写 check.yaml、不提交）', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    await s.call('doc.freeze', { id })
    const head = s.git('rev-parse', 'HEAD')
    const t = await s.waitTask((await s.call('check.run', { id })).task)
    assert.deepEqual([t.state, t.check.gate_written, t.check.commit], ['done', false, ''])
    assert.equal(s.git('rev-parse', 'HEAD'), head)
    assert.equal(existsSync(join(s.docDir(id), 'review', 'check.yaml')), false)
  } finally { await s.done() }
})

test('润色拦截：润色阶段改了数字或专名的修改记 blocked、不能接受，「知道了」后不再显示；没改数字的照常待处理', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const prep = await s.call('chat.prepare', { id })
    await s.call('doc.set_stage', { id, to: 'polish' })
    const r = await s.tool('propose_changes', { doc_id: id, base_hash: sha(BODY), items: [
      { para: 1, quote: '观展人次达118万人次', after: '观展人次达128万人次', reason: '润色' },
      { para: 2, quote: '我司负责', after: '本公司负责', reason: '润色' },
      { para: 1, quote: '今年动漫节', after: '本年度动漫节', reason: '润色' },
    ] }, prep.session_id)
    assert.equal(r.ok, true)
    assert.match(r.content, /其中 2 条被自动校验拦截、不会写入正文：c1（第 1 段，数字有变：原文「118万人次」→ 修改后「128万人次」）；c2（第 2 段，专名有变/)
    const doc = await s.call('doc.get', { id })
    const items = doc.pending_changes[0].items
    assert.deepEqual(items.map(i => [i.id, i.status, i.blocked_by || '']), [['c1', 'blocked', 'number_changed'], ['c2', 'blocked', 'name_changed'], ['c3', 'pending', '']])
    const acc = await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    assert.equal(acc.items[0].status, 'blocked')
    assert.equal(acc.body, BODY, '被拦截的修改接受不了')
    await s.call('change.decide', { id, round: 1, item_ids: ['c1', 'c2'], decision: 'reject' })
    const after = await s.call('doc.get', { id })
    assert.deepEqual(after.pending_changes[0].items.filter(i => i.status === 'pending' || !i.decided_at).map(i => i.id), ['c3'])
    assert.equal((await s.call('change.list', { id })).rounds[0].items[0].status, 'blocked', '状态仍是 blocked（统计按拦截计）')
    // 起草阶段不拦
    await s.call('doc.set_stage', { id, to: 'draft' })
    const r2 = await s.tool('propose_changes', { doc_id: id, base_hash: sha(BODY), items: [{ para: 1, quote: '观展人次达118万人次', after: '观展人次达128万人次', reason: 'x' }] }, prep.session_id)
    assert.doesNotMatch(r2.content, /拦截/)
  } finally { await s.done() }
})

test('本轮修改对上一版 doc.diff：默认取正文上一次不同的版本，按段给出改动；可选更早版本', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    assert.deepEqual((await s.call('doc.diff', { id })).blocks, [], '只有一版时没有差异')
    const b2 = BODY.replace('118万', '120万')
    await s.call('doc.save', { id, body: b2, base_hash: sha(BODY) })
    const b3 = `${b2}\n新增一段。\n`
    await s.call('doc.save', { id, body: b3, base_hash: sha(b2) })
    const d = await s.call('doc.diff', { id })
    assert.deepEqual(d.blocks.map(b => [b.kind, b.para, b.after]), [['added', 3, '新增一段。']])
    assert.equal(d.versions.length, 2)
    const old = await s.call('doc.diff', { id, from: d.versions[1].commit })
    assert.deepEqual(old.blocks.map(b => [b.kind, b.para]), [['changed', 1], ['added', 3]])
    assert.match(old.blocks[0].before, /118万/)
    await assert.rejects(s.call('doc.diff', { id, from: 'deadbeef' }), /找不到旧版/)
  } finally { await s.done() }
})

test('本稿对来源 verify.sources：段落与来源条目的数字一致 / 冲突 / 原文重合；sources.yaml 坏了如实报', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    await writeFile(join(s.docDir(id), 'sources.yaml'), '- id: s1\n  ref: 年度总结.md · 第 3 行\n  quote: 观展人次 120 万\n- id: s2\n  ref: 手册\n  quote: 共设六个展馆\n- id: s3\n  ref: 无关\n  quote: 无关内容\n')
    const m = await s.call('verify.sources', { id })
    assert.deepEqual(m.rows.map(r => [r.para, r.source_id, r.match]), [[1, 's1', 'conflict'], [1, 's2', 'number']])
    assert.deepEqual([m.unmatched, m.count], [['s3'], 3])
    await writeFile(join(s.docDir(id), 'sources.yaml'), 'a: [b')
    const bad = await s.call('verify.sources', { id })
    assert.match(bad.problem, /无法解析/)
  } finally { await s.done() }
})

test('数据台账：保存与读取往返（未知字段保留）；数值读不成数字整批不写；文件坏了不覆盖', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const g0 = await s.call('ledger.get', { id })
    assert.deepEqual([g0.file, g0.exists, g0.items], ['ledger/common.yaml', false, []])
    await s.call('ledger.save', { id, items: [{ key: '观展人次', value: '118', unit: '万人次', source_ref: '总结', note: '' }] })
    const f = join(s.root, 'ledger', 'common.yaml')
    await writeFile(f, (await readFile(f, 'utf8')).replace('note: ""', 'note: ""\n    owner: 张三') + 'project_note: 手写\n')
    s.git('add', '-A'); s.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'hand edit')
    const saved = await s.call('ledger.save', { id, items: [{ key: '观展人次', value: '120', unit: '万人次', source_ref: '总结', note: '口径变更' }, { key: '展馆', value: '6', unit: '个', source_ref: '', note: '' }] })
    assert.equal(saved.items.length, 2)
    const text = await readFile(f, 'utf8')
    assert.match(text, /owner: 张三/)
    assert.match(text, /project_note: 手写/)
    assert.match(text, /value: "120"/)
    await assert.rejects(s.call('ledger.save', { id, items: [{ key: '投入', value: '很多', unit: '', source_ref: '', note: '' }] }), /「投入」的数值「很多」读不成一个数字/)
    await writeFile(f, 'items: [oops')
    await assert.rejects(s.call('ledger.save', { id, items: [] }), /不是合法的台账 YAML/)
    assert.equal(await readFile(f, 'utf8'), 'items: [oops')
    assert.match((await s.call('ledger.get', { id })).problem, /无法解析/)
  } finally { await s.done() }
})

test('领导意见回流：记意见只出候选（preset.yaml 一字不动）并提示重复；人点「加入文体规则」才追加 op-1；并发两次记录都在', async () => {
  const s = await setup()
  try {
    await s.call('preset.list', null)
    const pf = join(s.root, 'presets', 'blank', 'preset.yaml')
    await writeFile(pf, (await readFile(pf, 'utf8')).replace('rules: []', 'rules:\n  - id: r1\n    text: 不用「我们」，用「我单位」\n    level: must\n    check: model'))
    s.git('add', '-A'); s.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'rule')
    const id = await newDoc(s)
    const presetBefore = await readFile(pf, 'utf8')
    const a = await s.call('opinion.add', { id, before: '我们', after: '我单位', para: 2 })
    assert.equal(a.items[0].candidate.text, '用「我单位」，不用「我们」')
    assert.deepEqual(a.items[0].dup.map(d => d.rule_id), ['r1'], '与现有规则重复提示')
    assert.equal(await readFile(pf, 'utf8'), presetBefore, '只提案，不写 preset.yaml')
    await Promise.all([s.call('opinion.add', { id, before: '开展', after: '组织开展', note: '动词前加「组织」' }), s.call('opinion.add', { id, before: '大概', after: '' })])
    const list = await s.call('opinion.list', { id })
    assert.deepEqual(list.items.map(o => o.id), ['o1', 'o2', 'o3'])
    assert.equal(await readFile(pf, 'utf8'), presetBefore)
    const ad = await s.call('opinion.adopt', { id, opinion_id: 'o2', level: 'must' })
    assert.equal(ad.rule_id, 'op-1')
    const after = await readFile(pf, 'utf8')
    assert.match(after, /id: op-1\n\s+text: 动词前加「组织」\n\s+level: must\n\s+check: model/)
    assert.match(after, /id: r1/, '原有规则保留')
    assert.deepEqual(ad.items.map(o => o.status), ['open', 'adopted', 'open'])
    await assert.rejects(s.call('opinion.adopt', { id, opinion_id: 'o2' }), /不能重复处理/)
    const dis = await s.call('opinion.dismiss', { id, opinion_id: 'o3' })
    assert.equal(dis.items[2].status, 'dismissed')
    await assert.rejects(s.call('opinion.add', { id, before: '', after: '' }), /至少填一项/)
    // 冻结稿也能记（只写 review/，不碰正文与 meta）
    await s.call('doc.freeze', { id })
    const metaBefore = await readFile(join(s.docDir(id), 'meta.yaml'), 'utf8')
    await s.call('opinion.add', { id, before: '拟', after: '计划', note: '' })
    assert.equal(await readFile(join(s.docDir(id), 'meta.yaml'), 'utf8'), metaBefore)
    assert.equal(await readFile(join(s.docDir(id), 'draft.md'), 'utf8'), BODY)
  } finally { await s.done() }
})

test('非 DeskError 的异常换成中文，英文原文只进插件日志', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    await rm(join(s.docDir(id), 'review'), { recursive: true, force: true })
    await writeFile(join(s.docDir(id), 'review'), '占位：review 被改成了文件')
    await assert.rejects(s.call('opinion.add', { id, before: '我们', after: '我单位' }), err => {
      assert.match(err.message, /^internal_error: 记录领导意见失败（出错原因已记入插件日志）$/)
      assert.doesNotMatch(err.message, /EEXIST|ENOTDIR|no such|not a directory/i)
      return true
    })
    assert.ok(s.logs.some(l => /ENOTDIR|EEXIST|not a directory/i.test(l)), s.logs.join('\n'))
  } finally { await s.done() }
})

test('闸门只记按哪一版正文校验的结果：校验期间正文改过就不记（stale_base）', async () => {
  const { DraftRepo } = await import('../src/server/repo.mjs')
  const { passGate } = await import('../src/server/review.mjs')
  const root = await mkdtemp(join(tmpdir(), 'gd-gate-'))
  try {
    const repo = new DraftRepo(root)
    const { id } = await repo.create({ title: '闸', start_mode: 'import', import_markdown: '正文一。\n' })
    await assert.rejects(passGate(repo, id, 'check', { passed: true, bodyHash: 'not-this-body' }), /校验期间正文又改过/)
    assert.match(await readFile(join(repo.dirOf(id), 'meta.yaml'), 'utf8'), /check:\n\s+passed_at: null/)
    const ok = await passGate(repo, id, 'check', { passed: true, bodyHash: sha('正文一。\n') })
    assert.equal(ok.gates.check.state, 'valid')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('冻结稿：核实清单不能再处理、闸门不能再写；坏的清单文件读时跳过、不覆盖', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id })
    await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: sha(BODY), issues: [{ para: 1, quote: '今年', issue: 'x', basis: '', severity: 'low' }] }, v.session_id)
    await writeFile(join(s.docDir(id), 'review', '002.yaml'), 'issues: [oops')
    const g = await s.call('verify.get', { id })
    assert.deepEqual(g.rounds.map(r => r.round), [1], '坏文件跳过')
    assert.equal(await readFile(join(s.docDir(id), 'review', '002.yaml'), 'utf8'), 'issues: [oops', '不覆盖')
    await rm(join(s.docDir(id), 'review', '002.yaml'))
    await s.call('doc.freeze', { id })
    await assert.rejects(s.call('verify.ack', { id, round: 1, issue_ids: ['v1'], status: 'ack' }), /frozen: 本稿已定稿，核实清单不再改动/)
    await assert.rejects(s.call('gate.pass', { id, gate: 'verify' }), /frozen: 本稿已定稿，闸门不再变动/)
  } finally { await s.done() }
})

test('领导意见文件读不出：拒绝写入、原样保留', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    await writeFile(join(s.docDir(id), 'review', 'opinions.yaml'), 'a: [b')
    await assert.rejects(s.call('opinion.add', { id, before: '我们', after: '我单位' }), /opinions\.yaml 无法解析/)
    assert.equal(await readFile(join(s.docDir(id), 'review', 'opinions.yaml'), 'utf8'), 'a: [b')
    assert.match((await s.call('opinion.list', { id })).problem, /无法解析/)
  } finally { await s.done() }
})

test('口径库 lexicon/*.yaml：专名进自动校验与润色拦截；读不出的文件跳过并在结果里说明', async () => {
  const s = await setup()
  try {
    await mkdir(join(s.root, 'lexicon'), { recursive: true })
    await writeFile(join(s.root, 'lexicon', 'names.yaml'), 'names:\n  - name: 东湖大会展中心\n    aliases: [大会展中心]\n')
    await writeFile(join(s.root, 'lexicon', 'bad.yaml'), 'x: [')
    const body = '# 标题\n\n东湖大会展中心负责主场馆。\n\n大会展中心负责票务。\n'
    const id = await newDoc(s, body)
    const t = await s.waitTask((await s.call('check.run', { id })).task)
    assert.deepEqual(t.check.names.map(i => [i.para, i.basis]), [[2, '口径库：东湖大会展中心']])
    assert.deepEqual(t.check.problems, ['lexicon/bad.yaml 读不出专名列表，已跳过'])
    const prep = await s.call('chat.prepare', { id })
    await s.call('doc.set_stage', { id, to: 'polish' })
    const r = await s.tool('propose_changes', { doc_id: id, base_hash: sha(body), items: [{ para: 2, quote: '大会展中心负责', after: '东湖大会展中心负责', reason: '统一全称' }] }, prep.session_id)
    assert.match(r.content, /被自动校验拦截.*专名有变/)
  } finally { await s.done() }
})

test('补锁（变异 V8/V15/V27/V62）：repo 层开核实拒冻结；起草会话存在时核实会话仍能读正文；核实通过只认按当前正文的清单；只剩被拦条目的轮次也随 doc.get 返回', async () => {
  const s = await setup()
  try {
    // V8：repo.startVerify 自己也拒冻结稿（不只靠 RPC 层）
    const { DraftRepo } = await import('../src/server/repo.mjs')
    const id0 = await newDoc(s)
    await s.call('doc.freeze', { id: id0 })
    await assert.rejects(new DraftRepo(s.root).startVerify(id0, 'sess-x'), /frozen: 本稿已定稿，不再核实/)
    // V15：本稿已有起草会话（session_id 不空），核实会话调 get_document 仍放行，其他会话仍拒
    const id = await newDoc(s)
    const prep = await s.call('chat.prepare', { id })
    const v = await s.call('verify.start', { id })
    assert.notEqual(prep.session_id, v.session_id)
    assert.equal((await s.tool('get_document', { doc_id: id }, v.session_id)).ok, true)
    assert.equal((await s.tool('get_document', { doc_id: id }, 'someone-else')).error, 'session_mismatch')
    // V27：清单是旧正文的 → 核实通过被拒
    await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: sha(BODY), issues: [] }, v.session_id)
    const b2 = BODY.replace('主场馆运营', '主场馆运营管理')
    await s.call('doc.save', { id, body: b2, base_hash: sha(BODY) })
    await assert.rejects(s.call('gate.pass', { id, gate: 'verify' }), /没有按当前正文做的核实清单/)
    // V62：一轮只有一条且被拦截 → 这一轮仍在 pending_changes 里（页面要显示拦截原因）
    await s.call('doc.set_stage', { id, to: 'polish' })
    await s.tool('propose_changes', { doc_id: id, base_hash: sha(b2), items: [{ para: 1, quote: '118万人次', after: '128万人次', reason: 'x' }] }, prep.session_id)
    const doc = await s.call('doc.get', { id })
    assert.deepEqual(doc.pending_changes.map(r => r.items.map(i => [i.id, i.status])), [[['c1', 'blocked']]])
  } finally { await s.done() }
})

test('核实令牌（审查缺口 1）：调用身份不带会话 ID（Hermes surface=ui）时，起草会话没有令牌交不了清单；令牌对才收；meta 只存令牌哈希', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id })
    const t = tok(v)
    const meta = await readFile(join(s.docDir(id), 'meta.yaml'), 'utf8')
    assert.match(meta, new RegExp(`verify_token_sha256: ${sha(t)}`))
    assert.ok(!meta.includes(t), '令牌原文不进 meta.yaml')
    const issue = [{ para: 1, quote: '今年', issue: 'x', basis: '', severity: 'low' }]
    // 不带 sessionId（第三个参数省略 = surface=ui 身份）
    const noTok = await s.tool('submit_review', { doc_id: id, verify_token: 'guess', base_hash: sha(BODY), issues: issue })
    assert.deepEqual([noTok.ok, noTok.error], [false, 'session_mismatch'])
    assert.match(noTok.content, /^【不是本稿的核实会话，清单未提交】.*核实令牌对不上/)
    // 起草会话的指令里没有令牌
    const prep = await s.call('chat.prepare', { id })
    assert.doesNotMatch(prep.instructions, /verify_token/)
    assert.equal((await s.call('verify.get', { id })).rounds.length, 0)
    const ok = await s.tool('submit_review', { doc_id: id, verify_token: t, base_hash: sha(BODY), issues: issue })
    assert.equal(ok.ok, true, ok.content)
    // 再开一次核实：旧令牌作废
    const v2 = await s.call('verify.start', { id })
    const old = await s.tool('submit_review', { doc_id: id, verify_token: t, base_hash: sha(BODY), issues: issue })
    assert.equal(old.error, 'session_mismatch')
    assert.equal((await s.tool('submit_review', { doc_id: id, verify_token: tok(v2), base_hash: sha(BODY), issues: issue })).ok, true)
    // 没点过「开核实」（手动切到核实阶段、meta 里没有令牌记录）：一律拒绝
    const id2 = await newDoc(s)
    await s.call('doc.set_stage', { id: id2, to: 'verify' })
    assert.equal((await s.tool('submit_review', { doc_id: id2, verify_token: t, base_hash: sha(BODY), issues: issue })).error, 'session_mismatch')
  } finally { await s.done() }
})

test('换模型重写（审查必改）：润色阶段 check:false 改了数字 → 条目 blocked、接受后正文不变；专名（口径库为空时的内置自称）同样拦；起草阶段不拦', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    await s.call('doc.set_stage', { id, to: 'polish' })
    const model = { provider: 'p', model: 'm2' }
    const ok = await s.call('change.rewrite_with', { id, para: 1, quote: '今年动漫节观展人次达118万人次', check: true })
    assert.equal(ok.status, 'ok', 'check 只问能不能写，不拦')
    const r = await s.call('change.rewrite_with', { id, para: 1, quote: '今年动漫节观展人次达118万人次', after: '今年动漫节观展人次达128万人次', model })
    assert.equal(r.status, 'blocked')
    assert.match(r.message, /被自动校验拦截（数字有变：原文「118万人次」→ 修改后「128万人次」）/)
    const round = (await s.call('change.list', { id })).rounds.find(x => x.round === r.round)
    assert.deepEqual(round.items.map(i => [i.status, i.blocked_by, i.via]), [['blocked', 'number_changed', 'rewrite']])
    const dec = await s.call('change.decide', { id, round: r.round, item_ids: ['c1'], decision: 'accept' })
    assert.equal(dec.body, BODY, '接受后正文不变')
    assert.equal(await readFile(join(s.docDir(id), 'draft.md'), 'utf8'), BODY)
    const n = await s.call('change.rewrite_with', { id, para: 2, quote: '我司负责主场馆运营', after: '本公司负责主场馆运营', model })
    assert.equal(n.status, 'blocked')
    assert.match(n.message, /专名有变/)
    const fine = await s.call('change.rewrite_with', { id, para: 2, quote: '我司负责主场馆运营', after: '我司承担主场馆运营', model })
    assert.equal(fine.status, 'proposed')
    await s.call('doc.set_stage', { id, to: 'draft' })
    const draft = await s.call('change.rewrite_with', { id, para: 1, quote: '今年动漫节观展人次达118万人次', after: '今年动漫节观展人次达128万人次', model })
    assert.equal(draft.status, 'proposed', '起草阶段不拦（拦截只管润色）')
  } finally { await s.done() }
})

test('润色阶段点「开核实」（审查缺口 3）：不经闸门直接转核实；已记录的闸门不动、照哈希判定；正文没改则回润色不受阻', async () => {
  const s = await setup()
  try {
    await setPresetGates(s, { verify: 'required', polish: 'optional', check: 'optional' })
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id })
    await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: sha(BODY), issues: [] }, v.session_id)
    await s.call('gate.pass', { id, gate: 'verify' })
    await s.call('doc.set_stage', { id, to: 'polish' })
    const t = await s.waitTask((await s.call('check.run', { id })).task)
    assert.equal(t.check.passed, true)
    await s.call('gate.pass', { id, gate: 'polish' })
    const before = (await s.call('verify.get', { id })).gates
    assert.deepEqual([before.verify.state, before.polish.state, before.check.state], ['valid', 'valid', 'valid'])
    const v2 = await s.call('verify.start', { id })
    assert.equal(v2.stage, 'verify', '润色阶段开核实：直接转核实，不查闸门')
    const after = (await s.call('verify.get', { id })).gates
    assert.deepEqual(after, before, '三道闸记录原样保留（正文没变，仍有效）')
    await s.call('doc.set_stage', { id, to: 'polish' })
    // 正文一改：回润色要重过核实
    await s.call('doc.set_stage', { id, to: 'verify' })
    const b2 = BODY.replace('主场馆运营', '主场馆运营管理')
    await s.call('doc.save', { id, body: b2, base_hash: sha(BODY) })
    const g = (await s.call('verify.get', { id })).gates
    assert.deepEqual([g.verify.state, g.polish.state, g.check.state], ['stale', 'stale', 'stale'])
    await assert.rejects(s.call('doc.set_stage', { id, to: 'polish' }), /核实闸门已作废/)
  } finally { await s.done() }
})
