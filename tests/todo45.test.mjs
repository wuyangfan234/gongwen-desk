// #45 无工具模式（插件侧兜底，不改上游）：执行 Agent 拿不到写作台工具时，正文随指令下发（chat.prepare no_tools），
// 助手把修改写进 ```gongwen-changes 代码块，页面解析后交 change.adopt 落库（与 propose_changes 同一段闸门）。
// 服务端走 dist（存在时）；页面接线从 src/client/index.mjs 源码切出来跑，纯模块（notools.mjs）用真实现。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { AttachmentList, prepareRunInput } from '../src/client/attach.mjs'
import { ComposerDrafts } from '../src/client/composer.mjs'
import { runOptions, isEffortRejection, effortLabel, savedEffort } from '../src/client/reasoning.mjs'
import { AGENTS, AGENT_KEY, agentCaps, agentLabel, modelKey, savedAgentModel, attachRefusal, agentRunOptions, isDeskTool, toolMissingRound } from '../src/client/agents.mjs'
import { runtimeNote } from '../src/client/hermes-runtime.mjs'
import { TOOL_MISSING_REPLY } from '../src/server/toolnames.mjs'
import { quoteChipText, sameQuote, composeQuoted } from '../src/client/quotes.mjs'
import { SessionModes, sessionFlip, sessionResetText, UNADOPTED_TEXT, UNADOPTED_RESET_LABEL, SESSION_MODE_KEY, SESSION_MODE_MAX, NO_TOOLS_TURN_NOTE } from '../src/client/notools.mjs'
import { NoToolsMarks, parseChangesReply, problemsText, noToolsBanner, wrapNoToolsTurn, NO_TOOLS_TURN_RE, NO_TOOLS_KEY, NO_TOOLS_TTL_MS, NO_TOOLS_RESEND_LABEL, CHANGES_FENCE } from '../src/client/notools.mjs'
import { adoptedNote } from '../src/client/flow.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply, chatInstructions, imageRule, NO_TOOLS_LEAD, NO_TOOLS_PACK_ROOM, noToolsBody } = await import(entry)
const INSTRUCTIONS_MAX = 20000
const sha = s => createHash('sha256').update(s).digest('hex')
const IMG_LINE = `\n10. ${imageRule([])}`
const golden = JSON.parse(await readFile(new URL('./fixtures/todo45-instructions-golden.json', import.meta.url), 'utf8'))
// #57 改过这份快照的两处（其余逐字未动）：出厂本地文件库与 MCP 知识库不启用，它们的两块「不可用」资料不再出现；工具说明里早期的私有知识库名改称「MCP 知识库」。
const prepareGolden = JSON.parse(await readFile(new URL('./fixtures/todo45-prepare-golden.json', import.meta.url), 'utf8'))
/**
 * #55 快照取自 cd07361（#45 之前），里面的兜底话术是当时的原文；#55 只换了这一句（内置 Ekko 已卸载）。
 * 用例把快照里的旧句换成现行 TOOL_MISSING_REPLY 再逐字比——证明工具模式指令除这一句外逐字不变。
 */
const OLD_MISSING_REPLY = '本轮没拿到写作台工具：请切到内置 Ekko 再发，或等宿主重启 Hermes 执行进程后再发'
const nowReply = t => { assert.ok(t.includes(OLD_MISSING_REPLY), 'snapshot still carries the pre-#55 sentence'); return t.split(OLD_MISSING_REPLY).join(TOOL_MISSING_REPLY) }

