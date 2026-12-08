// #25 第 6 期页面侧纯函数：核实台（核实清单、三种对照视图、自动校验、闸门、台账、领导意见）。index.mjs 只接线。
//
// - 三种对照视图：原文对核实清单（点条目定位到稿纸对应段）、本稿对来源（verify.sources）、本轮修改对上一版（doc.diff，段内逐字红删绿增）。
// - 闸门：verify.get 的 gates（none / valid / stale）在工具条与核实台各画一处，「需重过」一眼可见。
// - 核实会话：verify.start 拿到独立会话与指令，页面用它跑一次；清单由会话里的 submit_review 写，页面只读。
import { toolMissingRound } from './agents.mjs'
import { REVIEW_FENCE } from '../server/toolnames.mjs'

export const VERIFY_SEGMENTS = [
  { id: 'issues', label: '原文对清单' },
  { id: 'sources', label: '本稿对来源' },
  { id: 'diff', label: '本轮对上一版' },
  { id: 'check', label: '自动校验' },
  { id: 'ledger', label: '数据台账' },
  { id: 'opinions', label: '领导意见' },
]
export const GATE_IDS = ['verify', 'polish', 'check']
export const GATE_LABEL = { verify: '核实', polish: '润色', check: '校验' }
export const GATE_STATE_LABEL = { none: '未过', valid: '已过', stale: '需重过' }
export const SEVERITY_LABEL = { high: '严重', medium: '一般', low: '提示' }
export const ISSUE_STATUS_LABEL = { open: '待处理', ack: '已知悉', resolved: '已解决' }
export const LEVEL_LABEL = { error: '错误', warn: '警告', info: '提示' }
export const KIND_LABEL = { number: '数字', name: '专名', style: '文体规则' }
export const MATCH_LABEL = { number: '数字一致', conflict: '数字冲突', text: '原文重合', used_in: '记录在此段' }
export const DIFF_KIND_LABEL = { changed: '改', added: '增', removed: '删' }
/**
 * 核实会话的那一句用户消息（规则都在运行指令里）。#42 不写工具原名：宿主显示的是编码名（submit_ureview 等），
 * 用哪个工具、怎么认名字由运行指令第 0、3 条说。
 */
export const VERIFY_PROMPT = '请按运行指令核实本稿：逐段核对事实、数字、专名与引用，核完用写作台的交核实清单工具提交问题清单（没有问题也提交一次）。不改稿。'
/**
 * #55 无工具核实那一句用户消息：本轮没有任何工具，清单按运行指令写进回复里的 gongwen-review 代码块（页面解析后代交）。
 * 核实会话每次都是新开的（verify.start），第一轮的运行指令一定生效，所以说明与正文只放在指令里，这里不重复正文。
 */
export const VERIFY_PROMPT_NO_TOOLS = `请按运行指令核实本稿：逐段核对事实、数字、专名与引用。本轮没有任何工具（也没有检索工具），只用运行指令里给的正文、来源清单与台账；核完把问题清单写进回复里的 \`\`\`${REVIEW_FENCE} 代码块（没有问题也写，issues 为空数组）。不改稿。`
/** 页面等核实会话跑完的总时长上限（毫秒）；超时只提示，不中断宿主会话。 */
export const VERIFY_WAIT_MS = 10 * 60 * 1000

/**
 * #53 一次核实运行的终态（不再是「没 failed 就是完成」）。v 是 verify.get 的结果（可缺省）。
 * - running：还在跑；failed：运行报错 / 停止 / 超时；
 * - done：清单里有一份由这次核实会话提交的（review 的 session_id === run.sessionId）——这才叫「核实完成」；
 *   stale：那份清单提交之后正文又改过（body_hash 与当前正文不同）。
 * - no_tools：没交清单，且这一轮没拿到写作台工具（与对话同一判据 toolMissingRound：没有写作台工具事件、回复含兜底话术）；
 *   #55 无工具核实那一轮（run.noTools）本来就没有工具，不再判 no_tools。
 * - bad_review（#55）：无工具核实的回复里有 gongwen-review 清单代码块，但写作台读不出来（run.fenceError）——「给了清单但格式不对」；
 * - no_review：流正常结束，但没交清单（模型只回了文字；或交了被写作台拒绝）。
 * 判据按「提交清单的会话」认，不按清单份数或最新一份的 body_hash：再开核实前已有同正文的旧清单时，后者会把「这次没交」误判成完成。
 */
export function verifyOutcome(run, v) {
  if (!run) return null
  if (run.running) return { kind: 'running' }
  if (run.failed) return { kind: 'failed' }
  const mine = (v?.rounds || []).filter(r => r.session_id && r.session_id === run.sessionId).at(-1)
  if (mine) return { kind: 'done', round: mine.round, stale: Boolean(v.body_hash) && mine.body_hash !== v.body_hash }
  if (!run.noTools && toolMissingRound({ deskTools: run.deskTools, reply: `${run.text || ''}\n${run.reply || ''}` })) return { kind: 'no_tools' }
  if (run.fenceError) return { kind: 'bad_review', error: String(run.fenceError) }
  return { kind: 'no_review' }
}

