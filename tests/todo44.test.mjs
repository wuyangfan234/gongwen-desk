// #44 附件按类型拦：不收内容块的 Agent（ATTACH_AGENTS 之外，现为 dsh）只拦「会变成内容块」的附件（图片、.txt/.md、超 1.4MB
// 的办公文档）；≤1.4MB 的办公文档走 doc.attach 转 .md，运行输入是纯文字 + .md 路径，照常发。
// Hermes：#44 真宿主复验（qwen4-max、kiro/claude-opus-5.5 都读出图里的 ZQ-8842）后加进 ATTACH_AGENTS，什么附件都照常发。
// #55 内置 Ekko 已卸载：拦附件只说原因、不画切换按钮；没拿到写作台工具的那一轮只给「用无工具模式重发本轮」与「查看 Hermes 运行时」。
// 页面接线从 src/client/index.mjs 源码切出来跑（输入区 + 发送 + loadAgentState + setAgent），纯模块用真实现。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AttachmentList, prepareRunInput, becomesBlock, needsConvert, FALLBACK_MAX_BYTES } from '../src/client/attach.mjs'
import { ComposerDrafts } from '../src/client/composer.mjs'
import { runOptions, isEffortRejection, effortLabel, savedEffort } from '../src/client/reasoning.mjs'
import { AGENTS, AGENT_KEY, ATTACH_AGENTS, agentCaps, agentLabel, modelKey, savedAgentModel, attachRefusal, blockedAttachments, agentRunOptions, isDeskTool, toolMissingRound, DESK_TOOL_FRAGS } from '../src/client/agents.mjs'
import { NoToolsMarks, NO_TOOLS_RESEND_LABEL, parseChangesReply } from '../src/client/notools.mjs'
import { runtimeNote } from '../src/client/hermes-runtime.mjs'
import { TOOL_MISSING_REPLY, TOOL_MISSING_MARK } from '../src/server/toolnames.mjs'
import { quoteChipText, sameQuote, composeQuoted } from '../src/client/quotes.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  return src.slice(s, e)
}
const composerBlock = slice('  function addAttachments(', '  function renderChips()')
const sendBlock = slice('  // target：发送发起时的稿件', '  // #15: each agent has its own model key (modelKey). #55')
const agentStateBlock = slice('  const readJson = ', '  const dshModelName = ')
const eventBlock = slice('  function onEvent(event, docId) {', '  async function refreshAfterRun() {')
const setAgentBlock = slice('  // ---------- execution agent (#15) ----------', '  let storedAgent = ')