// ---------- 服务端夹具（与 tests/server.test.mjs 同形） ----------
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gd45-'))
  const rpc = new Map(), tools = new Map(), emitted = []
  const ctx = { config: {}, log: { warn() {}, info() {} }, extensions: { rpc: { register(n, f) { rpc.set(n, f) } }, tools: { register(d) { tools.set(d.name, d) } } } }
  apply(ctx, { root })
  const run = sessionId => ({ identity: { userId: 1, profile: 'default', ...(sessionId ? { sessionId } : {}) }, messages: { emit: (type, data) => emitted.push({ type, data }) }, host: { sessions: { create: async () => ({ session: { id: 'sess-1' } }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const tool = (name, input, sid) => tools.get(name).execute(input, run(sid))
  const head = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim()
  return { root, call, tool, emitted, head, done: () => rm(root, { recursive: true, force: true }) }
}
const BODY = '# 关于联动合作的汇报\n\n第一段内容。\n\n## 一、背景\n\n第二段内容，第二段内容。\n'
const mkDoc = async (s, body = BODY, title = '无工具稿') => (await s.call('doc.create', { title, preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })).id

// ---------- 用例 1 / 2：指令 ----------
test('#45 用例1：no_tools 时指令带 [n] 编号的正文与「不要去找工具」，不再要求先调读稿工具；回 body_hash；检索工具块不带入', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s)
    const prep = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    const ins = prep.instructions
    assert.match(ins, /【正文】（带段号）\n\[标题\] # 关于联动合作的汇报\n\n\[1\] 第一段内容。\n\n\[标题\] ## 一、背景\n\n\[2\] 第二段内容，第二段内容。/)
    assert.ok(ins.includes(NO_TOOLS_LEAD) && /不要去找工具/.test(NO_TOOLS_LEAD) && /不要说你做不到/.test(NO_TOOLS_LEAD))
    assert.doesNotMatch(ins, /先调用/)
    assert.doesNotMatch(ins, /本轮没拿到写作台工具/, '无工具模式不再让模型回兜底话术')
    assert.ok(ins.includes(`\`\`\`${CHANGES_FENCE}`), '写死了围栏标签')
    assert.match(ins, /JSON 数组，每项是 \{"para": 段号, "quote": "要替换的原文", "after": "修改后文本", "reason": "一句话理由"\}/)
    assert.match(ins, /quote 必须从【正文】逐字照抄/)
    assert.match(ins, /不要在回复里输出整篇改写稿/)
    assert.match(ins, /这是第 5 条的唯一例外/, '附件规则的编号跟着无工具模式的规则走')
    assert.equal(prep.body_hash, sha(BODY))
    // 无工具说明 + 正文另回一份（角色块，不含上下文包），页面放进这一轮用户消息开头（Hermes 续接会话不认之后各轮的 instructions）
    assert.equal(prep.no_tools_turn, prep.context_items[0].text)
    assert.ok(prep.no_tools_turn.includes(NO_TOOLS_LEAD) && prep.no_tools_turn.includes('[1] 第一段内容。'))
    assert.doesNotMatch(prep.no_tools_turn, /上下文包（写作台按设计/)
    assert.equal(prep.context_items.find(i => i.kind === 'tools').enabled, false, '「可用检索工具」块不带入')
    assert.doesNotMatch(ins, /【可用检索工具】/)
    assert.ok(ins.length <= INSTRUCTIONS_MAX)
    // 面板（context.preview）与运行指令同一份
    const pv = await s.call('context.preview', { id, no_tools: true })
    assert.equal(pv.items[0].text, prep.context_items[0].text)
    assert.match(pv.items[0].text, /\[1\] 第一段内容。/)
  } finally { await s.done() }
})

test('#45 用例2：不传 no_tools 时 chatInstructions 与 #45 之前逐字相同（6 种阶段 / 角色组合，快照取自 cd07361）', () => {
  for (const g of golden) {
    const want = nowReply(g.text)
    assert.equal(chatInstructions(g.meta, g.role), want, `${g.meta.stage}`)
    assert.equal(chatInstructions(g.meta, g.role, {}), want, `${g.meta.stage} opts={}`)
    assert.equal(chatInstructions(g.meta, g.role, { noTools: null }), want, `${g.meta.stage} noTools=null`)
    assert.doesNotMatch(want, /Ekko/, '#55 工具模式指令里不再提内置 Ekko')
  }
})

test('#45 用例2′：不传 / 传 no_tools:false 时 chat.prepare 的整段指令与 #45 之前逐字相同，且不回 body_hash', async () => {
  const s = await setup()
  try {
    for (const g of prepareGolden) {
      const body = { '起草稿': '# 关于联动合作的汇报\n\n第一段内容。\n\n## 一、背景\n\n第二段内容。\n', '润色稿': '第一段。\n\n第二段。\n', '定稿': '只有一段。\n' }[g.title]
      const id = await mkDoc(s, body, g.title)
      if (g.stage !== 'draft') await s.call('doc.set_stage', { id, to: 'polish' })
      if (g.stage === 'frozen') await s.call('doc.freeze', { id })
      // #55 快照里 agent=ekko 的那几条：现在省略 agent 就是 Hermes，指令与执行者无关，照样逐字相同
      const agent = g.agent === 'ekko' ? {} : { agent: g.agent }
      const a = await s.call('chat.prepare', { id, ...agent })
      assert.equal(a.agent, g.agent === 'ekko' ? 'hermes' : g.agent)
      // 插图规则是之后加的一条（chat.prepare 才带，见 tests/images.test.mjs）：去掉它，其余仍与快照逐字相同
      const noImg = t => { assert.ok(t.includes(IMG_LINE) || g.stage === 'frozen', `${g.title}: image rule present`); return t.split(IMG_LINE).join('') }
      assert.equal(noImg(a.instructions).split(id).join('<ID>'), nowReply(g.instructions), g.title)
      assert.equal('body_hash' in a, false)
      assert.equal('no_tools_turn' in a, false)
      const b = await s.call('chat.prepare', { id, ...agent, no_tools: false })
      assert.equal(noImg(b.instructions).split(id).join('<ID>'), nowReply(g.instructions), `${g.title} no_tools:false`)
    }
  } finally { await s.done() }
})

test('#45 无工具指令按阶段 / 角色改写规则 2：定稿、核实、只读角色都不让输出代码块；起草才带起草格式', async () => {
  const frozen = chatInstructions({ id: 'x', title: 't', stage: 'frozen' }, null, { noTools: { body: '一段。' } })
  assert.match(frozen, /本稿已定稿冻结，不提修改，不要输出 gongwen-changes 代码块/)
  assert.doesNotMatch(frozen, /任何对正文的改动都写成/)
  const verify = chatInstructions({ id: 'x', title: 't', stage: 'verify' }, { label: '核实', permission: 'read' }, { noTools: { body: '一段。' } })
  assert.match(verify, /当前是核实阶段：只出问题清单、不改稿，不要输出 gongwen-changes 代码块/)
  const ro = chatInstructions({ id: 'x', title: 't', stage: 'draft' }, { label: '起草', permission: 'read' }, { noTools: { body: '一段。' } })
  assert.match(ro, /当前角色在设置页「模型分工」里是只读/)
  const draft = chatInstructions({ id: 'x', title: 't', stage: 'draft' }, { label: '起草', permission: 'propose' }, { noTools: { body: '' } })
  assert.match(draft, /7\. 起草格式：/)
  assert.match(draft, /【正文】（正文为空：要起草就用 quote 为空字符串、para 为 0 的修改在文末追加初稿）/)
  const polish = chatInstructions({ id: 'x', title: 't', stage: 'polish' }, { label: '润色', permission: 'propose' }, { noTools: { body: '一段。' } })
  assert.match(polish, /任何对正文的改动都写成「修改」/)
  assert.doesNotMatch(polish, /起草格式/)
})

// ---------- 用例 8：超长截短 ----------
test('#45 用例8：正文超长 → 按整段截短并注明「只给了前 N 段」，N 与实际下发的 [n] 一致，整段指令 ≤ INSTRUCTIONS_MAX、兜底截断没触发', async () => {
  const s = await setup()
  try {
    const paras = Array.from({ length: 120 }, (_, i) => `第${i + 1}段：${'会展项目推进情况说明，'.repeat(30)}末尾${i + 1}。`)
    const body = `# 很长的稿\n\n${paras.join('\n\n')}\n`
    assert.ok(body.length > 30000)
    const id = await mkDoc(s, body, '超长稿')
    const prep = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    const ins = prep.instructions
    assert.ok(ins.length <= INSTRUCTIONS_MAX, `${ins.length}`)
    const m = ins.match(/正文过长只给了前 (\d+) 段，后面的段落没有下发，不要对它们提修改；宿主 Hermes 的 MCP 恢复后改走工具模式即可读全文/)
    assert.ok(m, '注明了截短')
    const n = Number(m[1])
    assert.ok(n > 10 && n < 120, `${n}`)
    const shown = [...ins.matchAll(/^\[(\d+)\] /gm)].map(x => Number(x[1]))
    assert.deepEqual(shown, Array.from({ length: n }, (_, i) => i + 1), '下发的正是前 N 段')
    assert.ok(ins.includes(`${paras[n - 1]}`), '最后一段完整下发（按整段截，不截半段）')
    assert.ok(!ins.includes(`末尾${n + 1}。`))
    assert.doesNotMatch(prep.context_items[0].note || '', /运行指令超出/, '兜底截断（整段指令硬切）没有触发')
    assert.ok(!ins.endsWith('…'))
    // 正文占的篇幅给上下文包留出了 NO_TOOLS_PACK_ROOM
    const role = prep.context_items[0].text
    assert.ok(role.length <= INSTRUCTIONS_MAX - NO_TOOLS_PACK_ROOM + 2, `${role.length}`)
  } finally { await s.done() }
})

test('#45 审查退回：起稿要求 19000 字 + 角色说明 2000 字 + 几段正文 → chat.prepare{no_tools} 不抛错、两处 ≤ 20000、带进第 1 段正文；工具模式照旧', async () => {
  const s = await setup()
  try {
    await s.call('roles.get', null)
    const { writeFile: wf } = await import('node:fs/promises')
    await wf(join(s.root, 'roles', 'draft.md'), `# 起草\n\n${'角色说明很长。'.repeat(400)}`)
    const brief = `提纲：${'第一部分讲背景、第二部分讲进展、第三部分讲下一步打算。'.repeat(700)}`.slice(0, 19000)
    const { id } = await s.call('doc.create', { title: '长提纲稿', preset: 'blank', start_mode: 'outline', brief })
    const doc = await s.call('doc.get', { id })
    assert.equal((await s.call('doc.save', { id, body: '# 长提纲稿\n\n第一段正文内容。\n\n第二段正文内容。\n', base_hash: doc.body_hash })).status, 'saved')
    const prep = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    assert.ok(prep.no_tools_turn.length <= INSTRUCTIONS_MAX, `${prep.no_tools_turn.length}`)
    assert.ok(prep.instructions.length <= INSTRUCTIONS_MAX, `${prep.instructions.length}`)
    assert.match(prep.no_tools_turn, /\[1\] 第一段正文内容。/, '至少带进第 1 段正文')
    assert.match(prep.no_tools_turn, /…（起稿要求过长，只给了前 4000 字）/)
    // 角色说明经 roleNote 读出时已截到 2000 字（= 无工具上限），这里不会再注明；超上限的情形见下一条纯函数用例
    assert.match(prep.no_tools_turn, /角色说明：(角色说明很长。)+/)
    assert.doesNotMatch(prep.no_tools_turn, /运行指令超出 20000 字/, '截了起稿要求就不必再整体硬切')
    // 工具模式不截起稿要求（与 #45 之前同口径，整段截短仍由上下文包负责）
    const tools = await s.call('chat.prepare', { id, agent: 'hermes' })
    assert.ok(tools.instructions.length <= INSTRUCTIONS_MAX)
    assert.doesNotMatch(tools.instructions, /起稿要求过长/)
  } finally { await s.done() }
})
test('#45 兜底：开头仍超（标题极长等）→ 整段截到 20000 以内并在末尾注明，不靠饿死正文回避', () => {
  const out = chatInstructions({ id: 'x', title: '题'.repeat(25000), stage: 'draft', brief: '要'.repeat(19000) }, { label: '起草', permission: 'propose', note: '说'.repeat(5000) }, { noTools: { body: '一段。' } })
  assert.ok(out.length <= INSTRUCTIONS_MAX, `${out.length}`)
  assert.ok(out.endsWith('…\n（运行指令超出 20000 字，已截短；宿主 Hermes 的 MCP 恢复后改走工具模式即可读全文）'))
  const note = chatInstructions({ id: 'x', title: 't', stage: 'draft' }, { label: '起草', permission: 'propose', note: '说'.repeat(5000) }, { noTools: { body: '一段。' } })
  assert.match(note, new RegExp(`角色说明：说{2000}…（角色说明过长，只给了前 2000 字）`))
  assert.match(note, /\[1\] 一段。/)
  const short = chatInstructions({ id: 'x', title: 't', stage: 'draft', brief: '要'.repeat(3999) }, null, { noTools: { body: '一段。' } })
  assert.doesNotMatch(short, /过长，只给了前/, '没超上限不注明')
})
test('#45 第一段就放不下 → 给它的开头并注明；room 足够 → 不注明截短', () => {
  const one = noToolsBody(`${'长'.repeat(5000)}`, 1000)
  assert.equal(one.cut, true)
  assert.match(one.text, /^【正文】（带段号；正文过长，只给了第 1 段的开头 \d+ 字，其余没有下发；宿主 Hermes 的 MCP 恢复后改走工具模式即可读全文）\n\[1\] 长+…$/)
  assert.ok(one.text.length <= 1000)
  const ok = noToolsBody('一段。\n\n二段。', 1000)
  assert.deepEqual([ok.cut, ok.n], [false, 2])
  assert.doesNotMatch(ok.text, /过长/)
})

test('#45 chat.prepare reset_session：解绑该 Agent 的旧会话、新建一条，回 replaced_session_id，提交说明「模式切换重开会话」；#55 省略 agent（＝Hermes）同样生效；不传照旧复用', async () => {
  let n = 0
  const root = await mkdtemp(join(tmpdir(), 'gd45r-'))
  const rpc = new Map()
  const ctx = { config: {}, log: { warn() {}, info() {} }, extensions: { rpc: { register(k, f) { rpc.set(k, f) } }, tools: { register() {} } } }
  apply(ctx, { root })
  const run = { identity: { userId: 1, profile: 'default' }, messages: { emit() {} }, host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), get: async id => ({ session: { id, is_archived: 1 } }), archive: async () => ({}) } } }
  const call = (k, i) => rpc.get(k)(i, run)
  try {
    const { id } = await call('doc.create', { title: '重开稿', preset: 'blank', start_mode: 'import', import_markdown: '一段。\n', import_name: 'a.md' })
    const a = await call('chat.prepare', { id, agent: 'hermes' })
    assert.equal((await call('chat.prepare', { id, agent: 'hermes' })).session_id, a.session_id, '不传照旧复用')
    const b = await call('chat.prepare', { id, agent: 'hermes', reset_session: true, no_tools: true })
    assert.notEqual(b.session_id, a.session_id)
    assert.deepEqual([b.created, b.replaced_session_id], [true, a.session_id])
    const meta = (await call('doc.get', { id })).meta
    assert.equal(meta.agent_sessions.hermes, b.session_id)
    const log = execFileSync('git', ['log', '--format=%s', '-3'], { cwd: root }).toString()
    assert.match(log, new RegExp(`模式切换重开会话：重开稿（${a.session_id}）`))
    const e1 = await call('chat.prepare', { id })
    assert.equal(e1.session_id, b.session_id, '#55 省略 agent 就是 Hermes 那条会话')
    const e2 = await call('chat.prepare', { id, reset_session: true })
    assert.deepEqual([e2.replaced_session_id, e2.created], [b.session_id, true], '#55 不再有忽略 reset_session 的执行者')
  } finally { await rm(root, { recursive: true, force: true }) }
})

