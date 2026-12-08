// #38 选中段落交给对话：选区工具条「引用到对话」→ 该段（带段号）进输入区引用条 → 发送时「【引用第 n 段】原文」拼在用户要求前面。
// 纯模块 quotes.mjs 直接测；页面接线从 src/client/index.mjs 源码切出来跑（客户端模块依赖 DOM 与 Milkdown），
// 稿纸用一个最小假 DOM：ProseMirror 第一个子节点是虚拟光标装饰（#26 真机实测），段号必须跳过它。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { QUOTES_MAX, paraOfBlock, quoteChipText, quoteWhere, quoteLine, composeQuoted, addQuote, sameQuote, parseQuotes } from '../src/client/quotes.mjs'
import { ComposerDrafts, parseDrafts } from '../src/client/composer.mjs'
import { AttachmentList, prepareRunInput } from '../src/client/attach.mjs'
import { runOptions, isEffortRejection, effortLabel } from '../src/client/reasoning.mjs'
import { attachRefusal, agentRunOptions } from '../src/client/agents.mjs'

const fakeUrls = () => ({ createObjectURL: () => 'blob:x', revokeObjectURL() {} })
const memStore = (init = null) => { const st = { raw: init, saves: 0 }; st.load = () => st.raw; st.save = v => { st.raw = v; st.saves++ }; return st }

// ---------- 纯模块 ----------
const B = (text, heading = false) => ({ heading, text })

test('quotes/#38: paraOfBlock — heading = 0, body blocks counted without headings (same 口径 as paraTarget / [n])', () => {
  const blocks = [B('标题', true), B('第一段'), B('小标题', true), B('第二段'), B('第三段')]
  assert.deepEqual(blocks.map((_, i) => paraOfBlock(blocks, i)), [0, 1, 0, 2, 3])
  assert.equal(paraOfBlock(blocks, -1), -1, '不在稿纸块里')
  assert.equal(paraOfBlock(blocks, 5), -1)
})

test('quotes/#38: chip text = 「第 n 段 · 前 20 字…」, no ellipsis when short; heading shows 标题', () => {
  const long = '本季度共组织安全检查4次，覆盖全部场馆与临时搭建区域，发现隐患十二处'
  assert.equal(quoteChipText({ para: 3, text: long }), `第 3 段 · ${[...long].slice(0, 20).join('')}…`)
  assert.equal(quoteChipText({ para: 2, text: '短句。' }), '第 2 段 · 短句。')
  assert.equal(quoteChipText({ para: 0, text: '关于安全检查的报告' }), '标题 · 关于安全检查的报告')
  assert.equal(quoteChipText({ para: 1, text: '  多个\n\n空白  ' }), '第 1 段 · 多个 空白', '换行与连续空白压成一个空格')
})

test('quotes/#38: composeQuoted — quote lines first (in order), blank line, then the request; quotes only → only the lines', () => {
  const qs = [{ para: 2, text: '本季度共组织安全检查4次。' }, { para: 5, text: '下个月还要继续加大检查力度。' }]
  assert.equal(composeQuoted(qs, '把这两段合并精简'), '【引用第 2 段】本季度共组织安全检查4次。\n【引用第 5 段】下个月还要继续加大检查力度。\n\n把这两段合并精简')
  assert.equal(composeQuoted(qs.slice(0, 1), ''), '【引用第 2 段】本季度共组织安全检查4次。')
  assert.equal(composeQuoted([], '原样'), '原样')
  assert.equal(quoteLine({ para: 0, text: '报告' }), '【引用标题】报告')
})

