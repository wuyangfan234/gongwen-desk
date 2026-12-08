// #37 修改改为文档内行内批注：稿纸右侧页边距上的常驻圆标 + 点开的气泡（src/client/annotate.mjs）。
// 稿纸是 ProseMirror：批注只能是 paperHost 里另叠的一层，按块的 getBoundingClientRect 摆放。这里用一个带矩形的假 DOM 跑
// 真的 Annotations 类，并把 index.mjs 里真的 paperBlocks / renderChanges / renderPaper / deciding 切出来接线跑。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Annotations, annoItems, annoFor, groupByBlock, markerPos, spread, ANNO_SIZE } from '../src/client/annotate.mjs'
import { DraftRepo } from '../src/server/repo.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  assert.equal(src.indexOf(from, s + 1), -1, `block start not unique: ${from}`)
  return src.slice(s, e)
}

// ---------- 带矩形的极简假 DOM ----------
class El {
  constructor(tag, attrs = {}) {
    this.tagName = String(tag).toUpperCase(); this.cls = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean)); this.attrs = attrs
    this.dataset = {}; this.style = {}; this.children = []; this.parentNode = null; this.textContent = attrs.text || ''; this.disabled = Boolean(attrs.disabled)
    this.rect = { top: 0, left: 0, width: 0, height: 0 }
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) this.dataset[k.slice(5)] = v
    if (attrs.onclick) this.onclick = attrs.onclick
  }
  get classList() { const c = this.cls; return { contains: x => c.has(x), add: x => c.add(x), remove: x => c.delete(x), toggle: (x, on) => (on ?? !c.has(x)) ? c.add(x) : c.delete(x) } }
  append(...kids) { for (const n of kids.flat()) { if (n == null || n === false) continue; if (typeof n !== 'object') { this.textContent += String(n); continue } n.remove(); this.children.push(n); n.parentNode = this } }
  replaceChildren(...kids) { for (const n of [...this.children]) n.remove(); this.append(...kids) }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(n => n !== this); this.parentNode = null }
  matches(sel) { return sel.split(',').map(s => s.trim()).some(s => { const m = /^\[class\*="([^"]+)"\]$/.exec(s); return m ? [...this.cls].some(c => c.includes(m[1])) : s.startsWith('.') && this.cls.has(s.slice(1)) }) }
  querySelector(sel) { return this.all().find(e => e.matches(sel)) || null }
  querySelectorAll(sel) { if (sel === 'button') return this.all().filter(e => e.tagName === 'BUTTON'); const m = /data-item="([^"]+)"/.exec(sel); if (m) return this.all().filter(e => e.dataset.item === m[1]); return this.all().filter(e => e.matches(sel)) }
  all() { return this.children.flatMap(c => [c, ...c.all()]) }
  getBoundingClientRect() { const r = this.rect; return { top: r.top, left: r.left, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height } }
}
const h = (tag, attrs = {}, ...kids) => { const e = new El(tag, attrs); e.append(...kids); return e }

/** 一张稿纸：宿主 paperHost（版心左 72 / 右 64），里面 .ProseMirror，首个子节点是虚拟光标装饰。blocks: [{tag, text, height}] */
function paper(blocks, { width = 794, padRight = 64, padLeft = 72, top = 100, left = 300, cursor = true } = {}) {
  const host = new El('div', { class: 'gd-paper' })
  host.rect = { top, left, width, height: 1000 }
  const pm = new El('div', { class: 'ProseMirror' })
  host.append(pm)
  if (cursor) { const c = new El('div', { class: 'prosemirror-virtual-cursor' }); c.rect = { top: top + 56, left: left + padLeft, width: 0, height: 0 }; pm.append(c) }
  let y = top + 56
  for (const b of blocks) {
    const el = new El(b.tag || 'p'); el.textContent = b.text
    el.rect = { top: y, left: left + padLeft, width: width - padLeft - padRight, height: b.height || 39 }
    y += el.rect.height
    pm.append(el)
  }
  return { host, pm, padRight }
}
/** index.mjs 里真的 paperBlocks（剔除虚拟光标装饰节点）。 */
const paperBlocksOf = paperHost => new Function('paperHost', `${slice('  const paperBlocks = ', '  /** 点清单')}\nreturn paperBlocks`)(paperHost)

