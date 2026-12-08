// #53 核实面板把「跑完了」当成「核实完成」：三种终态（交了清单 / 没拿到写作台工具 / 跑完了没交清单）、
// 无工具时标记本稿这个 Agent（开核实守卫随之生效、第二次点零请求）、清单页空态不再自相矛盾、定稿后旧记录注明「定稿前」。
// 纯函数直接测；页面接线按真源码切片（startVerify / onVerifyEvent / finishVerify / verifyRunEl / drawIssues）跑；
// 闸门语义（passGate / missingGates / GATES_BEFORE）按源码指纹 + 服务端往返锁住，本卡一个字都没动。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { verifyOutcome, verifyRunView, issuesEmptyText, runSummary, reviewSummary, SEVERITY_LABEL, ISSUE_STATUS_LABEL } from '../src/client/review.mjs'
import { agentLabel, isDeskTool, isReviewTool, toolMissingRound } from '../src/client/agents.mjs'
import { NoToolsMarks, parseReviewReply, stripReviewFence } from '../src/client/notools.mjs'
import { runtimeNote } from '../src/client/hermes-runtime.mjs'
import { roleModelFor } from '../src/client/roles.mjs'
import { TOOL_MISSING_REPLY, TOOL_MISSING_MARK } from '../src/server/toolnames.mjs'

const sha = t => createHash('sha256').update(t, 'utf8').digest('hex')
const H = 'a'.repeat(64)
const H2 = 'b'.repeat(64)
const round = (n, session, hash = H) => ({ round: n, body_hash: hash, session_id: session, created_at: '', summary: '', issues: [] })
const run = extra => ({ id: 'doc-A', sessionId: 'vs-2', running: false, failed: '', text: '', reply: '', model: 'kiro/claude-opus-5.5', agent: 'hermes', deskTools: 0, ...extra })

// ---------- 纯函数：终态判定 ----------
test('#53 终态：交了清单（清单由这次核实会话提交）才叫 done；正文之后又改过标 stale', () => {
  assert.deepEqual(verifyOutcome(run(), { rounds: [round(1, 'vs-2')], body_hash: H }), { kind: 'done', round: 1, stale: false })
  assert.deepEqual(verifyOutcome(run(), { rounds: [round(1, 'vs-2')], body_hash: H2 }), { kind: 'done', round: 1, stale: true })
  // 交了清单优先于兜底话术（模型交完又说了一句也算完成）
  assert.equal(verifyOutcome(run({ text: TOOL_MISSING_REPLY }), { rounds: [round(1, 'vs-2')], body_hash: H }).kind, 'done')
  assert.equal(verifyOutcome(run({ running: true }), null).kind, 'running')
  assert.equal(verifyOutcome(run({ failed: '已停止' }), { rounds: [round(1, 'vs-2')], body_hash: H }).kind, 'failed')
  assert.equal(verifyOutcome(null, null), null)
})

test('#53 终态：旧清单与当前正文同 hash、但不是这次会话交的 → 仍是「没交清单」（不按最新一份的 body_hash 认）', () => {
  const v = { rounds: [round(1, 'vs-1', H)], body_hash: H }
  assert.equal(verifyOutcome(run(), v).kind, 'no_review')
  // 会话 ID 为空的旧清单也不认（空串不等于任何会话）
  assert.equal(verifyOutcome(run({ sessionId: '' }), { rounds: [round(1, '')], body_hash: H }).kind, 'no_review')
})

test('#53 终态：没拿到工具与对话同一判据（toolMissingRound），兜底话术在流式文字或 run.completed.output 任一处都认', () => {
  assert.equal(verifyOutcome(run({ text: TOOL_MISSING_REPLY }), { rounds: [], body_hash: H }).kind, 'no_tools')
  assert.equal(verifyOutcome(run({ reply: TOOL_MISSING_REPLY }), { rounds: [], body_hash: H }).kind, 'no_tools')
  // 这一轮调到过写作台工具 → 不是「没拿到工具」，是「跑完了没交清单」
  assert.equal(verifyOutcome(run({ text: TOOL_MISSING_REPLY, deskTools: 1 }), { rounds: [], body_hash: H }).kind, 'no_review')
  // #55 不再有「内置 Ekko 下不判」的豁免：任何 Agent 回了兜底话术都是没拿到工具
  assert.equal(verifyOutcome(run({ agent: 'ekko', text: TOOL_MISSING_REPLY }), { rounds: [], body_hash: H }).kind, 'no_tools')
  assert.equal(verifyOutcome(run({ agent: 'dsh', text: TOOL_MISSING_REPLY }), { rounds: [], body_hash: H }).kind, 'no_tools')
  // 没有兜底话术 → 没交清单
  assert.equal(verifyOutcome(run({ text: '核完了，没发现问题。' }), { rounds: [], body_hash: H }).kind, 'no_review')
  // 与 toolMissingRound 逐项一致（不是另一份判据）
  for (const r of [run({ text: TOOL_MISSING_MARK }), run({ agent: 'ekko', text: TOOL_MISSING_MARK }), run({ deskTools: 2, reply: TOOL_MISSING_MARK }), run({ text: 'x' })]) {
    assert.equal(verifyOutcome(r, { rounds: [] }).kind === 'no_tools', toolMissingRound({ agent: r.agent, deskTools: r.deskTools, reply: `${r.text}\n${r.reply}` }))
  }
})