// ---------- 用例 3 / 4：change.adopt ----------
const ITEM = { para: 1, quote: '第一段内容。', after: '第一段改后。', reason: '更规范' }
test('#45 用例3：change.adopt 正常路径 → 落成一轮 pending 修改（via=no_tools），发 changes.added，change.decide 可接受、正文改变', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s)
    const prep = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    const out = await s.call('change.adopt', { id, base_hash: prep.body_hash, items: [ITEM, { para: 2, quote: '第二段内容，第二段', after: '第二段改', reason: '去重' }] })
    assert.equal(out.ok, true)
    assert.deepEqual([out.round, out.count, out.blocked], [1, 2, []])
    assert.match(out.message, /^已按无工具模式落成第 1 轮修改，共 2 条/)
    assert.deepEqual(out.items.map(i => [i.id, i.status, i.via]), [['c1', 'pending', 'no_tools'], ['c2', 'pending', 'no_tools']])
    assert.deepEqual(s.emitted.filter(e => e.type === 'changes.added').map(e => e.data), [{ doc_id: id, round: 1, count: 2 }])
    const listed = await s.call('change.list', { id })
    assert.equal(listed.rounds[0].items[0].via, 'no_tools')
    assert.match(listed.rounds[0].by, /^assistant/)
    const dec = await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    assert.equal(dec.items[0].status, 'accepted')
    assert.match((await s.call('doc.get', { id })).body, /第一段改后。/)
  } finally { await s.done() }
})

test('#45 工具路径提的修改仍不带 via（propose_changes 语义不变）', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s)
    await s.call('chat.prepare', { id })
    const doc = await s.call('doc.get', { id })
    const r = await s.tool('propose_changes', { doc_id: id, base_hash: doc.body_hash, items: [ITEM] }, 'sess-1')
    assert.equal(r.ok, true)
    assert.equal('via' in (await s.call('change.list', { id })).rounds[0].items[0], false)
  } finally { await s.done() }
})

/** 被拒的每一条：ok=false、错误码、message 以 REFUSAL_MARK 开头，且什么都没写（轮次与提交都不变）。 */
async function refused(s, id, input, code, mark) {
  const before = [(await s.call('change.list', { id })).rounds.length, s.head()]
  const out = await s.call('change.adopt', { id, ...input })
  assert.equal(out.ok, false)
  assert.equal(out.error, code)
  if (mark) assert.ok(out.message.startsWith(mark), out.message)
  assert.deepEqual([(await s.call('change.list', { id })).rounds.length, s.head()], before, '没写任何东西')
  return out
}
test('#45 用例4a：base_hash 不符 → stale_base（带当前 body_hash）', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s)
    const prep = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    // 下发之后人在稿纸上改过正文
    assert.equal((await s.call('doc.save', { id, body: `${BODY}\n补一段。\n`, base_hash: prep.body_hash })).status, 'saved')
    const out = await refused(s, id, { base_hash: prep.body_hash, items: [ITEM] }, 'stale_base', '【正文已变化，修改未提交】')
    assert.equal(out.body_hash, (await s.call('doc.get', { id })).body_hash)
  } finally { await s.done() }
})
test('#45 用例4b：quote 在正文里不存在 → anchor_not_found（problems 逐条）', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s)
    const { body_hash } = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    const out = await refused(s, id, { base_hash: body_hash, items: [ITEM, { para: 1, quote: '正文里没有这句', after: 'x', reason: 'r' }] }, 'anchor_not_found', '【原文对不上，修改未提交】')
    assert.deepEqual(out.problems, [{ index: 2, error: 'anchor_not_found', quote: '正文里没有这句' }])
  } finally { await s.done() }
})
test('#45 用例4c：quote 在正文里出现两次（段号也认不出唯一的）→ anchor_ambiguous', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s)
    const { body_hash } = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    await refused(s, id, { base_hash: body_hash, items: [{ para: 0, quote: '内容', after: 'x', reason: 'r' }] }, 'anchor_ambiguous', '【原文对不上，修改未提交】')
  } finally { await s.done() }
})
test('#45 用例4d：冻结稿 → stage_forbidden（定稿口径，带阶段）', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s)
    const { body_hash } = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    await s.call('doc.set_stage', { id, to: 'polish' })
    await s.call('doc.freeze', { id })
    const out = await refused(s, id, { base_hash: body_hash, items: [ITEM] }, 'stage_forbidden', '【已定稿，修改未提交】')
    assert.equal(out.stage, 'frozen')
  } finally { await s.done() }
})
test('#45 用例4e：核实阶段 → stage_forbidden（核实口径）', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s)
    const { body_hash } = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    await s.call('doc.set_stage', { id, to: 'verify' })
    const out = await refused(s, id, { base_hash: body_hash, items: [ITEM] }, 'stage_forbidden', '【核实阶段，修改未提交】')
    assert.equal(out.stage, 'verify')
  } finally { await s.done() }
})
test('#45 用例4f：当前角色只读 → role_forbidden；空条目 → invalid_input（与 propose_changes 同口径，不开后门）', async () => {
  const s = await setup()
  try {
    const { roles } = await s.call('roles.get', null)
    await s.call('roles.save', { roles: roles.map(r => (r.id === 'draft' ? { ...r, permission: 'read' } : r)) })
    const id = await mkDoc(s)
    const { body_hash } = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    await refused(s, id, { base_hash: body_hash, items: [ITEM] }, 'role_forbidden', '【只读角色，修改未提交】')
    await refused(s, id, { base_hash: body_hash, items: [] }, 'invalid_input')
  } finally { await s.done() }
})
test('#45 润色阶段的自动校验照样拦：数字有变的条目记 blocked、不能接受', async () => {
  const s = await setup()
  try {
    const id = await mkDoc(s, '今年共有 30 家单位参展。\n')
    await s.call('doc.set_stage', { id, to: 'polish' })
    const { body_hash } = await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })
    const out = await s.call('change.adopt', { id, base_hash: body_hash, items: [{ para: 1, quote: '30 家', after: '50 家', reason: '改数' }] })
    assert.equal(out.ok, true)
    assert.equal(out.items[0].status, 'blocked')
    assert.equal(out.blocked.length, 1)
  } finally { await s.done() }
})

