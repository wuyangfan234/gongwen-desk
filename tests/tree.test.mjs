// #13 三栏工作台：左栏文件树的纯函数（ui/tree.mjs），以及页面/样式的布局不变量（读源码字符串，
// 客户端模块依赖 DOM 与 Milkdown，node 下加载不了）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { TREE_KEY, docMonth, groupDocs, readCollapsed, serializeCollapsed, toggleCollapsed, expandFor, docLabel } from '../src/client/ui/tree.mjs'
import { ICONS } from '../src/client/ui/icons.mjs'

const doc = (id, extra = {}) => ({ id, title: id, stage: 'draft', updated_at: '2026-12-01T02:00:00Z', pending: 0, ...extra })

test('docMonth reads the month from the draft id, then updated_at (Asia/Shanghai), else 其他', () => {
  assert.deepEqual(docMonth(doc('2026-12-02-通知')), { key: '2026-12', label: '2026 / 12月' })
  assert.deepEqual(docMonth(doc('2027-01-05-x')), { key: '2027-01', label: '2027 / 1月' })
  // 2026-11-30T17:00Z = 北京时间 12 月 1 日 01:00 → 12 月
  assert.deepEqual(docMonth({ id: 'legacy', updated_at: '2026-11-30T17:00:00Z' }), { key: '2026-12', label: '2026 / 12月' })
  assert.deepEqual(docMonth({ id: 'legacy' }), { key: 'other', label: '其他' })
  assert.deepEqual(docMonth(undefined), { key: 'other', label: '其他' })
})

test('groupDocs: newest month first, 其他 last, list order kept inside a group', () => {
  const docs = [doc('2026-11-20-b'), doc('2026-12-02-a'), doc('odd', { updated_at: '' }), doc('2026-12-01-c'), doc('2025-03-09-d')]
  const g = groupDocs(docs)
  assert.deepEqual(g.map(x => x.key), ['2026-12', '2026-11', '2025-03', 'other'])
  assert.deepEqual(g[0].docs.map(d => d.id), ['2026-12-02-a', '2026-12-01-c'])
  assert.equal(g[0].label, '2026 / 12月')
  assert.deepEqual(groupDocs(null), [])
})

test('collapsed state: round-trips through storage, bad values mean all expanded, new months open by default', () => {
  assert.equal(TREE_KEY, 'gongwen-desk:tree')
  let s = readCollapsed(null)
  assert.equal(s.size, 0)
  s = toggleCollapsed(s, '2026-11')
  assert.deepEqual([...readCollapsed(serializeCollapsed(s))], ['2026-11'])
  assert.equal(toggleCollapsed(s, '2026-11').size, 0)
  for (const bad of ['{', '"x"', '{"collapsed":"2026-11"}', '{"collapsed":[1,null]}']) assert.equal(readCollapsed(bad).size, 0, bad)
  // 打开一篇收起分组里的稿：分组展开；本来就展开时原样返回（调用方据此不写存储）
  const opened = expandFor(s, doc('2026-11-20-b'))
  assert.equal(opened.has('2026-11'), false)
  assert.equal(expandFor(opened, doc('2026-11-20-b')), opened)
})

test('icons are static inline SVG and carry no handlers', () => {
  for (const [name, svg] of Object.entries(ICONS)) {
    assert.match(svg, /^<svg [^>]*aria-hidden="true"/, name)
    assert.doesNotMatch(svg, /on[a-z]+=|<script|href=/i, name)
  }
})

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')