// ---------- 纯函数：面板文案 ----------
test('#53/#55 文案：没拿到工具 → 「核实没做成（没拿到写作台工具）」+ 宿主侧原因 +「用无工具模式重开核实」，不出现「核实完成」', () => {
  const runtime = '原因：宿主 Hermes 运行时的 MCP 模块不可用（宿主侧问题，插件不改上游；自查路径见设置页「Hermes 运行时」）。'
  const view = verifyRunView(run({ text: TOOL_MISSING_REPLY }), { rounds: [] }, { agent: 'Hermes', ended: '12-04 10:21', runtime })
  assert.equal(view.kind, 'no_tools')
  assert.equal(view.title, '核实没做成（没拿到写作台工具） · kiro/claude-opus-5.5 · 12-04 10:21 结束')
  assert.doesNotMatch(`${view.title}${view.note}`, /核实完成/)
  assert.ok(view.note.includes(runtime), '原因用设置页同一条诊断结论')
  assert.match(view.note, /出路：点「用无工具模式重开核实」/)
  assert.doesNotMatch(view.note, /Ekko|重启/, '#55 不再写切内置 Ekko / 等宿主重启这种出路')
  assert.match(view.note, /执行 Agent「Hermes」/)
  assert.deepEqual(view.actions, ['restart-notools'])
  assert.match(view.cls, /\bst-no_tools\b/)
  assert.match(view.cls, /\bbad\b/)
})

test('#53 文案：跑完了没交清单 → 独立一种终态，说明「模型只回了文字、清单页仍为空」，给「重开核实」', () => {
  const empty = verifyRunView(run({ text: '我看了一遍，没问题。' }), { rounds: [] })
  assert.equal(empty.title, '核实跑完了，但没有交清单 · kiro/claude-opus-5.5')
  assert.match(empty.note, /模型只回了文字/)
  assert.match(empty.note, /清单页仍为空/)
  assert.match(empty.note, /重开核实/)
  assert.deepEqual(empty.actions, ['restart'])
  assert.doesNotMatch(empty.cls, /\bbad\b/)
  // 已有旧清单时不说「仍为空」，说「这一轮没有新清单」
  const old = verifyRunView(run(), { rounds: [round(1, 'vs-1')] })
  assert.match(old.note, /这一轮没有新清单（清单页仍是之前的）/)
  assert.doesNotMatch(old.note, /清单页仍为空/)
})

test('#53 文案：调用过交清单工具但被拒（核实中阶段被切走 / 被定稿）→ 不说「没有调用交清单工具」', () => {
  const view = verifyRunView(run({ reviewCalls: 1, deskTools: 1 }), { rounds: [] })
  assert.equal(view.kind, 'no_review')
  assert.match(view.note, /^调用过交清单工具但没有交成（被写作台拒绝，原因见下方助手原话）/)
  assert.doesNotMatch(view.note, /没有调用交清单工具/)
  assert.equal(isReviewTool('mcp__gongwen_desk__gongwen_desk__submit_ureview'), true)
  assert.equal(isReviewTool('mcp__gongwen_desk__gongwen_desk__get_udocument'), false)
})

test('#53 文案：真交了清单仍显示「核实完成」（带第几份）；交完正文又改过要说明', () => {
  const ok = verifyRunView(run(), { rounds: [round(3, 'vs-2')], body_hash: H })
  assert.equal(ok.title, '核实完成 · kiro/claude-opus-5.5 · 第 3 份清单')
  assert.equal(ok.note, '')
  assert.deepEqual(ok.actions, [])
  const stale = verifyRunView(run(), { rounds: [round(3, 'vs-2')], body_hash: H2 })
  assert.match(stale.note, /提交之后正文又改过/)
  assert.equal(verifyRunView(run({ running: true, sessionId: '1234567890' }), null).title, '核实中 · kiro/claude-opus-5.5 · 独立会话 12345678')
  assert.equal(verifyRunView(run({ failed: '已停止' }), null).title, '核实运行失败：已停止')
})