/**
 * 面板「核实运行」一栏的显示：标题、说明、样式类与可点的出口（restart 重开核实 / restart-notools 用无工具模式重开核实）。
 * runtime：#55 宿主 Hermes 运行时的诊断结论（hermes-runtime.mjs runtimeNote），写进「没拿到工具」的说明。
 */
export function verifyRunView(run, v, { frozen = false, agent = '', ended = '', runtime = '' } = {}) {
  const o = verifyOutcome(run, v)
  if (!o) return null
  const model = run.model || '默认模型'
  const past = frozen && o.kind !== 'running'
  const when = ended && o.kind !== 'running' ? ` · ${ended} 结束` : ''
  const lead = past ? '定稿前的核实 · ' : ''
  const hasRounds = Boolean(v?.rounds?.length)
  let title = ''
  let note = ''
  let actions = []
  if (o.kind === 'running') title = `核实中 · ${model} · 独立会话 ${String(run.sessionId || '').slice(0, 8)}`
  else if (o.kind === 'failed') title = `核实运行失败：${run.failed}`
  else if (o.kind === 'done') {
    title = `核实完成 · ${model} · 第 ${o.round} 份清单${run.noTools ? '（无工具模式）' : ''}`
    if (run.noTools) note = '这份清单由无工具模式交上：模型没有工具，只核了随指令下发的正文、来源清单与台账，没有检索；条目标「无工具」。'
    if (o.stale) note += '这份清单提交之后正文又改过：它对应旧正文，核实闸门要按当前正文重开核实。'
  } else if (o.kind === 'no_tools') {
    title = `核实没做成（没拿到写作台工具） · ${model}`
    note = `执行 Agent「${agent || run.agent || ''}」这一轮没拿到写作台的读稿与交清单工具，没有交清单；闸门不受影响。${runtime}`
    if (!past) { note += '出路：点「用无工具模式重开核实」——正文随指令下发，清单写在回复里由写作台代交。'; actions = ['restart-notools'] }
  } else if (o.kind === 'bad_review') {
    title = `核实给了清单但格式不对 · ${model}`
    note = `模型在回复里写了清单代码块（${REVIEW_FENCE}），但写作台读不出来：${o.error}。这份清单一条都没有交上去${hasRounds ? '（清单页仍是之前的）' : ''}；闸门不受影响。`
    if (!past) { note += '可点「重开核实」再核一次。'; actions = ['restart'] }
  } else {
    title = `核实跑完了，但没有交清单 · ${model}`
    const why = run.noTools
      ? (run.submitError ? `按格式交了清单，但被写作台拒绝（${run.submitError}）` : `模型只回了文字、没有写清单代码块（${REVIEW_FENCE}）`)
      : run.reviewCalls ? '调用过交清单工具但没有交成（被写作台拒绝，原因见下方助手原话）' : '模型只回了文字、没有调用交清单工具'
    note = `${why}，${hasRounds ? '这一轮没有新清单（清单页仍是之前的）' : '清单页仍为空'}；闸门不受影响。`
    if (!past) { note += '可点「重开核实」再核一次。'; actions = ['restart'] }
  }
  const cls = ['gd-vf-run', `st-${o.kind}`, o.kind === 'failed' || o.kind === 'no_tools' || o.kind === 'bad_review' ? 'bad' : '', past ? 'past' : ''].filter(Boolean).join(' ')
  return { kind: o.kind, cls, title: `${lead}${title}${when}`, note, actions }
}

/** 「原文对清单」没有任何清单时的空态：与上方那次运行的终态一致，不再与「核实没做成 / 没交清单」自相矛盾。 */
export function issuesEmptyText(kind, { frozen = false } = {}) {
  if (kind === 'no_tools') return '还没有核实清单：上方那次核实没拿到写作台工具，没有交清单。'
  if (kind === 'bad_review') return '还没有核实清单：上方那次核实给了清单，但格式不对，没有交上。'
  if (kind === 'no_review') return '还没有核实清单：上方那次核实跑完了，但没有交上清单。'
  if (frozen) return '还没有核实清单。本稿已定稿，不再核实；要再核请另起新稿。'
  return '还没有核实清单。点「开核实」：另起一条独立会话核对正文，只出问题清单、不改稿。'
}

/** 核实跑完后运行记录只留助手的小结（去掉「〔调用 …〕」行，最多 600 字）；跑的过程中照常滚动显示全部。 */
export function runSummary(text) {
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(l => l && !/^〔调用 .*〕$/.test(l))
  return lines.join('\n').slice(-600)
}