test('#49 narrow overlay starts below the centre toolbar: both read the same --gd-head-h, no mask / no z-index lift', () => {
  assert.match(css, /:root \{[^}]*--gd-head-h: 54px;/)
  assert.match(css, /\.gd-toolbar \{[^}]*height: var\(--gd-head-h\);/, 'toolbar height comes from the variable')
  const narrow = css.slice(css.indexOf('@media (max-width: 1199px)'))
  const rule = narrow.match(/\.gd-root \.gd-right \{([^}]*)\}/)[1]
  assert.match(rule, /(^|;)\s*position: absolute;/)
  assert.match(rule, /(^|;)\s*top: var\(--gd-head-h\);/, 'overlay yields the toolbar height')
  assert.doesNotMatch(rule, /top: 0;/)
  assert.match(rule, /width: min\(var\(--gd-right-w\), calc\(100% - 2 \* var\(--gd-gap\)\)\);/, 'width unchanged')
  assert.match(css, /\.gd-right \{ margin-top: var\(--gd-gap\);/, '8px breathing room under the toolbar comes from the shared margin-top')
  assert.doesNotMatch(css, /\.gd-toolbar \{[^}]*z-index/, 'toolbar not lifted above the overlay')
})

test('layout: three columns 260 / flex / 420, right column is a rounded card, <1200px collapses to a floating button', () => {
  assert.match(css, /--gd-left-w: 260px;/)
  assert.match(css, /--gd-right-w: 420px;/)
  assert.match(css, /grid-template-columns: var\(--gd-left-w\) minmax\(0, 1fr\) var\(--gd-right-w\);/)
  assert.match(css, /\.gd-right \{[^}]*border-radius: var\(--gd-radius-lg\) var\(--gd-radius-lg\) 0 0;/)
  assert.match(css, /@media \(max-width: 1199px\)[\s\S]*\.gd-root\.panel-open \.gd-right \{ display: flex; \}/)
  assert.match(src, /window\.matchMedia\?\.\('\(max-width: 1199px\)'\)/, 'JS and CSS share the breakpoint')
  for (const v of ['--gd-bg', '--gd-line', '--gd-text-1', '--gd-text-2', '--gd-text-3', '--gd-hover', '--gd-accent', '--gd-radius-sm', '--gd-radius-md', '--gd-radius-lg']) assert.match(css, new RegExp(`:root \\{[\\s\\S]*${v}:`), v)
  assert.match(css, /@media \(prefers-color-scheme: dark\)/)
  assert.match(css, /:root\[data-gd-scheme="dark"\]/)
  assert.match(css, /:focus-visible \{ outline: 1\.5px solid var\(--gd-accent\)/)
})

test('paper keeps the official-document rendering (仿宋, fixed 28.9pt line, A4 width)', () => {
  assert.match(css, /\.gd-paper \{ max-width: 794px;/)
  assert.match(css, /\.gd-paper \.milkdown \.ProseMirror p \{ text-indent: 2em; margin: 0; font-size: 16pt; line-height: 28\.9pt; padding: 0; \}/)
  assert.match(css, /font-family: "FangSong_GB2312", "仿宋_GB2312"/)
})

test('every icon-only button has aria-label and title; existing controls keep their data-act hooks', () => {
  const line = src.split('\n').find(l => l.startsWith('const iconBtn = (name, label, attrs = {}) =>'))
  assert.ok(line, 'iconBtn helper missing')
  // aria-label / title 写在展开 attrs 之后：调用方传不传都盖不掉
  assert.ok(line.indexOf("'aria-label': label, title: attrs.title || label") > line.indexOf('...attrs'), line)
  for (const act of ['new', 'import', 'save', 'history', 'panel', 'freeze', 'fork', 'stage', 'agent', 'agent-model', 'pick-model', 'effort', 'send', 'stop', 'attach', 'accept', 'reject', 'accept-all', 'open-panel', 'close-panel'])
    assert.ok(src.includes(`'data-act': '${act}'`), `data-act ${act}`)
  for (const label of ["'aria-label': '发送'", "'aria-label': '附件'", "'aria-label': '新建'", "'aria-label': '打开对话面板'"]) assert.ok(src.includes(label), label)
})

// #37 起中栏稿纸上方只留一行汇总，卡片在右栏「修改」与稿纸批注气泡里（同一份 state.doc，见 todo37.test.mjs）。
test('change cards are drawn from one state into both places; no extra request for the mirror', () => {
  const body = src.slice(src.indexOf('  function renderChanges() {'), src.indexOf('  async function decideMany'))
  assert.ok(body.includes('changesEl.replaceChildren(changesSummary(items))'))
  assert.ok(body.includes('changesSide.replaceChildren(...changeCards(items))'))
  assert.ok(body.includes('state.anno?.set(annoFor(items, state.paperFor, state.doc?.meta?.id))'))
  assert.ok(!/ctx\.rpc|ctx\.host/.test(body), 'the mirror must not fetch anything')
})

test('dist bundle carries the new layout', async () => {
  const dist = new URL('../dist/client.mjs', import.meta.url)
  if (!existsSync(dist)) return
  const bundle = await readFile(dist, 'utf8')
  for (const needle of ['gd-tree', 'gd-greet', 'gd-side-changes', 'gongwen-desk:tree', 'data-gd-scheme', '--studio-color-scheme']) assert.ok(bundle.includes(needle), needle)
})

test('folder icon: blue #2D9CDB at 20px; the grey chevron rule only reaches the direct child icon', () => {
  assert.match(ICONS.folder, /width="20" height="20"/)
  assert.match(css, /--gd-folder: #2d9cdb;/)
  assert.match(css, /\.gd-node > \.gd-ic:first-child \{ color: var\(--gd-text-3\)/)
  assert.doesNotMatch(css, /\.gd-node \.gd-ic:first-child/, 'descendant selector would grey the folder icon inside .gd-folder-ic')
  assert.match(src, /ic\('chev'\), h\('span', \{ class: 'gd-folder-ic' \}, ic\('folder'\)\)/)
})

test('reference card in the chat empty state shows only 文稿, never the stage (it is not redrawn on setStage/freeze)', () => {
  const body = src.slice(src.indexOf('  function greet(text, attrs = {}) {'), src.indexOf('  chatEl.append(greet('))
  assert.ok(body.length > 0, 'greet() not found')
  assert.match(body, /h\('span', \{ class: 'gd-ref-k', text: '文稿' \}\)/)
  assert.doesNotMatch(body, /STAGE_LABEL|\.stage\b/, 'stage in the card goes stale after setStage/freeze (keepChat skips openChat)')
  // 背景：这两处确实不重画对话区
  assert.match(src, /async function setStage[\s\S]{0,200}keepChat: true/)
  assert.match(src, /async function freeze[\s\S]{0,400}keepChat: true/)
})

// #19 遍历复测：连点三次「新建」后左栏是四行一模一样的「未命名稿」，分不清哪篇是哪篇。
test('docLabel: duplicate titles show the id sequence (未命名稿 / 未命名稿-2 / -3); unique titles unchanged', () => {
  const docs = [
    { id: '2026-12-02-未命名稿-3', title: '未命名稿' },
    { id: '2026-12-02-未命名稿-2', title: '未命名稿' },
    { id: '2026-12-02-未命名稿', title: '未命名稿' },
    { id: '2026-12-02-通知', title: '通知' },
  ]
  assert.deepEqual(docs.map(d => docLabel(d, docs)), ['未命名稿-3', '未命名稿-2', '未命名稿', '通知'])
  // 不重名：带序号的 id 也原样显示（另一篇已删）
  assert.equal(docLabel({ id: '2026-12-02-未命名稿-2', title: '未命名稿' }, [{ title: '未命名稿' }]), '未命名稿')
  // 标题本身以数字结尾：不重复拼接
  const years = [{ id: '2026-12-02-2027', title: '2027' }, { id: '2026-12-02-2027-2', title: '2027' }]
  assert.deepEqual(years.map(d => docLabel(d, years)), ['2027', '2027-2'])
  const plan = [{ id: '2026-12-02-规划-2027', title: '规划-2027' }, { id: '2026-12-03-规划-2027', title: '规划-2027' }]
  assert.deepEqual(plan.map(d => docLabel(d, plan)), ['规划-2027', '规划-2027'])
  assert.equal(docLabel(undefined, null), '')
})

test('page wiring: tree rows and the toolbar title both go through docLabel', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  assert.match(src, /text: docLabel\(d, state\.docs\)/)
  assert.match(src, /titleEl\.textContent = docLabel\(\{ id: m\.id, title: m\.title \}, state\.docs\)/)
})