test('#53 视觉：五种状态的样式类两两不同（不是只有 failed 才标红）', () => {
  const views = [run({ running: true }), run({ failed: 'x' }), run(), run({ text: TOOL_MISSING_REPLY }), run({ sessionId: 'vs-9' })]
    .map((r, k) => verifyRunView(r, { rounds: k === 2 ? [round(1, 'vs-2')] : [], body_hash: H }))
  assert.deepEqual(views.map(x => x.kind), ['running', 'failed', 'done', 'no_tools', 'no_review'])
  assert.equal(new Set(views.map(x => x.cls)).size, 5)
  const css = readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  return css.then(t => {
    for (const k of ['st-done', 'st-no_review', 'st-no_tools', 'past']) assert.match(t, new RegExp(`\\.gd-vf-run\\.${k}`), k)
  })
})

test('#53 定稿后：旧记录注明「定稿前的核实」、带结束时间、样式变淡，不给重开 / 切换出口', () => {
  for (const r of [run(), run({ text: TOOL_MISSING_REPLY })]) {
    const view = verifyRunView(r, { rounds: [] }, { frozen: true, agent: 'Hermes', ended: '12-04 09:58' })
    assert.match(view.title, /^定稿前的核实 · /)
    assert.match(view.title, /12-04 09:58 结束$/)
    assert.match(view.cls, /\bpast\b/)
    assert.deepEqual(view.actions, [])
    assert.doesNotMatch(view.note, /出路|重开核实/)
  }
  const done = verifyRunView(run(), { rounds: [round(1, 'vs-2')], body_hash: H }, { frozen: true, ended: '12-04 09:58' })
  assert.equal(done.title, '定稿前的核实 · 核实完成 · kiro/claude-opus-5.5 · 第 1 份清单 · 12-04 09:58 结束')
  // 正在跑时（定稿发生在核实运行期间）不加「定稿前」，照实显示核实中
  assert.doesNotMatch(verifyRunView(run({ running: true }), null, { frozen: true }).title, /定稿前/)
})

test('#53 清单页空态与上方终态一致', () => {
  assert.equal(issuesEmptyText('no_tools'), '还没有核实清单：上方那次核实没拿到写作台工具，没有交清单。')
  assert.equal(issuesEmptyText('no_review'), '还没有核实清单：上方那次核实跑完了，但没有交上清单。')
  assert.match(issuesEmptyText(undefined), /点「开核实」/)
  assert.match(issuesEmptyText('failed'), /点「开核实」/)
  assert.match(issuesEmptyText(undefined, { frozen: true }), /本稿已定稿，不再核实/)
})

// ---------- 页面接线（切真源码） ----------
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  return src.slice(s, e)
}
const verifyBlock = slice('  async function startVerify(', '  // ---------- #23 文体与「引用内容」')
const runElBlock = slice('  function verifyRunEl(run, v, frozen) {', '  /** 面板：闸门 + 操作 + 核实运行状态')
const issuesBlock = slice('  function drawIssues() {', '  // 视图二：本稿对来源')
const memStorage = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
const hh = (tag, props, ...kids) => ({ tag, ...props, kids: kids.flat().filter(k => k !== null && k !== undefined && k !== false) })
const flush = () => new Promise(r => setTimeout(r, 0))