test('quotes/#38: addQuote — trims, rejects empty / duplicate / the 6th, never mutates the input list', () => {
  let list = []
  for (let i = 1; i <= QUOTES_MAX; i++) {
    const out = addQuote(list, { para: i, text: `  第${i}段原文 ` })
    assert.ok(out.list, `第 ${i} 条可加`)
    list = out.list
  }
  assert.equal(QUOTES_MAX, 5)
  assert.equal(list[0].text, '第1段原文', '去首尾空白')
  const sixth = addQuote(list, { para: 6, text: '第六段' })
  assert.equal(sixth.list, undefined)
  assert.match(sixth.error, /最多引用 5 段/)
  assert.equal(list.length, 5, '原列表不变')
  assert.match(addQuote([], { para: 1, text: ' \n ' }).error, /没有文字/)
  assert.match(addQuote([{ para: 2, text: 'x' }], { para: 2, text: 'x' }).error, /已经在引用里/)
  assert.ok(addQuote([{ para: 2, text: 'x' }], { para: 3, text: 'x' }).list, '同文不同段不算重复')
  assert.ok(sameQuote({ para: 1, text: 'a' }, { para: 1, text: 'a' }))
})

test('quotes/#38: parseQuotes keeps only {para: int>=0, text: non-empty}, at most 5', () => {
  assert.deepEqual(parseQuotes('x'), [])
  assert.deepEqual(parseQuotes([{ para: 1, text: 'a', extra: 1 }, { para: -1, text: 'b' }, { para: 1.5, text: 'c' }, { para: 2, text: ' ' }, null, { para: 0, text: '题' }]), [{ para: 1, text: 'a' }, { para: 0, text: '题' }])
  assert.equal(parseQuotes(Array.from({ length: 9 }, (_, i) => ({ para: i, text: 't' }))).length, 5)
})

// ---------- 草稿表：引用随文字存 localStorage ----------
test('composer/#38: quotes are recorded per doc, survive a refresh (new instance), switch with the doc, and are cleared by sent', () => {
  const st = memStore()
  const c1 = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st, () => 9)
  const qa = [{ para: 2, text: 'A 稿第二段' }]
  const b = c1.switch('A', 'B', '', new AttachmentList(fakeUrls()), qa)
  assert.deepEqual(b.quotes, [], 'B 没有引用')
  assert.deepEqual(JSON.parse(st.raw).drafts.A, { text: '', files: [], at: 9, quotes: qa }, '只有引用也存草稿')
  const c2 = new ComposerDrafts(() => new AttachmentList(fakeUrls()), st)
  const a = c2.switch('', 'A', '', new AttachmentList(fakeUrls()))
  assert.deepEqual(a.quotes, qa, '刷新后引用还在')
  a.quotes.push({ para: 9, text: '改返回值' })
  assert.deepEqual(c2.peek('A').quotes, qa, '返回的是拷贝，改它不动存着的')
  c2.sent('A')
  assert.equal(c2.peek('A'), null)
  // 没有引用时不写 quotes 键（旧格式逐字不变）
  c2.record('C', 't', new AttachmentList(fakeUrls()))
  assert.equal('quotes' in c2.peek('C'), false)
  assert.deepEqual(parseDrafts(JSON.stringify({ drafts: { D: { text: '', files: [], quotes: [{ para: 1, text: 'q' }] } } })), { D: { text: '', files: [], at: 0, quotes: [{ para: 1, text: 'q' }] } })
  assert.deepEqual(parseDrafts(JSON.stringify({ drafts: { E: { text: '', files: [], quotes: [{ para: 'x' }] } } })), {}, '坏引用丢弃后为空就不留')
  c2.dismissLost('C', 't', new AttachmentList(fakeUrls()), [{ para: 1, text: 'q' }])
  assert.deepEqual(c2.peek('C').quotes, [{ para: 1, text: 'q' }], '「知道了」重记时带引用')
})

// ---------- 页面接线（切片） ----------
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  return src.slice(s, e)
}
const composerBlock = slice('  function addAttachments(', '  function renderChips()')
const sendBlock = slice('  // target：发送发起时的稿件', '  // #15: each agent has its own model key (modelKey). #55')
const quoteSelBlock = slice('  function quoteSelection() {', '  function closeRewrite() {')
const blockOfBlock = slice('  const blockOf = node => {', '  function hideRwBar()')
const paperBlocksLine = slice('  const paperBlocks = () =>', '\n')

