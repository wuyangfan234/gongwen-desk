// #45 无工具模式（插件侧兜底，不改上游）：执行 Agent 拿不到写作台工具时（#43：Hermes 执行进程启动时插件工具发现超时，
// 同一进程里重发也拿不到），正文随指令下发（chat.prepare no_tools），助手把修改写进回复里的 ```gongwen-changes 代码块，
// 页面在这里解析后交 change.adopt 落成修改（闸门与 propose_changes 工具同一段）。
//
// 标记存哪儿、何时失效（docs/CONTRACTS.md「无工具模式」）：
// - 存本机 localStorage（一个键 NO_TOOLS_KEY，JSON 对象「Agent + 稿件 → 标记时刻」），不写 meta.yaml：
//   「执行进程有没有工具」是宿主此刻的运行状态，不是稿件的属性；写 meta.yaml 会给稿件仓库添一条 git 提交，换台机器还会被误带过去。
// - 按 (稿件, Agent) 分开记；#55 起任何 Agent 拿不到工具都标记（原先内置 Ekko 的豁免随它一起卸载）。
// - 有效期 NO_TOOLS_TTL_MS：插件看不到宿主何时重启 Hermes 执行进程，过期后下一轮自动回工具模式试一次，
//   仍没有工具会再次被认出来、重新标记。无工具模式那一轮若真调到了写作台工具（工具回来了），立即清标记。
import { CHANGES_FENCE, REVIEW_FENCE } from '../server/toolnames.mjs'

export { CHANGES_FENCE, REVIEW_FENCE }
export const NO_TOOLS_KEY = 'gongwen-desk:notools'
export const NO_TOOLS_TTL_MS = 30 * 60 * 1000
export const NO_TOOLS_RESEND_LABEL = '用无工具模式重发本轮'
/** 稿纸上的常驻提示条。 */
export const noToolsBanner = label => `本轮 ${label} 没有写作台工具，已改用无工具模式：正文随指令下发，修改按文本格式回传`
/** 与 contracts/plugin.json proposeChangesInput.items 的上限一致。 */
export const ITEM_LIMITS = { items: 50, quote: 20000, after: 100000, reason: 2000, basis: 500 }

const keyOf = (docId, agent) => `${agent}\u0001${docId}`

export class NoToolsMarks {
  /** storage：localStorage 形状（getItem/setItem）；onChange：标记有变时回调（页面重画提示条）。 */
  constructor(storage = globalThis.localStorage, { now = () => Date.now(), onChange = () => {} } = {}) {
    this.storage = storage
    this.now = now
    this.onChange = onChange
  }
  read() {
    try {
      const v = JSON.parse(this.storage?.getItem(NO_TOOLS_KEY) || '{}')
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
    } catch { return {} }
  }
  write(map) {
    try { this.storage?.setItem(NO_TOOLS_KEY, JSON.stringify(map)) } catch { /* storage may be unavailable */ }
  }
  /** 有效期内的标记才算；过期的顺手不算（写入时清掉）。 */
  fresh(at) {
    const age = this.now() - at
    return typeof at === 'number' && age >= 0 && age < NO_TOOLS_TTL_MS
  }
  active(docId, agent) {
    if (!docId || !agent) return false
    return this.fresh(this.read()[keyOf(docId, agent)])
  }
  mark(docId, agent) {
    if (!docId || !agent) return false
    const map = Object.fromEntries(Object.entries(this.read()).filter(([, at]) => this.fresh(at)))
    map[keyOf(docId, agent)] = this.now()
    this.write(map)
    this.onChange()
    return true
  }
  clear(docId, agent) {
    const map = this.read()
    const k = keyOf(docId, agent)
    if (!(k in map)) return false
    delete map[k]
    this.write(map)
    this.onChange()
    return true
  }
}

/** 某个标签的围栏代码块（标签后只许空白再换行，所以 gongwen-changes 与 gongwen-review 互不命中）。#55 按标签参数化，两种围栏共用。 */
export const fenceRe = tag => new RegExp('```[ \\t]*' + tag + '[ \\t]*\\r?\\n([\\s\\S]*?)```', 'g')
const FENCE_RE = fenceRe(CHANGES_FENCE)

