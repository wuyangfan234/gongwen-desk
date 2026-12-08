// #36 派生 PPT：进度（阶段 / 第 i/N 块 / 已用秒数）与中断。
// 纯模块 pptprogress.mjs 直接测；页面接线把 index.mjs 里真的 pptFollowDoc + derivePpt 切出来，接一个假宿主跑：
// models.respond 可以按块挂住（模拟已发出的那一块迟迟不回），断言停止后「不再等」「不调 ppt.save」「秒表清掉」「再点能重开」。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PptProgress, PptAborted, isAborted, untilAborted, pptPhaseText, pptRatio, PPT_STOPPED_TEXT, PPT_INFLIGHT_NOTE, PPT_TICK_MS } from '../src/client/pptprogress.mjs'
import { runOutline, pptSummary } from '../src/client/ppt.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  assert.equal(src.indexOf(from, s + 1), -1, `block start not unique: ${from}`)
  return src.slice(s, e)
}
const flush = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)) }

// ---------- 极简假 DOM ----------
class El {
  constructor(tag, attrs = {}) {
    this.tag = tag; this.attrs = attrs; this.style = {}; this.childNodes = []; this.parent = null
    this.textContent = attrs.text || ''; this.disabled = false; this.title = attrs.title || ''
    this.className = attrs.class || ''
    if (attrs.style === 'display:none') this.style.display = 'none'
    this.onclick = attrs.onclick || null
    for (const k of [].concat(attrs.children || [])) this.append(k)
  }
  get firstChild() { return this.childNodes[0] || null }
  replaceChildren(...kids) { for (const n of this.childNodes) n.parent = null; this.childNodes = []; this.append(...kids) }
  append(...kids) { for (const n of kids.flat()) { if (!n || typeof n !== 'object') continue; if (n.parent) n.parent.childNodes = n.parent.childNodes.filter(x => x !== n); this.childNodes.push(n); n.parent = this } }
  /** 深度优先找 data-role / data-act。 */
  find(pred) { if (pred(this)) return this; for (const c of this.childNodes) { const f = c.find?.(pred); if (f) return f } return null }
  byRole(r) { return this.find(n => n.attrs?.['data-role'] === r) }
  byAct(a) { return this.find(n => n.attrs?.['data-act'] === a) }
  get text() { return [this.textContent, ...this.childNodes.map(c => c.text)].filter(Boolean).join(' ') }
}
const h = (tag, attrs = {}, ...kids) => { const e = new El(tag, attrs); e.append(...kids.map(k => (typeof k === 'string' ? Object.assign(new El('#text'), { textContent: k }) : k))); if (typeof kids[0] === 'string' && kids.length === 1) e.textContent = kids[0]; return e }

/** 假时钟：now 手动拨；setTimer 只登记，tick() 手动触发；active 是当前未清的定时器数。 */
function clock() {
  const c = { t: 1_000_000, timers: new Map(), seq: 0, created: 0 }
  c.now = () => c.t
  c.setTimer = (fn, ms) => { assert.equal(ms, PPT_TICK_MS); const id = ++c.seq; c.created++; c.timers.set(id, fn); return id }
  c.clearTimer = id => { c.timers.delete(id) }
  c.advance = ms => { c.t += ms; for (const fn of [...c.timers.values()]) fn() }
  Object.defineProperty(c, 'active', { get: () => c.timers.size })
  return c
}

// =====================================================================
// 纯模块
// =====================================================================

test('#36 pure: phase line and chunk counter — 准备 / 生成第 i/N 块 / 校对与写入 / 完成 / 已中断; ratio', () => {
  assert.equal(pptPhaseText({ phase: 'prepare' }), '准备：切分定稿、选模型…')
  assert.equal(pptPhaseText({ phase: 'generate', i: 2, n: 3, model: 'qwen' }), '生成：第 2/3 块（qwen）')
  assert.equal(pptPhaseText({ phase: 'save' }), '校对与写入：核对事实、写 out/…')
  assert.equal(pptPhaseText({ phase: 'done' }), '完成')
  assert.equal(pptPhaseText({ phase: 'stopped' }), '已中断')
  assert.equal(pptRatio({ phase: 'prepare' }), 0)
  assert.equal(pptRatio({ phase: 'generate', i: 1, n: 4 }), 0)
  assert.equal(pptRatio({ phase: 'generate', i: 3, n: 4 }), 0.5)
  assert.equal(pptRatio({ phase: 'save', i: 4, n: 4 }), 1)
  assert.equal(PPT_STOPPED_TEXT, '已中断，未写入 out/')
  assert.match(PPT_INFLIGHT_NOTE, /无法取消.*宿主后台跑完/)
})