// 最小假稿纸：每块一个文本节点；Range 按全文字符位置算 toString（DOM 的 toString 本来就是不加分隔地拼文本）。
function fakePaper(blocksSpec, { decoText = '' } = {}) {
  const pm = { classList: { contains: c => c === 'ProseMirror' }, children: [], nodeType: 1 }
  const host = { querySelector: q => (q === '.ProseMirror' ? pm : null), contains: el => { for (let e = el; e; e = e.parentElement) if (e === pm) return true; return false } }
  const mk = (tag, cls, text) => {
    const el = { nodeType: 1, tagName: tag, parentElement: pm, classList: { contains: c => cls.includes(c) }, textContent: text, childNodes: [] }
    el.matches = sel => sel.split(',').map(s => s.trim()).some(s => (s.startsWith('[class*="') ? cls.some(c => c.includes(s.slice(9, -2))) : cls.includes(s.slice(1))))
    if (text) el.childNodes.push({ nodeType: 3, data: text, parentElement: el })
    return el
  }
  // #26：第一个子节点是虚拟光标装饰
  pm.children.push(mk('DIV', ['prosemirror-virtual-cursor'], decoText))
  for (const [tag, text] of blocksSpec) pm.children.push(mk(tag, [], text))
  const texts = pm.children.flatMap(el => el.childNodes)
  const flat = texts.map(t => t.data).join('')
  const offsetOf = (node, off) => {
    let at = 0
    for (const t of texts) {
      if (t === node) return at + off
      if (node.nodeType === 1 && t.parentElement === node && off === node.childNodes.length) return at + t.data.length
      at += t.data.length
    }
    throw new Error('position not in paper')
  }
  const range = () => {
    const r = { setStart(n, o) { r.startContainer = n; r.startOffset = o }, setEnd(n, o) { r.endContainer = n; r.endOffset = o },
      toString: () => flat.slice(offsetOf(r.startContainer, r.startOffset), offsetOf(r.endContainer, r.endOffset)),
      cloneRange() { const c = range(); c.setStart(r.startContainer, r.startOffset); c.setEnd(r.endContainer, r.endOffset); return c } }
    return r
  }
  const body = pm.children.slice(1)
  const deco = pm.children[0]
  const pageDoc = { sel: null, getSelection: () => pageDoc.sel, createRange: range }
  /** 选中第 i 块（不含装饰）[from, to) 字；endBlock 给了就选到那一块的第 endTo 字。 */
  const select = (i, from, to, endBlock = i, endTo = to) => {
    const r = range()
    const at = k => (k === 'deco' ? deco : body[k])
    r.setStart(at(i).childNodes[0], from)
    r.setEnd(at(endBlock).childNodes[0], endTo)
    pageDoc.sel = { isCollapsed: false, rangeCount: 1, getRangeAt: () => r, toString: () => r.toString() }
  }
  return { pm, host, body, pageDoc, select }
}

const PAPER = [
  ['H1', '关于第三季度安全检查情况的报告'],
  ['P', '为落实场馆安全责任，现将本季度检查情况报告如下。'],
  ['P', '本季度共组织安全检查4次，覆盖全部场馆与临时搭建区域。'],
  ['P', '检查发现隐患十二处，已全部整改完毕。'],
  ['H2', '下一步工作'],
  ['P', '下个月还要继续加大检查力度。'],
]

