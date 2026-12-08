// #29 输入框按稿保存：A 稿没发出的文字与附件不跟着切到 B 稿；切回 A 恢复；文字刷新后也在，附件丢失要明示。
// 发送这一轮锁定发起时的稿件：途中切稿，chat.prepare / doc.attach 仍用发起那篇的 id，B 稿输入框不被清。
// 页面函数直接从 src/client/index.mjs 源码切出来跑（客户端模块依赖 DOM 与 Milkdown）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { ComposerDrafts, COMPOSER_KEY, parseDrafts, serializeDrafts, missingNames } from '../src/client/composer.mjs'
import { AttachmentList, prepareRunInput } from '../src/client/attach.mjs'
import { runOptions, isEffortRejection, effortLabel } from '../src/client/reasoning.mjs'
import { attachRefusal, agentRunOptions } from '../src/client/agents.mjs'
import { quoteChipText, addQuote, sameQuote } from '../src/client/quotes.mjs'

const fakeUrls = () => {
  const urls = { made: 0, revoked: [] }
  urls.createObjectURL = () => `blob:${++urls.made}`
  urls.revokeObjectURL = u => urls.revoked.push(u)
  return urls
}
const file = (name, type = '') => ({ name, type, size: 3, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer })

// ---------- 纯模块 ----------
const memStore = (init = null) => { const st = { raw: init, saves: 0 }; st.load = () => st.raw; st.save = v => { st.raw = v; st.saves++ }; return st }
const names = l => l.files.map(f => f.name)

test('composer/#29: switching A→B records A (text + attachments), B gets an empty composer with a new list; back to A restores', () => {
  const c = new ComposerDrafts(() => new AttachmentList(fakeUrls()), memStore())
  const aList = new AttachmentList(fakeUrls())
  aList.add(file('给A的.docx'))
  const b = c.switch('A', 'B', '给 A 稿的话', aList)
  assert.equal(b.text, '')
  assert.equal(b.list.length, 0)
  assert.notEqual(b.list, aList, 'B 拿到的是新的附件列表，不是 A 的')
  assert.deepEqual(b.lost, [])
  assert.deepEqual(c.peek('A').text, '给 A 稿的话')
  assert.deepEqual(c.peek('A').files, ['给A的.docx'])
  assert.equal(c.peek('B'), null)
  const a = c.switch('B', 'A', '', b.list)
  assert.equal(a.text, '给 A 稿的话')
  assert.equal(a.list, aList, '同一个列表对象，附件一个不少')
  assert.deepEqual(a.lost, [], '内存里附件在，不算丢失')
  assert.equal(c.lists.size, 0, '正在输入框里的那篇不在内存表里')
  assert.equal(c.peek('B'), null, '空输入框不存草稿')
})

test('composer/#29: B keeps its own draft independently of A', () => {
  const c = new ComposerDrafts(() => new AttachmentList(fakeUrls()), memStore())
  const b = c.switch('A', 'B', 'A 的话', new AttachmentList(fakeUrls()))
  b.list.add(file('b.md'))
  const a = c.switch('B', 'A', 'B 的话', b.list)
  assert.equal(a.text, 'A 的话')
  assert.equal(a.list.length, 0, 'B 的附件不到 A')
  const b2 = c.switch('A', 'B', a.text, a.list)
  assert.equal(b2.text, 'B 的话')
  assert.deepEqual(names(b2.list), ['b.md'])
})