// ---------- 纯模块：解析与标记 ----------
const fence = body => `\`\`\`${CHANGES_FENCE}\n${body}\n\`\`\``
test('#45 parseChangesReply：容忍块外解释文字；多个块按序合并；只取已知字段', () => {
  const reply = `好的，我改了两处：\n\n${fence(JSON.stringify([{ ...ITEM, extra: 1 }]))}\n\n另外：\n${fence(JSON.stringify([{ para: 0, quote: '', after: '追加。', reason: '补', basis: '依据' }]))}\n以上。`
  const r = parseChangesReply(reply)
  assert.deepEqual(r, { found: true, items: [ITEM, { para: 0, quote: '', after: '追加。', reason: '补', basis: '依据' }] })
  assert.deepEqual(parseChangesReply('第 2 段写得不错，不需要改。'), { found: false, items: [] })
  assert.deepEqual(parseChangesReply(`\`\`\`${CHANGES_FENCE} \r\n[${JSON.stringify(ITEM)}]\r\n\`\`\``).items, [ITEM], '容忍 CRLF 与标签后空格')
})
test('#45 parseChangesReply：格式坏一律 error、一条都不交', () => {
  const bad = [
    [fence('[{"para": 1, "quote": "a", '), /不是合法的 JSON/],
    [fence('{"para": 1}'), /不是 JSON 数组/],
    [fence('[]'), /没有修改条目/],
    [fence(JSON.stringify([ITEM, { para: 1, quote: 'a', after: 'b' }])), /第 2 条缺少文字字段 reason/],
    [fence(JSON.stringify([{ ...ITEM, para: '1' }])), /para 不是不小于 0 的整数/],
    [fence(JSON.stringify([{ ...ITEM, para: -1 }])), /para 不是不小于 0 的整数/],
    [fence(JSON.stringify(['字符串'])), /不是 \{para, quote, after, reason\} 对象/],
    [fence(JSON.stringify([{ ...ITEM, reason: 'x'.repeat(2001) }])), /reason 超过 2000 字/],
    [fence(JSON.stringify([{ ...ITEM, basis: 3 }])), /basis 不是/],
    [fence(JSON.stringify(Array.from({ length: 51 }, () => ITEM))), /最多 50 条/],
    [`这是 ${CHANGES_FENCE}：[${JSON.stringify(ITEM)}]`, /没有成对的 ``` 围栏代码块/],
  ]
  for (const [reply, re] of bad) {
    const r = parseChangesReply(reply)
    assert.equal(r.found, true)
    assert.deepEqual(r.items, [])
    assert.match(r.error, re)
  }
})
const memStorage = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
test('#45 NoToolsMarks：按 (稿件, Agent) 记；#55 任何 Agent 都可标记（内置 Ekko 的豁免随它卸载）；30 分钟过期；清掉；坏存储当空', () => {
  let t = 1000
  let changed = 0
  const st = memStorage()
  const marks = new NoToolsMarks(st, { now: () => t, onChange: () => { changed++ } })
  assert.equal(marks.mark('doc-A', 'hermes'), true)
  assert.equal(changed, 1)
  assert.deepEqual([marks.active('doc-A', 'hermes'), marks.active('doc-B', 'hermes'), marks.active('doc-A', 'dsh'), marks.active('doc-A', 'ekko')], [true, false, false, false])
  assert.ok(st.getItem(NO_TOOLS_KEY).includes('doc-A'))
  t += NO_TOOLS_TTL_MS - 1
  assert.equal(marks.active('doc-A', 'hermes'), true)
  t += 1
  assert.equal(marks.active('doc-A', 'hermes'), false, '过期')
  marks.mark('doc-B', 'hermes')
  assert.equal(JSON.parse(st.getItem(NO_TOOLS_KEY))['hermes\u0001doc-A'], undefined, '写入时顺手清掉过期的')
  assert.equal(marks.clear('doc-B', 'hermes'), true)
  assert.equal(marks.active('doc-B', 'hermes'), false)
  assert.equal(marks.clear('doc-B', 'hermes'), false)
  assert.equal(new NoToolsMarks(memStorage({ [NO_TOOLS_KEY]: '{坏' })).active('doc-A', 'hermes'), false)
  for (const a of ['ekko', 'dsh']) { assert.equal(marks.mark('doc-C', a), true, a); assert.equal(marks.active('doc-C', a), true, a) }
  assert.equal(noToolsBanner('Hermes'), '本轮 Hermes 没有写作台工具，已改用无工具模式：正文随指令下发，修改按文本格式回传')
  assert.match(problemsText([{ index: 2, error: 'anchor_ambiguous', quote: '内容' }]), /第 2 条「内容」在正文里不止一处/)
})

// ---------- 页面接线（切真源码） ----------
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  return src.slice(s, e)
}
const composerBlock = slice('  function addAttachments(', '  function renderChips()')
const sendBlock = slice('  // target：发送发起时的稿件', '  // #15: each agent has its own model key (modelKey). #55')
const agentStateBlock = slice('  const readJson = ', '  const dshModelName = ')
const parkedBlock = slice('  function parkedEvent(p, event) {', '  function onEvent(event, docId) {')
const eventBlock = slice('  function onEvent(event, docId) {', '  async function refreshAfterRun() {')
const setAgentBlock = slice('  // ---------- execution agent (#15) ----------', '  let storedAgent = ')
const bannerBlock = slice('  function renderNoTools() {', '  async function renderPaper() {')
const verifyBlock = slice('  async function startVerify(', '  function onVerifyEvent(event, docId) {')
// 真的 openChat（切 Agent 的最后一步就是它，提示条在这里重画）；会话为空时走「没有会话」那条短路。
const openChatBlock = slice('  const agentSession = meta =>', '  async function closeLive() {')
const contextBlock = slice('  async function loadContext() {', '  /** 发送时：显示这一次实际带入的块')

/** 页面：发送 + 事件 + 停放事件 + 切 Agent + 提示条 + 开核实，全部是真源码切片；chatEl 记下画进对话里的节点与按钮。 */
function page({ agent = 'hermes', docId = 'doc-A', text = '把第一段改规范', adopt, marks = true, storage, now, noHash = false, modes } = {}) {
  const calls = { notify: [], run: [], rpc: [], msgs: [], refresh: 0, openChat: 0, verify: [] }
  const localStorage = storage || memStorage({ [AGENT_KEY]: agent })
  const state = { id: docId, running: false, dirty: false, doc: { meta: { id: docId, path: `/drafts/${docId}`, agent_sessions: {} } }, chatSeq: 0, chats: { take: () => ({ hit: null, dropped: [] }), find: id => calls.parked?.[id] }, ctxOff: new Set(), ctxToken: 0, effort: '', agentIds: ['hermes', 'dsh'], agentRemoved: [],
    attachments: new AttachmentList({ createObjectURL: () => 'blob:x', revokeObjectURL() {} }), frozenDropped: null, quotes: [], composers: new ComposerDrafts(() => new AttachmentList(), memStorage()) }
  const banner = { style: { display: 'none' }, kids: [], replaceChildren(...k) { this.kids = k } }
  if (marks) state.noTools = new NoToolsMarks(memStorage(), { now: now || (() => 5000), onChange: () => fns.renderNoTools() })
  // #45 会话出生模式：与页面同一个类（真实现）；marks=false 时一起缺省（模拟 #45 之前的页面状态）。
  if (marks) state.sessionModes = modes || new SessionModes(memStorage())
  // 宿主会话：按 Agent 记当前会话；reset_session 时换一条新的并回 replaced_session_id（与服务端 chat.prepare 同口径）。
  const sess = {}; let seq = 0
  const input = { value: text, focus() {}, setSelectionRange() {} }
  const box = () => ({ style: { display: 'none' }, kids: [], replaceChildren(...k) { this.kids = k } })
  const agentSel = { value: '', dataset: {}, title: '', style: {}, options: [], replaceChildren(...k) { this.options = k } }
  const hh = (tag, props, ...kids) => ({ tag, ...props, kids })
  const mk = (role, t, extra = '') => ({ role, text: t, extra, kids: [], dataset: { raw: t }, innerHTML: '', remove() {}, append(...k) { this.kids.push(...k) } })
  const addMsg = (role, t, extra = '') => { const el = mk(role, t, extra); calls.msgs.push(el); return el }
  const live = { run: async (inp, opts) => { calls.run.push([inp, opts]) }, close() {} }
  const ctx = {
    identity: { profile: 'default' },
    ui: { notify: (m, level) => calls.notify.push([m, level]) },
    rpc: { call: async (name, inp) => {
      calls.rpc.push([name, inp])
      if (name === 'chat.prepare') {
        const ag = inp.agent || 'hermes'
        const old = sess[ag]
        const replaced = old && inp.reset_session ? old : ''
        if (!old || replaced) sess[ag] = `s-${ag}${seq++ ? `-${seq - 1}` : ''}`
        calls.sessions = { ...sess }
        return { session_id: sess[ag], created: sess[ag] !== old, ...(replaced ? { replaced_session_id: replaced } : {}), instructions: inp.no_tools ? 'INS-NOTOOLS' : 'INS', ...(inp.no_tools && !noHash ? { body_hash: 'H1', no_tools_turn: 'TURN-RULES\n\n[1] 正文' } : {}) }
      }
      if (name === 'change.adopt') { if (typeof adopt === 'function') return adopt(inp); return { ok: true, round: 3, count: inp.items.length, commit: 'c', blocked: [], items: [], message: `已按无工具模式落成第 3 轮修改，共 ${inp.items.length} 条，在修改条上逐条接受或拒绝。正文尚未改变。` } }
      if (name === 'role.resolve') return { model: { provider: '', model: '' } }
      if (name === 'verify.start') { calls.verify.push(inp); return { session_id: 'v', instructions: 'V', body_hash: 'HV' } }
      if (name === 'context.preview') return { items: [], chars: 0, preset: {} }
      throw new Error(`unexpected ${name}`)
    } },
    host: { sessions: { get: async id => ({ session: { id } }), setModel: async () => ({ ok: true }), connect: async () => live, messages: async () => ({ messages: calls.history || [] }) } },
  }
  const names = {
    state, input, ctx, h: hh, lostEl: box(), quoteEl: box(), agentSel, localStorage, noToolsEl: banner, renderChips() {}, rejectReason: () => '', quoteChipText, sameQuote, composeQuoted,
    addQuote: () => ({}), paraOfBlock: () => -1, msgEl: mk,
    connect: async () => live, addMsg, setRunning: on => { state.running = on }, save: async () => {}, pickModel: async () => null,
    errText: e => String(e?.message || e), runOptions, isEffortRejection, effortLabel, savedEffort, attachRefusal, agentRunOptions, prepareRunInput,
    uploadToHost: async list => list.map(f => ({ name: f.name, path: `/up/${f.name}` })), toBase64: () => 'AQID', hermesSetModelInput: m => m,
    contextUsed: () => {}, refreshRole: async () => {}, runBy: () => null, afterRun: () => {}, tryFallback: async () => '',
    AGENTS, AGENT_KEY, agentCaps, agentLabel, modelKey, savedAgentModel,
    renderInline: t => t, toolLabel: n => n, textOf: c => (typeof c === 'string' ? c : ''), isEmptyReply: () => false, fallbackFor: () => null,
    refreshAfterRun: () => { calls.refresh++ }, isDeskTool, toolMissingRound, runtimeNote, openRuntime: () => { calls.runtimeOpened = (calls.runtimeOpened || 0) + 1 }, roleModelFor: () => null, openSettings: async () => { calls.runtimeOpened = (calls.runtimeOpened || 0) + 1 }, settingsBody: { querySelector: () => null },
    parseChangesReply, adoptedNote, problemsText, noToolsBanner, wrapNoToolsTurn, NO_TOOLS_RESEND_LABEL, sessionFlip, sessionResetText, UNADOPTED_TEXT, UNADOPTED_RESET_LABEL,
    showModel: () => {}, chatEl: { scrollTop: 0, scrollHeight: 0, replaceChildren() {}, append() {} }, greet: t => ({ text: t }), closeLive: async () => { calls.openChat++ }, isSessionGone: () => false, closeParked() {},
    contextSide: { replaceChildren() {} }, renderContext: (items, o) => { calls.context = [items, o] },
    resolveApiMode: async m => m, openDoc: async () => {}, setTab() {}, renderVerify() {}, onVerifyEvent() {}, finishVerify() {}, saveError: e => String(e?.message || e), VERIFY_PROMPT: 'V', VERIFY_PROMPT_NO_TOOLS: 'VN', VERIFY_WAIT_MS: 1,
  }
  const keys = Object.keys(names)
  const body = `${composerBlock}\n${sendBlock}\n${parkedBlock}\n${eventBlock}\n${agentStateBlock}\n${setAgentBlock}\n${bannerBlock}\n${verifyBlock}\n${openChatBlock}\n${contextBlock}\nloadAgentState(${JSON.stringify(agent)})\nreturn { send, setAgent, onEvent, parkedEvent, renderNoTools, startVerify, openChat, loadContext }`
  const fns = new Function(...keys, body)(...keys.map(k => names[k]))
  const buttons = () => calls.msgs.flatMap(m => m.kids).filter(k => k.tag === 'button')
  const prepares = () => calls.rpc.filter(c => c[0] === 'chat.prepare').map(c => c[1])
  const adopts = () => calls.rpc.filter(c => c[0] === 'change.adopt').map(c => c[1])
  return { ...fns, state, input, calls, buttons, prepares, adopts, banner, localStorage }
}
const DESK = 'mcp__gongwen_desk__gongwen_desk__get_udocument'
const flush = () => new Promise(r => setTimeout(r, 0))
/** 发一轮并按 events 回事件。 */
async function round(m, events, docId = 'doc-A') {
  m.state.running = false
  m.input.value = '把第一段改规范' // 上一轮发出后输入框已清空
  await m.send()
  for (const e of events) m.onEvent(e, docId)
  await flush(); await flush()
}
const MISSING = [{ event: 'run.started' }, { event: 'tool.started', name: 'read_file' }, { event: 'message.delta', delta: TOOL_MISSING_REPLY }, { event: 'run.completed', output: TOOL_MISSING_REPLY }]
const okReply = `改了第 1 段：\n${fence(JSON.stringify([ITEM]))}\n请逐条确认。`

// ---------- 用例 6：检测 ----------
test('#45 用例6：Hermes 一轮没调写作台工具且回复是兜底话术 → 本稿标记无工具；提示条出现；多一个「用无工具模式重发本轮」', async () => {
  const m = page()
  await round(m, MISSING)
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), true)
  assert.equal(m.banner.style.display, '')
  assert.equal(m.banner.kids[0].text, `本轮 Hermes 没有写作台工具，已改用无工具模式：正文随指令下发，修改按文本格式回传。${runtimeNote(null)}`)
  assert.deepEqual(m.banner.kids[1]['data-act'], 'notools-runtime', '#55 提示条的出口是「查看 Hermes 运行时」')
  assert.deepEqual(m.buttons().map(b => b['data-act']), ['missing-notools-resend', 'open-runtime'])
  assert.match(m.calls.msgs.find(x => x.role === 'error').text, /本稿已改用无工具模式/)
})
test('#45 用例6′：这一轮调过写作台工具（编码名）→ 不标记；#55 dsh 回了那句同样标记（没有豁免）', async () => {
  const m = page()
  await round(m, [{ event: 'tool.started', name: DESK }, { event: 'run.completed', output: TOOL_MISSING_REPLY }])
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), false)
  assert.equal(m.banner.style.display, 'none')
  const d = page({ agent: 'dsh' })
  await round(d, MISSING)
  assert.equal(d.state.noTools.active('doc-A', 'dsh'), true)
  const plain = page()
  await round(plain, [{ event: 'run.completed', output: '第 1 段已改好。' }])
  assert.equal(plain.state.noTools.active('doc-A', 'hermes'), false, '正常回复不标记')
})

// ---------- 用例 7（#55 改写）：提示条只给「查看 Hermes 运行时」，不再有切走的出口；标记按 Agent 记 ----------
test('#45/#55 用例7：标记后下一轮带 no_tools；提示条的按钮打开运行时状态；切到 dsh 不带 no_tools、提示条消失；切回 Hermes 仍是无工具', async () => {
  const m = page()
  await round(m, MISSING)
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.deepEqual(m.prepares().map(p => [p.agent, p.no_tools]), [['hermes', undefined], ['hermes', true]])
  assert.equal(m.banner.kids.length, 2)
  await m.banner.kids[1].onclick()
  assert.equal(m.calls.runtimeOpened, 1, '打开设置（滚到「Hermes 运行时」一栏）')
  assert.equal(m.state.agent, 'hermes', '点提示条不换执行者')
  await m.setAgent('dsh')
  assert.equal(m.banner.style.display, 'none')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.deepEqual([m.prepares().at(-1).agent, m.prepares().at(-1).no_tools], ['dsh', undefined])
  await m.setAgent('hermes')
  assert.equal(m.banner.style.display, '')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.equal(m.prepares().at(-1).no_tools, true)
})
test('#45 没有标记（state.noTools 缺省、或未标记）时 chat.prepare 入参与 #45 之前完全相同', async () => {
  for (const marks of [true, false]) {
    const m = page({ marks })
    await round(m, [{ event: 'run.completed', output: '好的。' }])
    assert.deepEqual(m.prepares(), [{ id: 'doc-A', agent: 'hermes', query: '把第一段改规范' }])
    assert.deepEqual(m.adopts(), [])
  }
})
test('#45 「用无工具模式重发本轮」→ 同一 Agent 重发这一轮原样、带 no_tools；换了稿 / 换了 Agent 不动', async () => {
  const m = page()
  await round(m, MISSING)
  m.input.value = '输入框里的新字'
  const btn = m.buttons().find(b => b['data-act'] === 'missing-notools-resend')
  m.state.id = 'doc-B'
  await btn.onclick()
  assert.equal(m.calls.run.length, 1, '换了稿不发')
  m.state.id = 'doc-A'; m.state.agent = 'dsh'
  await btn.onclick()
  assert.equal(m.calls.run.length, 1, '换了 Agent 不发')
  m.state.agent = 'hermes'
  await btn.onclick()
  assert.equal(m.calls.run.length, 2)
  // 工具模式出生的会话 → 这一轮无工具：翻转，重开会话（#45 追加）
  assert.deepEqual(m.prepares().at(-1), { id: 'doc-A', agent: 'hermes', query: '把第一段改规范', no_tools: true, reset_session: true })
  assert.equal(m.calls.run[1][0], wrapNoToolsTurn('TURN-RULES\n\n[1] 正文', '把第一段改规范'), '重发的是这一轮原样（无工具说明在前）')
  assert.equal(m.input.value, '输入框里的新字')
  assert.equal(btn.disabled, true)
})

// ---------- 用例 5：解析与落库 ----------
test('#45 用例5：无工具那一轮回复带合法 gongwen-changes → 调 change.adopt（base_hash=随指令下发的 body_hash），成功说明 + 重读稿件画修改卡', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'message.delta', delta: okReply }, { event: 'run.completed', output: okReply }])
  assert.deepEqual(m.adopts(), [{ id: 'doc-A', base_hash: 'H1', items: [ITEM] }], '流式文字与 output 同一块只交一次')
  const ok = m.calls.msgs.find(x => x.extra === 'notools-adopted')
  assert.match(ok.text, /^已按无工具模式落成第 3 轮修改，共 1 条/)
  assert.ok(m.calls.refresh >= 2, 'run.completed 与落库后各重读一次稿件（修改卡由 renderChanges 按同一套画）')
  assert.equal(m.calls.msgs.filter(x => x.role === 'error').length, 0)
  assert.equal(m.calls.msgs.find(x => x.role === 'assistant').dataset.raw, okReply, '助手原文照常显示')
})
test('#45 用例5′：只有 run.completed.output 带代码块（没有流式文字）也照样落库；回复里没有代码块＝普通回答，不调也不报错', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'run.completed', output: okReply }])
  assert.equal(m.adopts().length, 1)
  const n = page()
  n.state.noTools.mark('doc-A', 'hermes')
  await round(n, [{ event: 'run.completed', output: '第 2 段写得不错，不需要改。' }])
  assert.deepEqual(n.adopts(), [])
  assert.equal(n.calls.msgs.filter(x => x.role === 'error').length, 0)
})
test('#45/#55 用例5″：JSON 坏 → 不调 change.adopt；对话里写明原因、保留原文可复制、可「用无工具模式重发本轮」', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  const bad = `改好了：\n${fence('[{"para": 1, "quote": "第一段')}\n`
  await round(m, [{ event: 'message.delta', delta: bad }, { event: 'run.completed', output: bad }])
  assert.deepEqual(m.adopts(), [])
  const err = m.calls.msgs.find(x => x.role === 'error')
  assert.match(err.text, /^没能从助手回复里读出修改：代码块不是合法的 JSON/)
  assert.match(err.text, /一条都没有写入/)
  assert.match(err.text, /助手的原文保留在上面的回复里/)
  assert.deepEqual(err.kids.map(b => b['data-act']), ['copy-reply', 'adopt-resend'])
  assert.match(err.text, /也可点「用无工具模式重发本轮」/)
  assert.doesNotMatch(err.text, /Ekko/)
  assert.equal(m.calls.msgs.find(x => x.role === 'assistant').dataset.raw, bad, '原文还在对话里')
  assert.ok(m.calls.notify.some(([t, l]) => l === 'error' && /没能从助手回复里读出修改/.test(t)))
  // 「用无工具模式重发本轮」：同一个 Agent、仍是无工具模式，重发这一轮原样
  m.state.running = false
  await err.kids[1].onclick()
  assert.equal(m.state.agent, 'hermes')
  assert.equal(m.prepares().at(-1).no_tools, true)
  assert.equal(m.calls.run.at(-1)[0], wrapNoToolsTurn('TURN-RULES\n\n[1] 正文', '把第一段改规范'))
})
test('#45 change.adopt 被拒（原文对不上 / 正文已变）→ 对话里给服务端原文 + 逐条问题，不静默', async () => {
  const m = page({ adopt: () => ({ ok: false, error: 'anchor_not_found', message: '【原文对不上，修改未提交】有 1 处原文在正文里找不到或不唯一，整轮修改没有写入。', problems: [{ index: 1, error: 'anchor_not_found', quote: '第一段内容。' }] }) })
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'run.completed', output: okReply }])
  const err = m.calls.msgs.find(x => x.role === 'error')
  assert.match(err.text, /^修改没有写入：【原文对不上，修改未提交】.*（第 1 条「第一段内容。」在正文里找不到）/)
  assert.deepEqual(err.kids.map(b => b['data-act']), ['copy-reply', 'adopt-resend'])
  const t = page({ adopt: () => { throw new Error('API Error 500') } })
  t.state.noTools.mark('doc-A', 'hermes')
  await round(t, [{ event: 'run.completed', output: okReply }])
  assert.match(t.calls.msgs.find(x => x.role === 'error').text, /^修改没有写入：API Error 500/)
})
test('#45 无工具那一轮真调到了写作台工具（工具回来了）→ 清标记，下一轮回工具模式', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'tool.started', name: DESK }, { event: 'run.completed', output: '改好了。' }])
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), false)
  assert.equal(m.banner.style.display, 'none')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.equal(m.prepares().at(-1).no_tools, undefined)
})
// #61 新装用户第一轮真机：空白稿在无工具模式下交来第一版初稿，随后被直接写进稿纸——对话里那一行不能再说「正文尚未改变、逐条接受」。
test('#61 无工具落成修改：当前稿是空白稿（第一版会直接写进稿纸）时说明如实改写；有正文 / 已自动写过 / 已定稿时照服务端原话', async () => {
  const FIRST = /^已按无工具模式落成第 3 轮修改，共 1 条；这是空白稿的第一版初稿，直接写进稿纸、不用逐条接受（写不进时照常留在修改条上），之后的修改照常逐条处理。$/
  const ORIG = /^已按无工具模式落成第 3 轮修改，共 1 条，在修改条上逐条接受或拒绝。正文尚未改变。$/
  for (const [label, doc, drafted, want] of [
    ['空白稿', { body: '', stage: 'draft' }, false, FIRST],
    ['新建未动的空白稿', { body: '  \n', stage: 'new' }, false, FIRST],
    ['已有正文', { body: '# 标题\n\n第一段内容。', stage: 'draft' }, false, ORIG],
    ['这篇已自动写过一次', { body: '', stage: 'draft' }, true, ORIG],
    ['已定稿', { body: '', stage: 'frozen' }, false, ORIG],
  ]) {
    const m = page()
    m.state.noTools.mark('doc-A', 'hermes')
    m.state.doc = { meta: { id: 'doc-A', path: '/drafts/doc-A', agent_sessions: {}, stage: doc.stage }, body: doc.body }
    m.state.firstDrafted = new Set(drafted ? ['doc-A'] : [])
    await round(m, [{ event: 'message.delta', delta: okReply }, { event: 'run.completed', output: okReply }])
    const msg = m.calls.msgs.find(x => x.extra === 'notools-adopted')
    assert.match(msg.text, want, label)
  }
  assert.equal(adoptedNote('别的说法', { meta: { id: 'x', stage: 'draft' }, body: '' }, new Set()), '别的说法', '服务端换了说法时原样返回，不硬拼')
  // 停放稿：A 在后台落成修改时当前打开的是空白稿 B——判据只认 A 自己，不拿 B 的空正文去改写 A 的说明
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await m.send()
  const parked = { docId: 'doc-A', nodes: [], running: true, bubble: null, pending: m.state.pending, live: {} }
  m.state.id = 'doc-B'
  m.state.doc = { meta: { id: 'doc-B', path: '/drafts/doc-B', agent_sessions: {}, stage: 'draft' }, body: '' }
  m.state.firstDrafted = new Set()
  m.parkedEvent(parked, { event: 'message.delta', delta: okReply })
  m.parkedEvent(parked, { event: 'run.completed', output: okReply })
  await flush(); await flush()
  assert.match(parked.nodes.at(-1).text, ORIG, '停放稿照服务端原话')
})

test('#45 无工具那一轮在后台（停放）跑完 → 照样按发起那篇落库，说明画进停放的节点', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await m.send()
  const parked = { docId: 'doc-A', nodes: [], running: true, bubble: null, pending: m.state.pending, live: {} }
  m.state.id = 'doc-B'
  m.parkedEvent(parked, { event: 'message.delta', delta: okReply })
  m.parkedEvent(parked, { event: 'run.completed', output: okReply })
  await flush(); await flush()
  assert.deepEqual(m.adopts(), [{ id: 'doc-A', base_hash: 'H1', items: [ITEM] }])
  assert.equal(parked.nodes.at(-1).extra, 'notools-adopted')
  assert.equal(parked.running, false)
})
test('#55 核实也走无工具模式（取代 #45「不开核实」）：该 Agent 在本稿被标记无工具时 verify.start 带 no_tools、提示一句；没标记照常工具核实', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await m.startVerify()
  assert.deepEqual(m.calls.verify.map(v => [v.agent, v.no_tools]), [['hermes', true]])
  assert.ok(m.calls.notify.some(([t]) => /执行 Agent「Hermes」在本稿拿不到写作台工具，这次用无工具模式核实/.test(t)))
  assert.equal(m.calls.run.at(-1)[0], 'VN', '用无工具核实那一句')
  assert.deepEqual([m.state.verifyRun.noTools, m.state.verifyRun.bodyHash], [true, 'HV'])
  const n = page()
  await n.startVerify()
  assert.deepEqual(n.calls.verify.map(v => [v.agent, v.no_tools]), [['hermes', undefined]], '没标记照常开核实')
  assert.equal(n.calls.run.at(-1)[0], 'V')
})
test('#45 修改卡：via=no_tools 的条目标「无工具模式」（与换模型重写同一处）', () => {
  assert.match(src, /i\.via === 'no_tools' \? h\('span', \{ class: 'gd-via', 'data-role': 'change-via'[^}]*text: ' · 无工具模式' \}\)/)
})

test('#45 回复只在流式文字里（run.completed.output 为空）→ 照样落库', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'message.delta', delta: okReply }, { event: 'run.completed', output: '' }])
  assert.deepEqual(m.adopts(), [{ id: 'doc-A', base_hash: 'H1', items: [ITEM] }])
})
test('#55 存储里残留的内置 Ekko 标记照常按键读（不再有豁免），不影响 Hermes 的标记', () => {
  const marks = new NoToolsMarks(memStorage({ [NO_TOOLS_KEY]: JSON.stringify({ 'ekko\u0001doc-A': 5000 }) }), { now: () => 5001 })
  assert.equal(marks.active('doc-A', 'ekko'), true)
  assert.equal(marks.active('doc-A', 'hermes'), false)
  assert.equal(new NoToolsMarks(memStorage({ [NO_TOOLS_KEY]: JSON.stringify({ 'hermes\u0001doc-A': 5000 }) }), { now: () => 5001 }).active('doc-A', 'hermes'), true)
})
test('#45 「引用内容」预览：无工具模式时带 no_tools（面板与这一轮运行指令同一份）；没标记不带', async () => {
  const m = page()
  await m.loadContext()
  assert.deepEqual(m.calls.rpc.filter(c => c[0] === 'context.preview').map(c => c[1]), [{ id: 'doc-A', query: '把第一段改规范' }])
  m.state.noTools.mark('doc-A', 'hermes')
  await m.loadContext()
  assert.equal(m.calls.rpc.filter(c => c[0] === 'context.preview').at(-1)[1].no_tools, true)
})
test('#45 页面接线：标记变化重画提示条（NoToolsMarks onChange）；打开稿件时（renderHeader）也重画', () => {
  assert.ok(src.includes("state.noTools = new NoToolsMarks(localStorage, { onChange: () => renderNoTools() })"))
  // #51 state.noTools 在页面初始化时无条件赋值（恒为真），两处调用不再包 `if (state.noTools)`：直接调 renderNoTools()（它内部用 ?. 读标记）。
  assert.ok(slice('  function renderHeader() {', '  function renderNoTools() {').includes('    composerHint.textContent = composerHintText(frozen)\n    renderNoTools()\n  }\n'))
  assert.ok(slice('  async function openChat() {', '    const meta = state.doc.meta\n').includes('    renderNoTools()\n'), 'openChat 开头也重画提示条')
  assert.equal(src.split('if (state.noTools)').length - 1, 0, '恒真包裹已去掉')
  assert.ok(src.includes("historyEl, noToolsEl, changesEl, paperHost)"), '提示条在稿纸列、修改汇总之前')
})

test('#45 这一轮没拿到随指令下发的正文哈希（服务端没回 body_hash）→ 不调 change.adopt，写明原因', async () => {
  const m = page({ noHash: true })
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'run.completed', output: okReply }])
  assert.deepEqual(m.adopts(), [])
  const err = m.calls.msgs.find(x => x.role === 'error')
  assert.match(err.text, /^这一轮没有拿到随指令下发的正文哈希，修改没有写入。/)
  assert.deepEqual(err.kids.map(b => b['data-act']), ['copy-reply', 'adopt-resend'])
})

test('#45 无工具这一轮：说明与正文包在标记里放进用户消息开头（Hermes 续接会话不认之后各轮的 instructions）；对话里只显示用户的话；工具模式不包', async () => {
  const m = page()
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.equal(m.calls.run[0][0], '把第一段改规范', '工具模式：输入与 #45 之前相同')
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  const inp = m.calls.run[1][0]
  assert.equal(inp, `【写作台无工具说明】\n${NO_TOOLS_TURN_NOTE}\nTURN-RULES\n\n[1] 正文\n【/写作台无工具说明】\n\n把第一段改规范`)
  assert.match(NO_TOOLS_TURN_NOTE, /以本条消息里的【正文】为准；此前消息或系统提示里出现过的正文副本已过期/)
  assert.equal(inp, wrapNoToolsTurn('TURN-RULES\n\n[1] 正文', '把第一段改规范'))
  assert.equal(m.calls.run[1][1].instructions, 'INS-NOTOOLS', 'instructions 照样带（首轮 / 认 instructions 的 Agent 用）')
  assert.equal(m.calls.msgs.filter(x => x.role === 'user').at(-1).text, '把第一段改规范', '对话里只显示用户的话')
  assert.equal(m.state.pending, null)
})
test('#45 重画对话历史：去掉用户消息开头的无工具说明（页面里的正则与 notools.mjs 的 NO_TOOLS_TURN_RE 同一个）', async () => {
  assert.ok(src.includes(`.replace(${NO_TOOLS_TURN_RE.toString()}, '')`), '页面内联的正则与模块常量逐字相同')
  const m = page()
  m.state.doc.meta.agent_sessions = { hermes: 's-h' }
  m.calls.history = [{ role: 'user', content: wrapNoToolsTurn('规则\n\n[1] 第一段', '把第一段改了') }, { role: 'assistant', content: '改好了。' }, { role: 'user', content: '普通的一句' }]
  await m.openChat()
  assert.deepEqual(m.calls.msgs.filter(x => x.role === 'user').map(x => x.text), ['把第一段改了', '普通的一句'])
})

// ---------- #45 追加：模式翻转重开会话（Hermes 续接会话只认第一轮的运行指令）+ 工具模式下未采用的修改块 ----------
const resets = m => m.calls.msgs.filter(x => x.extra === 'session-reset')
test('#45 翻转1：首轮就是无工具（会话按无工具出生）→ 标记过期后回工具模式 → 重开会话（不会「页面工具模式、模型手里是无工具系统提示」），对话里明说', async () => {
  let t = 5000
  const m = page({ now: () => t })
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.deepEqual(m.prepares().map(p => [p.no_tools, p.reset_session]), [[true, undefined]], '首轮没有旧会话：不重开，新会话按无工具出生')
  assert.equal(m.state.sessionModes.get('s-hermes'), 'notools')
  t += NO_TOOLS_TTL_MS
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), false, '标记过期')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  const last = m.prepares().at(-1)
  assert.equal(last.no_tools, undefined)
  assert.equal(last.reset_session, true, '翻转 → 要求重开')
  assert.equal(m.state.doc.meta.agent_sessions.hermes, 's-hermes-1', '这一轮用的是新会话')
  assert.equal(m.state.sessionModes.get('s-hermes-1'), 'tools', '新会话按工具模式出生')
  assert.equal(m.state.pending, null)
  assert.equal(m.calls.run.at(-1)[0], '把第一段改规范', '工具模式不包说明')
  assert.deepEqual(resets(m).map(x => x.text), [sessionResetText('Hermes', { from: 'notools', to: 'tools' })])
  assert.match(resets(m)[0].text, /^本篇在「Hermes」下的会话已重开（无工具模式 → 工具模式）/)
  // 每一轮：页面模式与这条会话的出生模式一致
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.equal(m.prepares().at(-1).reset_session, undefined, '同模式的下一轮不再重开')
  assert.equal(resets(m).length, 1)
})
test('#45 翻转2：工具模式出生的会话 → 认出没工具 → 用无工具模式重发：重开会话，新会话按无工具出生；对话里明说', async () => {
  const m = page()
  await round(m, MISSING)
  assert.equal(m.state.sessionModes.get('s-hermes'), 'tools')
  await m.buttons().find(b => b['data-act'] === 'missing-notools-resend').onclick()
  await flush()
  const last = m.prepares().at(-1)
  assert.deepEqual([last.no_tools, last.reset_session], [true, true])
  assert.equal(m.state.sessionModes.get('s-hermes-1'), 'notools')
  assert.match(resets(m)[0].text, /^本篇在「Hermes」下的会话已重开（工具模式 → 无工具模式）/)
  assert.ok(m.calls.run.at(-1)[0].startsWith('【写作台无工具说明】'))
})
test('#45 翻转3：无工具那一轮调到了写作台工具（标记被清）→ 下一轮工具模式重开会话', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'tool.started', name: DESK }, { event: 'run.completed', output: '改好了。' }])
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.deepEqual(m.prepares().map(p => [p.no_tools, p.reset_session]), [[true, undefined], [undefined, true]])
  assert.equal(resets(m).length, 1)
})
test('#45 切 Agent 不算翻转：Hermes 无工具 → 切 dsh 发一轮 → 切回 Hermes，标记仍在、不重开', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  await m.setAgent('dsh')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  await m.setAgent('hermes')
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), true, '标记不被切 Agent 误清')
  await round(m, [{ event: 'run.completed', output: '好的。' }])
  assert.deepEqual(m.prepares().map(p => [p.agent, p.no_tools, p.reset_session]), [['hermes', true, undefined], ['dsh', undefined, undefined], ['hermes', true, undefined]])
  assert.equal(resets(m).length, 0)
})
test('#45 没有出生记录的旧会话按工具模式算；#55 任何 Agent 的会话出生模式对不上都重开（不再有豁免）', () => {
  const modes = new SessionModes(memStorage({ [SESSION_MODE_KEY]: JSON.stringify({ 's-e': 'notools' }) }))
  assert.equal(modes.get('legacy'), 'tools')
  assert.deepEqual(sessionFlip({ agent: 'hermes', sid: 'legacy', noTools: false, modes }), { reset: false, from: 'tools', to: 'tools' })
  assert.deepEqual(sessionFlip({ agent: 'ekko', sid: 's-e', noTools: false, modes }), { reset: true, from: 'notools', to: 'tools' })
  assert.deepEqual(sessionFlip({ agent: 'hermes', sid: '', noTools: true, modes }), { reset: false, to: 'notools' })
  assert.deepEqual(sessionFlip({ agent: 'hermes', sid: 'legacy', noTools: false, modes, force: true }), { reset: true, from: 'tools', to: 'tools' })
  const st = memStorage()
  const cap = new SessionModes(st)
  for (let i = 0; i < SESSION_MODE_MAX + 5; i++) cap.set(`s${i}`, 'notools')
  const kept = Object.keys(JSON.parse(st.getItem(SESSION_MODE_KEY)))
  assert.equal(kept.length, SESSION_MODE_MAX)
  assert.equal(kept[0], 's5', '超出上限丢最早的')
  cap.set('s5', 'tools')
  assert.equal(Object.keys(JSON.parse(st.getItem(SESSION_MODE_KEY))).at(-1), 's5', '重设移到最新')
})
test('#45 兜底信号：工具模式一轮回复里出现 gongwen-changes 修改块 → 不采用但明说；Hermes 下给「重开会话并重发本轮」（强制重开、重发这一轮原样）', async () => {
  const m = page()
  await round(m, [{ event: 'message.delta', delta: okReply }, { event: 'run.completed', output: okReply }])
  assert.deepEqual(m.adopts(), [], '工具模式不采用')
  const err = m.calls.msgs.find(x => x.role === 'error')
  assert.equal(err.text, UNADOPTED_TEXT)
  assert.match(err.text, /^本轮是工具模式，回复里的修改块（gongwen-changes）没有被采用/)
  const btn = err.kids.find(b => b['data-act'] === 'unadopted-reset')
  assert.equal(btn.kids[0], UNADOPTED_RESET_LABEL)
  m.state.id = 'doc-B'; await btn.onclick(); assert.equal(m.calls.run.length, 1, '换了稿不动')
  m.state.id = 'doc-A'; m.state.agent = 'dsh'; await btn.onclick(); assert.equal(m.calls.run.length, 1, '换了 Agent 不动')
  m.state.agent = 'hermes'
  m.input.value = '输入框里的新字'
  await btn.onclick(); await flush()
  assert.equal(m.calls.run.length, 2)
  assert.deepEqual(m.prepares().at(-1), { id: 'doc-A', agent: 'hermes', query: '把第一段改规范', reset_session: true })
  assert.equal(m.calls.run.at(-1)[0], '把第一段改规范')
  assert.equal(m.input.value, '输入框里的新字')
  assert.equal(btn.disabled, true)
  assert.match(resets(m)[0].text, /已重开（工具模式 → 工具模式）/)
})
test('#45/#55 兜底信号：任何 Agent 下都明说并给重开按钮；普通回复不提示；无工具那一轮不提示（走落库）', async () => {
  const e = page({ agent: 'dsh' })
  await round(e, [{ event: 'run.completed', output: okReply }])
  const err = e.calls.msgs.find(x => x.role === 'error')
  assert.equal(err.text, UNADOPTED_TEXT)
  assert.deepEqual(err.kids.map(b => b['data-act']), ['unadopted-reset'])
  const n = page()
  await round(n, [{ event: 'run.completed', output: '第 1 段已改好。' }])
  assert.equal(n.calls.msgs.filter(x => x.role === 'error').length, 0)
  const t = page()
  t.state.noTools.mark('doc-A', 'hermes')
  await round(t, [{ event: 'run.completed', output: okReply }])
  assert.equal(t.calls.msgs.filter(x => x.text === UNADOPTED_TEXT).length, 0)
  assert.equal(t.adopts().length, 1)
})
test('#45 兜底信号：后台（停放）那一轮是工具模式、回复里有修改块 → 停放的节点里也明说', async () => {
  const m = page()
  await m.send()
  const parked = { docId: 'doc-A', nodes: [], running: true, bubble: null, pending: m.state.pending, live: {} }
  m.state.id = 'doc-B'
  m.parkedEvent(parked, { event: 'run.completed', output: okReply })
  await flush()
  assert.equal(parked.nodes.at(-1).text, UNADOPTED_TEXT)
  assert.deepEqual(m.adopts(), [])
})

// ---------- #45 审查退回：落修改期间切稿（同 #34 一类）+ 无工具轮反复兜底话术不自激 ----------
/** change.adopt 挂住，由测试放行。 */
function gate() { let open; const p = new Promise(r => { open = r }); return { p, open } }
const ADOPT_OK = items => ({ ok: true, round: 3, count: items.length, commit: 'c', blocked: [], items: [], message: '已按无工具模式落成第 3 轮修改，共 1 条，在修改条上逐条接受或拒绝。正文尚未改变。' })
test('#45 落修改期间切稿：成功说明不画进新稿的对话栏，改画进原稿停放的节点；对照：没切稿照常画在当前对话栏', async () => {
  for (const sw of [false, true]) {
    const g = gate()
    const m = page({ adopt: async inp => { await g.p; return ADOPT_OK(inp.items) } })
    m.state.noTools.mark('doc-A', 'hermes')
    const parked = { docId: 'doc-A', nodes: [] }
    m.calls.parked = { 'doc-A': parked }
    await round(m, [{ event: 'run.completed', output: okReply }])
    assert.equal(m.adopts().length, 1)
    if (sw) { m.state.id = 'doc-B'; m.state.chatDoc = 'doc-B' }
    g.open(); await flush(); await flush()
    const inChat = m.calls.msgs.filter(x => x.extra === 'notools-adopted')
    if (sw) {
      assert.equal(inChat.length, 0, '新稿对话栏没有多出这条说明')
      assert.equal(parked.nodes.at(-1).extra, 'notools-adopted', '画进原稿停放的节点')
      assert.equal(m.calls.refresh, 1, '只有 run.completed 那次重读，不按原稿重读当前稿')
    } else {
      assert.equal(inChat.length, 1)
      assert.equal(parked.nodes.length, 0)
    }
  }
})
test('#45 落修改期间切稿：失败说明同样不画进新稿；原稿没有停放记录时不画、只发通知', async () => {
  const g = gate()
  const m = page({ adopt: async () => { await g.p; return { ok: false, error: 'stale_base', message: '【正文已变化，修改未提交】正文改过了。' } } })
  m.state.noTools.mark('doc-A', 'hermes')
  await round(m, [{ event: 'run.completed', output: okReply }])
  m.state.id = 'doc-B'; m.state.chatDoc = 'doc-B'
  g.open(); await flush(); await flush()
  assert.equal(m.calls.msgs.filter(x => x.role === 'error').length, 0, '不画进 doc-B 的对话栏')
  assert.ok(m.calls.notify.some(([t, l]) => l === 'error' && /^修改没有写入：【正文已变化/.test(t)), '仍有通知，不静默')
})
test('#45 无工具轮反复回兜底话术：不每轮重开会话（模式没变），也不重复弹「没拿到工具」', async () => {
  const m = page()
  m.state.noTools.mark('doc-A', 'hermes')
  for (let i = 0; i < 3; i++) await round(m, MISSING)
  assert.deepEqual(m.prepares().map(p => [p.no_tools, p.reset_session]), [[true, undefined], [true, undefined], [true, undefined]])
  assert.equal(resets(m).length, 0)
  assert.equal(new Set(Object.values(m.calls.sessions)).size, 1, '一直是同一条会话')
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), true)
  assert.equal(m.calls.msgs.filter(x => x.role === 'error').length, 0)
})
