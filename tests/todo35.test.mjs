// #35 对话运行态、思考框折叠与工具调用条目。
// 纯模块 runstatus.mjs 直接测；页面接线把 index.mjs 里真的对话块（msgEl … setRunning … openChat … parkChat … onEvent）切出来，
// 接假 DOM、假时钟跑。事件形状取自隔离宿主真机抓的 docs/evidence/todo35-log-events.json（reasoning.delta / tool.completed 等）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { ChatCache } from '../src/client/chatcache.mjs'
import { RunStatus, RunTrace, END_HOLD_MS, TICK_MS, phaseText, endKind, toolSummary, secsText, toolNameOf, toolText, outputFailed } from '../src/client/runstatus.mjs'
import { isDeskTool, toolMissingRound } from '../src/client/agents.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  assert.equal(src.indexOf(from, s + 1), -1, `block start not unique: ${from}`)
  return src.slice(s, e)
}
const chatBlock = slice('  // ---------- chat ----------', '  // ---------- attachments ----------')
const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)) }

// ---------- 假 DOM ----------
class El {
  constructor(tag, attrs = {}) {
    this.tag = tag; this.cls = attrs.class || ''; this.attrs = { ...attrs }; this.dataset = {}; this.style = {}; this.childNodes = []
    this.textContent = attrs.text || ''; this.innerHTML = ''; this.parent = null; this.scrollTop = 0; this.scrollHeight = 0; this.disabled = false
    this.hidden = Boolean(attrs.hidden); this.title = ''
  }
  get classList() {
    const self = this
    const list = () => self.cls.split(/\s+/).filter(Boolean)
    return { contains: c => list().includes(c), add: c => { if (!list().includes(c)) self.cls = [...list(), c].join(' ') }, remove: c => { self.cls = list().filter(x => x !== c).join(' ') },
      toggle(c, on) { if (on ?? !list().includes(c)) this.add(c); else this.remove(c) } }
  }
  get firstChild() { return this.childNodes[0] || null }
  get lastElementChild() { return this.childNodes.at(-1) || null }
  setAttribute(k, v) { this.attrs[k] = String(v) }
  getAttribute(k) { return this.attrs[k] ?? null }
  replaceChildren(...kids) { for (const n of this.childNodes) n.parent = null; this.childNodes = []; this.append(...kids) }
  append(...kids) { for (const n of kids.flat()) { if (!n || typeof n !== 'object') continue; n.parent?.childNodes && (n.parent.childNodes = n.parent.childNodes.filter(x => x !== n)); this.childNodes.push(n); n.parent = this } }
  remove() { if (this.parent) this.parent.childNodes = this.parent.childNodes.filter(n => n !== this); this.parent = null }
  click() { this.attrs.onclick?.() }
  querySelectorAll() { return [] }
  querySelector() { return null }
  /** 子树文字（textContent 被 append 覆盖时按子节点拼） */
  get text() { return this.childNodes.length ? this.childNodes.map(n => n.text).join('') : this.textContent }
}
const h = (tag, attrs = {}, ...kids) => { const e = new El(tag, attrs); e.append(...kids); return e }

/** 假时钟：now 可拨；every / later 记下回调，手动触发。 */
function clock() {
  const c = { t: 1_000_000, intervals: new Map(), timeouts: new Map(), cleared: [], cancelled: [], seq: 0 }
  c.now = () => c.t
  c.every = (fn, ms) => { const id = ++c.seq; c.intervals.set(id, { fn, ms }); return id }
  c.stopEvery = id => { c.cleared.push(id); c.intervals.delete(id) }
  c.later = (fn, ms) => { const id = ++c.seq; c.timeouts.set(id, { fn, ms }); return id }
  c.cancelLater = id => { c.cancelled.push(id); c.timeouts.delete(id) }
  c.tick = (ms = TICK_MS) => { c.t += ms; for (const { fn } of [...c.intervals.values()]) fn() }
  c.fire = () => { for (const [id, { fn }] of [...c.timeouts]) { c.timeouts.delete(id); fn() } }
  return c
}
const newStatus = (c, onStop = null) => new RunStatus({ h, now: c.now, every: c.every, stopEvery: c.stopEvery, later: c.later, cancelLater: c.cancelLater, onStop })
const bar = s => ({ hidden: s.el.hidden, phase: s.text.textContent, secs: s.secs.textContent, end: s.el.dataset.end || '' })