/** 一条修改的形状（与 proposeChangesInput.items 同口径）；不合格返回原因，合格返回只含已知字段的新对象。 */
function checkItem(it, where) {
  if (!it || typeof it !== 'object' || Array.isArray(it)) return { error: `${where}不是 {para, quote, after, reason} 对象` }
  if (!Number.isInteger(it.para) || it.para < 0) return { error: `${where}的 para 不是不小于 0 的整数` }
  for (const k of ['quote', 'after', 'reason']) {
    if (typeof it[k] !== 'string') return { error: `${where}缺少文字字段 ${k}` }
    if (it[k].length > ITEM_LIMITS[k]) return { error: `${where}的 ${k} 超过 ${ITEM_LIMITS[k]} 字` }
  }
  if (it.basis !== undefined && (typeof it.basis !== 'string' || it.basis.length > ITEM_LIMITS.basis)) return { error: `${where}的 basis 不是 ${ITEM_LIMITS.basis} 字以内的文字` }
  return { item: { para: it.para, quote: it.quote, after: it.after, reason: it.reason, ...(typeof it.basis === 'string' && it.basis ? { basis: it.basis } : {}) } }
}

/**
 * 从助手回复里抽出 ```gongwen-changes 代码块（可以有多个，按顺序合并；块外的解释文字不管）。
 * - { found: false }：回复里根本没提这个格式（普通回答，不落修改、也不报错）。
 * - { found: true, items }：全部合格。
 * - { found: true, error }：格式坏了（JSON 解析失败、不是数组、字段缺失、超长、没有条目、超过 50 条）——一条都不交。
 */
export function parseChangesReply(reply) {
  const text = String(reply || '')
  const blocks = [...text.matchAll(FENCE_RE)].map(m => m[1])
  if (!blocks.length) {
    return text.includes(CHANGES_FENCE)
      ? { found: true, items: [], error: `回复里提到了 ${CHANGES_FENCE}，但没有成对的 \`\`\` 围栏代码块` }
      : { found: false, items: [] }
  }
  const items = []
  for (const [bi, raw] of blocks.entries()) {
    const at = blocks.length > 1 ? `第 ${bi + 1} 个代码块` : '代码块'
    let data
    try { data = JSON.parse(raw.trim()) } catch (e) { return { found: true, items: [], error: `${at}不是合法的 JSON（${String(e?.message || e).slice(0, 120)}）` } }
    if (!Array.isArray(data)) return { found: true, items: [], error: `${at}里不是 JSON 数组` }
    for (const [i, it] of data.entries()) {
      const r = checkItem(it, `${at}第 ${i + 1} 条`)
      if (r.error) return { found: true, items: [], error: r.error }
      items.push(r.item)
    }
  }
  if (!items.length) return { found: true, items: [], error: '代码块里没有修改条目' }
  if (items.length > ITEM_LIMITS.items) return { found: true, items: [], error: `一轮最多 ${ITEM_LIMITS.items} 条修改，代码块里有 ${items.length} 条` }
  return { found: true, items }
}

/**
 * #55 核实面板里显示助手原话时，把 gongwen-review 清单代码块换成一句说明：清单已由写作台读取、在「原文对清单」里逐条显示，
 * 代码块里的 JSON（含核实令牌）不该原样摊在面板上。流式中途代码块还没闭合时，从标签起到末尾一并换掉。
 */
export const REVIEW_FENCE_NOTE = '〔清单代码块：写作台已读取，条目见下方「原文对清单」〕'
export const stripReviewFence = text => String(text || '').replace(new RegExp('```[ \\t]*' + REVIEW_FENCE + '[\\s\\S]*?(```|$)', 'g'), REVIEW_FENCE_NOTE)

/** #55 与 contracts/plugin.json submitReviewInput 的上限一致（issues 最多 100 条）。 */
export const REVIEW_LIMITS = { issues: 100, quote: 300, issue: 1000, basis: 500, summary: 2000, token: 100 }
export const REVIEW_SEVERITIES = ['high', 'medium', 'low']
function checkIssue(it, where) {
  if (!it || typeof it !== 'object' || Array.isArray(it)) return { error: `${where}不是 {para, quote, issue, basis, severity} 对象` }
  if (!Number.isInteger(it.para) || it.para < 0) return { error: `${where}的 para 不是不小于 0 的整数` }
  if (typeof it.quote !== 'string') return { error: `${where}缺少文字字段 quote（说不出具体原文就写空字符串）` }
  if (it.quote.length > REVIEW_LIMITS.quote) return { error: `${where}的 quote 超过 ${REVIEW_LIMITS.quote} 字` }
  if (typeof it.issue !== 'string' || !it.issue.trim()) return { error: `${where}缺少 issue（问题是什么）` }
  if (it.issue.length > REVIEW_LIMITS.issue) return { error: `${where}的 issue 超过 ${REVIEW_LIMITS.issue} 字` }
  if (it.basis !== undefined && (typeof it.basis !== 'string' || it.basis.length > REVIEW_LIMITS.basis)) return { error: `${where}的 basis 不是 ${REVIEW_LIMITS.basis} 字以内的文字` }
  if (!REVIEW_SEVERITIES.includes(it.severity)) return { error: `${where}的 severity 只能是 high / medium / low` }
  return { item: { para: it.para, quote: it.quote, issue: it.issue, ...(typeof it.basis === 'string' ? { basis: it.basis } : {}), severity: it.severity } }
}