/** 开核实 → 事件 → 结束：真 startVerify / onVerifyEvent / finishVerify；rpc 记下每次调用，verify.get 回 rounds。 */
function page({ agent = 'hermes', rounds = [], docId = 'doc-A', roleAgent = '', submit } = {}) {
  const calls = { rpc: [], notify: [], connect: 0, run: 0, render: 0, prompts: [] }
  const state = { id: docId, agent, model: null, effort: '', dirty: false, verifyView: { seg: 'issues' }, verify: null, noTools: new NoToolsMarks(memStorage(), { now: () => 5000 }) }
  let onEv = null
  const live = { run: async input => { calls.run++; calls.prompts.push(input) }, close() {} }
  const ctx = {
    ui: { notify: (m, lv) => calls.notify.push([m, lv]) },
    rpc: { call: async (name, input) => {
      calls.rpc.push([name, input])
      if (name === 'role.resolve') return { ...(roleAgent ? { agent: roleAgent } : {}), model: { provider: '', model: '' } }
      // 与服务端同口径：input.agent || role.agent
      if (name === 'verify.start') return { session_id: `vs-${calls.rpc.filter(c => c[0] === 'verify.start').length}`, instructions: 'V', agent: input.agent || roleAgent || 'hermes', body_hash: 'HB' }
      // #55 无工具核实代交清单：默认按服务端成功回（测试可注入 submit 改成被拒）
      if (name === 'verify.submit_text') return submit ? submit(input) : { ok: true, round: 1, count: input.issues.length, message: 'ok' }
      if (name === 'verify.get') return { rounds: typeof rounds === 'function' ? rounds() : rounds, body_hash: H }
      throw new Error(`unexpected ${name}`)
    } },
    host: { sessions: { connect: async (sid, fn) => { calls.connect++; onEv = fn; return live } } },
  }
  const loadVerify = async () => { state.verify = await ctx.rpc.call('verify.get', { id: state.id }) }
  const names = {
    state, ctx, save: async () => {}, resolveApiMode: async m => m, pickModel: async () => null, agentLabel, runBy: (r, a, m) => ({ role: r, agent: a, provider: '', model: m?.model || '' }),
    openDoc: async () => {}, setTab() {}, renderVerify: () => { calls.render++ }, runOptions: () => ({}), agentRunOptions: () => ({}), VERIFY_PROMPT: 'P', VERIFY_PROMPT_NO_TOOLS: 'PN', VERIFY_WAIT_MS: 60000,
    errText: e => String(e?.message || e), roleModelFor, hermesSetModelInput: m => m, parseReviewReply, runtimeNote, stripReviewFence,
    saveError: e => String(e?.message || e), verifySide: { style: { display: 'none' }, querySelector: () => null }, toolLabel: n => n, isDeskTool, isReviewTool, textOf: c => (typeof c === 'string' ? c : ''),
    loadVerify, verifyOutcome,
    // 开着没结束的核实会挂一个 VERIFY_WAIT_MS 计时器：unref，免得测试进程等它。
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t },
  }
  const keys = Object.keys(names)
  const fns = new Function(...keys, `${verifyBlock}\nreturn { startVerify, onVerifyEvent, finishVerify }`)(...keys.map(k => names[k]))
  const emit = async events => { for (const e of events) onEv(e); await flush(); await flush(); await flush() }
  return { ...fns, state, calls, emit }
}

test('#53/#55 接线：Hermes 开核实没拿到工具 → 结束时标记本稿该 Agent 无工具；再点「开核实」改走无工具核实（verify.start 带 no_tools、用无工具提示）', async () => {
  const m = page()
  await m.startVerify()
  assert.equal(m.calls.connect, 1)
  assert.equal(m.calls.rpc.find(c => c[0] === 'verify.start')[1].agent, 'hermes', '#55 verify.start 恒带执行 Agent')
  await m.emit([{ event: 'message.delta', delta: TOOL_MISSING_REPLY }, { event: 'run.completed', output: TOOL_MISSING_REPLY }])
  assert.equal(m.state.verifyRun.running, false)
  assert.equal(verifyOutcome(m.state.verifyRun, m.state.verify).kind, 'no_tools')
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), true, '核实路径也标记无工具')
  const msg = m.calls.notify.find(([t, lv]) => lv === 'error' && /^核实没做成：执行 Agent「Hermes」这一轮没拿到写作台工具/.test(t))
  assert.ok(msg)
  assert.match(msg[0], /可在核实页点「用无工具模式重开核实」/)
  assert.doesNotMatch(msg[0], /Ekko|重启/)
  assert.ok(!m.calls.notify.some(([t]) => /核实完成/.test(t)))
  assert.equal(m.calls.rpc.filter(c => c[0] === 'verify.submit_text').length, 0, '工具核实那一轮不代交')
  await m.startVerify()
  const starts = m.calls.rpc.filter(c => c[0] === 'verify.start').map(c => c[1])
  assert.deepEqual(starts.map(x => [x.agent, x.no_tools]), [['hermes', undefined], ['hermes', true]])
  assert.equal(m.calls.connect, 2, '无工具核实照样另开一条核实会话')
  assert.deepEqual(m.calls.prompts, ['P', 'PN'])
  assert.deepEqual([m.state.verifyRun.noTools, m.state.verifyRun.bodyHash], [true, 'HB'])
})

