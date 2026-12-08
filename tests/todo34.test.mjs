// #34 切稿跳回旧稿、会话状态中断。
// 把 index.mjs 里真的 openDoc / renderPaper / 对话块（msgEl … onEvent … refreshAfterRun）/ loadRole / startVerify / archiveDoc
// 切出来，接一个假宿主跑：doc.get、createPaper、role.resolve 都可以按稿件单独挂住，模拟「先点的那篇后回来」。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { ChatCache, CHAT_CACHE_LIMIT } from '../src/client/chatcache.mjs'
import { roleForStage } from '../src/client/roles.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  assert.equal(src.indexOf(from, s + 1), -1, `block start not unique: ${from}`)
  return src.slice(s, e)
}
const openDocBlock = slice('  async function openDoc(id, { keepChat = false } = {}) {', '  function renderHeader() {')
const paperBlock = slice('  async function renderPaper() {', '  // 修改卡片画两处')
const chatBlock = slice('  // ---------- chat ----------', '  // ---------- attachments ----------')
const loadRoleBlock = slice('  async function loadRole(fresh = false) {', '  /** 发送前：配置变了')
const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)) }

// ---------- 极简假 DOM ----------
class El {
  constructor(tag, attrs = {}) {
    this.tag = tag; this.cls = attrs.class || ''; this.attrs = attrs; this.dataset = {}; this.style = {}; this.childNodes = []
    this.textContent = attrs.text || ''; this.innerHTML = ''; this.parent = null; this.scrollTop = 0; this.scrollHeight = 0; this.disabled = false
  }
  get classList() { return { contains: c => this.cls.split(/\s+/).includes(c), add: () => {}, remove: () => {} } }
  get firstChild() { return this.childNodes[0] || null }
  replaceChildren(...kids) { for (const n of this.childNodes) n.parent = null; this.childNodes = []; this.append(...kids) }
  append(...kids) { for (const n of kids.flat()) { if (!n || typeof n !== 'object') continue; n.parent?.childNodes && (n.parent.childNodes = n.parent.childNodes.filter(x => x !== n)); this.childNodes.push(n); n.parent = this } }
  remove() { if (this.parent) this.parent.childNodes = this.parent.childNodes.filter(n => n !== this); this.parent = null }
  querySelectorAll() { return [] }
  querySelector() { return null }
}
const h = (tag, attrs = {}, ...kids) => { const e = new El(tag, attrs); e.append(...kids); return e }

/** 一个「手动放行」的延迟：gate(id) 返回挂住的 promise，open(id) 放行。 */
function gates() {
  const waiting = new Map()
  return {
    hold: new Set(),
    wait(key, value) {
      if (!this.hold.has(key)) return Promise.resolve(value)
      return new Promise(resolve => waiting.set(key, () => resolve(value)))
    },
    open(key) { this.hold.delete(key); const r = waiting.get(key); waiting.delete(key); r?.() },
  }
}

const DOCS = {
  A: { meta: { id: 'A', title: 'A稿', stage: 'draft', session_id: 'sA', agent: 'hermes', agent_sessions: { hermes: 'sA' } }, body: '# A稿\n\nA 的正文', body_hash: 'hA', pending_changes: [] },
  B: { meta: { id: 'B', title: 'B稿', stage: 'draft' }, body: '# B稿\n\nB 的正文', body_hash: 'hB', pending_changes: [] },
  C: { meta: { id: 'C', title: 'C稿', stage: 'draft', session_id: 'sC', agent: 'hermes', agent_sessions: { hermes: 'sC' } }, body: '# C稿\n\nC 的正文', body_hash: 'hC', pending_changes: [] },
}
const clone = o => JSON.parse(JSON.stringify(o))