/** 页面：输入区（引用条 + 草稿表）+ 选区引用 + 发送，全部是真源码切片。 */
function page({ paper = PAPER, connectImpl, runImpl, docId = 'doc-A', store = memStore(), decoText = '', fallback = '' } = {}) {
  const urls = fakeUrls()
  const calls = { notify: [], run: [], rpc: [], msgs: [], focus: 0, sentDrafts: [], hidden: 0 }
  const fp = fakePaper(paper, { decoText })
  const state = { id: docId, running: false, dirty: false, doc: { meta: { path: `/drafts/${docId}` } }, model: null, effort: '',
    attachments: new AttachmentList(urls), agent: 'hermes', frozenDropped: null, quotes: [], composers: new ComposerDrafts(() => new AttachmentList(urls), store) }
  const input = { value: '', focus() { calls.focus++ }, setSelectionRange(a, b) { calls.caret = [a, b] } }
  const box = () => ({ style: { display: 'none' }, kids: [], replaceChildren(...k) { this.kids = k } })
  const lostEl = box(); const quoteEl = box()
  const hh = (tag, props, ...kids) => ({ tag, ...props, kids })
  const live = { run: async (inp, opts) => { calls.run.push([inp, opts]); if (runImpl) runImpl() } }
  const ctx = {
    identity: { profile: 'default' },
    ui: { notify: (m, level) => calls.notify.push([m, level]) },
    rpc: { call: async (name, inp) => { calls.rpc.push([name, inp]); if (name === 'chat.prepare') return { session_id: `s-${inp.id}`, instructions: 'INS' }; if (name === 'doc.attach') return { path: `origin/${inp.name}`, markdown: `origin/${inp.name}.md`, commit: 'c' }; throw new Error(`unexpected ${name}`) } },
  }
  const names = {
    state, input, ctx, h: hh, lostEl, quoteEl, renderChips: () => {}, rejectReason: () => '', quoteChipText, quoteWhere, addQuote, sameQuote, composeQuoted, paraOfBlock,
    connect: async id => (connectImpl ? connectImpl(id, live) : live), addMsg: (r, t) => calls.msgs.push([r, t]), setRunning: on => { state.running = on }, save: async () => {}, pickModel: async () => null,
    errText: e => String(e?.message || e), runOptions, isEffortRejection, effortLabel, attachRefusal, agentRunOptions, prepareRunInput, uploadToHost: async () => { throw new Error('no upload') }, toBase64: () => 'AQID',
    contextUsed: () => {}, refreshRole: async () => {}, runBy: () => null, afterRun: () => {}, tryFallback: async () => fallback,
    pageDoc: fp.pageDoc, paperHost: fp.host, hideRwBar: () => { calls.hidden++ },
  }
  const keys = Object.keys(names)
  const body = `${composerBlock}\n${sendBlock}\n${blockOfBlock}\n${paperBlocksLine}\n${quoteSelBlock}\nreturn { send, swapComposer, recordComposer, removeQuote, addQuoteToComposer, renderQuotes, quoteSelection, dismissLost, addAttachments }`
  const fns = new Function(...keys, body)(...keys.map(k => names[k]))
  if (fallback) state.role = { role: 'draft' }
  const chips = () => (quoteEl.style.display === 'none' ? [] : quoteEl.kids.map(k => ({ para: k['data-para'], text: k.kids[0].text, title: k.title })))
  return { ...fns, state, input, calls, fp, quoteEl, chips, store, select: fp.select }
}

test('#38 用例1：选中一段 → 「引用到对话」→ 引用条出现，含段号与该段原文前 20 字，焦点回输入框', () => {
  const m = page()
  m.select(2, 0, 13) // 第 2 段（body[2]）：「本季度共组织安全检查4次，」
  m.quoteSelection()
  assert.equal(m.calls.hidden, 1, '点了即收起工具条')
  const chips = m.chips()
  assert.equal(chips.length, 1)
  assert.equal(chips[0].text, '第 2 段 · 本季度共组织安全检查4次，')
  assert.equal(chips[0].title, '本季度共组织安全检查4次，', '悬停看全文')
  assert.deepEqual(m.state.quotes, [{ para: 2, text: '本季度共组织安全检查4次，' }])
  assert.equal(m.calls.focus, 1, '焦点回输入框')
  assert.equal(m.store.raw && JSON.parse(m.store.raw).drafts['doc-A'].quotes.length, 1, '随草稿记下')
  // 整段选中、超过 20 字：截前 20 字加省略号
  const all = PAPER[1][1]
  m.select(1, 0, all.length)
  m.quoteSelection()
  assert.equal(m.chips()[1].text, `第 1 段 · ${[...all].slice(0, 20).join('')}…`)
})