// ---------- 页面接线：真的对话块 ----------
function load({ fallback = false, emptyReply = false } = {}) {
  const c = clock()
  const calls = { afterRun: 0, fallback: [], closes: [], connects: [], stops: 0 }
  const state = {
    docs: [], id: 'A', doc: { meta: { id: 'A', title: 'A稿', session_id: 'sA', agent: 'hermes', agent_sessions: { hermes: 'sA' } } }, live: null, liveSession: '', running: false,
    bubble: null, disposed: false, agent: 'hermes', agentCaps: { pickModel: true }, agentCatalog: { ok: true }, role: fallback ? { role: 'draft' } : null, pending: null,
    openSeq: 0, chatSeq: 0, chatDoc: 'A', chatAgent: 'hermes', chatReady: true, chats: new ChatCache(),
  }
  state.status = newStatus(c, () => { calls.stops++ })
  const chatEl = new El('div')
  const btn = () => new El('button')
  const lives = []
  const ctx = { host: { sessions: {
    get: async sid => ({ session: { id: sid } }), messages: async () => ({ messages: [] }),
    connect: async (sid, listener) => { calls.connects.push(sid); const live = { sessionId: sid, listener, closed: false, close() { live.closed = true; calls.closes.push(sid) }, run: async () => {} }; lives.push(live); return live },
  } }, ui: { notify: () => {} }, rpc: { call: async () => ({}) } }
  const names = {
    state, ctx, h, chatEl,
    sendBtn: btn(), attachBtn: btn(), chipsEl: { querySelectorAll: () => [] }, stopBtn: btn(), agentSel: btn(), agentModelSel: btn(), pickBtn: btn(), roleBtn: btn(),
    renderEffort: () => {}, renderInline: t => t, toolLabel: n => String(n).replace(/^gongwen-desk__/, '').replace(/_u/g, '_'), isSessionGone: () => false, agentLabel: a => a,
    textOf: c2 => (typeof c2 === 'string' ? c2 : ''), errText: e => String(e?.message || e),
    greet: () => h('div', { class: 'gd-empty gd-greet' }),
    isEmptyReply: () => emptyReply, fallbackFor: () => (fallback ? { model: 'B' } : null), tryFallback: why => { calls.fallback.push(why) }, afterRun: () => { calls.afterRun++ },
    refreshAfterRun: () => {}, loadList: () => {}, isDeskTool, toolMissingRound, offerToolMissing: () => {},
    renderNoTools: () => {}, // #51 openChat 开头无条件重画无工具提示条
  }
  const keys = Object.keys(names)
  const fns = new Function(...keys, `${chatBlock}\nreturn { setRunning, onEvent, parkChat, openChat, addMsg }`)(...keys.map(k => names[k]))
  const nodes = () => chatEl.childNodes
  const thinks = () => nodes().filter(n => n.cls === 'gd-think')
  const tools = () => nodes().filter(n => n.cls.startsWith('gd-msg tool'))
  const ev = (event, extra = {}) => fns.onEvent({ event, session_id: 'sA', run_id: 'r1', ...extra }, 'A')
  return { ...fns, state, calls, c, chatEl, nodes, thinks, tools, ev, lives }
}

// ---------- 用例 1：运行态随阶段变化、结束后消失 ----------
test('#35 运行态：发送即出现「思考中」+ 已用秒数；message.delta→「生成中」；run.completed→「已完成」后 <1 秒隐藏', () => {
  const m = load()
  assert.equal(m.state.status.el.hidden, true, '没在跑时不显示')
  m.setRunning(true) // sendNow 点发送后立刻调（chat.prepare 之前）
  assert.deepEqual(bar(m.state.status), { hidden: false, phase: '思考中…', secs: '已用 0 秒', end: '' })
  assert.equal(m.c.intervals.size, 1, '开始每秒刷新')
  m.ev('run.started')
  assert.match(m.state.status.text.textContent, /思考/)
  m.c.tick(); m.c.tick(); m.c.tick()
  assert.equal(m.state.status.secs.textContent, '已用 3 秒', '每秒刷新整数秒')
  m.ev('message.delta', { delta: '第一段' })
  assert.equal(m.state.status.text.textContent, '生成中…')
  m.ev('run.completed', { output: '第一段' })
  assert.equal(m.state.running, false)
  assert.deepEqual(bar(m.state.status), { hidden: false, phase: '已完成', secs: '用时 3 秒', end: 'done' })
  assert.equal(m.c.intervals.size, 0, '结束即停表')
  const [hold] = [...m.c.timeouts.values()]
  assert.ok(hold.ms < 1000, `成功 <1 秒淡出（实际 ${hold.ms}ms）`)
  m.c.fire()
  assert.equal(m.state.status.el.hidden, true, '结束后自动消失')
  assert.equal(m.calls.afterRun, 1, 'afterRun 语义不变')
})

