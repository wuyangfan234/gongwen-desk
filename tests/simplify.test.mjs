// 去繁为简：五处少点一步的改动。纯函数直接测；页面接线按真源码切片跑（settleTitle / acceptFirstDraft / drawIssues / renderGates / renderAgents）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { autoTitle, firstDraftItems, toolbarGates } from '../src/client/flow.mjs'
import { gatePills, reviewSummary, issuesEmptyText, verifyOutcome, SEVERITY_LABEL, ISSUE_STATUS_LABEL } from '../src/client/review.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, `slice markers: ${a} … ${b}`); return src.slice(i, j) }
const flush = () => new Promise(r => setTimeout(r, 0))
const hh = (tag, attrs = {}, ...kids) => ({ tag, ...attrs, act: attrs['data-act'], kids: kids.flat().filter(k => k !== null && k !== undefined && k !== false) })
const walk = (n, out = []) => { if (n && typeof n === 'object') { out.push(n); (n.kids || []).forEach(k => walk(k, out)) } return out }

// ---------- 纯函数 ----------
test('autoTitle: only an untitled doc takes the first-line heading; a named doc is never touched', () => {
  assert.equal(autoTitle('未命名稿', '# 关于消防检查的汇报\n\n正文'), '关于消防检查的汇报')
  assert.equal(autoTitle(' 未命名稿 ', '\n\n# 标题 \n正文'), '标题')
  assert.equal(autoTitle('我起的名字', '# 正文标题\n\n正文'), '', 'a title the user chose stays')
  assert.equal(autoTitle('未命名稿', '正文第一段\n\n# 后面的标题'), '', 'heading must be the first non-empty line')
  assert.equal(autoTitle('未命名稿', '## 二级标题'), '')
  assert.equal(autoTitle('未命名稿', ''), '')
})

test('firstDraftItems: only an empty paper in new/draft takes the pending items; anything else stays with the user', () => {
  // doc.get 的 pending_changes 是按轮次分组的（真机 doc.get 原样）：[{ round, by, items: [...] }]
  const pend = [{ round: 1, by: 'assistant', items: [{ id: 'c1', status: 'pending', decided_at: '' }, { id: 'c2', status: 'blocked', decided_at: '' }, { id: 'c3', status: 'accepted', decided_at: 'x' }] }, { round: 2, by: 'assistant', items: [{ id: 'c1', status: 'pending', decided_at: '' }] }]
  const doc = (body, stage, pending_changes = pend) => ({ body, meta: { stage }, pending_changes })
  const keys = d => firstDraftItems(d).map(i => `${i.round}/${i.id}`)
  assert.deepEqual(keys(doc('', 'new')), ['1/c1', '2/c1'], 'every pending item, each carrying its round')
  assert.deepEqual(keys(doc('  \n', 'draft')), ['1/c1', '2/c1'], 'whitespace only is still empty; blocked / decided items are never accepted')
  assert.deepEqual(firstDraftItems(doc('已有一段', 'draft')), [], 'a paper with text: the user decides')
  for (const stage of ['verify', 'polish', 'frozen', 'archived']) assert.deepEqual(firstDraftItems(doc('', stage)), [], stage)
  assert.deepEqual(firstDraftItems(doc('', 'new', [])), [])
  assert.deepEqual(firstDraftItems(null), [])
})

test('toolbarGates: optional gates that were never passed stay off the toolbar; passed / stale / required ones show', () => {
  const ids = (gates, required) => toolbarGates(gatePills(gates, required)).map(p => `${p.gate}:${p.state}`)
  assert.deepEqual(ids({}, {}), [])
  assert.deepEqual(ids({ verify: { state: 'valid' }, check: { state: 'stale' } }, {}), ['verify:valid', 'check:stale'])
  assert.deepEqual(ids({}, { polish: true }), ['polish:none'], 'a required gate shows even before it is passed')
  assert.equal(gatePills({}, {}).length, 3, 'the 核实 tab still lists all three')
})