test('#38 用例2：段号——选中第 3 段得「第 3 段」（跳过虚拟光标装饰，标题不计）；标题得「标题」；第二个标题之后接着数', () => {
  const m = page()
  assert.equal(m.fp.pm.children[0].classList.contains('prosemirror-virtual-cursor'), true, '夹具：第一个子节点是虚拟光标装饰')
  m.select(3, 0, 9) // body[3] = 第 3 个正文段
  m.quoteSelection()
  assert.equal(m.state.quotes[0].para, 3)
  assert.match(m.chips()[0].text, /^第 3 段 · 检查发现隐患十二处/)
  m.select(0, 0, 7)
  m.quoteSelection()
  assert.equal(m.state.quotes[1].para, 0)
  assert.match(m.chips()[1].text, /^标题 · 关于第三季度/)
  m.select(5, 0, 5)
  m.quoteSelection()
  assert.equal(m.state.quotes[2].para, 4, 'H2 不计段号：下一段是第 4 段')
})

test('#38 选区跨段：只引用起始那一段在选区里的部分，并提示；终点落在下一段开头（三击整段）不算跨段', () => {
  const m = page()
  m.select(2, 6, 3, 3, 4) // 从第 2 段第 6 字选到第 3 段第 4 字
  m.quoteSelection()
  assert.deepEqual(m.state.quotes, [{ para: 2, text: '安全检查4次，覆盖全部场馆与临时搭建区域。' }])
  assert.ok(m.calls.notify.some(([t, lv]) => /选区跨了几段，只引用了起始的第 2 段/.test(t) && lv === 'info'))
  const n = m.calls.notify.length
  m.select(3, 0, 0, 4, 0) // 第 3 段整段 + 终点在下一块的 0 位置
  m.select(3, 0, 18, 4, 0)
  m.quoteSelection()
  assert.deepEqual(m.state.quotes[1], { para: 3, text: '检查发现隐患十二处，已全部整改完毕。' })
  assert.equal(m.calls.notify.length, n, '没有跨段提示')
})

test('#38 用例3：发送时 run 的 input 以「【引用第 n 段】原文」开头、按加入顺序，空一行后是用户要求；气泡与检索词同此', async () => {
  const m = page()
  m.select(2, 0, 13); m.quoteSelection()
  m.select(5, 0, 14); m.quoteSelection()
  m.input.value = '把这两段合并精简'
  await m.send()
  const want = '【引用第 2 段】本季度共组织安全检查4次，\n【引用第 4 段】下个月还要继续加大检查力度。\n\n把这两段合并精简'
  assert.equal(m.calls.run.length, 1)
  assert.equal(m.calls.run[0][0], want)
  assert.ok(m.calls.run[0][0].startsWith('【引用第 2 段】本季度'))
  assert.deepEqual(m.calls.msgs.find(([r]) => r === 'user'), ['user', want], '用户气泡显示带引用的整条')
  assert.equal(m.calls.rpc.find(([n]) => n === 'chat.prepare')[1].query, want)
})

test('#38 用例4：只有引用、没有文字也能发送（空值校验放宽）；什么都没有仍不发', async () => {
  const m = page()
  await m.send()
  assert.equal(m.calls.run.length, 0, '空输入、无引用：不发')
  m.select(3, 0, 18); m.quoteSelection()
  m.input.value = '   '
  await m.send()
  assert.equal(m.calls.run.length, 1)
  assert.equal(m.calls.run[0][0], '【引用第 3 段】检查发现隐患十二处，已全部整改完毕。')
})