test('#35 运行态：调用工具时显示「调用工具：<名>」，工具完成回到「思考中」；停止显示「已停止」', () => {
  const m = load()
  m.setRunning(true); m.ev('run.started')
  m.ev('tool.started', { name: 'gongwen-desk__get_udocument', tool_call_id: 'c1', arguments: { doc_id: 'A' } })
  assert.equal(m.state.status.text.textContent, '调用工具：读取稿件')
  m.ev('tool.completed', { name: 'gongwen-desk__get_udocument', tool_call_id: 'c1', output: '稿件：A\n阶段：draft\n待处理修改：0 条\n\n[1] 一\n\n[2] 二', duration: 0.01 })
  assert.equal(m.state.status.text.textContent, '思考中…')
  m.ev('abort.completed')
  assert.equal(m.state.status.text.textContent, '已停止')
  assert.equal(m.state.status.el.dataset.end, 'stopped')
  assert.equal([...m.c.timeouts.values()][0].ms, END_HOLD_MS.stopped)
})

test('#35 运行态：运行态条上的「停止」与输入区停止键同一动作；结束后它隐藏', () => {
  const m = load()
  m.setRunning(true)
  assert.equal(m.state.status.stopBtn.hidden, false)
  m.state.status.stopBtn.click()
  assert.equal(m.calls.stops, 1)
  m.ev('run.failed', { error: 'boom' })
  assert.equal(m.state.status.text.textContent, '运行失败')
  assert.equal(m.state.status.stopBtn.hidden, true)
})

test('#35 运行态：主模型失败改用备用模型时不收尾（仍在跑），备用的 run.started 回到「思考中」', () => {
  const m = load({ fallback: true })
  m.setRunning(true); m.ev('run.started')
  m.state.pending = { agent: 'hermes', fellBack: false, tools: 0 }
  m.ev('run.failed', { error: 'upstream 502' })
  assert.deepEqual(m.calls.fallback, ['报错：upstream 502'], 'tryFallback 语义不变')
  assert.equal(m.state.status.el.hidden, false)
  assert.equal(m.c.intervals.size, 1, '还在计时')
  m.ev('run.started')
  assert.equal(m.state.status.text.textContent, '思考中…')
  m.ev('run.completed', { output: 'ok' })
  assert.equal(m.state.status.text.textContent, '已完成', '备用跑完按成功收尾（不是上一条的「运行失败」）')
})

test('#35 运行态：没收到结束事件（如发送报错）收尾为「已结束」；收尾停留期间又开一轮，不会被上一轮的隐藏定时藏掉', () => {
  const m = load()
  m.setRunning(true)
  m.setRunning(false) // sendNow 的 catch：发送报错，没有 run.* 事件
  assert.equal(m.state.status.text.textContent, '已结束')
  assert.equal(m.state.status.el.dataset.end, 'ended')
  m.setRunning(true) // 紧接着重发
  assert.equal(m.c.timeouts.size, 0, '上一轮的隐藏定时取消了')
  m.c.fire()
  assert.equal(m.state.status.el.hidden, false, '新一轮仍显示')
  assert.equal(m.state.status.text.textContent, '思考中…')
  m.ev('run.failed', { error: 'x' })
  assert.equal([...m.c.timeouts.values()][0].ms, 3000, '失败停留 3 秒')
})

test('#35 运行态：空回复改用备用模型后，备用这一轮没收到结束事件就收尾时写「已结束」，不沿用主模型那条「已完成」', () => {
  const m = load({ fallback: true, emptyReply: true })
  m.setRunning(true); m.ev('run.started')
  m.state.pending = { agent: 'hermes', fellBack: false, tools: 0 }
  m.ev('run.completed', { output: '' })
  assert.deepEqual(m.calls.fallback, ['空回复'], '空回复走备用模型（语义不变）')
  assert.equal(m.state.running, true)
  m.ev('run.started') // 备用这一轮受理
  m.setRunning(false) // 备用这一轮发送报错（tryFallback 收尾），没有 run.* 事件
  assert.equal(m.state.status.text.textContent, '已结束')
})

test('#35 运行态：空回复转备用模型、备用在受理前就失败（resolveApiMode / chat.prepare 抛错）→ 不显示绿色「已完成」', () => {
  const m = load({ fallback: true, emptyReply: true })
  m.setRunning(true); m.ev('run.started')
  m.state.pending = { agent: 'hermes', fellBack: false, tools: 0 }
  m.ev('run.completed', { output: '' }) // 主模型空回复
  assert.deepEqual(m.calls.fallback, ['空回复'])
  assert.notEqual(m.state.status.trace.end, 'done', '主模型这条 run.completed 不算完成')
  m.setRunning(false) // tryFallback 的 catch：备用没受理（没有 run.started）就收尾
  assert.notEqual(m.state.status.text.textContent, '已完成')
  assert.notEqual(m.state.status.el.dataset.end, 'done')
  assert.equal(m.state.status.text.textContent, '已结束')
})