function annotations(p, { pops = [] } = {}) {
  const obs = { ro: [], mo: [], roCb: null, moCb: null, resize: null, frames: [] }
  class RO { constructor(cb) { obs.roCb = cb } observe(el) { obs.ro.push(el) } disconnect() { obs.ro.length = 0 } }
  class MO { constructor(cb) { obs.moCb = cb } observe(el, o) { obs.mo.push([el, o]) } disconnect() { obs.mo.length = 0 } }
  const win = { getComputedStyle: () => ({ paddingRight: `${p.padRight}px` }), addEventListener: (t, f) => { if (t === 'resize') obs.resize = f }, removeEventListener: (t, f) => { if (t === 'resize' && obs.resize === f) obs.resize = null } }
  const a = new Annotations({
    h, host: p.host, blocks: paperBlocksOf(p.host), win, RO, MO, raf: f => obs.frames.push(f),
    renderPop: (g, close) => { pops.push(g); return [h('div', { class: 'gd-anno-pop-head', text: `${g.items.length} 条` }), ...g.items.map(i => h('div', { class: 'gd-change', 'data-item': i.id }, h('button', { 'data-act': 'accept' })))] },
  })
  const flush = () => { const f = obs.frames.splice(0); f.forEach(fn => fn()) }
  return { a, obs, flush, marks: () => p.host.querySelectorAll('.gd-anno-mark') }
}
const item = (id, para, quote, extra = {}) => ({ id, para, quote, after: `${quote}（改）`, reason: '理由', basis: '依据', status: 'pending', round: 1, roundBy: 'assistant', ...extra })

const BLOCKS = [
  { tag: 'h1', text: '关于某某工作的报告' },
  { text: '第一段正文，介绍背景。' },
  { text: '第二段正文，说明做法。' },
  { text: '第三段正文，列出成效。', height: 78 },
  { tag: 'h2', text: '一、下一步安排' },
  { text: '第四段正文，提出计划。' },
  { text: '第五段正文，写明保障。' },
]

// ---------- 用例 1：段号不偏（抓 ProseMirror 首个虚拟光标装饰节点那个坑） ----------
test('#37 case1: a change on para 3 hangs its marker on the 3rd paragraph (not the 2nd) — the virtual-cursor node is not counted', () => {
  const p = paper(BLOCKS)
  const { a, marks } = annotations(p)
  // 原文片段在稿纸上找不到（如正文刚改过）时按段号：第 3 段 = 「第三段正文」（标题不计）
  a.set([item('c1', 3, '这句已经不在稿上了')])
  const [m] = marks()
  assert.ok(m, 'one marker')
  assert.equal(m.dataset.para, '3')
  const blocks = paperBlocksOf(p.host)()
  assert.equal(blocks[Number(m.dataset.block)].textContent, '第三段正文，列出成效。')
  // 纵向对齐第 3 段的第一行（不是第 2 段）
  const third = p.pm.children.find(e => e.textContent.startsWith('第三段'))
  assert.equal(parseFloat(m.style.top), Math.round(third.rect.top - p.host.rect.top + (38 - ANNO_SIZE) / 2), 'first line (38px) of the 3rd paragraph')
  // 有原文片段时按片段：同样落在第 3 段
  a.set([item('c1', 3, '列出成效')])
  assert.equal(blocks[Number(marks()[0].dataset.block)].textContent, '第三段正文，列出成效。')
  // 改标题（para 0）放在标题右上方
  a.set([item('t', 0, '关于某某工作的报告')])
  const t = marks()[0]
  assert.equal(t.dataset.para, '0')
  assert.equal(parseFloat(t.style.top), Math.max(4, 56 - ANNO_SIZE / 2))
})