const fakeUrls = () => ({ createObjectURL: () => 'blob:x', revokeObjectURL() {} })
const file = (name, size, type = '') => ({ name, size, type, arrayBuffer: async () => new ArrayBuffer(3) })
const DOCX = () => file('report.docx', 20000, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
const PNG = () => file('photo.png', 5000, 'image/png')
const NEXT_DOC = () => file('next.docx', 9000, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
const BIGPDF = () => file('big.pdf', 1500000, 'application/pdf')

const memStorage = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }

/** 页面：输入区 + 发送 + 切 Agent，全部是真源码切片；chatEl 记下实际画进对话里的节点与挂上的按钮。 */
function page({ agent = 'dsh', files = [], text = '帮我看看附件', docId = 'doc-A', storage, prepareFail = false, onOpenChat } = {}) {
  const urls = fakeUrls()
  const calls = { notify: [], run: [], rpc: [], msgs: [], uploads: [], showModel: 0, openChat: 0, chips: 0 }
  const localStorage = storage || memStorage({ [AGENT_KEY]: agent })
  const state = { id: docId, running: false, dirty: false, doc: { meta: { path: `/drafts/${docId}` } }, effort: '', agentIds: ['hermes', 'dsh'], agentRemoved: [], noTools: new NoToolsMarks(memStorage()),
    attachments: new AttachmentList(urls), frozenDropped: null, quotes: [], composers: new ComposerDrafts(() => new AttachmentList(urls), memStorage()) }
  for (const f of files) state.attachments.add(f)
  const input = { value: text, focus() {}, setSelectionRange() {} }
  const box = () => ({ style: { display: 'none' }, kids: [], replaceChildren(...k) { this.kids = k } })
  const lostEl = box(); const quoteEl = box()
  const agentSel = { value: '', dataset: {}, title: '', style: {}, options: [], replaceChildren(...k) { this.options = k } }
  const hh = (tag, props, ...kids) => ({ tag, ...props, kids })
  // 对话里每条消息一个节点；append 进去的子元素（按钮）记在 kids 上——没被 append 的按钮不算画出来。
  const addMsg = (role, t, extra = '') => { const el = { role, text: t, extra, kids: [], dataset: { raw: t }, innerHTML: '', remove() {}, append(...k) { this.kids.push(...k) } }; calls.msgs.push(el); return el }
  // calls.runFail(n)：第 n 次 run 抛错（主模型报错）；calls.fallbackResult：tryFallback 的返回（'retried' = 备用模型接手）。
  const live = { run: async (inp, opts) => { calls.run.push([inp, opts]); if (calls.runFail?.(calls.run.length)) throw new Error('主模型挂了') } }
  const ctx = {
    identity: { profile: 'default' },
    ui: { notify: (m, level) => calls.notify.push([m, level]) },
    rpc: { call: async (name, inp) => {
      calls.rpc.push([name, inp])
      if (name === 'chat.prepare' && prepareFail) throw new Error('prepare 挂了')
      if (name === 'chat.prepare') return { session_id: `s-${inp.agent || 'none'}`, instructions: 'INS', ...(inp.no_tools ? { body_hash: 'H' } : {}) }
      if (name === 'doc.attach') return { path: `origin/${inp.name}`, markdown: `origin/${inp.name}.md`, commit: 'c' }
      throw new Error(`unexpected ${name}`)
    } },
    host: { sessions: { get: async id => ({ session: { id } }), setModel: async () => ({ ok: true }) } },
  }
  const names = {
    state, input, ctx, h: hh, lostEl, quoteEl, agentSel, localStorage, renderChips: () => { calls.chips++ }, rejectReason: () => '', quoteChipText, sameQuote, composeQuoted,
    addQuote: () => ({}), paraOfBlock: () => -1,
    connect: async () => live, addMsg, setRunning: on => { state.running = on }, save: async () => {}, pickModel: async () => null,
    errText: e => String(e?.message || e), runOptions, isEffortRejection, effortLabel, savedEffort, attachRefusal, agentRunOptions, prepareRunInput,
    uploadToHost: async list => { calls.uploads.push(list.map(f => f.name)); return list.map(f => ({ name: f.name, path: `/up/${f.name}` })) },
    toBase64: () => 'AQID', hermesSetModelInput: m => m,
    contextUsed: () => {}, refreshRole: async () => {}, runBy: () => null, afterRun: () => {}, tryFallback: async why => { calls.fallback = [...(calls.fallback || []), why]; return calls.fallbackResult || '' },
    AGENTS, AGENT_KEY, agentCaps, agentLabel, modelKey, savedAgentModel,
    chatEl: { scrollTop: 0, scrollHeight: 0 }, renderInline: t => t, toolLabel: n => n, textOf: c => (typeof c === 'string' ? c : ''), isEmptyReply: () => false, fallbackFor: () => null,
    refreshAfterRun: () => {}, NO_TOOLS_RESEND_LABEL, runtimeNote, openRuntime: () => { calls.runtimeOpened = (calls.runtimeOpened || 0) + 1 }, isDeskTool, toolMissingRound, adoptReply: () => {}, parseChangesReply, offerUnadopted: () => {},
    showModel: () => { calls.showModel++ }, openChat: async () => { calls.openChat++; if (onOpenChat) onOpenChat(state); if (state.__onOpenChat) state.__onOpenChat(state) },
  }
  const keys = Object.keys(names)
  const body = `${composerBlock}\n${sendBlock}\n${eventBlock}\n${agentStateBlock}\n${setAgentBlock}\nloadAgentState(${JSON.stringify(agent)})\nreturn { send, setAgent, onEvent }`
  const fns = new Function(...keys, body)(...keys.map(k => names[k]))
  /** 对话里实际画出来的按钮（挂在消息节点上的）。 */
  const buttons = () => calls.msgs.flatMap(m => m.kids).filter(k => k.tag === 'button')
  return { ...fns, state, input, calls, buttons, localStorage, agentSel }
}

// ---------- 纯判据：只有一份，在 attach.mjs ----------
test('#44 becomesBlock：图片 / .txt / .md / 超 1.4MB 办公文档 → 内容块；≤1.4MB 办公文档 → 转 .md', () => {
  assert.equal(becomesBlock(PNG()), true)
  assert.equal(becomesBlock(file('a.txt', 10, 'text/plain')), true)
  assert.equal(becomesBlock(file('a.md', 10)), true)
  assert.equal(becomesBlock(BIGPDF()), true)
  for (const ext of ['docx', 'doc', 'pdf', 'xlsx', 'pptx', 'rtf', 'odt']) assert.equal(becomesBlock(file(`a.${ext}`, 1000)), false, ext)
  assert.equal(becomesBlock(file('edge.docx', FALLBACK_MAX_BYTES)), false, '恰好 1.4MB 仍转 .md（与 prepareRunInput 同一个边界）')
  assert.equal(becomesBlock(file('edge.docx', FALLBACK_MAX_BYTES + 1)), true)
  assert.equal(becomesBlock(file('fake.docx', 10, 'image/png')), true, '按 MIME 是图片就是图片（needsConvert 的口径）')
  assert.equal(needsConvert(file('a.docx', 1)), true)
})

test('#44 ATTACH_AGENTS：Hermes（真宿主复验后加入）收内容块；dsh 不收；#55 内置 Ekko 已不在表里', () => {
  assert.deepEqual(ATTACH_AGENTS, ['hermes'])
})

test('#44 blockedAttachments / attachRefusal：Hermes 恒不拦；dsh 只拦会变内容块的，原因写「静默丢弃」，不让用户自己去下拉里切', () => {
  assert.deepEqual(blockedAttachments('dsh', [DOCX()]), [])
  assert.equal(attachRefusal('dsh', [DOCX()]), '')
  assert.deepEqual(blockedAttachments('dsh', [DOCX(), PNG()]).map(f => f.name), ['photo.png'])
  const r = attachRefusal('dsh', [DOCX(), PNG(), BIGPDF()])
  assert.match(r, /「photo\.png」「big\.pdf」在执行 Agent「dsh」下会被静默丢弃/)
  assert.doesNotMatch(r, /report\.docx/, '能发的办公文档不点名')
  assert.doesNotMatch(r, /请把 Agent 切回|再发送，或先移除|Ekko/)
  assert.deepEqual(blockedAttachments('hermes', [PNG(), BIGPDF(), file('a.txt', 3, 'text/plain')]), [])
  assert.equal(attachRefusal('hermes', [PNG()]), '')
})

test('#44 页面不另写扩展名清单：index.mjs 只调 attachRefusal(agent, files)，判据来自 attach.mjs', () => {
  assert.doesNotMatch(src, /'docx',\s*'doc'|CONVERT_EXTS|FALLBACK_MAX_BYTES|needsConvert/, 'index.mjs 里没有第二份清单 / 边界')
  assert.match(sendBlock, /attachRefusal\(agent, files\)/)
})

// ---------- 四条分叉：办公文档在不收内容块的 Agent（dsh）下照发，其余拦；Hermes 下全部照发 ----------
test('#44 用例1：Hermes + 只有 report.docx（≤1.4MB）→ 不拦，live.run 收到字符串，含「附件已存入稿件目录」与 .md 路径', async () => {
  const m = page({ agent: 'hermes', files: [DOCX()] })
  await m.send()
  assert.equal(m.calls.run.length, 1, '发出去了')
  const [inp, opts] = m.calls.run[0]
  assert.equal(typeof inp, 'string', '纯字符串，不是内容块数组')
  assert.match(inp, /附件已存入稿件目录：origin\/report\.docx\.md/)
  assert.match(inp, /Markdown 路径：\/drafts\/doc-A\/origin\/report\.docx\.md/)
  assert.match(inp, /帮我看看附件$/)
  assert.deepEqual(opts, { instructions: 'INS' }, 'Hermes run 选项照旧')
  assert.equal(m.calls.rpc.find(c => c[0] === 'chat.prepare')[1].agent, 'hermes')
  assert.deepEqual(m.calls.uploads, [], '不走宿主上传')
  assert.equal(m.buttons().length, 0, '没有拦截提示')
  assert.equal(m.calls.msgs.filter(x => x.role === 'error').length, 0)
  assert.equal(m.state.attachments.length, 0, '受理后清附件')
})

test('#44 用例1′：dsh（不收内容块）+ 只有 report.docx → 同样不拦，输入是字符串 + .md 路径，dsh 的 run 选项照旧', async () => {
  const m = page({ agent: 'dsh', files: [DOCX()] })
  await m.send()
  assert.equal(m.calls.run.length, 1)
  assert.equal(typeof m.calls.run[0][0], 'string')
  assert.match(m.calls.run[0][0], /附件已存入稿件目录：origin\/report\.docx\.md（由 report\.docx 转换）\nMarkdown 路径：\/drafts\/doc-A\/origin\/report\.docx\.md/)
  assert.deepEqual(m.calls.run[0][1], { instructions: 'INS', agent_id: 'dsh', mode: 'global' })
  assert.equal(m.buttons().length, 0)
})

for (const [label, files, named] of [
  ['用例2：dsh + photo.png', () => [PNG()], ['photo.png']],
  ['用例3：dsh + report.docx + photo.png 混合', () => [DOCX(), PNG()], ['photo.png']],
  ['用例4：dsh + 1.5MB big.pdf（超 FALLBACK_MAX_BYTES）', () => [BIGPDF()], ['big.pdf']],
]) {
  test(`#44 ${label} → 拦：什么都不发、不存，附件与文字留在输入框，对话里写明原因；#55 不再画「切回内置 Ekko」按钮`, async () => {
    const m = page({ files: files() })
    await m.send()
    assert.equal(m.calls.run.length, 0, '没有 run')
    assert.deepEqual(m.calls.rpc, [], '没有 chat.prepare，也没有 doc.attach（混合时办公文档也不先存）')
    assert.deepEqual(m.calls.uploads, [])
    assert.equal(m.state.attachments.length, files().length, '附件还在')
    assert.equal(m.input.value, '帮我看看附件', '文字还在')
    const err = m.calls.msgs.filter(x => x.role === 'error')
    assert.equal(err.length, 1)
    for (const n of named) assert.match(err[0].text, new RegExp(`「${n.replace('.', '\\.')}」`))
    assert.match(err[0].text, /会被静默丢弃.*这一轮没有发出，文字与附件仍在输入框。/)
    assert.doesNotMatch(err[0].text, /请把 Agent 切回|Ekko/)
    assert.deepEqual(m.buttons(), [], '#55 没有可切换的执行者，不画按钮')
    assert.deepEqual(m.calls.notify.at(-1), [err[0].text, 'error'])
    assert.equal(m.state.agent, 'dsh')
  })
}

test('#55 存着已卸载的 ekko 的老用户：页面读出 Hermes，附件照常发；setAgent(\'ekko\') 也只会落到 Hermes', async () => {
  const m = page({ agent: 'ekko', files: [PNG()], storage: memStorage({ [AGENT_KEY]: 'ekko' }) })
  // 页面启动时 savedAgent 把 ekko 读成 hermes（见 agents.test）；这里的切片直接 loadAgentState('ekko')，再走一次 setAgent 看回退
  await m.setAgent('ekko')
  assert.equal(m.state.agent, 'hermes')
  assert.equal(m.localStorage.getItem(AGENT_KEY), 'hermes', 'setAgent 落的是实际生效的 Agent')
  await m.send()
  assert.equal(m.calls.run.length, 1)
  assert.deepEqual(m.calls.run[0][1], { instructions: 'INS' })
  assert.equal(m.calls.rpc.find(c => c[0] === 'chat.prepare')[1].agent, 'hermes')
})

// ---------- 切 Agent 时的提示 ----------
test('#44 切 Agent 时：切到 dsh 只有办公文档不提示、有图片才提示原因（不让用户自己去下拉里切）；切到 Hermes 带图片也不提示', async () => {
  const d = page({ agent: 'hermes', files: [DOCX()] })
  await d.setAgent('dsh')
  assert.equal(d.state.agent, 'dsh')
  assert.deepEqual(d.calls.notify, [])
  const p = page({ agent: 'hermes', files: [PNG()] })
  await p.setAgent('dsh')
  assert.equal(p.calls.notify.length, 1)
  assert.match(p.calls.notify[0][0], /「photo\.png」在执行 Agent「dsh」下会被静默丢弃.*这些附件发不出去。/)
  assert.doesNotMatch(p.calls.notify[0][0], /Ekko/)
  assert.equal(p.calls.notify[0][1], 'info')
  assert.doesNotMatch(p.calls.notify[0][0], /请把 Agent 切回/)
  const hm = page({ agent: 'dsh', files: [PNG()] })
  await hm.setAgent('hermes')
  assert.equal(hm.state.agent, 'hermes')
  assert.deepEqual(hm.calls.notify, [])
})

test('#44 按钮只出现在附件拦截里：其它错误（发送失败）不带按钮', async () => {
  const m = page({ files: [DOCX()], prepareFail: true })
  await m.send()
  const err = m.calls.msgs.filter(x => x.role === 'error')
  assert.equal(err.length, 1)
  assert.match(err[0].text, /^发送失败：prepare 挂了/)
  assert.equal(m.buttons().length, 0)
})

// ---------- #44 追加：这一轮没拿到写作台工具 → #55「用无工具模式重发本轮」+「查看 Hermes 运行时」 ----------
const resendButtons = m => m.buttons().filter(b => b['data-act'] === 'missing-notools-resend')
/** 发一轮（文字 + 图片 + 一条引用），宿主按 events 回事件。dsh 收不了图片，换成办公文档。 */
async function hermesRound(events, { agent = 'hermes' } = {}) {
  const m = page({ agent, files: [agent === 'dsh' ? DOCX() : PNG()] })
  m.state.quotes = [{ para: 2, text: '第二段原文' }]
  await m.send()
  assert.equal(m.calls.run.length, 1, '第一轮发出去了')
  for (const e of events) m.onEvent(e, 'doc-A')
  return m
}
const DESK = 'mcp__gongwen_desk__gongwen_desk__get_udocument'

test('#44/#55 兜底话术：开头是 TOOL_MISSING_MARK；出路是「用无工具模式重发本轮」与设置页「Hermes 运行时」；不提内置 Ekko、不猜「重启」', () => {
  assert.ok(TOOL_MISSING_REPLY.startsWith(TOOL_MISSING_MARK))
  assert.match(TOOL_MISSING_REPLY, /用无工具模式重发本轮/)
  assert.match(TOOL_MISSING_REPLY, /设置页「Hermes 运行时」/)
  assert.doesNotMatch(TOOL_MISSING_REPLY, /Ekko|重启|再发一次|原样重发/)
  assert.deepEqual(DESK_TOOL_FRAGS, ['document', 'changes', 'local'])
  assert.equal(isDeskTool(DESK), true)
  assert.equal(isDeskTool('gongwen-desk__propose_uchanges'), true)
  assert.equal(isDeskTool('read_file'), false)
  assert.equal(toolMissingRound({ agent: 'hermes', deskTools: 0, reply: TOOL_MISSING_REPLY }), true)
  assert.equal(toolMissingRound({ agent: 'hermes', deskTools: 1, reply: TOOL_MISSING_REPLY }), false)
  assert.equal(toolMissingRound({ agent: 'ekko', deskTools: 0, reply: TOOL_MISSING_REPLY }), true, '#55 没有哪个 Agent 豁免')
  assert.equal(toolMissingRound({ agent: 'hermes', deskTools: 0, reply: '改好了' }), false)
})

test('#44/#55 这一轮回了兜底话术、没调写作台工具 → 标成无工具，对话里给「用无工具模式重发本轮」与「查看 Hermes 运行时」，原因引设置页诊断', async () => {
  const m = await hermesRound([{ event: 'run.started' }, { event: 'tool.started', name: 'read_file' }, { event: 'message.delta', delta: TOOL_MISSING_REPLY }, { event: 'run.completed', output: TOOL_MISSING_REPLY }])
  const btns = m.buttons()
  assert.deepEqual(btns.map(b => [b['data-act'], b.kids[0]]), [['missing-notools-resend', NO_TOOLS_RESEND_LABEL], ['open-runtime', '查看 Hermes 运行时']])
  const err = m.calls.msgs.filter(x => x.role === 'error')
  assert.equal(err.length, 1)
  assert.match(err[0].text, /执行 Agent「Hermes」没拿到写作台工具/)
  assert.match(err[0].text, /本稿已改用无工具模式/)
  assert.match(err[0].text, /原因见设置页「Hermes 运行时」/)
  assert.doesNotMatch(err[0].text, /Ekko|重启/)
  assert.equal(m.state.noTools.active('doc-A', 'hermes'), true, '标记了')
  btns[1].onclick()
  assert.equal(m.calls.runtimeOpened, 1, '第二个按钮打开设置里的运行时一栏')
  // 诊断结论回来后，同一句原因换成具体的宿主侧结论
  m.state.hermesRuntime = { state: 'mcp_unavailable', raw: 'Hermes Runtime MCP module is unavailable' }
  m.onEvent({ event: 'run.started' }, 'doc-A')
  assert.match(runtimeNote(m.state.hermesRuntime), /宿主 Hermes 运行时的 MCP 模块不可用/)
})

test('#44/#55 点「用无工具模式重发本轮」→ 同一个 Agent、chat.prepare 带 no_tools，重发的是这一轮原样（文字、引用、附件），输入框里新打的字不动', async () => {
  const m = await hermesRound([{ event: 'run.completed', output: TOOL_MISSING_REPLY }])
  m.input.value = '下一句还没发'
  m.state.attachments.add(NEXT_DOC())
  m.state.quotes = [{ para: 5, text: '第五段，下一轮再问' }, { para: 2, text: '第二段原文' }]
  const [btn] = resendButtons(m)
  await btn.onclick()
  assert.equal(m.state.agent, 'hermes', '不换执行者')
  assert.equal(m.calls.run.length, 2, '重发了一次')
  const [inp, opts] = m.calls.run[1]
  assert.deepEqual(opts, { instructions: 'INS' })
  assert.ok(Array.isArray(inp))
  assert.match(inp[0].text, /^【引用第 2 段】第二段原文[\s\S]*帮我看看附件$/)
  assert.deepEqual(inp.slice(1).map(b => [b.type, b.name]), [['image', 'photo.png']])
  const preps = m.calls.rpc.filter(c => c[0] === 'chat.prepare').map(c => [c[1].agent, Boolean(c[1].no_tools)])
  assert.deepEqual(preps, [['hermes', false], ['hermes', true]], '第二轮走无工具模式')
  assert.equal(m.input.value, '下一句还没发', '不读也不清输入框')
  assert.deepEqual(m.state.attachments.files.map(f => f.name), ['next.docx'], '输入框里新加的附件还在')
  assert.deepEqual(m.state.quotes, [{ para: 5, text: '第五段，下一轮再问' }, { para: 2, text: '第二段原文' }], '输入框里的引用都还在')
  assert.equal(btn.disabled, true)
  m.state.running = false
  await btn.onclick()
  assert.equal(m.calls.run.length, 2, '按钮只用一次')
})

test('#55 「用无工具模式重发本轮」：标记已过期也照样走无工具模式（点之前先续上标记）', async () => {
  const m = await hermesRound([{ event: 'run.completed', output: TOOL_MISSING_REPLY }])
  m.state.noTools.clear('doc-A', 'hermes')
  await resendButtons(m)[0].onclick()
  assert.equal(m.calls.rpc.filter(c => c[0] === 'chat.prepare').at(-1)[1].no_tools, true)
})

test('#44 调过写作台工具（Hermes 编码名）的一轮，即便回复里有那句也不给按钮', async () => {
  const m = await hermesRound([{ event: 'tool.started', name: DESK }, { event: 'run.completed', output: TOOL_MISSING_REPLY }])
  assert.equal(resendButtons(m).length, 0)
  assert.equal(m.calls.msgs.filter(x => x.role === 'error').length, 0)
})

test('#44/#55 正常回复（不含兜底话术）不给按钮；dsh 下回了那句同样给（不再有豁免）', async () => {
  const ok = await hermesRound([{ event: 'run.completed', output: '第 2 段已改好。' }])
  assert.equal(resendButtons(ok).length, 0)
  const d = await hermesRound([{ event: 'run.completed', output: TOOL_MISSING_REPLY }], { agent: 'dsh' })
  assert.equal(resendButtons(d).length, 1)
  assert.equal(d.state.noTools.active('doc-A', 'dsh'), true)
})

test('#44 重发本轮时主模型报错、备用模型接手（retried）→ 输入框里新加的附件与引用仍在', async () => {
  const m = await hermesRound([{ event: 'run.completed', output: TOOL_MISSING_REPLY }])
  m.state.role = { role: 'draft' }
  m.calls.runFail = n => n === 2
  m.calls.fallbackResult = 'retried'
  m.input.value = '下一句还没发'
  m.state.attachments.add(NEXT_DOC())
  m.state.quotes = [{ para: 5, text: '第五段，下一轮再问' }, { para: 2, text: '第二段原文' }]
  await resendButtons(m)[0].onclick()
  assert.equal(m.calls.run.length, 2, '重发那一次 run 抛了错')
  assert.equal(m.calls.fallback?.length, 1, '交给了备用模型')
  assert.match(m.calls.fallback[0], /主模型挂了/)
  assert.deepEqual(m.state.attachments.files.map(f => f.name), ['next.docx'], '附件还在')
  assert.deepEqual(m.state.quotes, [{ para: 5, text: '第五段，下一轮再问' }, { para: 2, text: '第二段原文' }], '引用还在')
  assert.equal(m.input.value, '下一句还没发')
  assert.equal(m.calls.msgs.filter(x => x.role === 'error' && /发送失败/.test(x.text)).length, 0, '备用接手，不报发送失败')
})

test('#44 兜底话术只出现在流式文字里（message.delta）、run.completed.output 为空 → 照样给「用无工具模式重发本轮」', async () => {
  const m = await hermesRound([{ event: 'message.delta', delta: TOOL_MISSING_REPLY }, { event: 'run.completed', output: '' }])
  assert.deepEqual(resendButtons(m).map(b => b.kids[0]), [NO_TOOLS_RESEND_LABEL])
})

test('#44 守卫（手工构造）：点之前换了 Agent → 不发，按钮不作废', async () => {
  const m = await hermesRound([{ event: 'run.completed', output: TOOL_MISSING_REPLY }])
  m.state.agent = 'dsh'
  await resendButtons(m)[0].onclick()
  assert.equal(m.calls.run.length, 1, '没有重发到别的 Agent')
  assert.equal(resendButtons(m)[0].disabled, undefined)
})

test('#44 守卫（手工构造）：「用无工具模式重发本轮」认的是这一轮那篇稿（docId），不是点按钮时的 state.id → 换了稿点它不动', async () => {
  const m = await hermesRound([{ event: 'run.completed', output: TOOL_MISSING_REPLY }])
  m.state.id = 'doc-B'
  await resendButtons(m)[0].onclick()
  assert.equal(m.calls.run.length, 1, '不发')
  assert.equal(resendButtons(m)[0].disabled, undefined, '按钮不作废')
})

test('#55 对话里的出口不再有切 Agent 的按钮：源码里没有 *-to-ekko 与 resendOnEkko', () => {
  assert.doesNotMatch(src, /to-ekko|resendOnEkko|verifyOnEkko|switch-ekko/)
})