test('#35 运行态：主模型报错转备用，备用受理（run.started）后没收到结束事件就收尾 → 「已结束」，不沿用主模型的「运行失败」', () => {
  const m = load({ fallback: true })
  m.setRunning(true); m.ev('run.started')
  m.state.pending = { agent: 'hermes', fellBack: false, tools: 0 }
  m.ev('run.failed', { error: 'upstream 502' })
  assert.equal(m.state.status.trace.end, 'failed')
  m.ev('run.started') // 备用这一轮受理：失败标记属于主模型，清掉
  m.setRunning(false)
  assert.equal(m.state.status.text.textContent, '已结束')
})

// ---------- 用例 2：思考块默认收起，展开后追加仍保持展开 ----------
test('#35 思考块：默认收起；点开后后续 reasoning.delta / message.delta 都不把它收回去；思考不进助手气泡', () => {
  const m = load()
  m.setRunning(true); m.ev('run.started')
  m.ev('reasoning.delta', { delta: 'Just ' })
  m.ev('reasoning.delta', { delta: 'read the doc.' })
  const [t] = m.thinks()
  assert.ok(t, '有思考块')
  const [head, body] = t.childNodes
  assert.equal(body.hidden, true, '默认收起')
  assert.equal(head.getAttribute('aria-expanded'), 'false')
  assert.equal(t.dataset.open, 'false')
  assert.equal(body.textContent, 'Just read the doc.')
  head.click()
  assert.equal(body.hidden, false)
  assert.equal(head.getAttribute('aria-expanded'), 'true')
  m.ev('reasoning.delta', { delta: ' Then answer.' })
  assert.equal(body.hidden, false, '展开后再来增量：仍展开（用户明确要求）')
  assert.equal(t.dataset.open, 'true')
  assert.equal(body.textContent, 'Just read the doc. Then answer.')
  m.c.tick()
  assert.equal(body.hidden, false, '每秒刷新也不改展开状态')
  m.ev('message.delta', { delta: '答复' })
  assert.equal(body.hidden, false, '正文开始流：仍展开')
  m.ev('run.completed', { output: '答复' })
  assert.equal(body.hidden, false, '结束：仍展开')
  head.click()
  assert.equal(body.hidden, true, '可收拢')
  const bubble = m.nodes().find(n => n.cls === 'gd-msg assistant ')
  assert.equal(bubble.dataset.raw, '答复', '思考内容不进 bubble.dataset.raw')
  assert.ok(!m.nodes().some(n => n.cls.startsWith('gd-msg assistant') && /Just/.test(n.dataset.raw)), '思考不混进正文气泡')
  assert.match(head.text, /思考过程 · \d+ 秒/, '结束后标题「思考过程 · N 秒」')
})

test('#35 思考块：标题流式时「思考中 · N 秒」并随计时刷新；同一轮工具之后的新思考块沿用用户上次的展开选择', () => {
  const m = load()
  m.setRunning(true); m.ev('run.started')
  m.ev('reasoning.delta', { delta: 'a' })
  const [t1] = m.thinks()
  assert.match(t1.childNodes[0].text, /^›思考中 · 不到 1 秒$/)
  m.c.tick(); m.c.tick()
  assert.match(t1.childNodes[0].text, /思考中 · 2 秒/)
  t1.childNodes[0].click()
  m.ev('tool.started', { name: 'gongwen-desk__get_udocument', tool_call_id: 'c1' })
  assert.match(t1.childNodes[0].text, /思考过程 · 2 秒/, '工具开始：上一段思考收尾')
  m.ev('tool.completed', { name: 'gongwen-desk__get_udocument', tool_call_id: 'c1', output: 'x' })
  m.ev('reasoning.delta', { delta: 'b' })
  const t2 = m.thinks()[1]
  assert.ok(t2 && t2 !== t1, '工具之后另起一块（按先后顺序排在工具行后面）')
  assert.equal(t2.childNodes[1].hidden, false, '沿用本轮展开选择')
  const fresh = load()
  fresh.setRunning(true); fresh.ev('reasoning.delta', { delta: 'z' })
  assert.equal(fresh.thinks()[0].childNodes[1].hidden, true, '新一轮默认收起')
})

test('#35 思考块：正文开始流（message.delta）即收尾——标题变「思考过程」、秒数不再走；之后的思考另起一块', () => {
  const m = load()
  m.setRunning(true); m.ev('run.started')
  m.ev('reasoning.delta', { delta: 'a' })
  m.c.tick(); m.c.tick()
  const [t1] = m.thinks()
  m.ev('message.delta', { delta: '正文' })
  const head = t1.childNodes[0]
  assert.match(head.text, /思考过程 · 2 秒/)
  assert.doesNotMatch(head.text, /思考中/)
  m.c.tick(); m.c.tick()
  assert.match(head.text, /思考过程 · 2 秒/, '秒数不再增长')
  m.ev('reasoning.delta', { delta: 'b' })
  assert.equal(m.thinks().length, 2, '再来思考另起一块，不续进旧块')
  assert.equal(t1.childNodes[1].textContent, 'a')
})