test('composer/#29: text + file names go to localStorage; a fresh page (new instance) restores the text and reports the attachments as lost', () => {
  const st = memStore()
  const c1 = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st, () => 7)
  const aList = new AttachmentList(fakeUrls()); aList.add(file('给A的.docx'))
  c1.record('A', '给 A 稿的话', aList)
  assert.deepEqual(JSON.parse(st.raw), { v: 1, drafts: { A: { text: '给 A 稿的话', files: ['给A的.docx'], at: 7 } } })
  // 刷新：新实例从 store 读
  const c2 = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st)
  const a = c2.switch('', 'A', '', new AttachmentList(fakeUrls()))
  assert.equal(a.text, '给 A 稿的话', '刷新后文字恢复')
  assert.equal(a.list.length, 0)
  assert.deepEqual(a.lost, ['给A的.docx'], '附件拿不回来，明示丢失')
  assert.deepEqual(c2.lost('A'), ['给A的.docx'])
  // 没确认就切走再刷新：仍提示
  c2.switch('A', 'B', a.text, a.list)
  const c3 = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st)
  assert.deepEqual(c3.switch('', 'A', '', new AttachmentList(fakeUrls())).lost, ['给A的.docx'])
  // 点「知道了」：不再提示，文字还在
  c3.dismissLost('A', '给 A 稿的话', new AttachmentList(fakeUrls()))
  assert.deepEqual(c3.lost('A'), [])
  const c4 = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st)
  const a4 = c4.switch('', 'A', '', new AttachmentList(fakeUrls()))
  assert.deepEqual(a4.lost, [])
  assert.equal(a4.text, '给 A 稿的话')
})

test('composer/#29: lost counts duplicates (two same-named files, one kept → one lost)', () => {
  assert.deepEqual(missingNames(['a.docx', 'a.docx', 'b.png'], ['a.docx']), ['a.docx', 'b.png'])
  assert.deepEqual(missingNames(['a.docx'], ['a.docx']), [])
})

test('composer/#29: emptying the composer drops the stored draft; whitespace-only text counts as empty', () => {
  const st = memStore()
  const c = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st)
  c.switch('A', 'B', 'old', new AttachmentList(fakeUrls()))
  const a = c.switch('B', 'A', '', new AttachmentList(fakeUrls()))
  assert.equal(a.text, 'old')
  c.switch('A', 'B', '   \n', a.list)
  assert.equal(c.peek('A'), null, '只剩空白也算没有草稿')
  assert.deepEqual(JSON.parse(st.raw).drafts, {})
  assert.equal(c.switch('B', 'A', '', new AttachmentList(fakeUrls())).text, '')
})

test('composer/#29: attachments alone (no text) are kept in memory and their names in storage', () => {
  const c = new ComposerDrafts(() => new AttachmentList(fakeUrls()), memStore())
  const l = new AttachmentList(fakeUrls()); l.add(file('x.docx'))
  c.switch('A', 'B', '', l)
  assert.deepEqual(c.peek('A').files, ['x.docx'])
  assert.equal(c.switch('B', 'A', '', new AttachmentList(fakeUrls())).list, l)
})

test('composer/#29: same doc → null (nothing moves); no previous doc → nothing recorded', () => {
  const st = memStore()
  const c = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st)
  const l = new AttachmentList(fakeUrls()); l.add(file('x.docx'))
  assert.equal(c.switch('A', 'A', 'text', l), null)
  assert.equal(c.peek('A'), null)
  const first = c.switch('', 'A', 'stray', l)
  assert.equal(first.text, '')
  assert.equal(st.saves, 0, '页面刚打开时 from 为空，不记')
  assert.equal(c.lists.size, 0)
})

test('composer/#29: sent clears the stored draft (text, names, lost) of that doc only', () => {
  const st = memStore()
  const c = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st)
  c.record('A', 'a', new AttachmentList(fakeUrls()))
  c.record('B', 'b', new AttachmentList(fakeUrls()))
  c.lostMap.set('A', ['x.docx'])
  c.sent('A')
  assert.equal(c.peek('A'), null)
  assert.deepEqual(c.lost('A'), [])
  assert.equal(c.peek('B').text, 'b')
  assert.deepEqual(Object.keys(JSON.parse(st.raw).drafts), ['B'], '写回 localStorage')
})