test('#38 用例5：发送成功清空引用（界面 + 草稿）；connect 返回 null 或 run 抛错时引用保留', async () => {
  for (const [label, opts] of [['connect null', { connectImpl: () => null }], ['run throws', { runImpl: () => { throw new Error('down') } }]]) {
    const m = page(opts)
    m.select(2, 0, 13); m.quoteSelection()
    await m.send()
    assert.equal(m.state.quotes.length, 1, `${label}：引用还在`)
    assert.equal(m.chips().length, 1, `${label}：引用条还在`)
    assert.equal(JSON.parse(m.store.raw).drafts['doc-A'].quotes.length, 1, `${label}：草稿里也还在`)
    assert.ok(m.calls.msgs.some(([r]) => r === 'error'), `${label}：报了发送失败`)
  }
  const m = page()
  m.select(2, 0, 13); m.quoteSelection()
  m.input.value = '改简洁'
  await m.send()
  assert.equal(m.calls.run.length, 1)
  assert.deepEqual(m.state.quotes, [])
  assert.equal(m.chips().length, 0)
  assert.equal(m.state.composers.peek('doc-A'), null, '草稿清空')
})

test('#38 用例5b：发送途中又加了一条引用 → 受理后只去掉发出的那条，新加的留着', async () => {
  let m
  m = page({ connectImpl: (id, live) => { m.select(3, 0, 18); m.quoteSelection(); return live } })
  m.select(2, 0, 13); m.quoteSelection()
  await m.send()
  assert.equal(m.calls.run[0][0], '【引用第 2 段】本季度共组织安全检查4次，', '发出的只有发起时那条')
  assert.deepEqual(m.state.quotes, [{ para: 3, text: '检查发现隐患十二处，已全部整改完毕。' }])
  assert.deepEqual(m.state.composers.peek('doc-A').quotes, m.state.quotes, '留下的那条仍记在草稿里')
})

test('#38 用例5c：发送时锁定的是引用的拷贝——途中有人原地改了引用数组，这一轮发出的仍是发起时那几条', async () => {
  let m
  m = page({ connectImpl: (id, live) => { m.state.quotes.push({ para: 9, text: '途中原地塞进来的' }); return live } })
  m.select(2, 0, 13); m.quoteSelection()
  await m.send()
  assert.equal(m.calls.run[0][0], '【引用第 2 段】本季度共组织安全检查4次，')
  assert.deepEqual(m.state.quotes, [{ para: 9, text: '途中原地塞进来的' }], '只去掉发出的那条')
})

test('#38 用例6：切稿隔离——A 的引用不进 B 的输入区与 B 的消息；切回 A 还在；刷新后也在', async () => {
  const m = page()
  m.select(2, 0, 13); m.quoteSelection()
  m.input.value = 'A 的要求'
  m.swapComposer('doc-A', 'doc-B'); m.state.id = 'doc-B'; m.state.doc = { meta: { path: '/drafts/doc-B' } }
  assert.deepEqual(m.state.quotes, [], 'B 没有引用')
  assert.deepEqual(m.chips(), [], 'B 的引用条为空')
  m.input.value = 'B 的要求'
  await m.send()
  assert.equal(m.calls.run[0][0], 'B 的要求', 'B 发出的消息不含 A 的原文')
  assert.doesNotMatch(m.calls.run[0][0], /本季度/)
  m.swapComposer('doc-B', 'doc-A'); m.state.id = 'doc-A'
  assert.deepEqual(m.state.quotes, [{ para: 2, text: '本季度共组织安全检查4次，' }])
  assert.equal(m.chips()[0].text, '第 2 段 · 本季度共组织安全检查4次，')
  assert.equal(m.input.value, 'A 的要求')
  // 刷新：新页面读同一份 localStorage
  const r = page({ store: m.store })
  r.state.id = ''
  r.swapComposer('', 'doc-A'); r.state.id = 'doc-A'
  assert.deepEqual(r.state.quotes, [{ para: 2, text: '本季度共组织安全检查4次，' }], '刷新后引用还在')
})