// ---------- 自动取标题 / 首稿直接写入 ----------
function flowPage({ title = '未命名稿', body = '', stage = 'new', pending = [], renameImpl } = {}) {
  const calls = { rpc: [], notify: [], header: 0, list: 0, decided: [] }
  const ref = { title: '', querySelector: () => ref.n, n: { textContent: '' } }
  const state = { id: 'doc-1', doc: { body, meta: { id: 'doc-1', title, stage }, pending_changes: pending }, renaming: false, deciding: false, dirty: false, firstDrafted: new Set() }
  const ctx = { rpc: { call: async (name, input) => { calls.rpc.push([name, input]); if (name === 'doc.rename') return renameImpl ? renameImpl(input) : { status: 'renamed', meta: { title: input.title } } } }, ui: { notify: (m, k) => calls.notify.push([m, k]) } }
  const names = {
    state, ctx, autoTitle, firstDraftItems, chatEl: { querySelectorAll: () => [ref] }, renderHeader: () => { calls.header++ }, loadList: () => { calls.list++ },
    deciding: async (id, fn) => { state.deciding = true; try { await fn() } finally { state.deciding = false } },
    decideMany: async (items, decision) => { calls.decided.push([items.map(i => `${i.round}/${i.id}`), decision]); state.doc.body = '# 初稿标题\n\n正文'; state.doc.pending_changes = [] },
  }
  const keys = Object.keys(names)
  const fns = new Function(...keys, `${slice('  async function settleTitle() {', '  async function save() {')}\nreturn { settleTitle, acceptFirstDraft }`)(...keys.map(k => names[k]))
  return { ...fns, state, calls, ref }
}

test('settleTitle: an untitled doc whose body starts with a heading is renamed without a prompt; header, greeting card and list follow', async () => {
  const m = flowPage({ body: '# 关于消防检查的汇报\n\n正文' })
  await m.settleTitle()
  assert.deepEqual(m.calls.rpc, [['doc.rename', { id: 'doc-1', title: '关于消防检查的汇报' }]])
  assert.equal(m.state.doc.meta.title, '关于消防检查的汇报')
  assert.equal(m.calls.header, 1)
  assert.equal(m.ref.n.textContent, '关于消防检查的汇报')
  assert.equal(m.calls.list, 1)
  await m.settleTitle()
  assert.equal(m.calls.rpc.length, 1, 'once named it is not renamed again')
})

test('settleTitle: a named doc, a body without a heading, or a rename in progress → no request at all', async () => {
  for (const o of [{ title: '我起的名字', body: '# 别的标题' }, { body: '没有标题的正文' }, { body: '' }]) {
    const m = flowPage(o); await m.settleTitle(); assert.deepEqual(m.calls.rpc, [], JSON.stringify(o))
  }
  const busy = flowPage({ body: '# 标题' }); busy.state.renaming = true
  await busy.settleTitle(); assert.deepEqual(busy.calls.rpc, [])
})

test('settleTitle: the doc was switched while renaming → the result goes to the old doc object only; a failed rename is silent', async () => {
  let release
  const m = flowPage({ body: '# 甲稿标题', renameImpl: input => new Promise(r => { release = () => r({ meta: { title: input.title } }) }) })
  const old = m.state.doc
  const p = m.settleTitle(); await flush()
  m.state.doc = { body: '', meta: { id: 'doc-2', title: '乙稿', stage: 'draft' } }
  release(); await p
  assert.equal(old.meta.title, '甲稿标题')
  assert.equal(m.state.doc.meta.title, '乙稿', 'the doc now on screen keeps its own title')
  assert.equal(m.calls.header, 0, 'header of the new doc is not repainted with the old result')
  const bad = flowPage({ body: '# 标题', renameImpl: () => { throw new Error('boom') } })
  await bad.settleTitle()
  assert.equal(bad.state.doc.meta.title, '未命名稿')
  assert.deepEqual(bad.calls.notify, [])
})

test('acceptFirstDraft: empty paper + pending first draft → accepted once, without a click; never a second time for the same doc', async () => {
  const pending = [{ round: 3, by: 'assistant', items: [{ id: 'c1', status: 'pending', decided_at: '' }] }]
  const m = flowPage({ pending })
  m.acceptFirstDraft(); await flush(); await flush()
  assert.deepEqual(m.calls.decided, [[['3/c1'], 'accept']], 'the items handed to decideMany carry the round (decideMany groups by it)')
  assert.deepEqual(m.calls.notify, [['初稿已写入稿纸', 'success']])
  // 同一篇稿之后哪怕又回到「空正文 + 待处理」（比如接受失败），也不再自动接受：留给人处理
  m.state.doc.body = ''; m.state.doc.pending_changes = pending
  m.acceptFirstDraft(); await flush()
  assert.equal(m.calls.decided.length, 1)
})