// ---------- 用例 2：同段合并 ----------
test('#37 case2: two changes on para 5 → a single marker showing 2; opening it lists both', () => {
  const p = paper(BLOCKS)
  const pops = []
  const { a, marks } = annotations(p, { pops })
  a.set([item('c1', 5, '第五段正文'), item('c2', 5, '写明保障'), item('c3', 1, '介绍背景')])
  const ms = marks()
  assert.equal(ms.length, 2, 'para 1 and para 5')
  const five = ms.find(m => m.dataset.para === '5')
  assert.equal(five.dataset.n, '2')
  assert.equal(five.textContent, '2', 'the marker shows the merged count')
  five.onclick({ stopPropagation() {} })
  assert.equal(pops.at(-1).items.length, 2)
  assert.deepEqual(pops.at(-1).items.map(i => i.id), ['c1', 'c2'])
  const pop = p.host.querySelector('.gd-anno-pop')
  assert.ok(pop, 'bubble shown')
  // 稿纸外右侧没有地方（没给 wrap）：气泡放在第 5 段整段的下方，被改的这一段不被遮住
  const fifth = p.pm.children.find(e => e.textContent.startsWith('第五段'))
  assert.equal(pop.dataset.side, 'inside')
  assert.ok(parseFloat(pop.style.top) >= fifth.rect.top + fifth.rect.height - p.host.rect.top, `bubble top ${pop.style.top} below the paragraph`)
  assert.equal(pop.querySelectorAll('.gd-change').length, 2)
  // 再点一次 / 关闭：不留痕迹
  five.onclick({ stopPropagation() {} })
  assert.equal(p.host.querySelector('.gd-anno-pop'), null)
})