// ---------- #55 无工具核实：回复里的 gongwen-review 代码块 → verify.submit_text → 与工具同一个 submitReview ----------
const ISSUE = { para: 1, quote: '128 场', issue: '数字没有出处', basis: '无出处', severity: 'high' }
const fenceReview = obj => `核了 2 段，发现 1 处。\n\`\`\`gongwen-review\n${JSON.stringify(obj)}\n\`\`\`\n`
async function noToolsRun(reply, opts = {}) {
  let rounds = []
  const m = page({ ...opts, rounds: () => rounds })
  m.state.noTools.mark('doc-A', 'hermes')
  m.submitted = input => { rounds = [round(1, input.session_id)] }
  await m.startVerify()
  return { m, setRounds: r => { rounds = r } }
}
test('#55 接线：无工具核实回复里有合格清单 → verify.submit_text（session_id / base_hash=下发正文哈希 / 模型抄回的令牌 / 条目）→ 按 #53 判 done', async () => {
  let rounds = []
  const m = page({ rounds: () => rounds, submit: input => { rounds = [round(1, input.session_id)]; return { ok: true, round: 1, count: 1, message: 'ok' } } })
  m.state.noTools.mark('doc-A', 'hermes')
  await m.startVerify()
  const reply = fenceReview({ verify_token: 'tok-1', summary: '一处数字无出处', issues: [ISSUE] })
  await m.emit([{ event: 'message.delta', delta: reply }, { event: 'run.completed', output: reply }])
  const sub = m.calls.rpc.filter(c => c[0] === 'verify.submit_text').map(c => c[1])
  assert.deepEqual(sub, [{ id: 'doc-A', session_id: 'vs-1', base_hash: 'HB', verify_token: 'tok-1', issues: [ISSUE], summary: '一处数字无出处' }])
  const o = verifyOutcome(m.state.verifyRun, m.state.verify)
  assert.equal(o.kind, 'done', '#53 的 done 判据不变：清单由这次核实会话交上来')
  assert.match(verifyRunView(m.state.verifyRun, m.state.verify).title, /^核实完成 · .*（无工具模式）$/)
  assert.deepEqual(m.calls.notify.filter(([, lv]) => lv === 'error'), [])
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), true, '仍是无工具（没调到工具）')
})
test('#55 接线：无工具核实给了清单但格式不对 → 不调 verify.submit_text；终态 bad_review，文案「格式不对」，与「只回了文字」不同', async () => {
  const { m } = await noToolsRun()
  const bad = '核完了。\n```gongwen-review\n{"verify_token": "t", "issues": [{"para": 1}]}\n```'
  await m.emit([{ event: 'run.completed', output: bad }])
  assert.equal(m.calls.rpc.filter(c => c[0] === 'verify.submit_text').length, 0)
  const o = verifyOutcome(m.state.verifyRun, m.state.verify)
  assert.equal(o.kind, 'bad_review')
  const view = verifyRunView(m.state.verifyRun, m.state.verify)
  assert.match(view.title, /^核实给了清单但格式不对/)
  assert.match(view.note, /写作台读不出来：清单第 1 条缺少文字字段 quote/)
  assert.deepEqual(view.actions, ['restart'])
  assert.ok(m.calls.notify.some(([t, lv]) => lv === 'error' && /^核实给了清单但格式不对，没有交上：/.test(t)))
  assert.equal(issuesEmptyText(o.kind), '还没有核实清单：上方那次核实给了清单，但格式不对，没有交上。')
  // 对照：只回了文字 → no_review，文案说「没有写清单代码块」
  const { m: t } = await noToolsRun()
  await t.emit([{ event: 'run.completed', output: '核完了，没有问题。' }])
  assert.equal(verifyOutcome(t.state.verifyRun, t.state.verify).kind, 'no_review')
  assert.match(verifyRunView(t.state.verifyRun, t.state.verify).note, /^模型只回了文字、没有写清单代码块（gongwen-review）/)
  assert.ok(t.calls.notify.some(([x]) => x === '核实跑完了，但没有交清单：模型只回了文字、没有写清单代码块。可在核实页点「重开核实」。'))
  assert.notEqual(verifyRunView(t.state.verifyRun, t.state.verify).title, view.title)
})
test('#55 接线：无工具核实清单被服务端拒（令牌对不上等）→ no_review，说明带服务端原文', async () => {
  const { m } = await noToolsRun(undefined, { submit: () => ({ ok: false, error: 'session_mismatch', message: '【不是核实会话，清单未提交】核实令牌对不上' }) })
  await m.emit([{ event: 'run.completed', output: fenceReview({ verify_token: 'wrong', issues: [] }) }])
  assert.equal(m.calls.rpc.filter(c => c[0] === 'verify.submit_text').length, 1)
  assert.equal(verifyOutcome(m.state.verifyRun, m.state.verify).kind, 'no_review')
  assert.match(verifyRunView(m.state.verifyRun, m.state.verify).note, /^按格式交了清单，但被写作台拒绝（【不是核实会话，清单未提交】核实令牌对不上）/)
})
test('#55 接线：无工具核实那一轮真调到了写作台工具（工具回来了）→ 清掉本稿该 Agent 的无工具标记，下一次回工具核实', async () => {
  const { m } = await noToolsRun()
  await m.emit([{ event: 'tool.started', name: 'mcp__gongwen_desk__gongwen_desk__get_udocument' }, { event: 'run.completed', output: '核完了。' }])
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), false)
  await m.startVerify()
  assert.equal(m.calls.rpc.filter(c => c[0] === 'verify.start').at(-1)[1].no_tools, undefined)
})
test('#55 接线：工具模式那一轮回复里就算有 gongwen-review 代码块也不代交（只有无工具核实才走 verify.submit_text）', async () => {
  const m = page()
  await m.startVerify()
  await m.emit([{ event: 'run.completed', output: fenceReview({ verify_token: 't', issues: [] }) }])
  assert.equal(m.calls.rpc.filter(c => c[0] === 'verify.submit_text').length, 0)
  assert.equal(verifyOutcome(m.state.verifyRun, m.state.verify).kind, 'no_review')
  assert.deepEqual([m.state.verifyRun.fenceError, m.state.verifyRun.submitError], [undefined, undefined], '工具核实那一轮根本不解析清单代码块')
  // 工具核实那一轮回复里有个写坏的清单块：仍是「没交清单」，不会变成无工具专属的「格式不对」
  const n = page()
  await n.startVerify()
  await n.emit([{ event: 'run.completed', output: '核完了。\n```gongwen-review\n{"issues": [}\n```' }])
  assert.equal(verifyOutcome(n.state.verifyRun, n.state.verify).kind, 'no_review')
})