/**
 * #55 无工具核实：从助手回复里抽出 ```gongwen-review 代码块（只能有一个），内容是一个 JSON 对象
 * {verify_token, summary?, issues: [{para, quote, issue, basis?, severity}]}——字段与 submit_review 入参一一对应
 * （doc_id 与 base_hash 由页面按这次核实补上，见 index.mjs finishVerify）。
 * - { found: false }：回复里根本没提这个格式（模型只回了文字）→ 核实终态 no_review。
 * - { found: true, review }：格式合格，交 verify.submit_text。
 * - { found: true, error }：给了清单但格式不对 → 核实终态 bad_review（与「只回了文字」不是一回事）。
 */
export function parseReviewReply(reply) {
  const text = String(reply || '')
  const blocks = [...text.matchAll(fenceRe(REVIEW_FENCE))].map(m => m[1])
  if (!blocks.length) {
    return text.includes(REVIEW_FENCE)
      ? { found: true, error: `回复里提到了 ${REVIEW_FENCE}，但没有成对的 \`\`\` 围栏代码块` }
      : { found: false }
  }
  if (blocks.length > 1) return { found: true, error: `回复里有 ${blocks.length} 个 ${REVIEW_FENCE} 代码块，一份清单只能写在一个代码块里` }
  let data
  try { data = JSON.parse(blocks[0].trim()) } catch (e) { return { found: true, error: `清单代码块不是合法的 JSON（${String(e?.message || e).slice(0, 120)}）` } }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { found: true, error: '清单代码块里不是一个 JSON 对象（要写成 {"verify_token": …, "issues": [...]}）' }
  if (typeof data.verify_token !== 'string' || !data.verify_token.trim() || data.verify_token.length > REVIEW_LIMITS.token) return { found: true, error: '清单代码块缺少 verify_token（要原样抄运行指令里的 verify_token）' }
  if (!Array.isArray(data.issues)) return { found: true, error: '清单代码块缺少 issues 数组（没有问题也要写 "issues": []）' }
  if (data.issues.length > REVIEW_LIMITS.issues) return { found: true, error: `一份清单最多 ${REVIEW_LIMITS.issues} 条问题，代码块里有 ${data.issues.length} 条` }
  if (data.summary !== undefined && (typeof data.summary !== 'string' || data.summary.length > REVIEW_LIMITS.summary)) return { found: true, error: `清单代码块的 summary 不是 ${REVIEW_LIMITS.summary} 字以内的文字` }
  const issues = []
  for (const [i, it] of data.issues.entries()) {
    const r = checkIssue(it, `清单第 ${i + 1} 条`)
    if (r.error) return { found: true, error: r.error }
    issues.push(r.item)
  }
  return { found: true, review: { verify_token: data.verify_token.trim(), issues, ...(typeof data.summary === 'string' && data.summary ? { summary: data.summary } : {}) } }
}

/**
 * 无工具这一轮的用户消息：chat.prepare 回的 no_tools_turn（无工具说明 + 带段号正文）包在标记里放在用户要求前面。
 * 原因（#45 真机，隔离 Hermes state.db 实证）：Hermes 续接会话时沿用第一轮存下的系统提示，之后各轮的 instructions 不生效，
 * 只有用户消息每轮都一定到模型。对话历史重画时页面按 NO_TOOLS_TURN_RE 去掉这段（index.mjs openChat），只显示用户自己的话。
 */