// ---------- 用例 3：接受后消失（服务端真往返：正文写入正确） ----------
test('#37 case3: after accepting one change its marker leaves the pending set and draft.md carries the new text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-37-'))
  try {
    const repo = new DraftRepo(root)
    const md = '# 报告\n\n第一段正文，介绍背景。\n\n第二段正文，说明做法。\n'
    const { id } = await repo.create({ title: '报告', preset: 'blank', start_mode: 'import', import_markdown: md })
    const { body_hash } = await repo.get(id)
    await repo.propose(id, { base_hash: body_hash, by: 'assistant:m', items: [
      { para: 1, quote: '介绍背景', after: '交代背景', reason: '更准' },
      { para: 2, quote: '说明做法', after: '阐明做法', reason: '更准' },
    ] })
    const before = annoItems((await repo.get(id)).pending_changes)
    assert.deepEqual(before.map(i => i.id), ['c1', 'c2'])
    const p = paper([{ tag: 'h1', text: '报告' }, { text: '第一段正文，介绍背景。' }, { text: '第二段正文，说明做法。' }])
    const { a, marks } = annotations(p)
    a.set(before)
    assert.deepEqual(marks().map(m => m.dataset.para), ['1', '2'])
    await repo.decide(id, 1, ['c1'], 'accept')
    const doc = await repo.get(id)
    assert.ok(doc.body.includes('第一段正文，交代背景。'), 'accepted text written into draft.md')
    assert.ok(!doc.body.includes('介绍背景'))
    const after = annoItems(doc.pending_changes)
    assert.deepEqual(after.map(i => i.id), ['c2'])
    p.pm.children[1].textContent = '第一段正文，交代背景。'
    a.set(after)
    assert.deepEqual(marks().map(m => m.dataset.para), ['2'], 'the accepted change has no marker any more')
    // 拒绝最后一条：没有批注，层从稿纸上摘掉
    await repo.decide(id, 1, ['c2'], 'reject')
    a.set(annoItems((await repo.get(id)).pending_changes))
    assert.equal(marks().length, 0)
    assert.equal(p.host.querySelector('.gd-anno-layer'), null)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('#37 annoItems: pending + blocked-not-dismissed only (accepted / rejected / stale / dismissed blocked are not drawn); round and proposer carried', () => {
  const rounds = [{ round: 2, by: 'assistant:x', items: [
    { id: 'a', status: 'pending' }, { id: 'b', status: 'accepted' }, { id: 'c', status: 'rejected' }, { id: 'd', status: 'stale' },
    { id: 'e', status: 'blocked' }, { id: 'f', status: 'blocked', decided_at: '2026-12-03' },
  ] }]
  assert.deepEqual(annoItems(rounds).map(i => [i.id, i.round, i.roundBy]), [['a', 2, 'assistant:x'], ['e', 2, 'assistant:x']])
  assert.deepEqual(annoItems(undefined), [])
  // 被拦截的单独成标记时是红色（blocked 类）
  const p = paper(BLOCKS)
  const { a, marks } = annotations(p)
  a.set([item('e', 2, '说明做法', { status: 'blocked' }), item('a', 4, '提出计划')])
  assert.deepEqual(marks().map(m => [m.dataset.para, m.cls.has('blocked')]), [['2', true], ['4', false]])
})

// ---------- 用例 4：切稿不残留 ----------
test('#37 case4: switching drafts leaves none of the old draft\'s markers on the new paper', () => {
  assert.deepEqual(annoFor([1, 2], 'A', 'A'), [1, 2])
  assert.deepEqual(annoFor([1, 2], 'A', 'B'), [], 'paper of A, state.doc already B → nothing drawn')
  assert.deepEqual(annoFor([1, 2], '', 'B'), [], 'no paper yet → nothing drawn')
  const p = paper(BLOCKS)
  const { a, marks, obs } = annotations(p)
  a.set([item('c1', 1, '介绍背景'), item('c2', 5, '第五段')])
  a.open(Number(marks()[0].dataset.block))
  assert.equal(marks().length, 2)
  assert.deepEqual(obs.mo.map(([el]) => el), [p.pm])
  a.detach()
  assert.deepEqual(obs.mo, [], 'the old editor is no longer observed for mutations')
  assert.deepEqual(obs.ro, [], 'nor for size')
  assert.equal(marks().length, 0)
  assert.equal(p.host.querySelector('.gd-anno-pop'), null)
  assert.equal(p.host.querySelector('.gd-anno-layer'), null)
})

test('#37 case4 (page wiring): renderPaper detaches the old markers before rebuilding and draws only for the paper\'s own draft', async () => {
  const block = slice('  async function renderPaper() {', '  // 修改卡片画两处')
  const log = []
  const state = { doc: { meta: { id: 'B', stage: 'draft' }, body: 'x', body_hash: 'h', pending_changes: [{ round: 1, by: 'a', items: [{ id: 'c1', para: 1, quote: 'q', status: 'pending' }] }] }, paper: { destroy: () => log.push('destroy') }, paperFor: 'A',
    anno: { detach: () => log.push(`detach:${state.paperFor}`), set: items => log.push(`set:${items.map(i => i.id).join(',')}:${state.paperFor}`) } }
  const paperHost = { className: '', replaceChildren: () => log.push('replace') }
  const createPaper = async () => { log.push('create'); return { destroy() {} } }
  const renderPaper = new Function('state', 'paperHost', 'createPaper', 'h', 'errText', 'renderHeader', 'annoFor', 'annoItems', `${block}\nreturn renderPaper`)(state, paperHost, createPaper, h, String, () => {}, annoFor, annoItems)
  await renderPaper()
  assert.deepEqual(log, ['detach:A', 'destroy', 'replace', 'create', 'set:c1:B'])
  assert.equal(state.paperFor, 'B')
})

test('#37 case4 (page wiring): renderChanges hands the markers [] while the paper still belongs to the previous draft; banner is a one-line summary, the right tab keeps the full list', () => {
  const block = slice('  function renderChanges() {', '  // #19 处理一条修改')
  const sets = []
  const mk = () => h('div')
  const changesEl = mk(), changesSide = mk(), changesCount = h('span')
  const state = { doc: { meta: { id: 'B', stage: 'draft' }, pending_changes: [{ round: 1, by: 'a', items: [item('c1', 1, '介绍背景'), item('c2', 2, '说明做法', { status: 'blocked' })] }] }, paperFor: 'A', anno: { set: x => sets.push(x.map(i => i.id)) } }
  const ic = () => h('i'), iconBtn = () => h('button')
  const fns = new Function('state', 'h', 'ic', 'iconBtn', 'changesEl', 'changesSide', 'changesCount', 'annoItems', 'annoFor', 'itemPlace', 'cardText', 'deciding', 'decide', 'decideMany', 'togglePanel', 'setTab', `${block}\nreturn { renderChanges, annoPop }`)(state, h, ic, iconBtn, changesEl, changesSide, changesCount, annoItems, annoFor, i => `第 ${i.para} 段`, String, () => {}, () => {}, () => {}, () => {}, () => {})
  fns.renderChanges()
  assert.deepEqual(sets.at(-1), [], 'paper of A, doc B: no markers')
  state.paperFor = 'B'
  fns.renderChanges()
  assert.deepEqual(sets.at(-1), ['c1', 'c2'])
  assert.equal(changesEl.querySelectorAll('.gd-change').length, 0, 'the banner no longer lists cards')
  assert.match(changesEl.querySelector('.gd-changes-sum').children[0].textContent, /^助手提了 1 条修改 · 被拦截 1 条 · 批注在稿纸右侧，逐条接受或拒绝$/)
  assert.equal(changesCount.textContent, '2')
  // 一个对话框：右栏没有「修改」页签了，「全部接受 / 全部拒绝」在这一行上，只管待处理的（被拦截的不在内）
  const done = []
  const fns2 = new Function('state', 'h', 'ic', 'iconBtn', 'changesEl', 'changesSide', 'changesCount', 'annoItems', 'annoFor', 'itemPlace', 'cardText', 'deciding', 'decide', 'decideMany', 'togglePanel', 'setTab', `${block}\nreturn { renderChanges }`)(state, h, ic, iconBtn, changesEl, changesSide, changesCount, annoItems, annoFor, i => `第 ${i.para} 段`, String, (id, fn) => fn(), () => {}, (items, d) => done.push([items.map(i => i.id), d]), () => {}, () => {})
  fns2.renderChanges()
  const sum = changesEl.querySelector('.gd-changes-sum').all()
  assert.ok(!sum.some(e => e.dataset.act === 'open-changes'), 'no link to a tab that no longer exists')
  sum.find(e => e.dataset.act === 'sum-accept-all').onclick()
  sum.find(e => e.dataset.act === 'sum-reject-all').onclick()
  assert.deepEqual(done, [[['c1'], 'accept'], [['c1'], 'reject']])
  // 气泡：标题行 + 这一块的卡片（同一份 changeCard：#22 换模型重写、#21 模型名、#25 拦截原因都在）
  const pop = fns.annoPop({ items: [item('c3', 1, '介绍背景', { via: 'rewrite', by: { model: 'm-x', provider: 'p' } }), item('c4', 1, '背景', { status: 'blocked', block_reason: '数字有变' })] }, () => {})
  const box = h('div', {}, ...pop)
  assert.equal(box.querySelectorAll('.gd-change').length, 2)
  const all = box.all()
  assert.ok(all.some(e => e.dataset.role === 'change-via' && e.textContent === ' · 换模型重写'))
  assert.ok(all.some(e => e.dataset.role === 'change-model' && e.textContent.includes('m-x')))
  assert.ok(all.some(e => e.dataset.role === 'block-reason' && e.textContent.startsWith('数字有变')))
  assert.ok(all.some(e => e.tagName === 'DEL' && e.textContent === '介绍背景'), 'original text')
  assert.ok(all.some(e => e.tagName === 'INS' && e.textContent === '介绍背景（改）'), 'new text')
  assert.ok(all.some(e => e.dataset.act === 'accept') && all.some(e => e.dataset.act === 'reject') && all.some(e => e.dataset.act === 'dismiss-blocked'))
  // 冻结 / 归档稿：气泡里的接受、拒绝同样禁用
  state.doc.meta.stage = 'archived'
  const frozen = h('div', {}, ...fns.annoPop({ items: [item('c5', 1, '介绍背景')] }, () => {})).all()
  assert.ok(frozen.find(e => e.dataset.act === 'accept').disabled && frozen.find(e => e.dataset.act === 'reject').disabled)
})

test('#37 deciding: the open bubble\'s buttons are disabled and its card dims together with the right tab (#19)', async () => {
  const block = slice('  async function deciding(', '  async function decideMany(')
  const box = () => { const b = h('div'); b.append(h('div', { class: 'gd-change', 'data-item': 'c1' }, h('button')), h('div', { class: 'gd-change', 'data-item': 'c2' }, h('button'))); return b }
  const changesEl = box(), changesSide = box(), pop = box()
  const state = { anno: { pop } }
  const deciding = new Function('state', 'changesEl', 'changesSide', 'renderChanges', 'CSS', `${block}\nreturn deciding`)(state, changesEl, changesSide, () => {}, { escape: s => s })
  let release
  const p = deciding('c2', () => new Promise(r => { release = r }))
  assert.ok(pop.querySelectorAll('button').every(b => b.disabled), 'bubble buttons disabled')
  assert.deepEqual(pop.querySelectorAll('.gd-change').map(c => c.cls.has('busy')), [false, true])
  release(); await p
})

// ---------- 用例 5：不挡正文 ----------
test('#37 case5: markers sit in the right margin — no rectangle overlap with any text block, layer ignores the pointer', () => {
  for (const padRight of [64, 36]) {
    const p = paper(BLOCKS, { padRight })
    const { a, marks } = annotations(p)
    a.set(BLOCKS.map((b, k) => item(`c${k}`, 0, b.text.slice(0, 6))))
    const ms = marks()
    assert.equal(ms.length, BLOCKS.length)
    const blocks = paperBlocksOf(p.host)().map(e => e.getBoundingClientRect())
    for (const m of ms) {
      const r = { left: p.host.rect.left + parseFloat(m.style.left), top: p.host.rect.top + parseFloat(m.style.top) }
      r.right = r.left + ANNO_SIZE; r.bottom = r.top + ANNO_SIZE
      for (const b of blocks) {
        const overlap = r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top
        assert.ok(!overlap, `marker ${JSON.stringify(r)} overlaps text ${JSON.stringify(b)} (padRight ${padRight})`)
      }
      assert.ok(r.right <= p.host.rect.left + p.host.rect.width, 'stays on the paper')
    }
  }
  assert.match(css, /\.gd-anno-layer \{[^}]*position: absolute;[^}]*pointer-events: none;/)
  assert.match(css, /\.gd-anno-mark \{[^}]*position: absolute;[^}]*pointer-events: auto;/)
  // 圆标纵向不叠：连着的短段落各自一个圆标时往下推
  assert.deepEqual(spread([10, 15, 100]), [10, 32, 100])
  // 右内边距放不下圆标（< 24px）时贴着稿纸右缘内侧，不越出稿纸
  assert.deepEqual(markerPos({ host: { top: 0, width: 400 }, block: { top: 10, height: 39 }, padRight: 10 }).left, 400 - ANNO_SIZE - 2)
  // 纯函数：横向放在版心右缘之外、页边距正中
  assert.deepEqual(markerPos({ host: { top: 0, width: 794 }, block: { top: 56, height: 39 }, padRight: 64 }), { top: 56 + (38 - 20) / 2, left: 794 - 64 + 22 }, 'first line = 38px')
})