test('#35 思考块：宿主没发 reasoning.delta 时不画空框', () => {
  const m = load()
  m.setRunning(true); m.ev('run.started'); m.ev('message.delta', { delta: 'hi' }); m.ev('run.completed', { output: 'hi' })
  assert.equal(m.thinks().length, 0)
})

// ---------- 用例 3：计时器不泄漏 ----------
test('#35 计时器：结束、切稿（停放）、页面卸载都清掉 interval', async () => {
  const m = load()
  m.setRunning(true)
  const id = [...m.c.intervals.keys()][0]
  m.ev('run.completed', { output: '' })
  assert.deepEqual(m.c.cleared, [id], '结束清表')

  // 切稿：这一轮还在跑 → 运行态条停表并立即隐藏，记录随对话栏停放
  const p = load()
  p.state.live = { sessionId: 'sA', closed: false, close() { this.closed = true }, run: async () => {} }
  p.state.liveSession = 'sA'
  p.setRunning(true); p.ev('run.started')
  p.c.tick(); p.c.tick()
  p.ev('reasoning.delta', { delta: 'think' })
  const t0 = p.state.status.trace.t0
  p.parkChat('B')
  assert.equal(p.c.intervals.size, 0, '切走：停表')
  assert.equal(p.state.status.el.hidden, true, '切走：运行态条隐藏')
  assert.equal(p.state.status.trace, null)
  const parked = p.state.chats.find('A')
  assert.equal(parked.trace.t0, t0, '这一轮的记录随对话栏停放')
  // 后台这一轮继续来思考增量：画进停放的节点（不进当前对话栏）
  p.ev('reasoning.delta', { delta: ' more' })
  assert.equal(parked.trace.blocks[0].text, 'think more', '停放期间的增量记进停放的记录')
  // 切回 A：同一会话取回，运行态接着显示、计时从原开始时刻接着算
  p.state.id = 'A'
  await p.openChat()
  assert.equal(p.state.status.trace?.t0, t0)
  assert.equal(p.state.status.el.hidden, false)
  assert.equal(p.c.intervals.size, 1, '切回：重新计时')
  p.c.tick()
  assert.equal(p.state.status.secs.textContent, '已用 3 秒', '按原开始时刻算')

  // 卸载：dispose 清表与隐藏定时
  const tk = newStatus(clock())
  tk.running(true)
  const taken = tk.take()
  assert.equal(tk.ticking, false, 'take 本身停表（不靠随后的 setRunning(false)）')
  assert.equal(tk.el.hidden, true)
  assert.ok(taken && !taken.closed)
  const s = newStatus(clock())
  s.running(true)
  s.dispose()
  assert.equal(s.ticking, false)
  const s2c = clock(); const s2 = newStatus(s2c)
  s2.running(true); s2.running(false)
  assert.equal(s2c.timeouts.size, 1)
  s2.dispose()
  assert.equal(s2c.timeouts.size, 0, '卸载时隐藏定时也清掉')
  assert.match(src.slice(src.indexOf('  return async () => {\n    state.disposed = true')), /state\.status\?\.dispose\(\)/, '页面卸载接线')
})

test('#35 停放：后台这一轮的思考增量进停放的节点，不进当前对话栏', async () => {
  const m = load()
  m.state.live = { sessionId: 'sA', closed: false, close() { this.closed = true }, run: async () => {} }
  m.state.liveSession = 'sA'
  m.setRunning(true); m.ev('run.started')
  m.parkChat('B')
  m.state.chatDoc = 'B'
  m.chatEl.replaceChildren()
  const before = m.nodes().length
  m.ev('reasoning.delta', { delta: '后台思考' }) // docId=A，对话栏现在是 B → parkedEvent
  assert.equal(m.nodes().length, before, '当前对话栏不变')
  const p = m.state.chats.find('A')
  assert.ok(p.nodes.some(n => n.cls === 'gd-think' && n.childNodes[1].textContent === '后台思考'))
  m.ev('tool.started', { name: 'gongwen-desk__get_udocument', tool_call_id: 'g1' })
  m.ev('tool.completed', { name: 'gongwen-desk__get_udocument', tool_call_id: 'g1', output: '稿件：A\n待处理修改：0 条\n\n[1] 一', duration: 0.01 })
  const tl = p.nodes.find(n => n.cls.startsWith('gd-msg tool'))
  assert.equal(tl.dataset.state, 'ok', '后台工具条目同样补结果')
  assert.equal(tl.text, '✓读取稿件')
  assert.equal(m.nodes().length, before, '当前对话栏仍不变')
})

