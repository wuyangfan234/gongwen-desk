// 一个对话框：右栏只留对话；助手的修改是稿纸旁的 Word 式批注（批注栏）；阶段下拉与核实 / 引用内容页签撤掉。
// 批注栏的排版用带矩形的极简假 DOM 跑真的 Annotations；页面接线按真源码切片跑。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Annotations, looseItems, stack, groupByBlock, RAIL_W, RAIL_GAP } from '../src/client/annotate.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')
const slice = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, `slice markers: ${a} … ${b}`); return src.slice(i, j) }

class El {
  constructor(tag, attrs = {}) {
    this.tagName = String(tag).toUpperCase(); this.cls = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean)); this.attrs = attrs
    this.dataset = {}; this.style = {}; this.children = []; this.parentNode = null; this.textContent = attrs.text || ''; this.disabled = Boolean(attrs.disabled)
    this.rect = { top: 0, left: 0, width: 0, height: 0 }; this.offsetHeight = attrs.offsetHeight || 0
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) this.dataset[k.slice(5)] = v
    if (attrs.onclick) this.onclick = attrs.onclick
  }
  get classList() { const c = this.cls; return { contains: x => c.has(x), add: x => c.add(x), remove: x => c.delete(x), toggle: (x, on) => (on ?? !c.has(x)) ? c.add(x) : c.delete(x) } }
  append(...kids) { for (const n of kids.flat()) { if (n == null || n === false) continue; if (typeof n !== 'object') { this.textContent += String(n); continue } n.remove(); this.children.push(n); n.parentNode = this } }
  replaceChildren(...kids) { for (const n of [...this.children]) n.remove(); this.append(...kids) }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(n => n !== this); this.parentNode = null }
  matches(sel) { return sel.split(',').map(s => s.trim()).some(s => { const m = /^\[class\*="([^"]+)"\]$/.exec(s); return m ? [...this.cls].some(c => c.includes(m[1])) : s.startsWith('.') && this.cls.has(s.slice(1)) }) }
  all() { return this.children.flatMap(c => [c, ...c.all()]) }
  by(cls) { return this.all().filter(e => e.cls.has(cls)) }
  getBoundingClientRect() { const r = this.rect; return { top: r.top, left: r.left, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height } }
}
const h = (tag, attrs = {}, ...kids) => { const e = new El(tag, attrs); e.append(...kids); return e }

const BLOCKS = [{ tag: 'h1', text: '关于某某工作的报告' }, { text: '第一段正文，介绍背景。' }, { text: '第二段正文，说明做法。' }, { text: '第三段正文，列出成效。' }, { text: '第四段正文，提出计划。' }]
function paper() {
  const host = new El('div', { class: 'gd-paper' }); host.rect = { top: 100, left: 300, width: 600, height: 1000 }
  const pm = new El('div', { class: 'ProseMirror' }); host.append(pm)
  let y = 156
  for (const b of BLOCKS) { const el = new El(b.tag || 'p'); el.textContent = b.text; el.rect = { top: y, left: 336, width: 528, height: 40 }; y += 40; pm.append(el) }
  return { host, pm }
}
const item = (id, para, quote, extra = {}) => ({ id, para, quote, after: `${quote}（改）`, reason: '理由', basis: '', status: 'pending', round: 1, roundBy: 'assistant', ...extra })
function rail({ fits = true, cardH = 120 } = {}) {
  const p = paper()
  const asked = []
  const a = new Annotations({
    // 批注卡片的高度画出来才知道：假 DOM 里给线程容器一个固定高度
    h: (tag, attrs = {}, ...kids) => h(tag, String(attrs.class || '').includes('gd-anno-thread') ? { ...attrs, offsetHeight: cardH } : attrs, ...kids),
    host: p.host, blocks: () => p.pm.children, win: { getComputedStyle: () => ({ paddingRight: '36px' }), addEventListener() {}, removeEventListener() {} }, raf: f => f(),
    renderPop: g => g.items.map(i => h('div', { class: 'gd-change', 'data-item': i.id })),
    renderThread: g => g.items.map(i => h('div', { class: 'gd-change gd-cmt', 'data-item': i.id, 'data-loose': String(Boolean(g.loose)) })),
    rail: on => { asked.push(on); return on && fits },
  })
  return { a, p, asked, threads: () => p.host.by('gd-anno-thread'), bands: () => p.host.by('gd-anno-band'), marks: () => p.host.by('gd-anno-mark') }
}

// ---------- 纯函数 ----------
test('stack: each card sits at its block unless the one above still covers it — then it is pushed below with a gap', () => {
  assert.deepEqual(stack([0, 40, 400], [100, 60, 50]), [0, 108, 400])
  assert.deepEqual(stack([10, 10, 10], [20, 20, 20], 4), [10, 34, 58])
  assert.deepEqual(stack([], []), [])
})

test('looseItems: what groupByBlock could not anchor is returned, never dropped', () => {
  const blocks = BLOCKS.map(b => ({ heading: Boolean(b.tag), text: b.text }))
  const items = [item('c1', 1, '介绍背景'), item('c2', 9, '正文里已经没有的一句话')]
  const groups = groupByBlock(blocks, items)
  assert.deepEqual(groups.map(g => g.items.map(i => i.id)), [['c1']])
  assert.deepEqual(looseItems(groups, items).map(i => i.id), ['c2'])
  assert.deepEqual(looseItems(groups, [items[0]]), [])
})

// ---------- 批注栏 ----------
test('rail: one always-open comment thread per commented block, outside the paper on the right, aligned to its block; no round markers', () => {
  const { a, p, threads, bands, marks } = rail()
  a.set([item('c1', 1, '介绍背景'), item('c2', 3, '列出成效'), item('c3', 3, '第三段')])
  const t = threads()
  assert.equal(marks().length, 0)
  assert.deepEqual(t.map(x => [x.dataset.block, x.dataset.n]), [['1', '1'], ['3', '2']], 'two changes on one paragraph share a thread')
  for (const x of t) { assert.equal(x.style.left, `${p.host.rect.width + RAIL_GAP}px`); assert.equal(x.style.width, `${RAIL_W}px`) }
  assert.equal(t[0].style.top, '96px', 'top of paragraph 1 relative to the paper (196 - 100)')
  assert.equal(t[1].style.top, '224px', 'paragraph 3 is at 176 but the card above is 120 tall: pushed to 96 + 120 + 8')
  assert.deepEqual(bands().map(b => [b.dataset.block, b.style.top, b.style.height]), [['1', '96px', '40px'], ['3', '176px', '40px']], 'the commented blocks are tinted at their own place')
})

test('rail: hovering or focusing a thread lights up its paragraph; leaving turns it off', () => {
  const { a, threads, bands } = rail()
  a.set([item('c1', 2, '说明做法')])
  const [t] = threads(), [b] = bands()
  t.attrs.onmouseenter(); assert.ok(b.cls.has('on'))
  t.attrs.onmouseleave(); assert.ok(!b.cls.has('on'))
  t.attrs.onfocusin(); assert.ok(b.cls.has('on'))
  t.attrs.onfocusout(); assert.ok(!b.cls.has('on'))
})

test('rail: changes whose text is no longer in the paper get their own thread on top (they used to live only in the removed 修改 tab)', () => {
  const { a, threads, bands } = rail()
  a.set([item('c1', 1, '介绍背景'), item('c9', 9, '正文里已经没有的一句话')])
  const t = threads()
  assert.deepEqual(t.map(x => x.dataset.block), ['-2', '1'])
  assert.ok(t[0].cls.has('loose'))
  assert.equal(t[0].style.top, '0px')
  assert.equal(t[0].all().find(e => e.dataset.item === 'c9').dataset.loose, 'true')
  assert.equal(t[1].style.top, '128px', 'the anchored thread is pushed below the loose one')
  assert.equal(bands().length, 1, 'nothing to tint for an unanchored change')
})

test('rail: the page is asked every relayout whether the rail fits; with no changes (or after detach) it is told to fold away', () => {
  const { a, asked, threads } = rail()
  a.set([item('c1', 1, '介绍背景')])
  assert.deepEqual(asked, [true])
  a.set([])
  assert.equal(asked.at(-1), false)
  assert.equal(threads().length, 0)
  a.set([item('c1', 1, '介绍背景')]); a.detach()
  assert.equal(asked.at(-1), false)
})

test('no room for the rail → the round markers and the bubble as before; an unanchored change hangs on a marker of its own', () => {
  const { a, threads, marks, p } = rail({ fits: false })
  a.set([item('c1', 1, '介绍背景'), item('c9', 9, '正文里已经没有的一句话')])
  assert.equal(threads().length, 0)
  const m = marks()
  assert.deepEqual(m.map(x => x.dataset.block), ['-2', '1'])
  assert.ok(m[0].cls.has('loose'))
  m[0].onclick({})
  assert.deepEqual(p.host.by('gd-anno-pop')[0].all().map(e => e.dataset.item), ['c9'])
})

// ---------- 页面接线 ----------
test('right column: only the chat pane is mounted — no tab strip, no 修改 / 引用内容 / 核实 panels; every old tab entry lands on the chat', () => {
  assert.match(src, /const right = h\('section', \{ class: 'gd-col gd-right', 'aria-label': '助手' \},\n[^\n]*\n[^\n]*\n    chatPane\)\n/)
  assert.doesNotMatch(src, /class: 'gd-tabs'/)
  const chatPane = { style: { display: 'none' } }
  const setTab = new Function('chatPane', `${slice('  function setTab(tab) {', '  // 对话空态')}\nreturn setTab`)(chatPane)
  for (const t of ['changes', 'context', 'verify', 'chat']) { chatPane.style.display = 'none'; setTab(t); assert.equal(chatPane.style.display, '') }
  assert.match(css, /\.gd-chat-head \[data-act="close-panel"\] \{ display: none; \}/)
})

function cmtPage({ stage = 'draft', value = '' } = {}) {
  const calls = { decide: [], quote: [], panel: [], record: 0, focus: 0 }
  const input = { value, focus: () => { calls.focus++ } }
  const names = {
    h, input, blockedCard: i => h('div', { class: 'gd-change blocked', 'data-item': i.id }),
    changeLocks: () => ({ frozen: ['frozen', 'archived', 'verify'].includes(stage), rejectLocked: ['frozen', 'archived'].includes(stage) }),
    itemPlace: i => (i.quote === '' ? '文末追加' : `第 ${i.para} 段`), cardText: String,
    deciding: (id, fn) => fn(), decide: (...a) => calls.decide.push(a), togglePanel: v => calls.panel.push(v),
    addQuoteToComposer: q => { calls.quote.push(q); return true }, recordComposer: () => { calls.record++ },
  }
  const keys = Object.keys(names)
  const fns = new Function(...keys, `${slice('  function commentCard(i) {', '  /** #37 批注气泡')}\nreturn { commentCard, annoThread, replyTo }`)(...keys.map(k => names[k]))
  return { ...fns, calls, input }
}

test('comment card: who said it, the reason first, then 原文 → 改后, and 接受 / 拒绝 / 回复 as words', () => {
  const m = cmtPage()
  const card = m.commentCard(item('c1', 2, '说明做法', { reason: '这句太口语', by: { model: 'm-x' } }))
  assert.ok(card.cls.has('gd-change') && card.cls.has('gd-cmt'))
  assert.equal(card.dataset.item, 'c1')
  const kids = card.children.map(c => [...c.cls][0])
  assert.deepEqual(kids, ['gd-cmt-head', 'why', 'diff', 'gd-cmt-acts'])
  assert.equal(card.by('gd-cmt-who')[0].textContent, '助手')
  assert.equal(card.by('gd-cmt-meta')[0].textContent, '第 2 段 · m-x')
  const acts = Object.fromEntries(card.by('gd-cmt-acts')[0].children.map(b => [b.dataset.act, b]))
  assert.deepEqual(Object.values(acts).map(b => b.textContent), ['接受', '拒绝', '回复'])
  acts.accept.onclick(); acts.reject.onclick()
  assert.deepEqual(m.calls.decide, [[1, ['c1'], 'accept'], [1, ['c1'], 'reject']])
  assert.ok(m.commentCard(item('c2', 2, '说明做法', { status: 'blocked' })).cls.has('blocked'), 'a blocked change keeps its own card')
  assert.equal(cmtPage({ stage: 'frozen' }).commentCard(item('c1', 2, 'x')).by('gd-cmt-acts')[0].children.every(b => b.disabled), true)
})

test('回复: the comment goes into the chat box — the quoted original as a quote chip, an opening line pre-written only if the box is empty', () => {
  const m = cmtPage()
  m.replyTo(item('c1', 2, '说明做法'))
  assert.deepEqual(m.calls.panel, [true])
  assert.deepEqual(m.calls.quote, [{ para: 2, text: '说明做法' }])
  assert.equal(m.input.value, '关于第 2 段这条修改（你建议改成「说明做法（改）」）：')
  const typed = cmtPage({ value: '我已经写了一半' })
  typed.replyTo(item('c1', 2, '说明做法'))
  assert.equal(typed.input.value, '我已经写了一半', 'what the user already typed is never overwritten')
  // 文末追加没有原文可引：不挂引用，照样把光标放进对话框
  const app = cmtPage()
  app.replyTo(item('c3', 0, ''))
  assert.deepEqual(app.calls.quote, [])
  assert.equal(app.calls.focus, 1)
  assert.equal(app.calls.record, 1)
})

test('annoThread: unanchored changes carry a line saying so', () => {
  const m = cmtPage()
  assert.equal(m.annoThread({ items: [item('c1', 1, 'x')], loose: false }).length, 1)
  const loose = m.annoThread({ items: [item('c1', 1, 'x')], loose: true })
  assert.equal(loose.length, 2)
  assert.match(loose[0].textContent, /对不上原文位置/)
})

test('rail fits only when there are changes and the paper area is at least 800 wide; the class that makes room follows', () => {
  const run = (width, on) => {
    const cls = new Set(), root = new Set()
    const wrap = { clientWidth: width, classList: { toggle: (c, v) => (v ? cls.add(c) : cls.delete(c)) } }
    const shell = { classList: { toggle: (c, v) => (v ? root.add(c) : root.delete(c)) } }
    const fits = new Function('center', 'shell', `${slice('  const RAIL_MIN_WRAP = 800', '  state.anno = new Annotations(')}\nreturn railFits`)({ querySelector: () => wrap }, shell)(on)
    return [fits, cls.has('has-rail'), root.has('rail-on')]
  }
  assert.deepEqual(run(800, true), [true, true, true], 'the chat column gives way together with the paper area')
  assert.deepEqual(run(799, true), [false, false, false])
  assert.deepEqual(run(1200, false), [false, false, false])
  assert.match(src, /renderThread: annoThread, rail: railFits/)
  // 处理一条修改时，批注栏里的按钮也一起禁用、被点的卡片淡出（与气泡同一套）
  assert.match(slice('  async function deciding(itemId, fn) {', '    const reopenKeys'), /for \(const box of \[changesEl, changesSide, state\.anno\?\.pop, state\.anno\?\.layer\]\.filter\(Boolean\)\)/)
  assert.match(css, /\.gd-paper-wrap\.has-rail \{ padding-right: 272px; \}/)
  assert.match(css, /\.gd-root\.rail-on \{ --gd-right-w: 360px; \}/)
  assert.ok(272 >= RAIL_W + RAIL_GAP + 20, 'the room made is enough for the rail (no horizontal scrollbar)')
})

test('no stage select: a doc parked in 核实 / 润色 goes back to 起草 before a message is sent; other stages are left alone', async () => {
  const run = async stage => {
    const set = []
    const fn = new Function('state', 'setStage', `${slice('  async function backToDraft() {', '  async function freeze() {')}\nreturn backToDraft`)({ doc: { meta: { stage } } }, async to => { set.push(to) })
    await fn(); return set
  }
  assert.deepEqual(await run('verify'), ['draft'])
  assert.deepEqual(await run('polish'), ['draft'])
  for (const s of ['new', 'draft', 'frozen', 'archived']) assert.deepEqual(await run(s), [], s)
  assert.match(slice('  async function sendNow(preset, round) {', '    const agent = state.agent'), /state\.running\) return\n[^\n]*\n    await state\.beforeSend\?\.\(\)\n/)
  assert.match(src, /beforeSend: \(\) => backToDraft\(\)/)
  assert.match(slice('  function renderHeader() {', '  async function renderPaper() {'), /stageSel\.style\.display = 'none'\n/)
})

test('required gates still have a way through without the 核实 tab: one click passes the missing ones (check runs, verify / polish are confirmed)', async () => {
  const done = []
  const passRequired = new Function('gatePills', 'runCheck', 'passGateUi', `${slice('  async function passRequired(v) {', '  // ---------- 正文配图')}\nreturn passRequired`)(
    (gates, required) => ['verify', 'polish', 'check'].map(g => ({ gate: g, required: Boolean(required[g]), state: gates[g]?.state || 'none' })), async () => { done.push('check.run') }, async g => { done.push(`pass:${g}`) })
  await passRequired({ gates: { verify: { state: 'valid' }, polish: { state: 'stale' } }, required: { verify: true, polish: true, check: true } })
  assert.deepEqual(done, ['pass:polish', 'check.run'])
  done.length = 0
  await passRequired({ gates: {}, required: {} })
  assert.deepEqual(done, [], 'optional gates are never touched')
})