test('#36 pure: PptProgress ticks 已用 N 秒 every second, updates on phase/chunk change, keeps at most one timer, clears it on finish / pause / dispose', () => {
  const c = clock()
  let stops = 0
  const p = new PptProgress({ h, onStop: () => stops++, now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer })
  assert.equal(c.active, 0, 'no timer before start')
  p.start()
  assert.equal(c.active, 1)
  p.resume(); p.start()
  assert.equal(c.active, 1, 'resume while running does not stack timers')
  assert.equal(p.el.byRole('ppt-elapsed').textContent, '已用 0 秒')
  assert.equal(p.el.byRole('ppt-phase').textContent, '准备：切分定稿、选模型…')
  assert.equal(p.el.byRole('ppt-phase').attrs['aria-live'], 'polite', 'phase line is the live region')
  assert.equal(p.el.byRole('ppt-elapsed').attrs['aria-live'], undefined, 'per-second counter is not announced')
  c.advance(1000); assert.equal(p.el.byRole('ppt-elapsed').textContent, '已用 1 秒')
  c.advance(2500); assert.equal(p.el.byRole('ppt-elapsed').textContent, '已用 3 秒')
  p.set({ model: 'qwen', n: 3 })
  p.chunk(2, 3)
  assert.equal(p.el.byRole('ppt-phase').textContent, '生成：第 2/3 块（qwen）')
  assert.equal(p.el.byRole('ppt-chunk').textContent, '第 2/3 块')
  assert.equal(p.el.byRole('ppt-bar').childNodes[0].style.width, '33%')
  // 切走：停表；秒数不再刷新，切回续上
  p.pause(); assert.equal(c.active, 0)
  c.t += 5000
  p.resume(); assert.equal(c.active, 1)
  assert.equal(p.el.byRole('ppt-elapsed').textContent, '已用 8 秒', 'resume repaints the real elapsed time at once')
  // 写入阶段：停止置灰
  p.set({ phase: 'save' })
  assert.equal(p.el.byAct('ppt-stop').disabled, true)
  p.stop(); assert.equal(stops, 0, 'no stop once ppt.save is in flight')
  p.finish('done')
  assert.equal(c.active, 0, 'finish clears the timer')
  assert.equal(p.el.byRole('ppt-phase').textContent, '完成')
  c.t += 9000
  assert.equal(p.elapsed, 8, 'elapsed freezes at finish')
  p.resume(); assert.equal(c.active, 0, 'never restarts after finish')
  p.dispose(); p.dispose(); assert.equal(c.active, 0)
})

test('#36 pure: stop button calls onStop once and says 正在停止…', () => {
  const c = clock()
  let stops = 0
  const p = new PptProgress({ h, onStop: () => stops++, now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer }).start()
  const btn = p.el.byAct('ppt-stop')
  assert.equal(btn.textContent, '停止')
  btn.onclick(); btn.onclick()
  assert.equal(stops, 1)
  assert.equal(btn.textContent, '正在停止…')
  p.finish('stopped')
  assert.equal(btn.style.display, 'none')
  assert.equal(c.active, 0)
})