test('acceptFirstDraft: a paper with text, unsaved edits, a decision in progress or no pending items → nothing happens', async () => {
  const pending = [{ round: 1, by: 'assistant', items: [{ id: 'c1', status: 'pending', decided_at: '' }] }]
  const cases = [flowPage({ body: '已有正文', pending, stage: 'draft' }), flowPage({ pending: [] }), flowPage({ pending, stage: 'verify' })]
  const dirty = flowPage({ pending }); dirty.state.dirty = true; cases.push(dirty)
  const busy = flowPage({ pending }); busy.state.deciding = true; cases.push(busy)
  const running = flowPage({ pending }); running.state.running = true; cases.push(running)
  for (const m of cases) { m.acceptFirstDraft(); await flush(); assert.deepEqual(m.calls.decided, []); assert.equal(m.state.firstDrafted.size, 0) }
})

test('wiring: accept paths settle the title; a finished run offers the first draft; the hook is the real function', () => {
  assert.match(slice('  async function decideMany(', '  async function decide('), /await openDoc\(state\.id, \{ keepChat: true \}\)\n    await settleTitle\(\)/)
  assert.match(slice('  async function decide(', '  async function settleTitle('), /if \(reload\) \{ await openDoc\(state\.id, \{ keepChat: true \}\); await settleTitle\(\) \}/)
  assert.match(slice('  async function refreshAfterRun() {', '  // ---------- attachments'), /loadList\(\)\n      state\.afterRefresh\?\.\(\)/)
  assert.match(src, /afterRefresh: \(\) => acceptFirstDraft\(\)/)
  // 打开稿件走到最后也问一次（助手写初稿时切走了，回来不用再点「全部接受」）
  assert.match(slice('  async function openDoc(id, { keepChat = false } = {}) {', '  function renderHeader() {'), /    await renderPaper\(\)\n    if \(stale\(\)\) return\n[^\n]*\n[^\n]*\n    state\.afterRefresh\?\.\(\)\n    historyEl/)
})

// ---------- 核实清单：全部已解决 ----------
function issuesPage(issues, { stage = 'verify', rounds } = {}) {
  const acks = []
  const H = 'h'.repeat(64)
  const state = { id: 'doc-1', verify: { body_hash: H, rounds: rounds || [{ round: 1, body_hash: H, issues }] }, doc: { meta: { stage } }, verifyRun: null }
  const draw = () => new Function('state', 'h', 'issuesEmptyText', 'verifyOutcome', 'reviewSummary', 'SEVERITY_LABEL', 'ISSUE_STATUS_LABEL', 'locBtn', 'locatePara', 'ackIssue', `${slice('  function drawIssues() {', '  // 视图二：本稿对来源')}\nreturn drawIssues()`)(
    state, hh, issuesEmptyText, verifyOutcome, reviewSummary, SEVERITY_LABEL, ISSUE_STATUS_LABEL, () => null, () => {}, (...a) => acks.push(a))
  const all = () => draw().flatMap(n => walk(n)).filter(n => n.act === 'issues-resolve-all')
  return { state, acks, all, H }
}
const issue = (id, status = 'open') => ({ id, severity: 'mid', status, para: 1, quote: '', issue: '问题', basis: '' })

test('全部已解决: one click sends every unresolved issue of the latest checklist in one request', () => {
  const m = issuesPage([issue('v1'), issue('v2', 'ack'), issue('v3', 'resolved'), issue('v4')])
  const [btn] = m.all()
  assert.ok(btn, 'the button is drawn')
  assert.equal(btn.kids[0], '全部已解决')
  btn.onclick()
  assert.deepEqual(m.acks, [[1, ['v1', 'v2', 'v4'], 'resolved']])
})