function load({ history = { sA: [{ role: 'user', content: '先前的要求' }, { role: 'assistant', content: '先前的回复' }], sC: [] }, docs = DOCS } = {}) {
  const g = { doc: gates(), paper: gates(), role: gates(), get: gates(), conn: gates(), msgs: gates() }
  const calls = { docGet: [], headers: [], lists: [], papers: [], destroyed: [], connects: [], closes: [], messages: [], gets: [], creates: 0, loadRole: [], openChat: 0, refreshList: 0, notify: [] }
  const fail = { doc: new Set(), paper: new Set() } // 放行后改为抛错（模拟读稿 / 建稿纸失败）
  const state = {
    docs: Object.keys(DOCS).map(id => ({ id })), id: '', doc: null, paper: null, dirty: false, live: null, liveSession: '', running: false,
    bubble: null, saving: false, disposed: false, agent: 'hermes', agentCaps: { pickModel: true }, agentCatalog: { ok: true }, role: null, pending: null,
    collapsed: new Set(), exported: null, ppt: null, pptBusy: false, sampleFor: '', ctxOff: new Set(), verifyView: { seg: 'issues' },
    openSeq: 0, chatSeq: 0, chatDoc: '', chats: new ChatCache(), handoff: null, rewrite: null,
  }
  const lives = []
  const ctx = {
    rpc: { call: async (name, input) => {
      if (name === 'doc.get') { calls.docGet.push(input.id); const d = await g.doc.wait(input.id, clone(docs[input.id])); if (fail.doc.has(input.id)) throw new Error(`读不到 ${input.id}`); return d }
      if (name === 'role.resolve') return g.role.wait(input.id, { role: 'draft', agent: 'hermes', model: { provider: '', model: '' }, for: input.id })
      throw new Error(`unexpected rpc ${name}`)
    } },
    ui: { notify: (m, k) => calls.notify.push([m, k]) },
    host: { sessions: {
      get: async sid => { calls.gets.push(sid); return g.get.wait(sid, { session: { id: sid } }) },
      create: async () => { calls.creates++; return {} },
      messages: async sid => { calls.messages.push(sid); return g.msgs.wait(sid, { messages: history[sid] || [] }) },
      connect: async (sid, listener) => {
        calls.connects.push(sid)
        const live = { sessionId: sid, listener, closed: false, close() { live.closed = true; calls.closes.push(sid) }, run: async () => {} }
        lives.push(live)
        return g.conn.wait(sid, live)
      },
    } },
  }
  const paperHost = new El('div')
  const chatEl = new El('div')
  const btn = () => new El('button')
  const names = {
    state, ctx, h, chatEl, paperHost,
    // openDoc 依赖
    save: async () => {}, closeRewrite: () => {}, swapComposer: () => {}, expandFor: c => c, persistTree: () => {},
    renderList: () => calls.lists.push(state.id), errText: e => String(e?.message || e),
    exportEl: new El('div'), pptEl: new El('div'), sampleEl: new El('div'), historyEl: new El('div'), contextSide: new El('div'),
    renderHeader: () => { if (state.doc) calls.headers.push(state.doc.meta.title) }, renderChanges: () => {},
    loadRole: async fresh => { calls.loadRole.push([state.id, fresh]); return false }, roleForStage, loadContext: () => {}, loadVerify: () => {},
    // renderPaper 依赖
    createPaper: async (host, { markdown }) => {
      const id = markdown.match(/^# (\w)稿/)[1]
      calls.papers.push(id)
      const paper = { id, getMarkdown: () => markdown, destroy: () => calls.destroyed.push(id) }
      const out = await g.paper.wait(id, paper)
      if (fail.paper.has(id)) throw new Error(`稿纸 ${id} 加载失败`)
      return out
    },
    // 对话块依赖
    sendBtn: btn(), attachBtn: btn(), chipsEl: { querySelectorAll: () => [] }, stopBtn: btn(), agentSel: btn(), agentModelSel: btn(), pickBtn: btn(), roleBtn: btn(),
    renderEffort: () => {}, renderInline: t => t, toolLabel: n => n, isSessionGone: () => false, agentLabel: a => a,
    textOf: c => (typeof c === 'string' ? c : ''),
    greet: () => { const e = h('div', { class: 'gd-empty gd-greet' }); e.refTitle = state.doc?.meta?.title || ''; return e },
    isEmptyReply: () => false, fallbackFor: () => null, tryFallback: () => {}, afterRun: () => {},
    loadList: () => { calls.refreshList++ },
    renderNoTools: () => {}, // #51 openChat 开头无条件重画无工具提示条（原来被恒真的 if (state.noTools) 包着、这里 state.noTools 缺省才跳过）
  }
  const keys = Object.keys(names)
  const fns = new Function(...keys, `${openDocBlock}\n${paperBlock}\n${chatBlock}\nreturn { openDoc, renderPaper, openChat, onEvent, refreshAfterRun, parkChat, connect }`)(...keys.map(k => names[k]))
  // 页面上「四处」：稿纸、标题、左栏高亮、对话栏引用卡（openChat 画的空态卡）
  const shown = () => ({
    doc: state.doc?.meta.id, title: calls.headers.at(-1), active: calls.lists.at(-1), paper: state.paper?.id,
    ref: chatEl.childNodes.find(n => n.cls.includes('gd-greet'))?.refTitle || '', chatDoc: state.chatDoc,
  })
  const msgs = () => chatEl.childNodes.filter(n => n.cls.startsWith('gd-msg')).map(n => `${n.cls.replace('gd-msg ', '').trim()}:${n.dataset.raw}`)
  const emit = (sid, event) => { for (const l of lives) if (l.sessionId === sid && !l.closed) l.listener({ session_id: sid, ...event }) }
  return { ...fns, state, calls, g, fail, chatEl, paperHost, shown, msgs, emit, lives }
}

// ---------- C.1 异步守卫：慢 doc.get + 后发请求胜出 ----------

test('#34 C1：A 的 doc.get 慢、先点 A 再点 B → 最终四处都是 B，A 晚回的结果整段丢弃', async () => {
  const t = load()
  t.g.doc.hold.add('A')
  const a = t.openDoc('A')
  await flush()
  await t.openDoc('B')
  assert.equal(t.shown().doc, 'B')
  t.g.doc.open('A') // A 的 doc.get 这才回来
  await a; await flush()
  assert.deepEqual(t.shown(), { doc: 'B', title: 'B稿', active: 'B', paper: 'B', ref: 'B稿', chatDoc: 'B' })
  assert.ok(!t.calls.headers.includes('A稿'), `A 的结果不许画标题：${t.calls.headers}`)
  assert.ok(!t.calls.papers.includes('A'), 'A 的稿纸不许建')
  assert.deepEqual(t.calls.loadRole.map(r => r[0]), ['B'], 'A 的角色不许套用')
  assert.deepEqual(t.calls.connects, [], 'A 的会话不许连（B 没有会话）')
  assert.equal(t.state.id, 'B')
})

test('#34 C1：连点 A→B→C（A 慢、B 次慢、C 立即）→ 稳定显示 C，标题从未画过 A / B', async () => {
  const t = load()
  t.g.doc.hold.add('A'); t.g.doc.hold.add('B')
  const a = t.openDoc('A'); await flush()
  const b = t.openDoc('B'); await flush()
  await t.openDoc('C')
  t.g.doc.open('B'); await b; await flush()
  t.g.doc.open('A'); await a; await flush()
  assert.deepEqual(t.shown(), { doc: 'C', title: 'C稿', active: 'C', paper: 'C', ref: 'C稿', chatDoc: 'C' })
  assert.deepEqual([...new Set(t.calls.headers)], ['C稿'])
  assert.deepEqual(t.calls.papers, ['C'])
  assert.deepEqual(t.calls.connects, ['sC'], '只连 C 的会话')
})

test('#34 C1：稿纸建到一半换稿（A 的 createPaper 晚回）→ A 那张销毁，state.paper 是 B 的', async () => {
  const t = load()
  t.g.paper.hold.add('A')
  const a = t.openDoc('A'); await flush()
  assert.deepEqual(t.calls.papers, ['A'])
  await t.openDoc('B')
  t.g.paper.open('A'); await a; await flush()
  assert.equal(t.state.paper.id, 'B', '稿纸是 B 的（保存不会把 A 的正文写进 B）')
  assert.deepEqual(t.calls.destroyed, ['A'])
  assert.deepEqual(t.shown(), { doc: 'B', title: 'B稿', active: 'B', paper: 'B', ref: 'B稿', chatDoc: 'B' })
})

test('#34 C1：一轮结束刷新稿件（refreshAfterRun）期间切到 B → A 的结果丢弃，不画回 A', async () => {
  const t = load()
  await t.openDoc('A')
  t.g.doc.hold.add('A')
  const r = t.refreshAfterRun(); await flush()
  await t.openDoc('B')
  t.g.doc.open('A'); await r; await flush()
  assert.deepEqual(t.shown(), { doc: 'B', title: 'B稿', active: 'B', paper: 'B', ref: 'B稿', chatDoc: 'B' })
})

test('#34 C1：带 keepChat 的迟到调用指向别的稿时按换稿处理（对话栏跟着换，不留在上一篇）', async () => {
  const t = load()
  await t.openDoc('A')
  await t.openDoc('C', { keepChat: true })
  assert.deepEqual(t.shown(), { doc: 'C', title: 'C稿', active: 'C', paper: 'C', ref: 'C稿', chatDoc: 'C' })
})

test('#34 C1：A 的 doc.get 晚回且失败（已切到 B）→ 不报「打开失败」，界面仍是 B', async () => {
  const t = load()
  t.g.doc.hold.add('A'); t.fail.doc.add('A')
  const a = t.openDoc('A'); await flush()
  await t.openDoc('B')
  t.g.doc.open('A'); await a; await flush()
  assert.deepEqual(t.calls.notify, [], '过期的打开失败不提示（用户已在 B 上）')
  assert.deepEqual(t.shown(), { doc: 'B', title: 'B稿', active: 'B', paper: 'B', ref: 'B稿', chatDoc: 'B' })
  // 对照：没换稿时读稿失败照常提示
  const u = load(); u.fail.doc.add('C')
  await u.openDoc('C')
  assert.match(u.calls.notify[0]?.[0] || '', /^打开失败：读不到 C/)
})

test('#34 C1：A 的稿纸晚到且加载失败（已切到 B）→ 不把「稿纸加载失败」画进 B 的稿纸区', async () => {
  const t = load()
  t.g.paper.hold.add('A'); t.fail.paper.add('A')
  const a = t.openDoc('A'); await flush()
  await t.openDoc('B')
  t.g.paper.open('A'); await a; await flush()
  assert.equal(t.paperHost.childNodes.filter(n => n.cls.includes('gd-paper-empty')).length, 0, 'B 的稿纸区没有 A 的报错')
  assert.equal(t.state.paper.id, 'B')
  // 对照：没换稿时稿纸加载失败照常显示
  const u = load(); u.fail.paper.add('C')
  await u.openDoc('C')
  assert.match(u.paperHost.childNodes.find(n => n.cls.includes('gd-paper-empty'))?.textContent || '', /稿纸加载失败：稿纸 C 加载失败/)
})

for (const [step, gate] of [['探测会话（sessions.get）', 'get'], ['连会话（sessions.connect）', 'conn'], ['拉历史（sessions.messages）', 'msgs']]) {
  test(`#34 C1：A 的对话栏画到「${step}」时切到 B → A 的会话不挂到 B、A 的历史不画进 B`, async () => {
    const t = load()
    t.g[gate].hold.add('sA')
    const a = t.openDoc('A'); await flush()
    assert.equal(t.state.chatDoc, 'A')
    await t.openDoc('B')
    t.g[gate].open('sA'); await a; await flush()
    assert.deepEqual(t.shown(), { doc: 'B', title: 'B稿', active: 'B', paper: 'B', ref: 'B稿', chatDoc: 'B' })
    assert.deepEqual(t.msgs(), [], 'A 的历史不许画进 B')
    assert.equal(t.state.live, null, 'B 没有会话：不许挂着 A 的订阅')
    assert.equal(t.state.liveSession, '')
    assert.ok(t.lives.every(l => l.closed), 'A 晚到的订阅要关掉')
    if (gate === 'get') assert.deepEqual(t.calls.connects, [], '探测回来已换稿：不再去连 A')
    if (gate !== 'msgs') assert.deepEqual(t.calls.messages, [], '已换稿：不再拉 A 的历史')
    t.emit('sA', { event: 'message.delta', delta: '串稿' })
    assert.deepEqual(t.msgs(), [])
    // 切回 A：没画完的对话栏没被停放，按会话重拉，历史完整
    await t.openDoc('A')
    assert.deepEqual(t.msgs(), ['user:先前的要求', 'assistant:先前的回复'])
    assert.equal(t.state.liveSession, 'sA')
  })
}

test('#34 C1：保存途中换了稿 → 结果只写回原稿，不改当前稿的 body_hash、不重画；存的是稿纸所属那篇', async () => {
  const saveBlock = slice('  async function save() {', '  async function setStage(to) {')
  const calls = []
  let release
  const A = clone(DOCS.A); const B = clone(DOCS.B)
  const state = { id: 'B', doc: A, paper: { getMarkdown: () => 'A 改过的正文' }, dirty: true, saving: false }
  const ctx = { rpc: { call: async (name, input) => { calls.push([name, input.id]); await new Promise(r => { release = r }); return { status: 'saved', body_hash: 'hA2', stage: 'draft' } } }, ui: { notify: () => {} } }
  const save = new Function('state', 'ctx', 'openDoc', 'loadVerify', 'renderHeader', 'loadList', 'errText', `${saveBlock}\nreturn save`)(
    state, ctx, async () => calls.push(['openDoc']), () => calls.push(['loadVerify']), () => calls.push(['renderHeader']), () => calls.push(['loadList']), String)
  const p = save(); await flush()
  assert.deepEqual(calls, [['doc.save', 'A']], 'state.id 已换成 B、稿纸仍是 A 的：存进 A')
  state.doc = B // 目标稿读回来了
  release(); await p
  assert.equal(B.body_hash, 'hB', '当前稿（B）的 body_hash 不许被 A 的保存结果改掉')
  assert.equal(A.body_hash, 'hA2')
  assert.deepEqual(calls.slice(1), [], '不重画、不重开')
  assert.equal(state.saving, false)
})

test('#34 C1：loadRole 解析期间换了稿 → 不套用原稿的角色', async () => {
  const applied = []
  const state = { id: 'A', oneShot: 1, fellBack: true, role: null, roleSig: '' }
  const g = gates(); g.hold.add('A')
  const ctx = { rpc: { call: async (name, input) => g.wait(input.id, { role: 'draft', for: input.id }) }, ui: { notify: () => {} } }
  const loadRole = new Function('state', 'ctx', 'errText', 'renderRoleBar', 'applyRole', `${loadRoleBlock}\nreturn loadRole`)(state, ctx, String, () => {}, r => { applied.push(r.for); return true })
  const p = loadRole(true)
  await flush()
  state.id = 'B'
  g.open('A')
  assert.equal(await p, false)
  assert.deepEqual(applied, [])
  state.id = 'B'
  assert.equal(await loadRole(true), true)
  assert.deepEqual(applied, ['B'])
})

test('#34 C1：开核实 / 归档等待期间切到别的稿 → 不再把原稿打开', async () => {
  // startVerify：verify.start 回来前切稿
  const start = src.indexOf('  async function startVerify('); const end = src.indexOf('  function onVerifyEvent(')
  const calls = []
  const state = { id: 'A', agent: 'hermes', model: { provider: 'p', model: 'm', apiMode: 'chat' }, effort: '', dirty: false, doc: { meta: {} } }
  const ctx = {
    rpc: { call: async name => { if (name === 'verify.start') { state.id = 'B'; return { session_id: 'vs', instructions: 'I' } } return { model: { provider: '', model: '' } } } },
    host: { sessions: { setModel: async () => {}, connect: async () => ({ run: async () => calls.push('run'), close() {} }) } }, ui: { notify: () => {} },
  }
  const startVerify = new Function('state', 'ctx', 'save', 'resolveApiMode', 'pickModel', 'runBy', 'openDoc', 'setTab', 'renderVerify', 'runOptions', 'agentRunOptions', 'VERIFY_PROMPT', 'VERIFY_PROMPT_NO_TOOLS', 'VERIFY_WAIT_MS', 'finishVerify', 'onVerifyEvent', 'errText', 'saveError', 'roleModelFor', 'hermesSetModelInput', 'agentLabel',
    `${src.slice(start, end)}\nreturn startVerify`)(state, ctx, async () => {}, async r => r, async () => null, () => ({ model: 'm' }), async id => calls.push(`open:${id}`), () => calls.push('tab'), () => calls.push('render'), () => ({}), () => ({}), 'P', 'PN', 1000, async () => {}, () => {}, String, String, () => null, m => m, a => a)
  await startVerify()
  clearTimeout(state.verifyTimer)
  assert.deepEqual(calls, ['run'], '核实照常在后台跑，但不打开原稿、不切 Tab')
  assert.equal(state.verifyRun.id, 'A')
})

test('#34 C1：归档等待期间切到别的稿 → 不打开原稿、左栏也不跳到「归档」视图；没切稿照旧跳过去', async () => {
  const arch = slice('  async function archiveDoc() {', '  function openSamplePick() {')
  // when：'archive' = doc.archive 写盘期间切稿；'view' = 切左栏视图（setLeftView 里 await loadArchived()）期间切稿
  const run = async (switchTo, when = 'archive') => {
    const calls = []
    const state = { id: 'A', doc: { meta: { id: 'A', title: 'A稿', stage: 'frozen' } }, archiving: false }
    const ctx = { ui: { prompt: async () => '', notify: m => calls.push(`notify:${m}`) }, rpc: { call: async name => { calls.push(name); if (switchTo && when === 'archive') state.id = switchTo; return {} } } }
    const setLeftView = async v => { calls.push(`view:${v}`); await flush(); if (switchTo && when === 'view') state.id = switchTo; calls.push(`view-done:${v}`) }
    const archiveDoc = new Function('state', 'ctx', 'archiveBtn', 'loadList', 'setLeftView', 'openDoc', 'saveError', `${arch}\nreturn archiveDoc`)(
      state, ctx, {}, async () => calls.push('loadList'), setLeftView, async (id, o) => { calls.push(`open:${id}:${o.keepChat}`); state.id = id }, String)
    await archiveDoc()
    return { calls: calls.filter(c => !c.startsWith('notify:')), id: state.id }
  }
  assert.deepEqual(await run('B'), { calls: ['doc.archive', 'loadList'], id: 'B' }, '写盘期间已切到 B：不切左栏视图、不重开 A')
  assert.deepEqual(await run('B', 'view'), { calls: ['doc.archive', 'loadList', 'view:archive', 'view-done:archive'], id: 'B' },
    '切视图（取归档稿）期间切到 B：B 仍是当前稿，不重开 A（否则 B 的对话栏被停放、整页跳回 A）')
  assert.deepEqual(await run(''), { calls: ['doc.archive', 'loadList', 'view:archive', 'view-done:archive', 'open:A:true'], id: 'A' }, '没切稿：左栏切到归档、重开本稿')
})

// ---------- C.2 切稿保会话 ----------

test('#34 C2：A 有对话历史 → 切 B → 切回 A：消息原样还在（同一批节点）、会话 id 不变、不新建会话、不重拉历史', async () => {
  const t = load()
  await t.openDoc('A')
  const before = t.msgs()
  const nodes = [...t.chatEl.childNodes]
  assert.deepEqual(before, ['user:先前的要求', 'assistant:先前的回复'])
  assert.deepEqual(t.calls.messages, ['sA'])
  await t.openDoc('B')
  assert.deepEqual(t.msgs(), [], 'B 的对话栏是 B 的（不串稿）')
  assert.equal(t.shown().ref, 'B稿')
  await t.openDoc('A')
  assert.deepEqual(t.msgs(), before)
  assert.ok(t.chatEl.childNodes.length === nodes.length && t.chatEl.childNodes.every((n, i) => n === nodes[i]), '取回的是同一批节点，不是重建')
  assert.deepEqual(t.calls.messages, ['sA'], '切回不重拉历史')
  assert.equal(t.calls.creates, 0, '不新建会话')
  assert.deepEqual(t.calls.connects, ['sA', 'sA'], '只重连原会话的流')
  assert.equal(t.state.liveSession, 'sA')
  assert.equal(t.state.doc.meta.session_id, 'sA')
})

test('#34 C2：A 流到一半切 B，后台跑完再切回 A：回复完整、运行态已结束；B 期间按钮不显示运行中', async () => {
  const t = load()
  await t.openDoc('A')
  t.onEvent({ event: 'run.started' }, 'A')
  t.emit('sA', { event: 'message.delta', delta: '第一段' })
  assert.equal(t.state.running, true)
  await t.openDoc('B')
  assert.equal(t.state.running, false, 'B 不显示 A 的运行中')
  assert.equal(t.lives[0].closed, false, 'A 这一轮还在跑：订阅不关')
  t.emit('sA', { event: 'message.delta', delta: '、第二段' })
  assert.deepEqual(t.msgs(), [], 'A 的后台事件不画进 B 的对话栏')
  t.emit('sA', { event: 'run.completed', output: '第一段、第二段' })
  assert.equal(t.lives[0].closed, true, '后台一轮结束就关订阅')
  await t.openDoc('A')
  assert.deepEqual(t.msgs(), ['user:先前的要求', 'assistant:先前的回复', 'assistant:第一段、第二段'])
  assert.equal(t.state.running, false)
  assert.deepEqual(t.calls.messages, ['sA'])
  assert.equal(t.calls.creates, 0)
})

test('#34 C2：A 还在跑时切回 A：运行中照旧、接上原订阅（不重连），后续增量续在同一个气泡里', async () => {
  const t = load()
  await t.openDoc('A')
  t.onEvent({ event: 'run.started' }, 'A')
  t.emit('sA', { event: 'message.delta', delta: '甲' })
  const bubble = t.state.bubble
  await t.openDoc('B')
  t.emit('sA', { event: 'message.delta', delta: '乙' })
  await t.openDoc('A')
  assert.equal(t.state.running, true)
  assert.equal(t.state.bubble, bubble)
  assert.deepEqual(t.calls.connects, ['sA'], '接上原订阅，不重连')
  assert.equal(t.state.live, t.lives[0])
  t.emit('sA', { event: 'message.delta', delta: '丙' })
  t.emit('sA', { event: 'run.completed', output: '甲乙丙' })
  assert.deepEqual(t.msgs().at(-1), 'assistant:甲乙丙')
  assert.equal(t.state.running, false)
})

test('#34 C2：切走后等目标稿读回来的这段时间，对话栏不显示原稿的消息、不显示原稿的运行中', async () => {
  const t = load()
  await t.openDoc('A')
  t.onEvent({ event: 'run.started' }, 'A')
  t.emit('sA', { event: 'message.delta', delta: '甲' })
  assert.equal(t.state.running, true)
  t.state.pending = { tools: 0, agent: 'hermes' } // A 这一轮发出时 sendNow 记下的
  t.g.doc.hold.add('B')
  const b = t.openDoc('B'); await flush()
  assert.equal(t.state.id, 'B')
  assert.deepEqual(t.msgs(), [], 'B 还没读回来：对话栏已清空，不挂着 A 的消息')
  assert.equal(t.state.running, false, 'B 还没读回来：不显示 A 的运行中（停止按钮不对着 B）')
  assert.equal(t.state.pending, null, 'A 这一轮的 pending 随停放走，不留在 B（否则 B 上的回退 / 空回复判断会拿 A 的）')
  t.g.doc.open('B'); await b
  assert.equal(t.shown().ref, 'B稿')
})

test('#34 C2：切回时该稿已换了宿主会话（如在 Studio 删了、下次发送新建）→ 不取旧会话停放的对话，按新会话拉历史', async () => {
  const docs = clone(DOCS)
  const t = load({ docs, history: { sA: [{ role: 'user', content: '旧会话的话' }], sA2: [{ role: 'user', content: '新会话的话' }] } })
  await t.openDoc('A')
  assert.deepEqual(t.msgs(), ['user:旧会话的话'])
  await t.openDoc('B')
  docs.A.meta.session_id = 'sA2'; docs.A.meta.agent_sessions.hermes = 'sA2'
  await t.openDoc('A')
  assert.deepEqual(t.msgs(), ['user:新会话的话'])
  assert.deepEqual(t.calls.messages, ['sA', 'sA2'])
  assert.equal(t.state.liveSession, 'sA2')
})

test('#34 C2：切回时换了 Agent / 会话（键对不上）→ 不取停放的对话，按新会话重画', async () => {
  const t = load()
  await t.openDoc('A')
  await t.openDoc('B')
  t.state.agent = 'dsh' // 例：本稿角色改成了 dsh（agentSession 取 agent_sessions[dsh]，没有＝空）
  await t.openDoc('A')
  assert.deepEqual(t.msgs(), [])
  assert.equal(t.state.chats.size, 0, '同稿其余停放条目作废')
})

for (const [how, change] of [['换了 Agent', t => { t.state.agent = 'dsh' }], ['A 的宿主会话 id 变了', (t, docs) => { docs.A.meta.session_id = 'sA2'; docs.A.meta.agent_sessions.hermes = 'sA2' }]]) {
  test(`#34 C2：A 还在跑时切到 B，${how}后切回 A → 作废的停放条目关掉旧订阅，旧会话后来的增量不画进新对话栏`, async () => {
    const docs = clone(DOCS)
    const t = load({ docs, history: { sA: [{ role: 'user', content: '旧会话的话' }], sA2: [] } })
    await t.openDoc('A')
    t.onEvent({ event: 'run.started' }, 'A')
    t.emit('sA', { event: 'message.delta', delta: '旧' })
    const old = t.lives[0]
    await t.openDoc('B')
    assert.equal(old.closed, false, '切走时 A 还在跑：订阅先不关')
    change(t, docs)
    await t.openDoc('A')
    assert.equal(old.closed, true, '键对不上、条目作废：旧订阅必须关掉')
    assert.equal(t.state.chats.size, 0)
    const n = t.chatEl.childNodes.length, running = t.state.running
    t.emit('sA', { event: 'message.delta', delta: '串会话' })
    t.emit('sA', { event: 'run.completed', output: '旧会话的整段回复' })
    assert.equal(t.chatEl.childNodes.length, n, '当前对话栏节点数不变')
    assert.equal(t.state.running, running, '运行态不变')
    assert.ok(!t.msgs().some(m => m.includes('串会话') || m.includes('旧会话的整段回复')))
  })
}

test('#34 C2：A 后台跑的这一轮调了工具 → 切回 A 时 pending.tools 计上了（空输出不会被当成空回复误走备用模型）', async () => {
  const t = load()
  await t.openDoc('A')
  t.onEvent({ event: 'run.started' }, 'A')
  t.state.pending = { tools: 0, agent: 'hermes' }
  await t.openDoc('B')
  t.emit('sA', { event: 'tool.started', name: 'propose_changes' })
  t.emit('sA', { event: 'message.delta', delta: '已提交修改' })
  await t.openDoc('A')
  assert.equal(t.state.pending?.tools, 1)
  assert.deepEqual(t.msgs().slice(-2), ['tool:调用 propose_changes', 'assistant:已提交修改'])
})

test('#34 C2：A 后台这一轮失败 → 切回 A 看到「运行失败」，运行态已结束、订阅已关', async () => {
  const t = load()
  await t.openDoc('A')
  t.onEvent({ event: 'run.started' }, 'A')
  await t.openDoc('B')
  t.emit('sA', { event: 'run.failed', error: '模型超时' })
  assert.equal(t.lives[0].closed, true)
  assert.deepEqual(t.msgs(), [], 'B 的对话栏不画 A 的失败')
  await t.openDoc('A')
  assert.equal(t.msgs().at(-1), 'error:运行失败：模型超时')
  assert.equal(t.state.running, false)
})

test('#34 C2：A 后台收到 run.started（如宿主排队的下一轮开跑）→ 只记在停放条目上，B 不显示运行中；切回 A 才显示', async () => {
  const t = load()
  await t.openDoc('A')
  t.onEvent({ event: 'run.started' }, 'A')
  await t.openDoc('B')
  t.state.chats.find('A').running = false // 宿主排队：上一轮的收尾与下一轮开跑之间
  t.emit('sA', { event: 'run.started' })
  assert.equal(t.state.running, false, 'B 的按钮不显示运行中')
  await t.openDoc('A')
  assert.equal(t.state.running, true, '切回 A：显示运行中')
})

// ---------- chatcache.mjs ----------

test('#34 ChatCache：按 (稿, Agent, 会话) 取；取走即删；同稿其余作废；超上限挤掉最早停放的', () => {
  const c = new ChatCache(2)
  assert.equal(CHAT_CACHE_LIMIT, 8)
  assert.deepEqual(c.park({ docId: 'A', agent: 'hermes', sid: 's1' }), [])
  c.park({ docId: 'A', agent: 'hermes', sid: 's2' })
  assert.equal(c.find('A').sid, 's1')
  const { hit, dropped } = c.take('A', 'hermes', 's1')
  assert.equal(hit.sid, 's1')
  assert.deepEqual(dropped.map(d => d.sid), ['s2'])
  assert.equal(c.size, 0)
  c.park({ docId: 'A', agent: 'hermes', sid: 's1' }); c.park({ docId: 'B', agent: 'hermes', sid: 's3' })
  const out = c.park({ docId: 'C', agent: 'hermes', sid: 's4' })
  assert.deepEqual(out.map(d => d.docId), ['A'])
  assert.equal(c.take('X', 'hermes', '').hit, null)
  assert.equal(c.clear().length, 2)
})

test('#34 页面接线：openDoc 每个 await 后查序号；换稿先停放对话栏；事件按 chatDoc 路由；卸载时关停放订阅', () => {
  const awaits = openDocBlock.split('\n').filter(l => /\bawait\b/.test(l) && !l.trim().startsWith('//'))
  assert.equal(awaits.length, 6)
  for (const l of awaits) {
    const i = openDocBlock.indexOf(l) + l.length
    const next = openDocBlock.slice(i, i + 200)
    assert.match(next, /^\n\s+if \(stale\(\)\) return/, `await 之后要先查序号：${l.trim()}`)
  }
  assert.ok(openDocBlock.indexOf('parkChat(id)') < openDocBlock.indexOf('    state.id = id\n'))
  assert.match(chatBlock, /if \(docId !== \(state\.chatDoc \?\? state\.id\)\)/)
  // connect 作废返回 null 时，发送报人话而不是 live.run 的 TypeError（走原来的「发送失败」路径）
  const sendBlock = slice('  async function sendNow(preset, round) {', '  // chat.prepare 之后本稿当前绑定会话')
  assert.match(sendBlock, /const live = await connect\(prep\.session_id\)\n\s+\/\/[^\n]*\n\s+if \(!live\) throw new Error\('发送途中对话栏切换了（换了执行 Agent 或稿件），这一轮没有发出，请重发'\)/)
  const dispose = src.slice(src.indexOf('  return async () => {\n    state.disposed = true'))
  assert.match(dispose, /state\.chats\.clear\(\)\.forEach\(closeParked\)/)
})