test('#36 pure: untilAborted rejects at once on abort (does not wait for the pending promise), passes values through, times out with the same 中文 wording, cleans up', async () => {
  const ac = new AbortController()
  const never = new Promise(() => {})
  const t0 = Date.now()
  const pending = untilAborted(never, ac.signal, 100_000)
  setTimeout(() => ac.abort(), 5)
  await assert.rejects(pending, e => isAborted(e) && e instanceof PptAborted && e.message === PPT_STOPPED_TEXT)
  assert.ok(Date.now() - t0 < 1000, 'returned right after abort, not after the 100 s timeout')
  await assert.rejects(untilAborted(Promise.resolve(1), ac.signal), e => isAborted(e), 'already aborted → reject')
  const ok = new AbortController()
  assert.equal(await untilAborted(Promise.resolve(7), ok.signal, 1000), 7)
  await assert.rejects(untilAborted(Promise.reject(new Error('坏了')), ok.signal), /坏了/)
  await assert.rejects(untilAborted(never, ok.signal, 20), /超过 0 秒没有返回，判为超时/)
  assert.equal(isAborted(new Error('x')), false)
})

test('#36 runOutline: abort while chunk 2 is in flight → rejects immediately with PptAborted, chunk 3 is never requested; aborted before start → no request at all', async () => {
  const ac = new AbortController()
  const seen = []
  const respond = async input => { seen.push(input.input); if (input.input === 'B') return new Promise(() => {}); return { output_text: `ok-${input.input}` } }
  const progress = []
  const t0 = Date.now()
  const run = runOutline({ respond, modelId: 'm', chunks: [{ prompt: 'A' }, { prompt: 'B' }, { prompt: 'C' }], signal: ac.signal, timeoutMs: 100_000, onProgress: (i, n) => progress.push(`${i}/${n}`) })
  await flush()
  assert.deepEqual(seen, ['A', 'B'])
  ac.abort()
  await assert.rejects(run, e => isAborted(e), 'abort is not wrapped as 第 i/N 块：…')
  assert.ok(Date.now() - t0 < 1000, 'did not wait for the in-flight chunk')
  await flush()
  assert.deepEqual(seen, ['A', 'B'], 'chunk C never requested')
  assert.deepEqual(progress, ['1/3', '2/3'])
  const dead = new AbortController(); dead.abort()
  const none = []
  await assert.rejects(runOutline({ respond: async i => { none.push(i); return { output_text: 'x' } }, modelId: 'm', chunks: [{ prompt: 'A' }], signal: dead.signal }), e => isAborted(e))
  assert.equal(none.length, 0)
  // 有 signal 但不中断：照常返回（超时与思考强度回退口径不变）
  const live = new AbortController()
  let n = 0
  const picky = async input => { n++; if (input.reasoning) throw new Error('400 reasoning_effort is not supported'); return { output_text: 'ok' } }
  assert.deepEqual(await runOutline({ respond: picky, modelId: 'x', chunks: [{ prompt: 'A' }], effort: 'high', signal: live.signal }), ['ok'])
  assert.equal(n, 2)
  await assert.rejects(runOutline({ respond: () => new Promise(() => {}), modelId: 'x', chunks: [{ prompt: 'A' }], signal: live.signal, timeoutMs: 20 }), /第 1\/1 块：超过 0 秒没有返回，判为超时/)
})

// =====================================================================
// 页面接线：真 pptFollowDoc + derivePpt
// =====================================================================

const pptBlock = slice('  /** #36 派生进行中切稿：', '  async function pptDownload(')