test('#38 用例6b：A 发送途中切到 B → 受理后清的是 A 存着的草稿，B 的引用不动', async () => {
  let m
  // B 稿引用的恰好是同段同文（两篇稿内容相同的情形）：受理后清引用只认发起那篇，B 的这条不能被当成「已发出」去掉
  m = page({ connectImpl: (id, live) => { m.swapComposer('doc-A', 'doc-B'); m.state.id = 'doc-B'; m.select(2, 0, 13); m.quoteSelection(); return live } })
  m.select(2, 0, 13); m.quoteSelection()
  await m.send()
  assert.equal(m.calls.run[0][0], '【引用第 2 段】本季度共组织安全检查4次，')
  assert.deepEqual(m.state.quotes, [{ para: 2, text: '本季度共组织安全检查4次，' }], 'B 的引用还在')
  assert.equal(m.state.composers.peek('doc-A'), null, 'A 的引用随草稿清掉')
  m.swapComposer('doc-B', 'doc-A'); m.state.id = 'doc-A'
  assert.deepEqual(m.state.quotes, [], '切回 A：已发出的引用不再出现')
})

test('#38 用例7：最多 5 条，第 6 条被拒并提示；× 移除一条后可再加', () => {
  const m = page({ paper: [['P', '一一'], ['P', '二二'], ['P', '三三'], ['P', '四四'], ['P', '五五'], ['P', '六六']] })
  for (let i = 0; i < 5; i++) { m.select(i, 0, 2); m.quoteSelection() }
  assert.equal(m.state.quotes.length, 5)
  m.select(5, 0, 2); m.quoteSelection()
  assert.equal(m.state.quotes.length, 5, '第 6 条不加')
  assert.equal(m.chips().length, 5)
  assert.deepEqual(m.calls.notify.at(-1), ['最多引用 5 段：先移除一条再引用', 'error'])
  const x = m.quoteEl.kids[0].kids[1]
  assert.equal(x['data-act'], 'remove-quote')
  x.onclick()
  assert.deepEqual(m.state.quotes.map(q => q.para), [2, 3, 4, 5])
  assert.equal(JSON.parse(m.store.raw).drafts['doc-A'].quotes.length, 4, '移除也记进草稿')
  m.select(5, 0, 2); m.quoteSelection()
  assert.equal(m.state.quotes.at(-1).para, 6)
})

test('#38 用例8：工具条两个按钮（换模型重写 + 引用到对话），都防丢选区；换模型重写的流程不读写引用', () => {
  assert.match(src, /'data-act': 'quote-to-chat'[^\n]*onmousedown: e => e\.preventDefault\(\), onclick: \(\) => quoteSelection\(\) \}, ic\('chat'\), '引用到对话'\)/)
  assert.match(src, /'data-role': 'rewrite-bar'[^\n]*\}, rwBtn, quoteBtn\)/, '加在同一条 rwBar 里，不另造定位')
  assert.match(src, /'data-act': 'rewrite'[^\n]*onclick: \(\) => startRewrite\(\) \}/, '换模型重写照旧走 startRewrite')
  const rw = slice('  async function startRewrite() {', '  return async () => {\n    state.disposed = true')
  assert.doesNotMatch(rw, /quote(s|Sent|Selection|El|ToComposer)/, 'startRewrite 不碰引用')
  assert.match(src, /h\('div', \{ class: 'gd-composer' \}, lostEl, quoteEl, chipsEl, input,/, '引用条在输入区、附件条之上，独立于附件')
})

test('#38 预设指令（preset）发送不带、也不清引用', async () => {
  const m = page()
  m.select(2, 0, 13); m.quoteSelection()
  await m.send('请按骨架起草')
  assert.equal(m.calls.run[0][0], '请按骨架起草')
  assert.equal(m.state.quotes.length, 1)
})

test('#38 选区起点落在非正文块（虚拟光标装饰）上：对不上段号，提示且不加', () => {
  const m = page({ decoText: '光标' })
  m.select('deco', 0, 2)
  m.quoteSelection()
  assert.deepEqual(m.state.quotes, [])
  assert.deepEqual(m.calls.notify.at(-1), ['这一块对不上段号，没有引用', 'error'])
})