test('#53 接线：兜底话术只在 run.completed.output（流式里只有别的工具行）→ 仍认出没拿到工具', async () => {
  const m = page()
  await m.startVerify()
  await m.emit([{ event: 'tool.started', name: 'web_search' }, { event: 'run.completed', output: TOOL_MISSING_REPLY }])
  assert.match(m.state.verifyRun.text, /〔调用 web_search〕/)
  assert.doesNotMatch(m.state.verifyRun.text, new RegExp(TOOL_MISSING_MARK))
  assert.equal(verifyOutcome(m.state.verifyRun, m.state.verify).kind, 'no_tools')
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), true)
})

test('#53 接线：跑完了没交清单 → no_review，不标记无工具、下一次照常开核实', async () => {
  const m = page()
  await m.startVerify()
  await m.emit([{ event: 'tool.started', name: 'mcp__gongwen_desk__gongwen_desk__get_udocument' }, { event: 'message.delta', delta: TOOL_MISSING_REPLY }, { event: 'run.completed', output: '' }])
  assert.equal(m.state.verifyRun.deskTools, 1, '写作台工具事件被数到')
  assert.equal(verifyOutcome(m.state.verifyRun, m.state.verify).kind, 'no_review')
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), false)
  assert.ok(m.calls.notify.some(([t]) => /^核实跑完了，但没有交清单：模型只回了文字/.test(t)))
  assert.equal(m.state.verifyRun.reviewCalls, 0)
  await m.startVerify()
  assert.equal(m.calls.rpc.filter(c => c[0] === 'verify.start').length, 2, '没被拦')
})

test('#53 接线：交了清单 → done，不标记、不报错', async () => {
  let rounds = []
  const m = page({ rounds: () => rounds })
  await m.startVerify()
  rounds = [round(1, 'vs-1')]
  await m.emit([{ event: 'tool.started', name: 'gongwen-desk__submit_ureview' }, { event: 'run.completed', output: TOOL_MISSING_REPLY }])
  assert.equal(verifyOutcome(m.state.verifyRun, m.state.verify).kind, 'done')
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), false)
  assert.deepEqual(m.calls.notify, [])
})

test('#53 接线：结束时已切到别的稿 → 按原稿 verify.get 判，仍标记原稿', async () => {
  const m = page()
  await m.startVerify()
  m.state.id = 'doc-B'
  await m.emit([{ event: 'run.completed', output: TOOL_MISSING_REPLY }])
  assert.deepEqual(m.calls.rpc.filter(c => c[0] === 'verify.get').map(c => c[1]), [{ id: 'doc-A' }])
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), true)
  assert.equal(m.state.noTools.active('doc-B', 'hermes'), false)
})