// ---------- 用例 6：位置重算 ----------
test('#37 case6: resize / content change → next frame re-reads getBoundingClientRect and moves the markers (no fixed px)', () => {
  const p = paper(BLOCKS)
  const { a, obs, flush, marks } = annotations(p)
  a.set([item('c1', 3, '列出成效'), item('c2', 5, '提出计划')])
  assert.ok(obs.ro.includes(p.host) && obs.ro.includes(p.pm), 'observes the paper and the editor')
  assert.deepEqual(obs.mo.map(([el, o]) => [el === p.pm, o.subtree, o.characterData]), [[true, true, true]])
  const top = () => marks().map(m => parseFloat(m.style.top))
  const before = top()
  // 第一段变长（往下推 80px）：内容变化 → MutationObserver
  for (const el of p.pm.children.slice(2)) el.rect = { ...el.rect, top: el.rect.top + 80 }
  const n = a.relayouts
  obs.moCb(); obs.moCb() // 一次编辑多次回调，合并成一帧
  assert.equal(a.relayouts, n, 'deferred to the next frame')
  flush()
  assert.equal(a.relayouts, n + 1)
  assert.deepEqual(top(), before.map(t => t + 80))
  // 窗口变窄：稿纸宽 600、版心右缘随之左移 → ResizeObserver
  p.host.rect.width = 600
  obs.roCb(); flush()
  assert.ok(marks().every(m => parseFloat(m.style.left) === 600 - 64 + (64 - ANNO_SIZE) / 2))
  // window resize 也重算
  p.host.rect.width = 700
  obs.resize(); flush()
  assert.ok(marks().every(m => parseFloat(m.style.left) === 700 - 64 + (64 - ANNO_SIZE) / 2))
  // 开着的气泡跟着重摆：重摆（replaceChildren）不把气泡摘掉，按新矩形重新放
  a.open(Number(marks()[0].dataset.block))
  const pop0 = p.host.querySelector('.gd-anno-pop')
  assert.ok(pop0)
  const popTop0 = parseFloat(pop0.style.top)
  for (const el of p.pm.children.slice(1)) el.rect = { ...el.rect, top: el.rect.top + 50 }
  obs.roCb(); flush()
  const pop1 = p.host.querySelector('.gd-anno-pop')
  assert.ok(pop1, 'bubble still shown after a relayout')
  assert.equal(parseFloat(pop1.style.top), popTop0 + 50, 'bubble re-placed from the new rectangles')
  assert.ok(marks()[0].cls.has('open'))
  // 那一块的修改没了就关掉
  a.set([item('c2', 5, '提出计划')])
  assert.equal(p.host.querySelector('.gd-anno-pop'), null)
  // 关掉就是关掉：那一块之后又有了修改（下一轮），不会自己再弹开
  a.set([item('c3', 3, '列出成效'), item('c2', 5, '提出计划')])
  assert.equal(p.host.querySelector('.gd-anno-pop'), null, 'a closed bubble does not reopen by itself')
  assert.ok(marks().every(m => !m.cls.has('open')))
  a.dispose()
  assert.equal(obs.resize, null, 'resize listener removed on dispose')
})

