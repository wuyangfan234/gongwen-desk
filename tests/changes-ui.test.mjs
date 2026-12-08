// #19 全量遍历复测发现：修改卡片点「接受/拒绝/全部接受」后要等 1～2 秒（服务端写盘 + 重新读稿）才变化，
// 期间按钮照常可点——看起来像没反应，双击还会让服务端再写一条「处理修改」空提交。
// deciding() 在处理期间禁用两处卡片的全部按钮、挡住重复点击，结束后按最新稿重画。
// index.mjs 依赖 DOM/Milkdown，node 下加载不了：按源码切出 deciding 块，用假 DOM 跑。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')

function load() {
  const start = src.indexOf('  async function deciding(')
  const end = src.indexOf('  async function decideMany(')
  assert.ok(start > 0 && end > start, 'deciding block not found')
  const block = src.slice(start, end)
  const button = () => ({ disabled: false })
  const card = id => ({ id, classes: new Set(), classList: { add(c) { this._c.add(c) }, _c: null } })
  const mkBox = () => {
    const buttons = [button(), button(), button()]
    const cards = [card('c1'), card('c2')]
    for (const c of cards) c.classList._c = c.classes
    return {
      buttons, cards,
      querySelectorAll(sel) {
        if (sel === 'button') return buttons
        if (sel === '.gd-change') return cards
        const m = /data-item="([^"]+)"/.exec(sel)
        return m ? cards.filter(c => c.id === m[1]) : []
      },
    }
  }
  const changesEl = mkBox()
  const changesSide = mkBox()
  const state = {}
  let renders = 0
  const renderChanges = () => { renders++ }
  const CSS = { escape: s => s }
  const deciding = new Function('state', 'changesEl', 'changesSide', 'renderChanges', 'CSS', `${block}\nreturn deciding`)(state, changesEl, changesSide, renderChanges, CSS)
  return { deciding, state, changesEl, changesSide, renders: () => renders }
}

test('deciding: buttons in both card lists are disabled and the clicked card dims while the decision is in flight', async () => {
  const t = load()
  let release
  const pending = t.deciding('c2', () => new Promise(r => { release = r }))
  for (const box of [t.changesEl, t.changesSide]) {
    assert.ok(box.buttons.every(b => b.disabled), 'all change buttons disabled while deciding')
    assert.deepEqual(box.cards.map(c => c.classes.has('busy')), [false, true])
  }
  assert.equal(t.state.deciding, true)
  release()
  await pending
  assert.equal(t.state.deciding, false)
  assert.equal(t.renders(), 1, 'cards re-rendered from the refreshed draft afterwards')
})

test('deciding: a second click (double click / another card) while one is in flight is ignored', async () => {
  const t = load()
  let release
  let calls = 0
  const first = t.deciding('c1', () => { calls++; return new Promise(r => { release = r }) })
  await t.deciding('c2', () => { calls++ })
  await t.deciding(null, () => { calls++ })
  assert.equal(calls, 1)
  release()
  await first
  await t.deciding('c2', () => { calls++ })
  assert.equal(calls, 2, 'usable again once the first decision finished')
})

test('deciding: a failed decision re-enables the cards (re-render) instead of leaving them stuck', async () => {
  const t = load()
  await assert.rejects(t.deciding(null, async () => { throw new Error('boom') }), /boom/)
  assert.equal(t.state.deciding, false)
  assert.equal(t.renders(), 1)
  // 「全部接受」把两张卡都淡出
  const u = load()
  let release
  const p = u.deciding(null, () => new Promise(r => { release = r }))
  assert.deepEqual(u.changesEl.cards.map(c => c.classes.has('busy')), [true, true])
  release(); await p
})

test('page wiring: accept / reject / accept-all all go through deciding()', () => {
  assert.match(src, /'data-act': 'accept-all'[^\n]*onclick: \(\) => deciding\(null, \(\) => decideMany\(items, 'accept'\)\)/)
  assert.match(src, /'data-act': 'accept'[^\n]*onclick: \(\) => deciding\(i\.id, \(\) => decide\(i\.round, \[i\.id\], 'accept'\)\)/)
  assert.match(src, /'data-act': 'reject'[^\n]*onclick: \(\) => deciding\(i\.id, \(\) => decide\(i\.round, \[i\.id\], 'reject'\)\)/)
})