// ---------- 工具条目 ----------
test('#35 工具条目：tool.started 画一行名称（进行中），tool.completed 变 ✓——不显示结果摘要与耗时', () => {
  const m = load()
  m.setRunning(true); m.ev('run.started')
  m.state.pending = { tools: 0 }
  m.ev('tool.started', { name: 'gongwen-desk__get_udocument', tool_call_id: 'c1' })
  const [line] = m.tools()
  assert.equal(line.dataset.state, 'run')
  assert.equal(line.text, '读取稿件', '进行中：只有名称（图标是 CSS 转圈，不放字符）')
  assert.equal(line.attrs['aria-busy'], 'true')
  assert.equal(m.state.pending.tools, 1, '#21 计数语义不变')
  m.ev('tool.completed', { name: 'gongwen-desk__get_udocument', tool_call_id: 'c1', output: '稿件：A（A）\n阶段：draft\nbody_hash：h\n待处理修改：0 条\n\n[标题] # A\n\n[1] 一、基本情况\n\n[2] 本月共组织检查4次。', duration: 0.01 })
  assert.equal(line.dataset.state, 'ok')
  assert.equal(line.text, '✓读取稿件', '完成：只有 ✓ 与名称——没有结果摘要、没有耗时、没有原始工具名')
  assert.equal(line.title, '', '成功的结果原文不上屏、也不进悬停')
  assert.equal(line.attrs['aria-busy'], 'false')
  // #21：工具开始把正文气泡截断，之后的正文另起一个气泡（排在工具条目之后）
  m.ev('message.delta', { delta: '读完了。' })
  m.ev('tool.started', { name: 'gongwen-desk__propose_uchanges' })
  m.ev('message.delta', { delta: '已提交。' })
  const order = m.nodes().map(n => (n.cls.startsWith('gd-msg tool') ? `tool:${n.dataset.tool}` : `${n.cls.trim()}:${n.dataset.raw}`))
  assert.deepEqual(order.slice(-3), ['gd-msg assistant:读完了。', 'tool:propose_changes', 'gd-msg assistant:已提交。'])
  // 宿主没给 tool_call_id 时按最近一条同名找行
  m.ev('tool.completed', { name: 'gongwen-desk__propose_uchanges', output: '已提交第 2 轮修改，共 1 条。', duration: 1.5 })
  assert.equal(m.tools().at(-1).dataset.state, 'ok')
  assert.equal(m.tools().at(-1).text, '✓提交修改')
})

test('#35 工具条目：同名紧挨着连续调用合并成一行 ×N；被拒（【…未提交】）与 tool.failed 标红，不另刷一行', () => {
  const m = load()
  m.setRunning(true)
  m.state.pending = { tools: 0 }
  const P = 'gongwen-desk__propose_uchanges'
  m.ev('tool.started', { name: P, tool_call_id: 'p1' })
  m.ev('tool.completed', { name: P, tool_call_id: 'p1', output: '【正文已变化，修改未提交】请重新读取。', duration: 0.02 })
  m.ev('tool.started', { name: P, tool_call_id: 'p2' })
  assert.equal(m.tools().length, 1, '紧挨着的同名调用合并')
  assert.equal(m.state.pending.tools, 2, '合并显示，计数照数')
  const [line] = m.tools()
  assert.equal(line.text, '提交修改 ×2')
  m.ev('tool.completed', { name: P, tool_call_id: 'p2', output: '已提交第 1 轮修改，共 2 条，等待用户在修改条上逐条接受或拒绝。正文尚未改变。', duration: 0.05 })
  assert.equal(line.dataset.state, 'fail', '这一行里有过一次被拒：保留红色')
  assert.ok(line.classList.contains('fail'))
  assert.equal(line.text, '✗提交修改 ×2未成功')
  // 中间隔了别的节点（正文）就不合并
  m.ev('message.delta', { delta: '好' })
  m.ev('tool.started', { name: 'gongwen-desk__get_udocument', tool_call_id: 'g1' })
  m.ev('tool.failed', { name: 'gongwen-desk__get_udocument', tool_call_id: 'g1', error: 'timeout' })
  const lines = m.tools()
  assert.equal(lines.length, 2, 'tool.failed 标在原行上，不另刷一行')
  assert.equal(lines[1].dataset.state, 'fail')
  assert.equal(lines[1].text, '✗读取稿件未成功', '失败：只说没成功')
  assert.equal(lines[1].title, '失败：timeout', '原因放悬停')
  // 没有对应的开始行（只收到失败）：照旧画一行失败
  m.ev('tool.failed', { name: 'x', tool_call_id: 'zz', error: 'e' })
  assert.equal(m.tools().length, 3)
  assert.equal(m.tools()[2].cls, 'gd-msg tool fail')
  assert.equal(m.tools()[2].textContent, 'x 未成功', '不把原始报错念给用户')
})