test('#37 groupByBlock: append (quote "") goes to the last body paragraph; unresolvable items are left to the right-tab list', () => {
  const blocks = BLOCKS.map(b => ({ heading: /^h/.test(b.tag || ''), text: b.text }))
  const g = groupByBlock(blocks, [{ id: 'x', para: 0, quote: '' }, { id: 'y', para: 99, quote: '不存在的原文' }, { id: 'z', para: 2, quote: '说明做法' }])
  assert.deepEqual(g.map(x => [x.index, x.items.map(i => i.id)]), [[2, ['z']], [6, ['x']]])
})

test('#37 page wiring: the annotation layer is built on paperBlocks, disposed with the page, and the bubble opens on the same decide()', () => {
  assert.match(src, /state\.anno = new Annotations\(\{ h, host: paperHost, blocks: paperBlocks, renderPop: annoPop,/)
  assert.match(src, /state\.anno\?\.dispose\(\)/)
  const pop = slice('  function annoPop(group, close) {', '  /** #25 被自动校验拦截的修改')
  assert.match(pop, /group\.items\.map\(i => changeCard\(i\)\)/)
  const card = slice('  function changeCard(i) {', '  /** #37 批注气泡')
  assert.match(card, /deciding\(i\.id, \(\) => decide\(i\.round, \[i\.id\], 'accept'\)\)/)
  assert.match(card, /deciding\(i\.id, \(\) => decide\(i\.round, \[i\.id\], 'reject'\)\)/)
  // 编辑器节点不动：批注模块不往 ProseMirror 的块上加 class / 子元素
  return readFile(new URL('../src/client/annotate.mjs', import.meta.url), 'utf8').then(a => {
    assert.doesNotMatch(a, /els\[[^\]]*\]\.(classList|append|setAttribute|style)/)
    assert.doesNotMatch(a, /draft\.md|rpc\.call/)
  })
})

test('#37 bubble: placed outside the paper on the right when the scroll area has room (nothing covered); Esc closes it without a trace', () => {
  const p = paper(BLOCKS)
  const pops = []
  const { a, marks } = annotations(p, { pops })
  const wrap = { getBoundingClientRect: () => ({ right: p.host.rect.left + p.host.rect.width + 400 }) }
  a.wrap = () => wrap
  a.set([item('c1', 3, '列出成效')])
  marks()[0].onclick({})
  const pop = p.host.querySelector('.gd-anno-pop')
  assert.equal(pop.dataset.side, 'outside')
  assert.equal(parseFloat(pop.style.left), p.host.rect.width + 8, 'left of the bubble = right edge of the paper + 8')
  assert.ok(marks()[0].cls.has('open'))
  pop.attrs.onkeydown({ key: 'Escape' })
  assert.equal(p.host.querySelector('.gd-anno-pop'), null)
  assert.ok(!marks()[0].cls.has('open'), 'marker back to normal')
})

test('#37 adjacent short paragraphs with changes: markers are pushed apart instead of stacking on each other', () => {
  const p = paper([{ tag: 'h1', text: '标题' }, { text: '短一', height: 12 }, { text: '短二', height: 12 }, { text: '短三', height: 12 }])
  const { a, marks } = annotations(p)
  a.set([item('a', 1, '短一'), item('b', 2, '短二'), item('c', 3, '短三')])
  const tops = marks().map(m => parseFloat(m.style.top))
  for (let k = 1; k < tops.length; k++) assert.ok(tops[k] - tops[k - 1] >= ANNO_SIZE + 2, `markers ${k - 1}/${k} overlap: ${tops}`)
})

// ---------- 审查退回必改 1：处理一条后，同一块还有修改就重新打开气泡（页面 deciding 路径） ----------
test('#37 page wiring: rejecting one of two changes in the open bubble re-opens it on the same block with only the other; clearing the block leaves it closed; a draft switch never re-opens', async () => {
  const block = slice('  async function deciding(', '  async function decideMany(')
  const pops = []
  const blocks = [{ tag: 'h1', text: '标题' }, { text: '第一段正文，介绍背景。' }, { text: '第二段正文，说明做法。' }]
  const p = paper(blocks)
  const { a, marks } = annotations(p, { pops })
  let rows = [item('c4', 2, '说明做法'), item('c5', 2, '第二段'), item('c1', 1, '介绍背景')]
  const changesEl = h('div'), changesSide = h('div')
  const state = { anno: a, paperFor: 'A' }
  // B 稿也有「第 1 轮 c7」（编号只在稿内唯一）：换稿后按键找块会在 B 的稿纸上误开
  const rowsB = [item('c7', 2, '说明做法')]
  const renderChanges = () => a.set(state.paperFor === 'A' ? rows : rowsB)
  const deciding = new Function('state', 'changesEl', 'changesSide', 'renderChanges', 'CSS', `${block}\nreturn deciding`)(state, changesEl, changesSide, renderChanges, { escape: s => s })
  renderChanges()
  // 页面重画：openDoc → renderPaper 先 detach（关气泡）、再按新稿画
  const reload = async (drop, { shift = false, to = 'A' } = {}) => {
    a.detach(); state.paperFor = ''
    rows = rows.filter(i => !drop.includes(i.id))
    if (shift) { const n = new El('p'); n.textContent = '接受后新插入的一段。'; n.rect = { top: 150, left: 372, width: 658, height: 39 }; p.pm.children.splice(2, 0, n); n.parentNode = p.pm }
    state.paperFor = to
    a.set(state.paperFor === 'A' ? rows : rowsB)
  }
  const two = marks().find(m => m.dataset.para === '2')
  two.onclick({})
  assert.deepEqual(pops.at(-1).items.map(i => i.id), ['c4', 'c5'])
  const before = Number(two.dataset.block)
  // 拒绝 c4（顺带让正文在它前面多出一块：按条目找回块，不用旧块号）
  await deciding('c4', () => reload(['c4'], { shift: true }))
  const pop = p.host.querySelector('.gd-anno-pop')
  assert.ok(pop, 'bubble re-opened: the block still has a change')
  assert.deepEqual(pops.at(-1).items.map(i => i.id), ['c5'], 'only the remaining change is listed')
  assert.equal(Number(pop.dataset.block), before + 1, 're-located to the shifted block')
  assert.ok(marks().find(m => m.dataset.para === '2').cls.has('open'))
  // 处理掉这一块的最后一条：保持关闭
  await deciding('c5', () => reload(['c5']))
  assert.equal(p.host.querySelector('.gd-anno-pop'), null, 'block cleared → bubble stays closed')
  assert.ok(marks().every(m => !m.cls.has('open')))
  // 处理途中换了稿：不在新稿纸上重开
  rows = [item('c6', 1, '介绍背景'), item('c7', 1, '第一段')]
  renderChanges()
  marks()[0].onclick({})
  await deciding('c6', () => reload(['c6'], { to: 'B' }))
  assert.ok(marks().some(m => m.dataset.para === '2'), 'B has a marker holding a same-key change')
  assert.equal(p.host.querySelector('.gd-anno-pop'), null, 'paper changed hands → nothing re-opened')
  // 没开气泡时处理：不会凭空打开
  state.paperFor = 'A'; renderChanges()
  await deciding('c7', () => reload([]))
  assert.equal(p.host.querySelector('.gd-anno-pop'), null)
})

test('#37 reopen/openKeys: keys carry the round (c1 repeats across rounds); nothing open → []', () => {
  const p = paper(BLOCKS)
  const { a, marks } = annotations(p)
  a.set([item('c1', 1, '介绍背景', { round: 1 }), item('c1', 5, '提出计划', { round: 2 })])
  assert.deepEqual(a.openKeys(), [])
  a.open(Number(marks().find(m => m.dataset.para === '5').dataset.block))
  assert.deepEqual(a.openKeys(), ['2:c1'])
  a.close()
  assert.equal(a.reopen(['2:c1']), true)
  assert.equal(p.host.querySelector('.gd-anno-pop').dataset.block, marks().find(m => m.dataset.para === '5').dataset.block, 'round 2 c1, not round 1 c1')
  a.close()
  assert.equal(a.reopen(['3:c1']), false)
  assert.equal(a.reopen([]), false)
  assert.equal(p.host.querySelector('.gd-anno-pop'), null)
})