/** 三道闸门的显示：[{gate, label, state, text, required, title}]。required 来自文体预设（必过的标「必过」）。 */
export function gatePills(gates, required = {}) {
  return GATE_IDS.map(g => {
    const st = gates?.[g]?.state || 'none'
    const req = Boolean(required?.[g])
    const when = gates?.[g]?.passed_at ? `；通过于 ${gates[g].passed_at}` : ''
    const title = st === 'stale' ? `${GATE_LABEL[g]}闸门已作废：正文在通过之后改过，需重过${when}` : st === 'valid' ? `${GATE_LABEL[g]}闸门已过，记录的正文哈希与当前一致${when}` : `${GATE_LABEL[g]}闸门还没通过`
    return { gate: g, label: GATE_LABEL[g], state: st, text: `${GATE_LABEL[g]}·${GATE_STATE_LABEL[st]}`, required: req, title: `${title}${req ? '（本文体要求必过）' : '（本文体未要求必过）'}` }
  })
}

/**
 * 两段文字逐字比较（最长公共子序列），返回 [{op: '=' | '-' | '+', text}]，相邻同类合并。
 * 太长（两段长度乘积超过 4,000,000）时不逐字算，整段记为删 + 增。
 */
export function charDiff(a, b) {
  const A = [...String(a ?? '')]
  const B = [...String(b ?? '')]
  if (A.length * B.length > 4000000) return [...(A.length ? [{ op: '-', text: A.join('') }] : []), ...(B.length ? [{ op: '+', text: B.join('') }] : [])]
  const n = A.length
  const m = B.length
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out = []
  const push = (op, ch) => { const last = out.at(-1); if (last && last.op === op) last.text += ch; else out.push({ op, text: ch }) }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    // 同样长时先删后增：读起来是「原来的 → 改成的」。
    if (i < n && j < m && A[i] === B[j]) { push('=', A[i]); i++; j++ } else if (i < n && (j === m || L[i + 1][j] >= L[i][j + 1])) { push('-', A[i]); i++ } else { push('+', B[j]); j++ }
  }
  return out
}

const squash = t => String(t || '').replace(/\s+/g, '')
/**
 * 稿纸里对应的块：blocks 是稿纸顶层块（按出现顺序 {heading, text}）。先按原文片段（去空白后取前 24 字）找第一处包含它的块，
 * 找不到再按段号（标题不计，与服务端同一套 [n]；para 0 = 第一个标题）。都不行返回 -1。
 */
export function paraTarget(blocks, { para = 0, quote = '' } = {}) {
  const q = squash(quote).slice(0, 24)
  if (q) {
    const i = blocks.findIndex(b => squash(b.text).includes(q))
    if (i >= 0) return i
  }
  if (para > 0) {
    let n = 0
    for (let i = 0; i < blocks.length; i++) if (!blocks[i].heading && ++n === para) return i
  }
  if (para === 0) return blocks.findIndex(b => b.heading)
  return -1
}

/** 自动校验结果的全部条目（数字 → 专名 → 文体），每条带分类名。 */
export function checkItems(check) {
  if (!check) return []
  return [...(check.numbers || []), ...(check.names || []), ...(check.style || [])].map(i => ({ ...i, kindLabel: KIND_LABEL[i.kind] || i.kind, levelLabel: LEVEL_LABEL[i.level] || i.level }))
}

/** 校验结果的一行摘要。 */
export function checkSummary(check) {
  if (!check) return '还没运行过自动校验'
  const c = check.counts || {}
  return `${check.passed ? '通过' : '未通过'}：错误 ${c.error || 0} · 警告 ${c.warn || 0} · 提示 ${c.info || 0}${check.skipped?.length ? ` · 程序判不了的规则 ${check.skipped.length} 条` : ''}`
}

/** 核实清单的一行摘要：第几份、多少条、几条严重未处理、是否按当前正文。 */
export function reviewSummary(round, bodyHash) {
  const open = round.issues.filter(i => i.status === 'open').length
  const high = round.issues.filter(i => i.severity === 'high' && i.status === 'open').length
  const model = round.by?.model ? ` · ${round.by.model}` : ''
  const fresh = round.body_hash === bodyHash ? '按当前正文' : '正文已改过（这份清单对应旧版）'
  return `第 ${round.round} 份${model} · ${round.issues.length} 条（待处理 ${open}${high ? `，其中严重 ${high}` : ''}）· ${fresh}`
}

/** 台账一行的空白模板。 */
export const emptyLedgerRow = () => ({ key: '', value: '', unit: '', source_ref: '', note: '' })
/** 台账表单 → ledger.save 的 items：去掉全空行，字段 trim。 */
export function ledgerItems(rows) {
  return rows.map(r => ({ key: String(r.key || '').trim(), value: String(r.value || '').trim(), unit: String(r.unit || '').trim(), source_ref: String(r.source_ref || '').trim(), note: String(r.note || '').trim(), ...(r.aliases?.length ? { aliases: r.aliases } : {}) }))
    .filter(r => r.key || r.value || r.unit || r.source_ref || r.note)
}