test('#35 工具条目：没在跑（无当前一轮、或这一轮已收尾）时退回旧的纯文字行', () => {
  const m = load()
  m.ev('tool.started', { name: 'gongwen-desk__get_udocument' })
  const [line] = m.tools()
  assert.equal(line.textContent, '调用 get_document')
  assert.equal(line.dataset.state, undefined)
  m.setRunning(true); m.ev('run.completed', { output: 'ok' })
  m.ev('tool.started', { name: 'gongwen-desk__search_ulocal' }) // 收尾后迟到的事件
  assert.equal(m.tools().at(-1).textContent, '调用 search_local')
  assert.equal(m.tools().at(-1).dataset.state, undefined)
})

test('#35 工具条目：按 tool_call_id 认行；同名但中间隔了别的节点不合并', () => {
  const m = load()
  m.setRunning(true)
  m.ev('tool.started', { name: 'gongwen-desk__get_udocument', tool_call_id: 'a1' })
  m.ev('tool.started', { name: 'gongwen-desk__search_ulocal', tool_call_id: 'b1' })
  m.ev('tool.completed', { name: 'gongwen-desk__get_udocument', tool_call_id: 'a1', output: '稿件：A\n\n[1] x', duration: 0.01 })
  const [a, b] = m.tools()
  assert.equal(a.dataset.state, 'ok', '先开始的那一行按 id 补上结果')
  assert.equal(b.dataset.state, 'run', '后开始的还在跑')
  m.ev('tool.completed', { name: 'gongwen-desk__search_ulocal', tool_call_id: 'b1', output: '没有找到「x」。', duration: 0.2 })
  m.ev('message.delta', { delta: '再查一次' })
  m.ev('tool.started', { name: 'gongwen-desk__search_ulocal', tool_call_id: 'b2' })
  assert.equal(m.tools().length, 3, '隔了一段正文：另起一行')
  assert.doesNotMatch(m.tools()[1].text, /×2/)
})

// ---------- 纯函数 ----------
test('#35 runstatus：phaseText / endKind / toolSummary / secsText', () => {
  assert.equal(phaseText('thinking'), '思考中…')
  assert.equal(phaseText('generating'), '生成中…')
  assert.equal(phaseText('tool', 'search_local'), '调用工具：检索本地资料')
  assert.equal(phaseText('tool', 'some_other_tool'), '调用工具：some_other_tool')
  assert.equal(phaseText('tool'), '调用工具：工具')
  assert.deepEqual(['run.completed', 'run.failed', 'abort.completed', 'abort.timeout', 'run.stopped', 'run.cancelled', 'message.delta'].map(endKind), ['done', 'failed', 'stopped', 'stopped', 'stopped', 'stopped', ''])
  assert.deepEqual(toolSummary('get_document', '稿件：X\n待处理修改：3 条\n\n[1] a\n\n[2] b\n\n[3] c'), { ok: true, text: '已读取 3 段，待处理修改 3 条' })
  assert.deepEqual(toolSummary('propose_changes', '【已定稿，修改未提交】本稿已定稿。'), { ok: false, text: '【已定稿，修改未提交】本稿已定稿' })
  assert.equal(toolSummary('search_local', 'x'.repeat(100)).text, `${'x'.repeat(80)}…`)
  assert.equal(toolSummary('propose_changes', '已提交第 1 轮修改，共 1 条。正文尚未改变。\n第二行').text, '已提交第 1 轮修改，共 1 条。正文尚未改变', '只取首行、去掉句末句号（后面要拼「 · 耗时」）')
  assert.deepEqual(toolSummary('search_local', { hits: 1 }), { ok: true, text: '{"hits":1}' })
  assert.deepEqual(toolSummary('get_document', null), { ok: true, text: '' })
  assert.equal(secsText(2999), '2 秒')
  assert.deepEqual(END_HOLD_MS, { done: 800, failed: 3000, stopped: 2000, ended: 800 }, '结束后停留：成功 <1 秒，失败 3 秒、停止 2 秒')
  assert.equal(secsText(-5), '0 秒')
})

test('#35 RunTrace：已收尾的一轮不再接事件；put 不接已收尾的记录', () => {
  const c = clock(); const s = newStatus(c)
  s.running(true); s.running(false)
  const tr = s.trace
  s.event({ event: 'message.delta', delta: 'x' }, () => {})
  assert.equal(tr.phase, 'thinking', '收尾后的事件不改阶段')
  s.put(new RunTrace({ h, now: c.now }))
  const closed = new RunTrace({ h, now: c.now }); closed.closed = true
  const s2 = newStatus(c); s2.put(closed)
  assert.equal(s2.trace, null)
  s.running(true)
  assert.notEqual(s.trace, tr, '下一轮另起记录')
})