test('composer/#29: storage — bad JSON / bad entries ignored, size capped by recency, unavailable storage does not throw', () => {
  assert.deepEqual(parseDrafts('{oops'), {})
  assert.deepEqual(parseDrafts(JSON.stringify({ drafts: { A: { text: 1, files: 'x' }, B: { text: 'b', files: ['f', 2], at: 3 }, C: null } })), { B: { text: 'b', files: ['f'], at: 3 } })
  const drafts = Object.fromEntries([1, 2, 3].map(i => [`d${i}`, { text: 't', files: [], at: i }]))
  assert.deepEqual(Object.keys(JSON.parse(serializeDrafts(drafts, 2)).drafts), ['d3', 'd2'])
  assert.equal(COMPOSER_KEY, 'gongwen-desk:composer')
  const broken = { load: () => { throw new Error('denied') }, save: () => { throw new Error('quota') } }
  const c = new ComposerDrafts(() => new AttachmentList(fakeUrls()), broken)
  c.record('A', 'x', new AttachmentList(fakeUrls()))
  assert.equal(c.peek('A').text, 'x', '存不进 localStorage 时内存照常')
})

test('composer/#29: clearAll revokes the object URLs of every stored list, keeps the stored text', () => {
  const urls = fakeUrls()
  const st = memStore()
  const c = new ComposerDrafts(() => new AttachmentList(urls), st)
  const l = new AttachmentList(urls); l.add(file('p.png', 'image/png'))
  c.switch('A', 'B', 'keep', l)
  c.clearAll()
  assert.deepEqual(urls.revoked, ['blob:1'])
  assert.equal(c.lists.size, 0)
  assert.equal(JSON.parse(st.raw).drafts.A.text, 'keep')
})

// ---------- 页面接线（切片） ----------
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  return src.slice(s, e)
}

test('composer/#29: openDoc swaps the composer before switching state.id; dispose clears stored lists', () => {
  const open = slice('  async function openDoc(id', '  function renderHeader()')
  const swap = open.indexOf('swapComposer(state.id, id)')
  assert.ok(swap > 0, 'openDoc 调 swapComposer(原稿, 目标稿)')
  const wait = open.indexOf('if (state.handoff && state.id !== id) await state.handoff')
  assert.ok(wait > 0 && wait < open.indexOf('await save()') && wait < swap, '换稿先等交接中的发送，再保存、换输入框')
  assert.ok(swap < open.indexOf('    state.id = id\n'), '必须在 state.id 换成目标稿之前')
  assert.match(slice('  return async () => {\n    state.disposed = true', '\n}\n'), /state\.composers\.clearAll\(\)/)
})

// add/remove/record/lost/dismiss + clear/sent/swap 两段一起切出来跑
const composerBlock = slice('  function addAttachments(', '  function renderChips()')
function page() {
  const urls = fakeUrls()
  const st = memStore()
  const state = { id: 'A', running: false, attachments: new AttachmentList(urls), frozenDropped: null, composers: new ComposerDrafts(() => new AttachmentList(urls), st) }
  const input = { value: '' }
  const lostEl = { style: { display: 'none' }, kids: [], replaceChildren(...k) { this.kids = k } }
  const hh = (tag, props, ...kids) => ({ tag, ...props, kids })
  const calls = { painted: 0 }
  // #38 引用条的函数也在这一段里（renderQuotes 由 swapComposer 调）：给它一个记录子元素的假容器。
  const quoteEl = { style: { display: 'none' }, kids: [], replaceChildren(...k) { this.kids = k } }
  const fns = new Function('state', 'input', 'renderChips', 'lostEl', 'h', 'rejectReason', 'ctx', 'quoteEl', 'quoteChipText', 'addQuote', 'sameQuote', `${composerBlock}\nreturn { addAttachments, removeAttachment, recordComposer, renderLost, dismissLost, clearAttachments, composerSent, swapComposer }`)(
    state, input, () => { calls.painted++ }, lostEl, hh, () => '', { ui: { notify() {} } }, quoteEl, quoteChipText, addQuote, sameQuote)
  const lostText = () => (lostEl.style.display === 'none' ? '' : lostEl.kids.filter(k => k.class === 't').map(k => k.text).join('|'))
  return { ...fns, state, input, st, lostEl, lostText, calls, urls }
}