test('#53/#55 接线：面板一栏按终态画文案、data-outcome 与出口按钮；「用无工具模式重开核实」直接以无工具开核实（不换 Agent）', async () => {
  const seq = []
  const state = { verifyRun: null, running: false, agent: 'hermes', hermesRuntime: { state: 'mcp_unavailable', raw: 'Hermes Runtime MCP module is unavailable' } }
  const fns = new Function('state', 'h', 'verifyRunView', 'agentLabel', 'fmtTime', 'runSummary', 'runtimeNote', 'startVerify', 'stripReviewFence', `${runElBlock}\nreturn { verifyRunEl }`)(
    state, hh, verifyRunView, agentLabel, iso => (iso ? '12-04 10:21' : ''), runSummary, runtimeNote, async o => seq.push(o), stripReviewFence)
  const el = fns.verifyRunEl(run({ text: TOOL_MISSING_REPLY, endedAt: '2026-12-04T02:21:00Z' }), { rounds: [] }, false)
  assert.equal(el['data-outcome'], 'no_tools')
  assert.equal(el.kids[0].text, '核实没做成（没拿到写作台工具） · kiro/claude-opus-5.5 · 12-04 10:21 结束')
  assert.match(el.kids[1].text, /原因：宿主 Hermes 运行时的 MCP 模块不可用/, '核实面板用设置页同一条诊断结论')
  const btns = el.kids.flatMap(k => k.kids || []).filter(k => k.tag === 'button')
  assert.deepEqual(btns.map(b => [b['data-act'], b.kids[0]]), [['verify-restart-notools', '用无工具模式重开核实']])
  await btns[0].onclick()
  assert.deepEqual(seq, [{ noTools: true }], '强制无工具，Agent 不变')
  assert.equal(state.agent, 'hermes')
  const nr = fns.verifyRunEl(run(), { rounds: [] }, false)
  assert.equal(nr['data-outcome'], 'no_review')
  assert.deepEqual(nr.kids.flatMap(k => k.kids || []).filter(k => k.tag === 'button').map(b => b['data-act']), ['verify-restart'])
  const bad = fns.verifyRunEl(run({ noTools: true, fenceError: '清单代码块不是合法的 JSON（x）' }), { rounds: [] }, false)
  assert.equal(bad['data-outcome'], 'bad_review')
  const past = fns.verifyRunEl(run(), { rounds: [] }, true)
  assert.match(past.class, /\bpast\b/)
  assert.equal(past.kids.flatMap(k => k.kids || []).filter(k => k.tag === 'button').length, 0)
  // renderVerify 用的是 verifyRunEl，不再有「没 failed 就写核实完成」的三元
  assert.match(src, /run \? verifyRunEl\(run, v, frozen\) : null/)
  assert.doesNotMatch(src, /run\.failed \? `核实运行失败：\$\{run\.failed\}` : `核实完成/)
  assert.doesNotMatch(src, /verifyOnEkko|switch-ekko|verifyForce/)
})

test('#53 接线：清单页空态读上方那次运行的终态', () => {
  const state = { id: 'doc-A', verify: { rounds: [], body_hash: H }, doc: { meta: { stage: 'verify' } }, verifyRun: run({ text: TOOL_MISSING_REPLY }) }
  const draw = () => new Function('state', 'h', 'issuesEmptyText', 'verifyOutcome', 'reviewSummary', 'SEVERITY_LABEL', 'ISSUE_STATUS_LABEL', 'locBtn', 'locatePara', 'ackIssue', `${issuesBlock}\nreturn drawIssues()`)(
    state, hh, issuesEmptyText, verifyOutcome, reviewSummary, SEVERITY_LABEL, ISSUE_STATUS_LABEL, () => null, () => {}, () => {})
  assert.equal(draw()[0].text, '还没有核实清单：上方那次核实没拿到写作台工具，没有交清单。')
  state.verifyRun = run({ text: '看完了' })
  assert.equal(draw()[0].text, '还没有核实清单：上方那次核实跑完了，但没有交上清单。')
  state.verifyRun = { ...run(), id: 'doc-B' } // 别的稿的运行不算
  assert.match(draw()[0].text, /点「开核实」/)
  state.verifyRun = null; state.doc.meta.stage = 'frozen'
  assert.match(draw()[0].text, /本稿已定稿，不再核实/)
})

test('#53 接线：交清单被拒 → 数到交清单工具调用，提示写「交清单被写作台拒绝」', async () => {
  const m = page()
  await m.startVerify()
  await m.emit([{ event: 'tool.started', name: 'mcp__gongwen_desk__gongwen_desk__get_udocument' }, { event: 'tool.started', name: 'mcp__gongwen_desk__gongwen_desk__submit_ureview' }, { event: 'run.completed', output: '提交被拒：【不在核实阶段，清单未提交】' }])
  assert.equal(m.state.verifyRun.reviewCalls, 1)
  assert.equal(verifyOutcome(m.state.verifyRun, m.state.verify).kind, 'no_review')
  assert.ok(m.calls.notify.some(([t]) => t === '核实跑完了，但没有交清单：交清单被写作台拒绝。可在核实页点「重开核实」。'))
})

// ---------- 闸门语义：一个字都没动 ----------
test('#53 闸门源码指纹：passGate / missingGates / GATES_BEFORE 与改动前逐字相同', async () => {
  const s = await readFile(new URL('../src/server/review.mjs', import.meta.url), 'utf8')
  const fn = head => { const a = s.indexOf(head); assert.ok(a >= 0, head); return s.slice(a, s.indexOf('\n}\n', a) + 3) }
  assert.equal(sha(fn('export async function passGate(')), '96607409cfa27e137139c7a8b9e1470ed0f0262b55d69d4d03a7a2ec2b448ff8')
  assert.equal(sha(fn('export function missingGates(')), 'f11157a4343925f0b81c0b567e2c7248c3d1d9c89598f900f97237524665939e')
  assert.equal(sha(s.match(/^export const GATES_BEFORE = .*$/m)[0]), '40d723b4f211797102c25f66da869660c57d363f9edf16cd7a120825d096921a')
})

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gd-53-'))
  const rpc = new Map(), tools = new Map()
  let n = 0
  apply({ config: {}, log: { warn() {}, info() {} }, extensions: { rpc: { register(k, f) { rpc.set(k, f); return () => {} } }, tools: { register(d) { tools.set(d.name, d); return () => {} } } } }, { root })
  const ctxOf = sid => ({ identity: { userId: 1, profile: 'default', ...(sid ? { sessionId: sid } : {}) }, messages: { emit() {} }, host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), archive: async () => {} } } })
  return { call: (k, i, sid) => rpc.get(k)(i, ctxOf(sid)), tool: (k, i, sid) => tools.get(k).execute(i, ctxOf(sid)), done: () => rm(root, { recursive: true, force: true }) }
}
const BODY = '# 汇报\n\n今年观展人次达118万人次。\n'
const tok = v => /verify_token：([0-9a-f]{32})/.exec(v.instructions)[1]

test('#53 服务端往返：Hermes（无会话身份）交的清单记的是本次核实会话；再开核实后旧清单不算这次的；闸门照旧', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '联动', preset: 'blank', start_mode: 'import', import_markdown: BODY, import_name: 'a.md' })
    // 没交清单：闸门照旧拒绝（不会因为「跑完了」被记成通过）
    const v1 = await s.call('verify.start', { id, agent: 'hermes' })
    await assert.rejects(s.call('gate.pass', { id, gate: 'verify' }), /gate_blocked: 没有按当前正文做的核实清单/)
    assert.equal(verifyOutcome(run({ sessionId: v1.session_id }), await s.call('verify.get', { id })).kind, 'no_review')
    // 不带会话身份提交（Hermes surface=ui）：round.session_id 落的是本次核实会话
    await s.tool('submit_review', { doc_id: id, verify_token: tok(v1), base_hash: sha(BODY), issues: [] })
    const g1 = await s.call('verify.get', { id })
    assert.equal(g1.rounds[0].session_id, v1.session_id)
    assert.equal(verifyOutcome(run({ sessionId: v1.session_id }), g1).kind, 'done')
    // 闸门：同 body_hash 的清单在 → 能过
    assert.equal((await s.call('gate.pass', { id, gate: 'verify' })).gates.verify.state, 'valid')
    // 再开核实（新会话）、没交：同正文的旧清单不算这次的
    const v2 = await s.call('verify.start', { id, agent: 'hermes' })
    assert.notEqual(v2.session_id, v1.session_id)
    assert.equal(verifyOutcome(run({ sessionId: v2.session_id }), await s.call('verify.get', { id })).kind, 'no_review')
    // 正文改过 → 只有旧正文的清单：闸门照旧拒绝（核实「跑完了」不顶替同 body_hash 的清单）
    const BODY2 = BODY.replace('118万', '120万')
    await s.call('doc.set_stage', { id, to: 'draft' })
    await s.call('doc.save', { id, body: BODY2, base_hash: sha(BODY) })
    const g2 = await s.call('verify.get', { id })
    assert.equal(g2.gates.verify.state, 'stale')
    assert.deepEqual(verifyOutcome(run({ sessionId: v1.session_id }), g2), { kind: 'done', round: 1, stale: true })
    await assert.rejects(s.call('gate.pass', { id, gate: 'verify' }), /gate_blocked: 没有按当前正文做的核实清单/)
    // 定稿后 frozen
    await s.call('doc.freeze', { id })
    await assert.rejects(s.call('gate.pass', { id, gate: 'verify' }), /frozen: 本稿已定稿，闸门不再变动/)
    await assert.rejects(s.call('verify.start', { id }), /frozen: 本稿已定稿，不再核实/)
  } finally { await s.done() }
})

test('#53/#55 dist 带上三种终态与 #55 的出口、bad_review；不再带切内置 Ekko 的出口', async () => {
  const dist = await readFile(new URL('../dist/client.mjs', import.meta.url), 'utf8')
  for (const t of ['核实没做成（没拿到写作台工具） · ', '核实跑完了，但没有交清单 · ', '定稿前的核实 · ', 'verify-restart-notools', 'verify-restart', '核实给了清单但格式不对 · ', 'verify.submit_text']) assert.ok(dist.includes(t), t)
  for (const t of ['verify-switch-ekko', '切到内置 Ekko', '切回内置 Ekko']) assert.ok(!dist.includes(t), t)
})
