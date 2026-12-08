/**
 * #36 派生 PPT 的进度面板与中断（纯模块：DOM 构造函数 h、时钟与定时器由调用方注入，便于单测）。
 *
 * 阶段：准备 → 生成第 i 块共 N 块 → 校对与写入（ppt.save 单次 RPC，中间没有进度事件）→ 完成；或 已中断 / 失败。
 * 面板每秒刷新「已用 N 秒」；阶段或块号变了立即刷新。aria-live 只挂在阶段文字上（每秒变的秒数不进播报区，见 #35）。
 *
 * 中断：宿主 ctx.host.models.respond 没有取消参数（SDK HOST_API.md），已发出的那一块无法真正中止——
 * 只能「本地不再等它」：untilAborted 让等待立即以 PptAborted 失败，迟到的结果被丢弃；那一块的请求可能仍在宿主后台跑完。
 * 「校对与写入」阶段（ppt.save 已发出）不再给停止：写入是服务端一次完成的，此时停下也拦不住它落盘。
 */
import { secs } from './runstatus.mjs'

export const PPT_TICK_MS = 1000
export const PPT_PHASE = { prepare: '准备', generate: '生成', save: '校对与写入', done: '完成', stopped: '已中断', failed: '失败' }
export const PPT_STOPPED_TEXT = '已中断，未写入 out/'
/** 已发出的那一块无法真正取消（宿主没有取消参数），照实告诉用户。 */
export const PPT_INFLIGHT_NOTE = '已发出的那一块请求无法取消，可能仍在宿主后台跑完，结果会被丢弃'

/** 中断专用错误：与普通失败区分（失败走原来的「派生失败」路径）。 */
export class PptAborted extends Error {
  constructor() { super(PPT_STOPPED_TEXT); this.name = 'PptAborted'; this.aborted = true }
}
export const isAborted = e => Boolean(e && e.aborted === true && e.name === 'PptAborted')

/**
 * 等 promise，但 signal 一中断就立即以 PptAborted 失败（不再等原 promise；它迟到的结果 / 报错被吞掉）。
 * 可选 ms：到点以中文「超时」失败（与 rewrite.mjs withTimeout 同一句式）；结束时清掉自己的定时器与监听。
 */
export function untilAborted(promise, signal, ms = 0) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { Promise.resolve(promise).catch(() => {}); reject(new PptAborted()); return }
    let timer = null
    const onAbort = () => done(reject, new PptAborted())
    function done(fn, v) {
      if (timer) clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
      fn(v)
    }
    if (ms > 0) timer = setTimeout(() => done(reject, new Error(`超过 ${Math.round(ms / 1000)} 秒没有返回，判为超时`)), ms)
    signal?.addEventListener?.('abort', onAbort, { once: true })
    Promise.resolve(promise).then(v => done(resolve, v), e => done(reject, e))
  })
}

/** 阶段那一行的文字。 */
export function pptPhaseText({ phase, i = 0, n = 0, model = '' }) {
  if (phase === 'generate') return `生成：第 ${i}/${n} 块${model ? `（${model}）` : ''}`
  if (phase === 'save') return '校对与写入：核对事实、写 out/…'
  if (phase === 'prepare') return '准备：切分定稿、选模型…'
  return PPT_PHASE[phase] || PPT_PHASE.prepare
}

/** 进度条比例（0–1）：准备 0；生成第 i 块时按已完成 i-1 块算；写入 / 完成为 1。 */
export function pptRatio({ phase, i = 0, n = 0 }) {
  if (phase === 'save' || phase === 'done') return 1
  if (phase === 'generate' && n > 0) return Math.max(0, Math.min(1, (i - 1) / n))
  return 0
}

/**
 * 进度面板。el 是整块内容（放进 pptEl）；start() 开始计时，set() 改阶段 / 块号，pause()/resume() 用于切稿（切走时停表、切回续上），
 * finish(kind) 停表并记下结束阶段，dispose() 只清定时器（幂等）。定时器任何时候最多一个。
 */
export class PptProgress {
  constructor({ h, onStop, now = () => Date.now(), setTimer = (fn, ms) => setInterval(fn, ms), clearTimer = t => clearInterval(t) }) {
    this.now = now
    this.setTimer = setTimer
    this.clearTimer = clearTimer
    this.t0 = now()
    this.t1 = 0 // 结束时刻（finish 后秒数定格）
    this.st = { phase: 'prepare', i: 0, n: 0, model: '' }
    this.timer = null
    this.ended = false
    this.phaseEl = h('span', { class: 'gd-export-t', 'data-role': 'ppt-phase', 'aria-live': 'polite' })
    this.chunkEl = h('span', { class: 'gd-tag', 'data-role': 'ppt-chunk' })
    this.timeEl = h('span', { class: 'gd-export-s', 'data-role': 'ppt-elapsed' })
    this.stopBtn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'ppt-stop', title: '停止派生：不再请求后面的块，不写入 out/', onclick: () => this.stop() }, '停止')
    this.onStop = onStop
    this.fill = h('div', { class: 'gd-ppt-bar-fill' })
    this.bar = h('div', { class: 'gd-ppt-bar', 'data-role': 'ppt-bar' }, this.fill)
    this.el = h('div', { class: 'gd-ppt-progress', 'data-role': 'ppt-progress' },
      h('div', { class: 'gd-export-head' }, this.phaseEl, this.chunkEl, this.timeEl, h('span', { class: 'gd-spacer' }), this.stopBtn),
      this.bar)
    this.render()
  }

  get elapsed() { return secs((this.t1 || this.now()) - this.t0) }
  get running() { return this.timer !== null }

  start() { this.resume(); return this }
  /** 切回本稿 / 开始：立即刷新一次并起表（已在跑则不重复起）。结束后不再起表。 */
  resume() {
    this.render()
    if (this.ended || this.timer !== null) return
    this.timer = this.setTimer(() => this.tick(), PPT_TICK_MS)
  }
  /** 切走 / 卸载：停表（派生本身不受影响）。 */
  pause() {
    if (this.timer !== null) { this.clearTimer(this.timer); this.timer = null }
  }
  dispose() { this.pause() }
  tick() { this.timeEl.textContent = `已用 ${this.elapsed} 秒` }

  set(patch) {
    if (this.ended) return
    Object.assign(this.st, patch)
    this.render()
  }
  /** 生成第 i 块共 n 块（runOutline 的 onProgress，每块开始前调）。 */
  chunk(i, n) { this.set({ phase: 'generate', i, n }) }

  finish(kind) {
    if (this.ended) return
    this.t1 = this.now()
    this.st.phase = kind
    this.ended = true
    this.pause()
    this.render()
  }

  stop() {
    if (this.ended || this.stopBtn.disabled) return // 写入阶段 render 已把按钮置灰
    this.stopBtn.disabled = true
    this.stopBtn.textContent = '正在停止…'
    this.onStop?.()
  }

  render() {
    const { phase, i, n } = this.st
    this.phaseEl.textContent = pptPhaseText(this.st)
    this.chunkEl.textContent = n ? `第 ${phase === 'generate' ? i : phase === 'prepare' ? 0 : n}/${n} 块` : '第 –/– 块'
    this.tick()
    this.fill.style.width = `${Math.round(pptRatio(this.st) * 100)}%`
    // 写入阶段 ppt.save 已发出，停下也拦不住落盘：按钮置灰并说明。
    if (phase === 'save') { this.stopBtn.disabled = true; this.stopBtn.title = '正在写入 out/，此时已不能中断' }
    if (this.ended) this.stopBtn.style.display = 'none'
  }
}