// ---------- 布局 ----------
test('#35 布局：运行态条在对话区与输入区之间，只有阶段文字是 role=status 播报区（秒数不在里面）；setRunning 接到它', () => {
  const pane = slice("  const chatPane = h('div', { class: 'gd-chat-pane'", '  const right = h(')
  assert.match(pane, /chatEl,\n\s+state\.status\.el,\n\s+h\('div', \{ class: 'gd-composer-wrap' \}/)
  const s = newStatus(clock())
  assert.equal(s.el.attrs.role, undefined, '整条不是播报区（秒数每秒变，不能每秒读）')
  assert.equal(s.el.attrs['aria-live'], undefined)
  assert.equal(s.text.attrs.role, 'status', '阶段文字是播报区')
  assert.equal(s.text.attrs['aria-live'], 'polite')
  assert.equal(s.secs.attrs['aria-live'], undefined)
  assert.equal(s.secs.attrs.role, undefined)
  assert.match(slice('  function setRunning(on) {', '  // #15 每个 Agent'), /state\.status\?\.running\(on\)/)
})

// ---------- 工具显示精简：只有名称与成没成 ----------
test('工具显示：工具自己报的错（输出是 {"error": …}）标成未成功，原文不上屏；用户贴的那两行现在各只剩一个名称', () => {
  const m = load()
  m.setRunning(true); m.ev('run.started')
  m.state.pending = { tools: 0 }
  m.ev('tool.started', { name: 'mcp__gongwen_desk__gongwen_desk__get_udocument', tool_call_id: 'a' })
  m.ev('tool.completed', { name: 'mcp__gongwen_desk__gongwen_desk__get_udocument', tool_call_id: 'a', output: '{', duration: 0 })
  m.ev('tool.started', { name: 'tool_call', tool_call_id: 'b', arguments: {} })
  m.ev('tool.completed', { name: 'tool_call', tool_call_id: 'b', output: '{"error": "tool_call calls[0] requires a \'name\'"}', duration: 0 })
  const [a, b] = m.tools()
  assert.equal(a.text, '✓读取稿件')
  assert.equal(b.dataset.state, 'fail')
  assert.equal(b.text, '✗调用工具未成功')
  for (const l of [a, b]) assert.doesNotMatch(l.text, /\{|error|秒|get_document/)
})

test('工具显示：toolNameOf 拆开 tool_call 的包装；toolText 取中文名；outputFailed 只认对象里的 error', () => {
  assert.equal(toolNameOf({ name: 'tool_call', arguments: { calls: [{ name: 'mcp__gongwen_desk__gongwen_desk__search_ulocal', arguments: {} }] } }), 'search_local')
  assert.equal(toolNameOf({ name: 'tool_call', arguments: JSON.stringify({ calls: [{ name: 'web_search' }, { name: 'web_search' }] }) }), 'web_search')
  assert.equal(toolNameOf({ name: 'tool_call', arguments: { calls: [{ name: 'a' }, { name: 'b' }] } }), 'tool_call', '包了不同的工具：就叫调用工具')
  for (const args of [undefined, {}, '{', { calls: [{}] }]) assert.equal(toolNameOf({ name: 'tool_call', arguments: args }), 'tool_call')
  assert.equal(toolNameOf({ name: 'gongwen-desk__get_udocument', arguments: { calls: [{ name: 'x' }] } }), 'get_document', '不是 tool_call 就不看参数')
  assert.deepEqual(['get_document', 'tool_call', 'tool_search', 'whatever', ''].map(toolText), ['读取稿件', '调用工具', '查找工具', 'whatever', '工具'])
  assert.equal(outputFailed('{"error": "x"}'), true)
  assert.equal(outputFailed({ error: 'x' }), true)
  for (const v of ['稿件：A', '{', '{"hits":1}', '{"error":""}', null, undefined, ['error'], 'error: x']) assert.equal(outputFailed(v), false, JSON.stringify(v))
})

test('工具显示：进行中有转圈与流光、条目淡入、完成图标弹一下；减少动效时全部停掉', async () => {
  const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\.gd-msg\.tool\[data-state=run\] \.gd-tool-ic \{[^}]*animation: gd-spin \.8s linear infinite/)
  assert.match(css, /\.gd-msg\.tool\[data-state=run\] \.gd-tool-n \{[^}]*animation: gd-sheen 1\.6s linear infinite/)
  assert.match(css, /\.gd-msg\.tool\[data-state\] \{[^}]*animation: gd-rise/)
  assert.match(css, /\.gd-msg\.tool\[data-state=ok\] \.gd-tool-ic \{[^}]*animation: gd-pop/)
  for (const k of ['gd-spin', 'gd-sheen', 'gd-pop', 'gd-rise', 'gd-ripple']) assert.match(css, new RegExp(`@keyframes ${k} `))
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.gd-runbar, \.gd-think, \.gd-msg\.tool\[data-state\], \.gd-msg\.tool \.gd-tool-ic, \.gd-msg\.tool \.gd-tool-n \{ animation: none !important; \}/)
})