test('composer/#29: swapComposer puts B\'s (empty) composer in place and repaints; back to A restores; clearAttachments(list) clears only that list', () => {
  const m = page()
  m.input.value = '给 A 稿的话'
  m.addAttachments([file('给A的.docx')])
  const aList = m.state.attachments
  m.swapComposer('A', 'B'); m.state.id = 'B'
  assert.equal(m.input.value, '', 'B 稿输入框为空')
  assert.equal(m.state.attachments.length, 0, 'B 稿没有附件')
  const painted = m.calls.painted
  m.swapComposer('B', 'B')
  assert.equal(m.calls.painted, painted, '同一篇不动')
  m.swapComposer('B', 'A'); m.state.id = 'A'
  assert.equal(m.input.value, '给 A 稿的话')
  assert.equal(m.state.attachments, aList)
  const other = new AttachmentList(m.urls); other.add(file('o.docx'))
  m.clearAttachments(other)
  assert.equal(other.length, 0)
  assert.equal(m.state.attachments.length, 1, '当前稿的附件不受影响')
})

test('composer/#29: typing / adding / removing attachments records the draft into localStorage', () => {
  const m = page()
  m.input.value = '写一半'; m.recordComposer()
  assert.equal(JSON.parse(m.st.raw).drafts.A.text, '写一半')
  m.addAttachments([file('x.docx')])
  assert.deepEqual(JSON.parse(m.st.raw).drafts.A.files, ['x.docx'])
  m.removeAttachment(0)
  assert.deepEqual(JSON.parse(m.st.raw).drafts.A.files, [])
})

test('composer/#29: after a refresh the lost attachments are shown in the composer until 知道了', () => {
  const m = page()
  m.st.raw = JSON.stringify({ v: 1, drafts: { A: { text: '给 A 稿的话', files: ['给A的.docx'], at: 1 } } })
  m.state.composers = new ComposerDrafts(() => new AttachmentList(m.urls), m.st)
  m.state.id = ''
  m.swapComposer('', 'A'); m.state.id = 'A'
  assert.equal(m.input.value, '给 A 稿的话')
  assert.match(m.lostText(), /刷新页面后，上次没发出的附件已丢失：给A的\.docx/)
  m.dismissLost()
  assert.equal(m.lostText(), '')
  assert.deepEqual(JSON.parse(m.st.raw).drafts.A.files, [], '确认后不再记丢失的文件名')
  // 切到没有丢失的稿，提示收起
  m.st.raw = JSON.stringify({ v: 1, drafts: { A: { text: 't', files: ['z.png'], at: 1 } } })
  m.state.composers = new ComposerDrafts(() => new AttachmentList(m.urls), m.st)
  m.state.id = ''
  m.swapComposer('', 'A'); m.state.id = 'A'
  assert.match(m.lostText(), /z\.png/)
  m.swapComposer('A', 'B'); m.state.id = 'B'
  assert.equal(m.lostText(), '', 'B 没有丢失的附件')
})

test('composer/#29: composerSent clears the stored draft; still on that doc → re-records what is in the box now', () => {
  const m = page()
  m.input.value = 'x'; m.recordComposer()
  m.input.value = ''
  m.composerSent('A')
  assert.equal(m.state.composers.peek('A'), null)
  m.input.value = '受理前又打的字'
  m.composerSent('A')
  assert.equal(m.state.composers.peek('A').text, '受理前又打的字')
  m.state.composers.record('B', 'b', new AttachmentList(m.urls))
  m.composerSent('B')
  assert.equal(m.state.composers.peek('B'), null)
  assert.equal(m.state.composers.peek('A').text, '受理前又打的字', '别的稿的这一轮不动当前稿')
})

test('composer/#29: a frozen draft moves its attachments out with a visible note and keeps the text', () => {
  const hdr = slice('  function renderHeader()', '  async function renderPaper()')
  const blk = hdr.slice(hdr.indexOf('    if (frozen && state.attachments.length) {'), hdr.indexOf('    composerHint.textContent'))
  const m = page()
  m.input.value = '没发出的话'
  m.addAttachments([file('x.docx')])
  new Function('frozen', 'state', 'clearAttachments', 'recordComposer', 'renderLost', blk)(true, m.state, () => m.clearAttachments(), () => m.recordComposer(), () => m.renderLost())
  assert.equal(m.state.attachments.length, 0)
  assert.match(m.lostText(), /本稿已定稿，对话不能带附件，已从输入框移出：x\.docx/)
  assert.equal(m.input.value, '没发出的话')
  assert.equal(JSON.parse(m.st.raw).drafts.A.text, '没发出的话', '文字仍记着')
  m.swapComposer('A', 'B'); m.state.id = 'B'
  assert.equal(m.lostText(), '', '换稿后不画到别的稿')
})