function load({ chunks = 3, prepareFails = false } = {}) {
  const c = clock()
  const calls = { prepare: 0, respond: [], save: [], notify: [], msgs: [], headers: 0, renderPpt: 0 }
  const held = new Map() // prompt → resolve
  const hold = new Set()
  const state = { id: 'A', pptBusy: false, ppt: null, pptRun: null, chatDoc: 'A', agent: 'ekko', model: null, effort: '' }
  const ctx = {
    rpc: { call: async (name, input) => {
      if (name === 'ppt.prepare') { calls.prepare++; if (prepareFails) throw new Error('定稿读不到'); return { body_hash: 'hb', role: { model: { provider: 'p', model: 'qwen' } }, chunks: Array.from({ length: chunks }, (_, i) => ({ prompt: `P${i + 1}` })) } }
      if (name === 'ppt.save') { calls.save.push(input); return { pages: [{}], removed: [], checks: [{ status: 'pass' }], rules_from: '', paths: { md: '/x' } } }
      throw new Error(`unexpected rpc ${name}`)
    } },
    host: { models: { list: async () => null, respond: input => { calls.respond.push(input.input); if (hold.has(input.input)) return new Promise(r => held.set(input.input, r)); return Promise.resolve({ output_text: `out-${input.input}` }) } } },
    ui: { notify: (m, k) => calls.notify.push([m, k]) },
  }
  const pptEl = new El('div', { class: 'gd-export gd-ppt', style: 'display:none' })
  class FakeProgress extends PptProgress { constructor(o) { super({ ...o, now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer }) } }
  const names = {
    state, ctx, h, pptEl, PptProgress: FakeProgress, PptAborted, isAborted, untilAborted, PPT_STOPPED_TEXT, PPT_INFLIGHT_NOTE,
    runOutline, pptSummary, respondModelId: ref => `${ref.provider}/${ref.model}`,
    pptModel: async role => ({ ref: { provider: role.model.provider, model: role.model.model }, effort: '' }),
    renderHeader: () => calls.headers++, renderPpt: () => { calls.renderPpt++; pptEl.replaceChildren(h('div', { 'data-role': 'ppt-result', text: '逐页稿' })) },
    saveError: e => String(e?.message || e), iconBtn: (icon, label, attrs = {}) => h('button', { ...attrs, text: label }),
    addMsg: (role, text) => calls.msgs.push([role, text]),
  }
  const keys = Object.keys(names)
  // eslint-disable-next-line no-new-func
  const api = new Function(...keys, `${pptBlock}\nreturn { pptFollowDoc, derivePpt }`)(...keys.map(k => names[k]))
  return { ...api, state, ctx, calls, pptEl, clock: c, hold, held }
}

test('#36 page: progress panel shows phase + 第 i/N 块 + 已用秒数 and advances; finishes with 完成, result drawn, ppt.save once, timer cleared', async () => {
  const w = load({ chunks: 3 })
  w.hold.add('P2')
  const run = w.derivePpt()
  assert.equal(w.state.pptBusy, true)
  assert.equal(w.pptEl.style.display, '')
  assert.ok(w.pptEl.byRole('ppt-progress'), 'progress panel is in pptEl, not a single static line')
  assert.equal(w.clock.active, 1, 'second ticker running')
  await flush()
  assert.equal(w.pptEl.byRole('ppt-phase').textContent, '生成：第 2/3 块（qwen）')
  assert.equal(w.pptEl.byRole('ppt-chunk').textContent, '第 2/3 块')
  w.clock.advance(1000); w.clock.advance(1000)
  assert.equal(w.pptEl.byRole('ppt-elapsed').textContent, '已用 2 秒')
  assert.equal(w.pptEl.byAct('ppt-stop').disabled, false)
  w.held.get('P2')({ output_text: 'out-P2' })
  await run
  assert.deepEqual(w.calls.respond, ['P1', 'P2', 'P3'])
  assert.equal(w.calls.save.length, 1)
  assert.deepEqual(w.calls.save[0].outputs, ['out-P1', 'out-P2', 'out-P3'])
  assert.equal(w.calls.renderPpt, 1)
  assert.equal(w.state.pptBusy, false)
  assert.equal(w.state.pptRun, null)
  assert.equal(w.clock.active, 0, 'timer cleared at the end')
})

