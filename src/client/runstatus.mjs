/**
 * #35 对话运行态、思考框与工具调用条目（纯模块：DOM 构造函数 h 与时钟由调用方注入，便于单测）。
 *
 * 宿主会话通道的事件（隔离宿主真机实测，docs/evidence/todo35-log-events.json，宿主自带运行时 · qwen4-max / ark-code-latest；Hermes 下同名事件）：
 *   run.started → reasoning.delta{delta} ×N → tool.started{name, tool_call_id, arguments} → tool.completed{name, tool_call_id,
 *   output, duration(秒)} → reasoning.delta ×N → message.delta{delta} ×N → run.completed{output}；
 *   点停止为 abort.started → abort.completed / abort.timeout（#21）。
 *
 * - 运行态条（RunStatus）：发送即出现「思考中… · 已用 N 秒」，随事件切到「调用工具：<名>」「生成中…」；每秒刷新秒数；
 *   结束后短暂显示结果（已完成 END_HOLD_MS.done 毫秒内消失，失败 / 停止停留稍久）再隐藏。
 * - 思考框：reasoning.delta 画成对话里的折叠块，默认收起；展开与否记在块自己的 open 上（以及本轮 thinkOpen：
 *   同一轮后面的思考块沿用用户最后一次的选择），流式追加只改正文与标题秒数、从不改 open。思考内容不进助手气泡。
 * - 工具条目：一行只有「状态图标 + 名称」——进行中是转圈、名称带流光（看得出没中断），完成变 ✓，没成功变 ✗ 并标「未成功」；
 *   结果原文、参数、耗时都不显示（用户原话：「就显示工具名称，以及让用户知道没有中断就可以了」），失败原因只放悬停。
 *   同名工具紧挨着连续调用时合并成一行计数（×N），不刷重复行。
 */
import { toolLabel } from './format.mjs'

export const RUN_PHASE = { thinking: '思考中…', generating: '生成中…' }
export const RUN_END = { done: '已完成', failed: '运行失败', stopped: '已停止', ended: '已结束' }
/** 结束后运行态条停留多久再隐藏（毫秒）：成功 <1 秒淡出；失败 / 停止多留一会儿让人看清。 */
export const END_HOLD_MS = { done: 800, failed: 3000, stopped: 2000, ended: 800 }
export const TICK_MS = 1000
/** 本插件四个工具的中文名（工具名本身照样显示，便于对照日志）。 */
export const TOOL_TEXT = { get_document: '读取稿件', propose_changes: '提交修改', search_local: '检索本地资料', submit_review: '提交核实清单', tool_search: '查找工具', tool_call: '调用工具', tool_describe: '查看工具说明', read_file: '读取文件', search_files: '搜索文件', web_search: '联网搜索', web_extract: '读取网页' }
/** 给人看的工具名：有中文名用中文名，否则原名；都没有就叫「工具」。 */
export const toolText = name => TOOL_TEXT[name] || name || '工具'

/**
 * 事件里的工具名。Hermes 把延迟加载的工具包在 tool_call 里调（arguments.calls[].name 才是真名）：
 * 只包了一个（或几个同名）时显示里面那个，否则就是 tool_call 本身。arguments 可能是对象也可能是 JSON 字符串。
 */