test('composer/#29: the textarea records on input', () => {
  assert.match(src, /'aria-label': '修改要求'[^\n]*oninput: \(\) => recordComposer\(\)/)
  assert.match(src, /composers: new ComposerDrafts\(\(\) => new AttachmentList\(\), \{ load: \(\) => localStorage\.getItem\(COMPOSER_KEY\), save: v => localStorage\.setItem\(COMPOSER_KEY, v\) \}\)/)
})

// send + attachmentInput 一起切出来：真 prepareRunInput，doc.attach 记下 id。
const sendBlock = slice('  // target：发送发起时的稿件', '  // #15: each agent has its own model key (modelKey). #55')

function load({ onPrepare, runImpl, fallback, role, refreshRole } = {}) {
  const urls = fakeUrls()
  const calls = { rpc: [], run: [], msgs: [], cleared: [], sent: [] }
  const aList = new AttachmentList(urls)
  aList.add(file('给A的.docx'))
  const state = { id: 'doc-A', running: false, dirty: false, doc: { meta: { path: '/drafts/A' } }, model: null, effort: '', attachments: aList, agent: 'hermes',
  }
  const input = { value: '给 A 稿的话' }
  const live = { run: async (inp, opts) => { calls.run.push([inp, opts]); if (runImpl) runImpl() } }
  const ctx = {
    identity: { profile: 'default' },
    rpc: { call: async (name, inp) => {
      calls.rpc.push([name, inp])
      if (name === 'chat.prepare') { if (onPrepare) onPrepare(state, input); return { session_id: 's-A', instructions: 'INS', created: false } }
      if (name === 'doc.attach') return { path: `origin/${inp.name}`, markdown: `origin/${inp.name}.md`, commit: 'c' }
      throw new Error(`unexpected ${name}`)
    } },
    ui: { notify: () => {} },
  }
  const errText = e => String(e?.message || e)
  const names = { ctx, state, input, connect: async () => live, addMsg: (r, t) => calls.msgs.push([r, t]), setRunning: on => { state.running = on }, save: async () => {}, pickModel: async () => null,
    errText, runOptions, isEffortRejection, effortLabel, clearAttachments: l => { calls.cleared.push(l); l.clear() }, attachRefusal, agentRunOptions,
    prepareRunInput, uploadToHost: async () => { throw new Error('no upload') }, toBase64: () => 'AQID', bindPrepared: () => {}, contextUsed: () => {}, runWithEffort: async (lv, inp, ins) => lv.run(inp, { instructions: ins }),
    refreshRole: refreshRole || (async () => {}), runBy: () => null, afterRun: () => {}, tryFallback: async () => fallback || '', composerSent: id => calls.sent.push(id) }
  if (fallback || role) state.role = { role: 'draft' }
  const keys = Object.keys(names)
  const fns = new Function(...keys, `${sendBlock}\nreturn { send, attachmentInput }`)(...keys.map(k => names[k]))
  return { ...fns, calls, state, input, aList }
}

test('send/#29: no switch — the .docx goes to doc A\'s origin/ and A\'s composer is cleared', async () => {
  const m = load()
  await m.send()
  const attach = m.calls.rpc.filter(([n]) => n === 'doc.attach')
  assert.deepEqual(attach.map(([, i]) => [i.id, i.name]), [['doc-A', '给A的.docx']])
  assert.equal(m.input.value, '')
  assert.deepEqual(m.calls.cleared, [m.aList])
  assert.equal(m.aList.length, 0)
  assert.deepEqual(m.calls.sent, ['doc-A'], '受理后清 A 稿草稿')
})

test('send/#29: a failed send keeps the draft (no composerSent)', async () => {
  const m = load({ runImpl: () => { throw new Error('down') } })
  await m.send()
  assert.deepEqual(m.calls.sent, [])
  assert.equal(m.aList.length, 1)
})