export const NO_TOOLS_TURN_OPEN = '【写作台无工具说明】'
export const NO_TOOLS_TURN_CLOSE = '【/写作台无工具说明】'
export const NO_TOOLS_TURN_RE = /^【写作台无工具说明】[\s\S]*?【\/写作台无工具说明】\n\n/
/** 包装里的第一行：会话里此前出现过的正文副本（系统提示或更早消息里的）一律作废，以这条消息里的【正文】为准。 */
export const NO_TOOLS_TURN_NOTE = '以本条消息里的【正文】为准；此前消息或系统提示里出现过的正文副本已过期，不要引用。'
export const wrapNoToolsTurn = (turn, msg) => `${NO_TOOLS_TURN_OPEN}\n${NO_TOOLS_TURN_NOTE}\n${turn}\n${NO_TOOLS_TURN_CLOSE}\n\n${msg}`

/** change.adopt 被拒时逐条列出对不上的原文（anchor_*）。 */
export function problemsText(problems = []) {
  if (!problems?.length) return ''
  return `（${problems.slice(0, 5).map(p => `第 ${p.index} 条「${p.quote}」${p.error === 'anchor_ambiguous' ? '在正文里不止一处' : '在正文里找不到'}`).join('；')}${problems.length > 5 ? ` 等 ${problems.length} 条` : ''}）`
}

/**
 * #45 模式翻转（总管追加）：Hermes 续接会话只认第一轮的运行指令，所以一条会话「生下来」是哪种模式，之后就一直是。
 * 页面记下每条会话的出生模式（本机 localStorage，键 SESSION_MODE_KEY，值「会话 ID → tools | notools」），
 * 发送前拿这一轮要用的模式与它比，不同＝翻转 → chat.prepare 带 reset_session，服务端解绑旧会话、新建一条。
 * 没有记录的会话按 tools（#45 之前建的会话都是工具模式出生的）。最多记 SESSION_MODE_MAX 条，超出丢最早的。
 */
export const SESSION_MODE_KEY = 'gongwen-desk:session-mode'
export const SESSION_MODE_MAX = 300
export const MODE_LABEL = { tools: '工具模式', notools: '无工具模式' }
export class SessionModes {
  constructor(storage = globalThis.localStorage) { this.storage = storage }
  read() {
    try {
      const v = JSON.parse(this.storage?.getItem(SESSION_MODE_KEY) || '{}')
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
    } catch { return {} }
  }
  get(sid) { return this.read()[sid] === 'notools' ? 'notools' : 'tools' }
  set(sid, mode) {
    if (!sid) return
    const map = this.read()
    delete map[sid]
    map[sid] = mode === 'notools' ? 'notools' : 'tools'
    const keys = Object.keys(map)
    for (const k of keys.slice(0, Math.max(0, keys.length - SESSION_MODE_MAX))) delete map[k]
    try { this.storage?.setItem(SESSION_MODE_KEY, JSON.stringify(map)) } catch { /* storage may be unavailable */ }
  }
}
/**
 * 这一轮要不要重开会话。翻转的判据（任一方向）：该 Agent 在本稿已有会话 sid，且它的出生模式 ≠ 这一轮的模式——
 * 包括「无标记→有标记」「标记被清（工具回来了）」「标记过期后的第一次工具模式轮」；force（用户点了「重开会话并重发本轮」）也重开。
 * 没有会话时不判（这一轮新建的会话就按这一轮的模式出生）。#55 起不再有「某个 Agent 不判」的豁免。
 */
export function sessionFlip({ sid, noTools, modes, force = false }) {
  const to = noTools ? 'notools' : 'tools'
  if (!sid) return { reset: false, to }
  const from = modes ? modes.get(sid) : 'tools'
  return { reset: Boolean(force) || from !== to, from, to }
}
export const sessionResetText = (label, { from, to }) => `本篇在「${label}」下的会话已重开（${MODE_LABEL[from] || from} → ${MODE_LABEL[to] || to}）：${label} 一条会话只认第一轮的运行指令，换模式必须换会话。之前在 ${label} 里的对话不再带给助手（宿主里仍保留）。`
/** 工具模式这一轮回复里出现了 gongwen-changes 修改块（助手以为自己在无工具模式）：写作台不采用，必须明说。 */
export const UNADOPTED_TEXT = '本轮是工具模式，回复里的修改块（gongwen-changes）没有被采用：工具模式下修改要经写作台工具提交才会出现在修改条里。助手可能还在按这条会话早先的无工具说明回答。'
export const UNADOPTED_RESET_LABEL = '重开会话并重发本轮'