test('#36 page: stop during chunk 2 → no chunk 3, no ppt.save, returns at once, panel + chat + notify say 已中断，未写入 out/, busy reset; clicking again restarts', async () => {
  const w = load({ chunks: 3 })
  w.hold.add('P2')
  const run = w.derivePpt()
  await flush()
  assert.deepEqual(w.calls.respond, ['P1', 'P2'])
  const t0 = Date.now()
  w.pptEl.byAct('ppt-stop').onclick()
  await run
  assert.ok(Date.now() - t0 < 1000, 'did not wait for the in-flight chunk (no 100 s timeout)')
  await flush()
  assert.deepEqual(w.calls.respond, ['P1', 'P2'], 'chunk 3 never requested')
  assert.equal(w.calls.save.length, 0, 'ppt.save (the only writer of out/) not called')
  assert.equal(w.pptEl.byRole('ppt-stopped').textContent, '已中断，未写入 out/')
  assert.match(w.pptEl.text, /停在第 2\/3 块/)
  assert.match(w.pptEl.text, /无法取消，可能仍在宿主后台跑完/)
  assert.ok(w.calls.notify.some(([m, k]) => m === '派生 PPT 已中断，未写入 out/' && k === 'info'))
  assert.ok(w.calls.msgs.some(([r, m]) => r === 'note' && /已中断，未写入 out\//.test(m)), 'said in the chat column too')
  assert.equal(w.calls.notify.some(([, k]) => k === 'error'), false, 'not reported as a failure')
  assert.equal(w.state.pptBusy, false)
  assert.equal(w.state.pptRun, null)
  assert.equal(w.clock.active, 0)
  // 迟到的那一块回来了：不会写 out/，也不会把结果画出来
  w.held.get('P2')({ output_text: 'late' })
  await flush()
  assert.equal(w.calls.save.length, 0)
  assert.equal(w.calls.renderPpt, 0)
  // 再点：重新开始、跑完
  w.hold.clear()
  await w.derivePpt()
  assert.equal(w.calls.prepare, 2)
  assert.equal(w.calls.save.length, 1)
  assert.equal(w.calls.renderPpt, 1)
  assert.equal(w.state.pptBusy, false)
  assert.equal(w.clock.active, 0)
})

test('#36 page: stop during 准备 (ppt.prepare pending) → no model request, no save', async () => {
  const w = load()
  let release
  w.ctx.rpc.call = async name => { if (name === 'ppt.prepare') { w.calls.prepare++; return new Promise(r => { release = r }) } w.calls.save.push(name); return {} }
  const run = w.derivePpt()
  await flush()
  w.pptEl.byAct('ppt-stop').onclick()
  await run
  assert.match(w.pptEl.text, /停在准备阶段/)
  release({ body_hash: 'x', role: { model: { provider: 'p', model: 'q' } }, chunks: [{ prompt: 'P1' }] })
  await flush()
  assert.deepEqual(w.calls.respond, [])
  assert.deepEqual(w.calls.save, [])
  assert.equal(w.state.pptBusy, false)
})

test('#36 page: switching drafts mid-run pauses the ticker and hides the panel; switching back re-attaches it; finishing on another draft never draws the result there (#26)', async () => {
  const w = load({ chunks: 2 })
  w.hold.add('P2')
  const run = w.derivePpt()
  await flush()
  assert.equal(w.clock.active, 1)
  w.state.id = 'B'; w.pptFollowDoc('B') // openDoc 的那一行
  assert.equal(w.clock.active, 0, 'timer cleared on switch')
  assert.equal(w.pptEl.style.display, 'none')
  assert.equal(w.pptEl.childNodes.length, 0)
  w.state.id = 'A'; w.pptFollowDoc('A')
  assert.equal(w.clock.active, 1, 'ticker resumes when back on the draft')
  assert.equal(w.pptEl.style.display, '')
  assert.ok(w.pptEl.byRole('ppt-progress'))
  w.state.id = 'B'; w.pptFollowDoc('B'); w.state.chatDoc = 'B'
  w.held.get('P2')({ output_text: 'x' })
  await run
  assert.equal(w.calls.save.length, 1, 'not interrupted — it finishes in the background')
  assert.equal(w.calls.renderPpt, 0, 'result not drawn onto draft B')
  assert.equal(w.state.ppt, null)
  assert.equal(w.pptEl.style.display, 'none')
  assert.equal(w.clock.active, 0)
  assert.ok(w.calls.notify.some(([m]) => /逐页稿 1 页/.test(m)), 'notification still sent')
})

test('#36 page: a run stopped while its chat column is not shown does not write into another draft\'s chat', async () => {
  const w = load({ chunks: 2 })
  w.hold.add('P1')
  const run = w.derivePpt()
  await flush()
  const stop = w.pptEl.byAct('ppt-stop')
  w.state.id = 'B'; w.state.chatDoc = 'B'; w.pptFollowDoc('B')
  stop.onclick()
  await run
  assert.equal(w.calls.msgs.length, 0)
  assert.equal(w.pptEl.style.display, 'none', 'stopped panel is not drawn on B')
  assert.ok(w.calls.notify.some(([m]) => m === '派生 PPT 已中断，未写入 out/'))
  assert.equal(w.calls.save.length, 0)
})

test('#36 page: 校对与写入 shows before ppt.save returns and offers no stop (the save cannot be called back)', async () => {
  const w = load({ chunks: 1 })
  let release
  const call = w.ctx.rpc.call
  w.ctx.rpc.call = async (name, input) => { if (name === 'ppt.save') { w.calls.save.push(input); await new Promise(r => { release = r }); return { pages: [{}], removed: [], checks: [], rules_from: '', paths: { md: '/x' } } } return call(name, input) }
  const run = w.derivePpt()
  await flush()
  assert.equal(w.calls.save.length, 1)
  assert.equal(w.pptEl.byRole('ppt-phase').textContent, '校对与写入：核对事实、写 out/…')
  assert.equal(w.pptEl.byRole('ppt-chunk').textContent, '第 1/1 块')
  const stop = w.pptEl.byAct('ppt-stop')
  assert.equal(stop.disabled, true)
  stop.onclick()
  release()
  await run
  assert.equal(w.calls.renderPpt, 1, 'save finished normally — not turned into a fake 已中断')
  assert.equal(w.calls.notify.some(([m]) => /已中断/.test(m)), false)
})

test('#36 page: stop pressed right after the last chunk came back (before ppt.save) still counts as 中断 and writes nothing', async () => {
  const w = load({ chunks: 1 })
  // 模型结果被读取时（untilAborted 已放行之后）才按停止：只有 ppt.save 之前那道检查能拦住
  w.ctx.host.models.respond = input => { w.calls.respond.push(input.input); return Promise.resolve({ get output_text() { w.pptEl.byAct('ppt-stop').onclick(); return 'late-stop' } }) }
  await w.derivePpt()
  assert.equal(w.calls.save.length, 0)
  assert.equal(w.pptEl.byRole('ppt-stopped').textContent, '已中断，未写入 out/')
  assert.equal(w.state.pptBusy, false)
})

test('#36 page: failure path unchanged — 派生失败 panel + error notify; timer cleared; busy reset', async () => {
  const w = load({ prepareFails: true })
  await w.derivePpt()
  assert.equal(w.pptEl.className, 'gd-export gd-ppt bad')
  assert.equal(w.pptEl.childNodes[0].textContent, '派生失败：定稿读不到')
  assert.ok(w.calls.notify.some(([m, k]) => m === '派生 PPT 失败：定稿读不到' && k === 'error'))
  assert.equal(w.state.pptBusy, false)
  assert.equal(w.clock.active, 0)
  assert.equal(w.calls.save.length, 0)
})

test('#36 wiring: openDoc follows the running derivation; unmount aborts it and clears the ticker; stop is not offered once ppt.save is sent', () => {
  const open = slice('  async function openDoc(id, { keepChat = false } = {}) {', '  function renderHeader() {')
  assert.match(open, /if \(state\.pptRun\) pptFollowDoc\(id\)/)
  assert.match(open, /if \(state\.ppt\?\.id !== id && !state\.pptBusy\) \{ pptEl\.style\.display = 'none'; pptEl\.replaceChildren\(\); state\.ppt = null \}/, '#26 guard kept')
  const dispose = src.slice(src.indexOf('  return async () => {\n    state.disposed = true'))
  assert.match(dispose, /if \(state\.pptRun\) \{ state\.pptRun\.ac\.abort\(\); state\.pptRun\.prog\.dispose\(\) \}/)
  const ppt = slice('  async function derivePpt() {', '  async function pptDownload(')
  const at = s => { const i = ppt.indexOf(s); assert.ok(i > 0, `missing: ${s}`); return i }
  assert.ok(at("prog.set({ phase: 'save' })") < at("ctx.rpc.call('ppt.save'"), 'phase switches to 校对与写入 before the save RPC')
  assert.ok(at('if (ac.signal.aborted) throw new PptAborted()') < at("ctx.rpc.call('ppt.save'"))
})