test('send/#29: switched to B while the send is in flight — prepare/attach stay on A, B\'s composer untouched', async () => {
  const bList = new AttachmentList(fakeUrls())
  bList.add(file('B自己的.md'))
  const m = load({ onPrepare: (state, input) => { state.id = 'doc-B'; state.doc = { meta: { path: '/drafts/B' } }; state.attachments = bList; input.value = 'B 稿正在写的话' } })
  await m.send()
  const prep = m.calls.rpc.find(([n]) => n === 'chat.prepare')[1]
  assert.equal(prep.id, 'doc-A')
  const attach = m.calls.rpc.filter(([n]) => n === 'doc.attach')
  assert.deepEqual(attach.map(([, i]) => i.id), ['doc-A'], 'A 稿的附件只进 A 稿 origin/')
  assert.match(String(m.calls.run[0][0]), /Markdown 路径：\/drafts\/A\/origin\//, '路径说明用发起那篇的目录')
  assert.equal(m.input.value, 'B 稿正在写的话', 'B 稿输入框不被清')
  assert.deepEqual(m.calls.sent, ['doc-A'], '清的是 A 稿存着的草稿')
  assert.deepEqual(m.calls.cleared, [m.aList], '清的是 A 的附件列表')
  assert.equal(bList.length, 1, 'B 稿的附件还在')
})

test('send/#29: fallback model takes over after a switch mid-send — A\'s attachments are cleared, B\'s stay', async () => {
  const bList = new AttachmentList(fakeUrls())
  bList.add(file('B自己的.md'))
  const m = load({ fallback: 'retried', runImpl: () => { throw new Error('primary down') },
    onPrepare: (state, input) => { state.attachments = bList; state.id = 'doc-B'; input.value = 'B' } })
  await m.send()
  assert.deepEqual(m.calls.cleared, [m.aList])
  assert.equal(m.aList.length, 0)
  assert.equal(bList.length, 1)
  assert.deepEqual(m.calls.sent, ['doc-A'], '备用模型接手＝已发出，清 A 稿草稿')
})

test('send/#29: while a send is handing off, state.handoff is pending; a second send is ignored; cleared afterwards', async () => {
  let seen = null
  // 有角色时 send 先 await refreshRole()，这时还没 setRunning：只有交接中这道闸能挡住第二次发送
  const m = load({ role: true, onPrepare: state => { seen = state.handoff } })
  const orig = m.calls
  const send1 = m.send()
  assert.ok(m.state.handoff instanceof Promise, '点发送即进入交接中')
  const send2 = m.send()
  await send2
  await send1
  assert.ok(seen instanceof Promise, 'chat.prepare 时仍在交接中')
  assert.equal(orig.rpc.filter(([n]) => n === 'chat.prepare').length, 1, '交接中第二次发送不重复发')
  assert.equal(m.state.handoff, null, '交接完复位')
})

test('send/#29: handoff is released even when the send fails', async () => {
  // 发送在 try 之外抛错（重新解析角色失败）：交接也要释放，否则之后换稿永远等下去
  const m = load({ role: true, refreshRole: async () => { throw new Error('role.resolve down') } })
  let resolved = false
  const p = m.send()
  m.state.handoff.then(() => { resolved = true })
  await assert.rejects(p, /role\.resolve down/)
  await Promise.resolve()
  assert.equal(resolved, true)
  assert.equal(m.state.handoff, null)
  assert.equal(m.aList.length, 1, '失败不丢附件')
})

test('send/#29: switched to B before chat.prepare (while the role is re-resolved) — prepare and attach still use doc A', async () => {
  let m
  m = load({ role: true, refreshRole: async () => { m.state.id = 'doc-B'; m.state.doc = { meta: { path: '/drafts/B' } }; m.state.attachments = new AttachmentList(fakeUrls()); m.input.value = 'B' } })
  await m.send()
  assert.equal(m.calls.rpc.find(([n]) => n === 'chat.prepare')[1].id, 'doc-A')
  assert.deepEqual(m.calls.rpc.filter(([n]) => n === 'doc.attach').map(([, i]) => i.id), ['doc-A'])
  assert.equal(m.input.value, 'B')
})