test('#38 引用 + 附件一起发：附件说明在前，后面仍是「【引用…】原文」+ 要求（附件走 attachmentInput 时用的也是带引用的整条）', async () => {
  const m = page()
  m.select(2, 0, 13); m.quoteSelection()
  m.addAttachments([{ name: '材料.docx', type: '', size: 3, arrayBuffer: async () => new Uint8Array([1]).buffer }])
  m.input.value = '参考附件改'
  await m.send()
  const inp = String(m.calls.run[0][0])
  assert.match(inp, /材料\.docx/)
  assert.ok(inp.endsWith('【引用第 2 段】本季度共组织安全检查4次，\n\n参考附件改'), inp)
  assert.deepEqual(m.state.quotes, [])
})

test('#38 主模型报错、备用模型接手（retried）＝已发出：引用清空', async () => {
  const m = page({ fallback: 'retried', runImpl: () => { throw new Error('primary down') } })
  m.select(2, 0, 13); m.quoteSelection()
  await m.send()
  assert.deepEqual(m.state.quotes, [])
  assert.equal(m.state.composers.peek('doc-A'), null)
})

test('#38 点「知道了」（丢失附件提示）重记草稿时引用不丢', () => {
  const m = page()
  m.select(2, 0, 13); m.quoteSelection()
  m.state.composers.lostMap.set('doc-A', ['旧.docx'])
  m.dismissLost()
  assert.deepEqual(JSON.parse(m.store.raw).drafts['doc-A'].quotes, [{ para: 2, text: '本季度共组织安全检查4次，' }])
})

test('#38 小标题写「小标题」、一级标题写「标题」：段号仍是 0（口径不变），只改 chip 与消息里的文字', async () => {
  assert.equal(quoteWhere({ para: 0, text: 'x' }), '标题')
  assert.equal(quoteWhere({ para: 0, text: 'x', sub: true }), '小标题')
  assert.equal(quoteWhere({ para: 3, text: 'x', sub: true }), '第 3 段', '正文段忽略 sub')
  assert.deepEqual(addQuote([], { para: 2, text: 'y', sub: true }).list, [{ para: 2, text: 'y' }], '正文段不记 sub')
  assert.deepEqual(parseQuotes([{ para: 0, text: 'h', sub: true }, { para: 1, text: 'b', sub: true }, { para: 0, text: 'g', sub: 'yes' }]), [{ para: 0, text: 'h', sub: true }, { para: 1, text: 'b' }, { para: 0, text: 'g' }])
  const m = page()
  m.select(4, 0, 5) // H2「下一步工作」
  m.quoteSelection()
  m.select(0, 0, 7) // H1
  m.quoteSelection()
  assert.deepEqual(m.state.quotes, [{ para: 0, text: '下一步工作', sub: true }, { para: 0, text: '关于第三季度安' }])
  assert.equal(m.chips()[0].text, '小标题 · 下一步工作')
  assert.equal(m.chips()[1].text, '标题 · 关于第三季度安')
  // 刷新后仍是小标题
  const r = page({ store: m.store }); r.state.id = ''; r.swapComposer('', 'doc-A'); r.state.id = 'doc-A'
  assert.equal(r.state.quotes[0].sub, true)
  m.input.value = '这节标题改一下'
  await m.send()
  assert.equal(m.calls.run[0][0], '【引用小标题】下一步工作\n【引用标题】关于第三季度安\n\n这节标题改一下')
})

test('#38 跨段且起点在小标题：提示写「小标题」', () => {
  const m = page()
  m.select(4, 2, 5, 5, 3)
  m.quoteSelection()
  assert.deepEqual(m.state.quotes, [{ para: 0, text: '步工作', sub: true }])
  assert.ok(m.calls.notify.some(([t]) => t.includes('只引用了起始的小标题')))
})