export function toolNameOf(ev) {
  const name = toolLabel(ev?.name || ev?.tool_name || ev?.tool || ev?.toolName || '')
  if (name !== 'tool_call') return name
  let args = ev?.arguments ?? ev?.args ?? ev?.input
  if (typeof args === 'string') { try { args = JSON.parse(args) } catch { args = null } }
  const inner = [...new Set((Array.isArray(args?.calls) ? args.calls : []).map(c => toolLabel(c?.name || '')).filter(Boolean))]
  return inner.length === 1 ? inner[0] : name
}
/** 工具自己报的错（输出是 {"error": …}）：事件叫 tool.completed，但这次调用没成功。 */
export function outputFailed(output) {
  let v = output
  if (typeof v === 'string') { if (!/^\s*\{/.test(v)) return false; try { v = JSON.parse(v) } catch { return false } }
  return Boolean(v && typeof v === 'object' && !Array.isArray(v) && v.error)
}

/** 整数秒（向下取整，不为负）。 */
export const secs = ms => Math.max(0, Math.floor(ms / 1000))
export const secsText = ms => `${secs(ms)} 秒`

/** 运行态条上的阶段文字。 */
export function phaseText(phase, tool = '') {
  if (phase === 'tool') return `调用工具：${toolText(tool)}`
  return RUN_PHASE[phase] || RUN_PHASE.thinking
}

/** 事件类型 → 这一轮怎么结束的（不是结束事件返回空串）。停止在会话通道上是 abort.completed / abort.timeout（#21）。 */
export function endKind(type) {
  if (type === 'run.completed') return 'done'
  if (type === 'run.failed') return 'failed'
  if (type === 'run.stopped' || type === 'run.cancelled' || type === 'abort.completed' || type === 'abort.timeout') return 'stopped'
  return ''
}

const callIdOf = ev => String(ev?.tool_call_id || ev?.callId || ev?.call_id || '')
const outputText = out => (typeof out === 'string' ? out : out === null || out === undefined ? '' : JSON.stringify(out))

/**
 * 工具结果的一句话摘要。拒绝文案（以【…未提交】开头，见 server/repo.mjs REFUSAL_MARK）算失败；
 * get_document 的正文很长，只报段数与待处理修改数。
 */
export function toolSummary(name, output) {
  const text = outputText(output)
  const refused = /^【[^】]*未提交】/.test(text)
  if (name === 'get_document' && !refused && /^稿件：/.test(text)) {
    const paras = (text.match(/^\[\d+\]/gm) || []).length
    const pend = /待处理修改：(\d+) 条/.exec(text)
    return { ok: true, text: `已读取 ${paras} 段${pend ? `，待处理修改 ${pend[1]} 条` : ''}` }
  }
  // 句末句号去掉：后面还要拼「 · 耗时」
  const first = (text.split('\n').map(s => s.trim()).find(Boolean) || '').replace(/。$/, '')
  return { ok: !refused, text: first.length > 80 ? `${first.slice(0, 80)}…` : first }
}

/** 一轮运行的过程记录：阶段、开始时刻、思考块、工具条目。切稿时随对话栏停放（chatcache 条目的 trace）。 */
export class RunTrace {
  constructor({ h, now = () => Date.now() }) {
    this.h = h
    this.now = now
    this.t0 = now()
    this.phase = 'thinking'
    this.tool = ''
    this.end = '' // done / failed / stopped：最近一个结束事件（备用模型重试的 run.started 会清掉）
    this.closed = false // 运行态条已收尾（setRunning(false)）
    this.think = null // 正在流的思考块
    this.blocks = []
    this.thinkOpen = false // 本轮用户最后一次对思考块的选择；新块沿用（默认收起）
    this.calls = new Map() // tool_call_id → 工具条目
    this.lastTool = null
  }

  /** 事件 → 阶段；reasoning.delta 画进思考块（append 把新节点放进对话）。工具条目由调用方按 toolStart/toolLine/toolDone 处理。 */
  event(ev, append) {
    const type = String(ev?.event || '')
    if (type === 'run.started' || type === 'run.accepted') { this.end = ''; this.phase = 'thinking'; this.tool = '' }
    else if (type === 'reasoning.delta' && typeof ev.delta === 'string') { this.phase = 'thinking'; this.reason(ev.delta, append) }
    else if (type === 'message.delta') { this.phase = 'generating'; this.closeThink() }
    else if (type === 'tool.started' || type === 'tool.start') { this.phase = 'tool'; this.tool = toolNameOf(ev) || '工具'; this.closeThink() }
    else if (type === 'tool.completed' || type === 'tool.failed') { this.phase = 'thinking'; this.tool = '' }
    const k = endKind(type)
    if (k) { this.end = k; this.closeThink() }
  }

  reason(delta, append) {
    if (!this.think) {
      const h = this.h
      const t = { t0: this.now(), t1: 0, open: this.thinkOpen, text: '' }
      t.label = h('span', { class: 'gd-think-t' })
      t.head = h('button', { type: 'button', class: 'gd-think-head', 'data-act': 'think-toggle', 'aria-expanded': 'false', onclick: () => this.toggle(t) }, h('span', { class: 'gd-think-chev', text: '›' }), t.label)
      t.body = h('div', { class: 'gd-think-body', 'data-role': 'think-body' })
      t.el = h('div', { class: 'gd-think', 'data-role': 'think' }, t.head, t.body)
      this.think = t
      this.blocks.push(t)
      if (append) append(t.el)
    }
    const t = this.think
    t.text += delta
    t.body.textContent = t.text
    this.paint(t)
  }

  /** 用户点思考块标题：只在这里改 open。 */
  toggle(t) {
    t.open = !t.open
    this.thinkOpen = t.open
    this.paint(t)
  }

  /** 按块自己的 open 画；流式追加也走这里，所以追加不会把用户展开的块收回去。 */
  paint(t) {
    const live = t === this.think && !t.t1
    const ms = (t.t1 || this.now()) - t.t0
    t.label.textContent = `${live ? '思考中' : '思考过程'} · ${ms < 1000 ? '不到 1 秒' : secsText(ms)}`
    t.el.dataset.open = String(t.open)
    t.head.setAttribute('aria-expanded', String(t.open))
    t.body.hidden = !t.open
  }

  closeThink() {
    const t = this.think
    if (!t) return
    t.t1 = this.now()
    this.think = null
    this.paint(t)
  }

  /** 每秒刷新：正在流的思考块标题秒数。 */
  tick() { if (this.think) this.paint(this.think) }

  /** tool.started：紧挨着的上一条就是同名工具条目时合并计数，返回 true（调用方不再新画一行）。 */
  toolStart(ev, lastNode) {
    const name = toolNameOf(ev)
    const prev = this.lastTool
    if (!prev || prev.name !== name || !lastNode || prev.el !== lastNode) return false
    prev.count++
    prev.pending++
    const id = callIdOf(ev)
    if (id) this.calls.set(id, prev)
    this.paintTool(prev)
    return true
  }

  /** tool.started 新画的一行：把 addMsg 画好的纯文字行换成「图标 + 中文名 + 工具名 + 结果」结构。 */
  toolLine(el, ev) {
    const h = this.h
    const name = toolNameOf(ev)
    const line = { el, name, count: 1, pending: 1, failed: false, summary: '', duration: null }
    el.textContent = ''
    line.icon = h('span', { class: 'gd-tool-ic', 'aria-hidden': 'true' })
    line.label = h('span', { class: 'gd-tool-n' })
    line.result = h('span', { class: 'gd-tool-r' })
    el.append(line.icon, line.label, line.result)
    el.dataset.tool = name
    const id = callIdOf(ev)
    if (id) this.calls.set(id, line)
    this.lastTool = line
    this.paintTool(line)
    return line
  }

  lineFor(ev) {
    const id = callIdOf(ev)
    if (id && this.calls.has(id)) return this.calls.get(id)
    const name = toolNameOf(ev)
    return this.lastTool && this.lastTool.name === name ? this.lastTool : null
  }

  /** tool.completed：补结果摘要与耗时。找不到对应的行返回 false。 */
  toolDone(ev) {
    const line = this.lineFor(ev)
    if (!line) return false
    const out = ev.output ?? ev.result ?? ev.preview
    const s = toolSummary(line.name, out)
    line.pending = Math.max(0, line.pending - 1)
    if (!s.ok || outputFailed(out)) line.failed = true
    line.summary = s.text
    line.duration = typeof ev.duration === 'number' ? ev.duration : null
    this.paintTool(line)
    return true
  }

  /** tool.failed：把这一行标红并写原因（返回 false＝没有对应的行，调用方照旧另画一行失败）。 */
  toolFail(ev) {
    const line = this.lineFor(ev)
    if (!line) return false
    line.pending = Math.max(0, line.pending - 1)
    line.failed = true
    line.summary = `失败：${String(ev.error || '').slice(0, 200)}`
    this.paintTool(line)
    return true
  }

  paintTool(line) {
    const state = line.pending ? 'run' : line.failed ? 'fail' : 'ok'
    line.el.dataset.state = state
    line.el.classList?.toggle?.('fail', line.failed)
    // 进行中图标是 CSS 画的转圈（不放字符）；完成 ✓、没成功 ✗。
    line.icon.textContent = state === 'run' ? '' : state === 'fail' ? '✗' : '✓'
    line.label.textContent = `${toolText(line.name)}${line.count > 1 ? ` ×${line.count}` : ''}`
    // 只说成没成：结果原文、参数、耗时不上屏；失败原因放悬停，想看的人看得到。
    line.result.textContent = state === 'fail' ? '未成功' : ''
    line.el.title = state === 'fail' ? String(line.summary || '').slice(0, 300) : ''
    line.el.setAttribute?.('aria-busy', String(state === 'run'))
  }
}

/**
 * 对话栏的运行态条（每个对话面板一条）。running(true) 时开始每秒刷新；running(false) 时显示结果，
 * END_HOLD_MS 后隐藏。计时器在结束、切稿（take）、页面卸载（dispose）时都清掉。
 */
export class RunStatus {
  constructor({ h, now = () => Date.now(), every = (fn, ms) => setInterval(fn, ms), stopEvery = id => clearInterval(id), later = (fn, ms) => setTimeout(fn, ms), cancelLater = id => clearTimeout(id), onStop = null }) {
    Object.assign(this, { h, now, every, stopEvery, later, cancelLater })
    this.trace = null
    this.timer = null
    this.hideTimer = null
    // 只有阶段文字进播报区（role=status 自带 aria-live=polite）；秒数每秒刷新，放在播报区外，免得每秒读一次。
    this.text = h('span', { class: 'gd-runbar-t', 'data-role': 'run-phase', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' })
    this.secs = h('span', { class: 'gd-runbar-s', 'data-role': 'run-secs' })
    this.stopBtn = onStop ? h('button', { type: 'button', class: 'gd-link gd-runbar-stop', 'data-act': 'run-stop', title: '停止这一轮', onclick: () => onStop() }, '停止') : null
    this.el = h('div', { class: 'gd-runbar', 'data-role': 'run-status', hidden: true },
      h('span', { class: 'gd-runbar-dot', 'aria-hidden': 'true' }), this.text, this.secs, this.stopBtn)
  }

  get ticking() { return this.timer !== null }
  /** 正在跑的这一轮（已收尾的不算）：工具条目只记进它。 */
  get current() { return this.trace && !this.trace.closed ? this.trace : null }

  running(on) {
    if (on) {
      if (!this.trace || this.trace.closed) this.trace = new RunTrace({ h: this.h, now: this.now })
      this.cancelHide()
      if (this.timer === null) this.timer = this.every(() => this.paint(), TICK_MS)
      this.paint()
      return
    }
    this.stopTick()
    const tr = this.trace
    if (!tr || tr.closed) return
    tr.closed = true
    tr.closeThink()
    const kind = tr.end || 'ended'
    this.el.dataset.end = kind
    this.text.textContent = RUN_END[kind]
    this.secs.textContent = `用时 ${secsText(this.now() - tr.t0)}`
    if (this.stopBtn) this.stopBtn.hidden = true
    this.cancelHide()
    this.hideTimer = this.later(() => { this.hideTimer = null; this.hide() }, END_HOLD_MS[kind])
  }

  /** 事件：更新当前这一轮的阶段 / 思考块，再重画条。 */
  event(ev, append) {
    if (!this.trace || this.trace.closed) return
    this.trace.event(ev, append)
    if (this.timer !== null) this.paint()
  }

  paint() {
    const tr = this.trace
    if (!tr) return
    tr.tick()
    this.el.hidden = false
    delete this.el.dataset.end
    this.el.dataset.phase = tr.phase
    this.text.textContent = phaseText(tr.phase, tr.tool)
    this.secs.textContent = `已用 ${secsText(this.now() - tr.t0)}`
    if (this.stopBtn) this.stopBtn.hidden = false
  }

  hide() { this.el.hidden = true }
  cancelHide() { if (this.hideTimer !== null) { this.cancelLater(this.hideTimer); this.hideTimer = null } }
  stopTick() { if (this.timer !== null) { this.stopEvery(this.timer); this.timer = null } }

  /** 切走：取走这一轮的记录（随对话栏停放），停表、立即隐藏。已收尾的不取。 */
  take() {
    const tr = this.trace && !this.trace.closed ? this.trace : null
    this.trace = null
    this.stopTick()
    this.cancelHide()
    this.hide()
    return tr
  }

  /** 切回：接上停放时的那一轮（计时从原来的开始时刻接着算）。 */
  put(trace) {
    if (trace && !trace.closed) this.trace = trace
  }

  dispose() {
    this.stopTick()
    this.cancelHide()
    this.trace = null
  }
}