test('全部已解决: not drawn when at most one issue is left, on a frozen doc, or on an older checklist', () => {
  assert.equal(issuesPage([issue('v1'), issue('v2', 'resolved')]).all().length, 0, 'one left: its own 已解决 is enough')
  assert.equal(issuesPage([issue('v1', 'resolved'), issue('v2', 'resolved')]).all().length, 0)
  assert.equal(issuesPage([issue('v1'), issue('v2')], { stage: 'frozen' }).all().length, 0)
  const H = 'h'.repeat(64)
  const two = issuesPage(null, { rounds: [{ round: 1, body_hash: H, issues: [issue('a1'), issue('a2')] }, { round: 2, body_hash: H, issues: [issue('b1'), issue('b2')] }] })
  const btns = two.all()
  assert.equal(btns.length, 1, 'only the newest checklist gets the button')
  btns[0].onclick()
  assert.deepEqual(two.acks, [[2, ['b1', 'b2'], 'resolved']])
})

test('ackIssue takes one id or many (the single 已解决 / 知悉 links still pass one)', () => {
  assert.match(src, /ctx\.rpc\.call\('verify\.ack', \{ id: state\.id, round, issue_ids: \[\]\.concat\(issueId\), status \}\)/)
})

// ---------- 工具条降噪 ----------
test('toolbar: saved status carries no commit hash (it moves to the tooltip)', () => {
  const header = slice('  function renderHeader() {', '  async function renderPaper() {')
  assert.match(header, /statusEl\.textContent = state\.dirty \? '未保存' : '已保存'\n/)
  assert.match(header, /statusEl\.title = `正文版本 \$\{d\.body_hash\.slice\(0, 7\)\}/)
})

test('toolbar gates: the group is hidden when no gate has anything to say, and shows only the telling ones otherwise', () => {
  const run = (gates, required = {}, stage = 'draft') => {
    const gatesEl = { style: { display: '' }, kids: null, replaceChildren(...k) { this.kids = k } }
    const state = { verify: { gates, required }, doc: { meta: { stage } } }
    new Function('state', 'h', 'gatesEl', 'gatePills', 'toolbarGates', 'passRequired', `${slice('  const gateRow = (v, attrs = {}', '  /** 稿纸顶层块')}\nrenderGates()`)(state, hh, gatesEl, gatePills, toolbarGates, () => {})
    return { display: gatesEl.style.display, gates: (gatesEl.kids || []).flatMap(n => walk(n)).filter(n => n['data-gate']).map(n => n['data-gate']) }
  }
  assert.deepEqual(run({}), { display: 'none', gates: [] })
  // 一个对话框：核实页签撤了，工具条只留文体要求必过的那几道（它们会拦定稿）
  assert.deepEqual(run({ verify: { state: 'valid' } }), { display: 'none', gates: [] })
  assert.deepEqual(run({ verify: { state: 'stale' }, check: { state: 'valid' } }, { polish: true }), { display: '', gates: ['polish'] })
  assert.deepEqual(run({ check: { state: 'valid' } }, { check: true, verify: true }), { display: '', gates: ['verify', 'check'] })
  assert.deepEqual(run({ verify: { state: 'valid' } }, {}, 'frozen'), { display: 'none', gates: [] })
  // 右栏「核实」里的那一行不过滤
  assert.match(src, /gateRow\(v, \{ 'data-role': 'panel-gates' \}\)\)/)
})

test('chat head: the execution-agent select is hidden while there is only one agent to choose', () => {
  const run = ids => {
    const agentSel = { value: '', dataset: {}, title: '', style: {}, replaceChildren() {} }
    const AGENTS = [{ id: 'hermes', label: 'Hermes', title: '' }, { id: 'dsh', label: 'dsh', title: '' }]
    new Function('state', 'h', 'agentSel', 'AGENTS', 'agentLabel', `${slice('  function renderAgents() {', '  async function setAgent(id) {')}\nrenderAgents()`)({ agent: 'hermes', agentIds: ids, agentRemoved: [] }, hh, agentSel, AGENTS, x => x)
    return agentSel.style.display
  }
  assert.equal(run(['hermes']), 'none')
  assert.equal(run(['hermes', 'dsh']), '')
})
