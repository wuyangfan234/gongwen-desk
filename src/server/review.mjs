// #25 第 6 期：核实与润色的落盘（设计文档 §3.1、§3.2、§8、§13 建议一与二）。
//
// 稿件目录 review/：
//   NNN.yaml        核实清单，一次核实一个文件（独立核实会话里的 submit_review 写入）。只出清单，不碰 draft.md。
//   check.yaml      最近一次自动校验（check.run）的结果。
//   opinions.yaml   领导意见条目与规则候选（只提案；人点「加入文体规则」才写 preset.yaml）。
// 仓库根：
//   ledger/<项目>.yaml   数据台账（meta.project 为空时用 ledger/common.yaml），跨稿复用。
//   lexicon/*.yaml       口径库（本期只读 names：专名全称与简称）。
// meta.yaml 的 gates.{verify,polish,check} = {passed_at, body_hash}：记录过闸时的正文哈希，正文一变即作废（§3.2 末句）。
import { readFile, writeFile, rename, readdir, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import YAML from 'yaml'
import { sha256, numbered, slugify, relocate, noToolsBody } from './text.mjs'
import { createHash } from 'node:crypto'
import { DeskError } from './repo.mjs'
import { INSTRUCTIONS_MAX, PRESETS_DIR, PRESET_ID_RE, BLANK_ID } from './preset-core.mjs'
import { similarity } from './check-core.mjs'
import { TOOL_NAMES, toolRef, toolNameRule, CHANGES_FENCE, REVIEW_FENCE } from './toolnames.mjs'

export const GATES = ['verify', 'polish', 'check']
export const GATE_LABEL = { verify: '核实', polish: '润色', check: '校验' }
export const SEVERITIES = ['high', 'medium', 'low']
export const SEVERITY_LABEL = { high: '严重', medium: '一般', low: '提示' }
export const ISSUE_STATUS = ['open', 'ack', 'resolved']
export const LEDGER_DIR = 'ledger'
export const LEXICON_DIR = 'lexicon'
export const LEDGER_MAX = 200
export const REVIEW_MAX_ISSUES = 100
/** 核实会话指令各部分的预算（字）；合计连同规则说明不超过 INSTRUCTIONS_MAX。 */
export const VERIFY_BUDGET = { rules: 2000, ledger: 2000, sources: 4000 }
/** submit_review 的拒绝文案开头（写给人看，核实指令第 4 条按它识别；与 REFUSAL_MARK 同一做法）。 */
export const REVIEW_MARK = {
  stage: '【不在核实阶段，清单未提交】',
  session: '【不是本稿的核实会话，清单未提交】',
  stale: '【正文已变化，清单未提交】',
  frozen: '【已定稿，清单未提交】',
}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = v => (v === null || v === undefined ? '' : String(v))
const clip = (v, n) => str(v).slice(0, n)
const nowIso = () => new Date().toISOString()
async function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}
async function readYaml(file) {
  if (!existsSync(file)) return { exists: false, value: null, ok: true }
  try { return { exists: true, value: YAML.parse(await readFile(file, 'utf8')), ok: true } } catch { return { exists: true, value: null, ok: false } }
}

// ---------- 闸门 ----------

/** 某道闸的状态：none 未过、valid 有效（记录的哈希 = 当前正文哈希）、stale 已作废（正文在过闸后改过，需重过）。 */
export function gateView(meta, bodyHash) {
  const gates = isObj(meta?.gates) ? meta.gates : {}
  const out = {}
  for (const g of GATES) {
    const rec = isObj(gates[g]) ? gates[g] : {}
    const passedAt = str(rec.passed_at)
    const hash = str(rec.body_hash)
    out[g] = { state: !passedAt || !hash ? 'none' : hash === bodyHash ? 'valid' : 'stale', passed_at: passedAt, body_hash: hash }
  }
  return out
}

/** 文体预设要求的闸门（preset.yaml 的 gates.<闸>: required；沿 extends 继承，子覆盖父）。读不到一律按 optional。 */
export async function requiredGates(repo, presetId) {
  const out = { verify: false, polish: false, check: false }
  const chain = []
  let id = presetId || BLANK_ID
  for (let i = 0; i < 10 && id && PRESET_ID_RE.test(id) && !chain.includes(id); i++) {
    chain.push(id)
    const { value } = await readYaml(join(repo.root, PRESETS_DIR, id, 'preset.yaml'))
    if (!isObj(value)) break
    if (isObj(value.gates)) for (const g of GATES) if (value.gates[g] !== undefined && out[`_${g}`] === undefined) out[`_${g}`] = value.gates[g] === 'required'
    id = typeof value.extends === 'string' ? value.extends : ''
  }
  for (const g of GATES) { if (out[`_${g}`] !== undefined) out[g] = out[`_${g}`]; delete out[`_${g}`] }
  return out
}

/** 去某个阶段之前必须有效的闸门（再与 requiredGates 取交集）：润色前要核实；定稿前三道都要。 */
export const GATES_BEFORE = { draft: [], verify: [], polish: ['verify'], frozen: ['verify', 'polish', 'check'] }

/**
 * 目标阶段还缺哪几道闸：[{gate, state}]（state = none | stale）。required 是 requiredGates 的结果。
 * 只看文体预设标为 required 的闸；optional 的闸作废了照样显示，但不拦阶段。
 */
export function missingGates(to, view, required) {
  return (GATES_BEFORE[to] || []).filter(g => required[g] && view[g].state !== 'valid').map(g => ({ gate: g, state: view[g].state }))
}
/** 缺闸的说明（给人看）：「还不能进入润色：核实闸门已作废（正文在通过之后改过），需重新核实」。 */
export function missingText(to, missing) {
  const what = { polish: '进入「润色」', frozen: '定稿' }[to] || `进入「${to}」`
  return `还不能${what}：${missing.map(m => `${GATE_LABEL[m.gate]}闸门${m.state === 'stale' ? '已作废（正文在通过之后改过），需重过' : '还没通过'}`).join('；')}。这几道闸是本稿文体预设要求必过的（preset.yaml 的 gates）`
}

// ---------- 核实清单 review/NNN.yaml ----------

/** #55 清单条目的来源：只有 no_tools（无工具核实）一种取值；工具提交的条目没有这个键。 */
export const ISSUE_VIA = ['no_tools']
export function normalizeIssue(i, n) {
  const severity = SEVERITIES.includes(i?.severity) ? i.severity : 'medium'
  return {
    id: clip(i?.id, 20) || `v${n}`, para: Number.isInteger(i?.para) && i.para >= 0 ? i.para : 0, quote: clip(i?.quote, 300), issue: clip(i?.issue, 1000), basis: clip(i?.basis, 500),
    severity, status: ISSUE_STATUS.includes(i?.status) ? i.status : 'open', located: i?.located !== false, ...(i?.status_at ? { status_at: clip(i.status_at, 40) } : {}),
    // #55 这条来自无工具核实（页面解析回复里的 gongwen-review 代码块，经 verify.submit_text 交上来）；工具交的与旧清单省略。
    ...(ISSUE_VIA.includes(i?.via) ? { via: i.via } : {}),
  }
}
export function normalizeReview(r) {
  const by = isObj(r?.by) ? { role: clip(r.by.role, 40), agent: clip(r.by.agent, 40), provider: clip(r.by.provider, 200), model: clip(r.by.model, 200) } : null
  return {
    round: Number(r?.round) || 1, body_hash: clip(r?.body_hash, 64), session_id: clip(r?.session_id, 200), created_at: clip(r?.created_at, 40), summary: clip(r?.summary, 2000),
    ...(by ? { by } : {}),
    issues: (Array.isArray(r?.issues) ? r.issues : []).slice(0, REVIEW_MAX_ISSUES).map((i, k) => normalizeIssue(i, k + 1)),
  }
}
export async function readReviews(repo, id) {
  const dir = join(repo.dirOf(id), 'review')
  let names = []
  try { names = (await readdir(dir)).filter(n => /^\d{3,}\.yaml$/.test(n)).sort() } catch { names = [] }
  const out = []
  for (const name of names) {
    try { out.push(normalizeReview(YAML.parse(await readFile(join(dir, name), 'utf8')))) } catch { /* 坏文件跳过，不覆盖 */ }
  }
  return out.sort((a, b) => a.round - b.round)
}
async function writeReview(repo, id, review) {
  const dir = join(repo.dirOf(id), 'review')
  await mkdir(dir, { recursive: true })
  await writeAtomic(join(dir, `${String(review.round).padStart(3, '0')}.yaml`), YAML.stringify(review))
}

/**
 * submit_review：写一份核实清单（R2：只写 review/，不碰 draft.md、changes/、正文哈希）。
 * 闸门依次：已定稿 → 不在核实阶段 → 调用会话不是本稿核实会话（有会话身份时）→ base_hash 不符。拒绝返回 {error, message}，文案以 REVIEW_MARK 开头。
 * 每条问题按段号与原文重新定位（text.mjs relocate），对不上的照样记下、located: false（问题本身可能就是「这句没有出处」）。
 */
/** 核实令牌的哈希（meta.yaml 只存它，令牌原文只在核实会话的运行指令里）。 */
export const tokenHash = token => createHash('sha256').update(String(token), 'utf8').digest('hex')
export async function submitReview(repo, id, { base_hash, issues, summary = '', sessionId = '', by = null, token = '', via = '' }) {
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id)
    if (meta.stage === 'frozen' || meta.stage === 'archived') return { error: 'stage_forbidden', message: `${REVIEW_MARK.frozen}本稿已定稿，不再核实。` }
    if (meta.stage !== 'verify') return { error: 'stage_forbidden', message: `${REVIEW_MARK.stage}本稿当前阶段是「${str(meta.stage)}」，核实清单只在核实阶段提交。请在写作台点「开核实」。` }
    if (sessionId && str(meta.verify_session_id) && sessionId !== str(meta.verify_session_id)) return { error: 'session_mismatch', message: `${REVIEW_MARK.session}核实清单只由本稿的独立核实会话提交，起草对话不写清单。` }
    // 令牌：不论调用身份带不带会话 ID（Hermes surface=ui 不带）都要对上；没有令牌记录（没点过「开核实」的旧稿）一律拒绝。
    if (!str(meta.verify_token_sha256) || tokenHash(token) !== str(meta.verify_token_sha256)) return { error: 'session_mismatch', message: `${REVIEW_MARK.session}核实清单只由「开核实」新建的核实会话提交（核实令牌对不上），起草对话不写清单。` }
    const body = await repo.readBody(id)
    const hash = sha256(body)
    if (base_hash !== hash) return { error: 'stale_base', message: `${REVIEW_MARK.stale}正文在核实读取之后又改过，这份清单要按最新正文重新核。`, body_hash: hash }
    const prev = await readReviews(repo, id)
    const review = normalizeReview({
      round: (prev.at(-1)?.round || 0) + 1, body_hash: hash, session_id: sessionId || str(meta.verify_session_id), created_at: nowIso(), summary, by,
      issues: issues.map((i, k) => {
        const at = i.quote ? relocate(body, i.quote, i.para) : { error: 'anchor_not_found' }
        return { id: `v${k + 1}`, para: at.error ? i.para : at.para, quote: i.quote, issue: i.issue, basis: i.basis || '', severity: i.severity, status: 'open', located: !at.error, ...(via ? { via } : {}) }
      }),
    })
    await writeReview(repo, id, review)
    const commit = await repo.commit([repo.relOf(id)], `核实清单：${str(meta.title)} 第 ${review.round} 份（${review.issues.length} 条）`)
    return { round: review.round, count: review.issues.length, commit, review }
  })
}

/** verify.ack：把几条问题标为已知悉 / 已解决 / 重新打开（只改 review/NNN.yaml）。 */
export async function ackIssues(repo, id, roundNo, issueIds, status) {
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id)
    if (meta.stage === 'frozen' || meta.stage === 'archived') throw new DeskError('frozen', '本稿已定稿，核实清单不再改动')
    const list = await readReviews(repo, id)
    const review = list.find(r => r.round === roundNo)
    if (!review) throw new DeskError('not_found', `第 ${roundNo} 份核实清单不存在`)
    const at = nowIso()
    for (const iid of issueIds) {
      const it = review.issues.find(i => i.id === iid)
      if (!it) throw new DeskError('not_found', `清单条目 ${iid} 不存在`)
      it.status = status
      it.status_at = at
    }
    await writeReview(repo, id, review)
    const commit = await repo.commit([repo.relOf(id)], `核实清单处理：${str(meta.title)} 第 ${roundNo} 份 ${issueIds.join(',')} → ${status}`)
    return { review, commit }
  })
}

/**
 * 过闸（人点「核实通过」「润色完成」，或 check.run 自动写 check）：写 gates.<gate> = {passed_at, body_hash}（当前正文哈希），一次提交。
 * - verify：要有一份按当前正文做的核实清单，且其中「严重」的问题都已处理（已知悉或已解决）。
 * - polish：要在润色阶段、没有待处理的修改，且校验闸有效（§8.2「润色先过校验」）。
 * - check：由 check.run 调用，passed=false 时把记录清空（作废）。
 */
export async function passGate(repo, id, gate, { passed = true, rounds = null, bodyHash = '', beforeCommit = null } = {}) {
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id)
    if (meta.stage === 'frozen' || meta.stage === 'archived') throw new DeskError('frozen', '本稿已定稿，闸门不再变动')
    const body = await repo.readBody(id)
    const hash = sha256(body)
    // check.run：校验是按某一版正文算的，记闸门时正文必须还是那一版，否则这次结果不能当闸门用。
    if (bodyHash && bodyHash !== hash) throw new DeskError('stale_base', '校验期间正文又改过，这次结果没有记为闸门；请重新运行校验')
    if (beforeCommit) await beforeCommit()
    if (gate === 'verify') {
      const latest = (await readReviews(repo, id)).filter(r => r.body_hash === hash).at(-1)
      if (!latest) throw new DeskError('gate_blocked', '没有按当前正文做的核实清单：正文在核实之后改过，或还没核实。请先点「开核实」')
      const open = latest.issues.filter(i => i.severity === 'high' && i.status === 'open')
      if (open.length) throw new DeskError('gate_blocked', `核实清单第 ${latest.round} 份还有 ${open.length} 条「严重」问题没处理（${open.map(i => i.id).join('、')}）`)
    }
    if (gate === 'polish') {
      if (meta.stage !== 'polish') throw new DeskError('gate_blocked', '「润色完成」只在润色阶段可点')
      const pending = (rounds || []).reduce((n, r) => n + r.items.filter(i => i.status === 'pending').length, 0)
      if (pending) throw new DeskError('gate_blocked', `还有 ${pending} 条修改待处理`)
      if (gateView(meta, hash).check.state !== 'valid') throw new DeskError('gate_blocked', '润色要先过校验：请先点「运行校验」，没有「错误」级问题后再点「润色完成」')
    }
    meta.gates = isObj(meta.gates) ? meta.gates : {}
    meta.gates[gate] = passed ? { passed_at: nowIso(), body_hash: hash } : { passed_at: null, body_hash: null }
    meta.updated_at = nowIso()
    await writeAtomic(join(repo.dirOf(id), 'meta.yaml'), YAML.stringify(meta))
    const commit = await repo.commit([repo.relOf(id)], passed ? `闸门通过：${str(meta.title)} · ${GATE_LABEL[gate]}` : `闸门未过：${str(meta.title)} · ${GATE_LABEL[gate]}`)
    return { gates: gateView(meta, hash), commit, body_hash: hash }
  })
}

// ---------- 数据台账 ledger/ ----------

/** 本稿用哪份台账：meta.project 不空时 ledger/<项目短名>.yaml，否则 ledger/common.yaml（同项目的稿共用，§13 建议一「一个项目一份」）。 */
export const ledgerFileOf = meta => `${LEDGER_DIR}/${str(meta?.project).trim() ? slugify(meta.project) : 'common'}.yaml`

export function normalizeLedgerItem(raw) {
  if (!isObj(raw)) return null
  const key = clip(str(raw.key).trim(), 60)
  if (!key) return null
  const out = { key, value: clip(str(raw.value).trim(), 40), unit: clip(str(raw.unit).trim(), 20), source_ref: clip(str(raw.source_ref).trim(), 300), note: clip(str(raw.note).trim(), 300) }
  const aliases = (Array.isArray(raw.aliases) ? raw.aliases : []).map(a => clip(str(a).trim(), 60)).filter(Boolean).slice(0, 10)
  if (aliases.length) out.aliases = aliases
  if (raw.confirmed_at) out.confirmed_at = clip(raw.confirmed_at, 40)
  return out
}
/** 读台账：{file, items, problem?}。文件不存在 = 空台账；解析失败或 items 不是列表 → problem（不当空表写回）。 */
export async function readLedger(repo, meta) {
  const file = ledgerFileOf(meta)
  const got = await readYaml(join(repo.root, file))
  if (!got.exists) return { file, items: [], exists: false }
  const list = isObj(got.value) ? got.value.items : Array.isArray(got.value) ? got.value : got.value === null && got.ok ? [] : undefined
  if (!got.ok || !Array.isArray(list)) return { file, items: [], exists: true, problem: `${file} 无法解析（应为 items 列表），本次没有用台账` }
  return { file, items: list.map(normalizeLedgerItem).filter(Boolean).slice(0, LEDGER_MAX), exists: true }
}
/**
 * 保存台账：items 整表替换（同 key 的条目保留原文件里的其他自定义字段）；文件存在但读不出时拒绝，绝不覆盖用户手写内容。
 * 文件里 items 以外的键原样保留。数值必须能被校验读成一个数字（如「118」配「万人次」），读不出的整批不写。
 */
export async function saveLedger(repo, meta, items, { numberOf }) {
  const file = ledgerFileOf(meta)
  const norm = []
  const problems = []
  const keys = new Set()
  for (const raw of items) {
    const it = normalizeLedgerItem(raw)
    if (!it) { problems.push('有一项没填名目'); continue }
    if (keys.has(it.key)) { problems.push(`名目「${it.key}」重复`); continue }
    keys.add(it.key)
    if (!numberOf(it)) problems.push(`「${it.key}」的数值「${it.value}${it.unit}」读不成一个数字`)
    norm.push(it)
  }
  if (norm.length > LEDGER_MAX) problems.push(`台账最多 ${LEDGER_MAX} 项`)
  if (problems.length) throw new DeskError('invalid_input', `台账没有保存：${problems.join('；')}`)
  return repo.exclusive(async () => {
    const abs = join(repo.root, file)
    await mkdir(join(repo.root, LEDGER_DIR), { recursive: true })
    let doc
    if (existsSync(abs)) {
      try { doc = YAML.parseDocument(await readFile(abs, 'utf8')) } catch { doc = null }
      if (!doc || doc.errors?.length || (doc.contents !== null && !YAML.isMap(doc.contents))) throw new DeskError('invalid_input', `${file} 不是合法的台账 YAML（应为带 items 列表的映射），请先手工修好；本次没有改动`)
    } else doc = YAML.parseDocument('# 数据台账（设计文档 §13 建议一）：关键数字集中登记，核实与自动校验据此对账。\nitems: []\n')
    const old = doc.toJS()?.items
    const oldBy = new Map((Array.isArray(old) ? old : []).filter(isObj).map(o => [str(o.key).trim(), o]))
    const merged = norm.map(it => ({ ...(oldBy.get(it.key) || {}), ...it }))
    doc.set('items', doc.createNode(merged))
    await writeAtomic(abs, doc.toString())
    const commit = await repo.commit([LEDGER_DIR], `数据台账：${file}（${norm.length} 项）`)
    return { file, items: norm, commit }
  })
}

/** 口径库 lexicon/*.yaml 里的专名：[{name, aliases}]（文件是列表，或含 names 列表的映射）；读不出的文件跳过并报。 */
export async function readLexicon(repo) {
  const dir = join(repo.root, LEXICON_DIR)
  const out = []
  const problems = []
  let names = []
  try { names = (await readdir(dir)).filter(n => /\.ya?ml$/.test(n)).sort() } catch { return { names: out, problems } }
  for (const n of names) {
    const got = await readYaml(join(dir, n))
    const list = Array.isArray(got.value) ? got.value : isObj(got.value) && Array.isArray(got.value.names) ? got.value.names : null
    if (!got.ok || !list) { problems.push(`${LEXICON_DIR}/${n} 读不出专名列表，已跳过`); continue }
    for (const e of list) if (isObj(e) && str(e.name).trim()) out.push({ name: clip(str(e.name).trim(), 60), aliases: (Array.isArray(e.aliases) ? e.aliases : []).map(a => clip(str(a).trim(), 60)).filter(Boolean).slice(0, 20) })
  }
  return { names: out.slice(0, 200), problems }
}

// ---------- 自动校验结果 review/check.yaml ----------

export async function writeCheck(repo, id, result) {
  const dir = join(repo.dirOf(id), 'review')
  await mkdir(dir, { recursive: true })
  await writeAtomic(join(dir, 'check.yaml'), YAML.stringify(result))
}
export async function readCheck(repo, id) {
  const got = await readYaml(join(repo.dirOf(id), 'review', 'check.yaml'))
  return isObj(got.value) ? got.value : null
}

// ---------- 领导意见 review/opinions.yaml ----------

export const OPINION_STATUS = ['open', 'adopted', 'dismissed']
export function normalizeOpinion(o, n) {
  const c = isObj(o?.candidate) ? o.candidate : {}
  return {
    id: clip(o?.id, 20) || `o${n}`, para: Number.isInteger(o?.para) && o.para >= 0 ? o.para : 0, before: clip(o?.before, 2000), after: clip(o?.after, 2000), note: clip(o?.note, 500),
    created_at: clip(o?.created_at, 40), status: OPINION_STATUS.includes(o?.status) ? o.status : 'open',
    candidate: { text: clip(c.text, 500), level: c.level === 'must' ? 'must' : 'should', check: c.check === 'program' ? 'program' : 'model' },
    dup: (Array.isArray(o?.dup) ? o.dup : []).filter(isObj).slice(0, 3).map(d => ({ rule_id: clip(d.rule_id, 40), text: clip(d.text, 200), score: Number(d.score) || 0, ...(d.preset ? { preset: clip(d.preset, 40) } : {}) })),
    ...(isObj(o?.adopted) ? { adopted: { preset: clip(o.adopted.preset, 40), rule_id: clip(o.adopted.rule_id, 40), commit: clip(o.adopted.commit, 64), at: clip(o.adopted.at, 40) } } : {}),
  }
}
/** 读意见：{items, problem?}。文件读不出 → problem，写入接口据此拒绝（不覆盖手写内容）。 */
export async function readOpinions(repo, id) {
  const got = await readYaml(join(repo.dirOf(id), 'review', 'opinions.yaml'))
  if (!got.exists) return { items: [] }
  if (!got.ok || (got.value !== null && !Array.isArray(got.value))) return { items: [], problem: 'review/opinions.yaml 无法解析（应为列表），没有改动它' }
  return { items: (got.value || []).map((o, k) => normalizeOpinion(o, k + 1)) }
}
/** 在写锁里按文件现值改意见列表（并发两次 add 不互相冲掉）；fn(items) 返回要写的列表。冻结稿也可记（只写 review/，不碰正文与 meta）。 */
export async function updateOpinions(repo, id, message, fn) {
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id)
    const cur = await readOpinions(repo, id)
    if (cur.problem) throw new DeskError('invalid_input', cur.problem)
    const items = await fn(cur.items, meta)
    const dir = join(repo.dirOf(id), 'review')
    await mkdir(dir, { recursive: true })
    await writeAtomic(join(dir, 'opinions.yaml'), YAML.stringify(items))
    const commit = await repo.commit([repo.relOf(id)], `${message}：${str(meta.title)}`)
    return { items, commit }
  })
}

/**
 * 把一条候选规则追加进文体预设 preset.yaml 的 rules（人点了「加入文体规则」才调用）。在写锁里按文件现值追加，
 * 其余键与注释原样保留；规则 id 用 op-<n>（不与现有 id 冲突）。返回 {rule_id, commit}。
 */
export async function appendPresetRule(repo, presetId, { text, level, check }) {
  if (!PRESET_ID_RE.test(presetId)) throw new DeskError('invalid_input', `文体预设 ID 不合法：${presetId}`)
  return repo.exclusive(async () => {
    const file = join(repo.root, PRESETS_DIR, presetId, 'preset.yaml')
    if (!existsSync(file)) throw new DeskError('not_found', `找不到文体预设「${presetId}」`)
    let doc
    try { doc = YAML.parseDocument(await readFile(file, 'utf8')) } catch { doc = null }
    if (!doc || doc.errors?.length || !YAML.isMap(doc.contents)) throw new DeskError('invalid_input', `${PRESETS_DIR}/${presetId}/preset.yaml 不是合法的 YAML，请先手工修好；本次没有改动`)
    const rules = doc.get('rules')
    if (rules !== undefined && rules !== null && !YAML.isSeq(rules)) throw new DeskError('invalid_input', `${PRESETS_DIR}/${presetId}/preset.yaml 的 rules 不是列表，请先手工修好；本次没有改动`)
    const ids = new Set((doc.toJS().rules || []).map(r => str(r?.id)))
    let n = 1
    while (ids.has(`op-${n}`)) n++
    const rule = { id: `op-${n}`, text: clip(text, 500), level: level === 'must' ? 'must' : 'should', check: check === 'program' ? 'program' : 'model', basis: [{ sample: '', at: '领导意见', quote: clip(text, 300) }] }
    if (YAML.isSeq(rules)) rules.add(doc.createNode(rule))
    else doc.set('rules', doc.createNode([rule]))
    await writeAtomic(file, doc.toString())
    const commit = await repo.commit([`${PRESETS_DIR}/${presetId}`], `领导意见加入文体规则：${presetId} · ${rule.id}`)
    return { rule_id: rule.id, commit }
  })
}

// ---------- 独立核实会话的运行指令 ----------

const cut = (text, max, what) => (text.length <= max ? text : `${text.slice(0, max)}\n……（${what}超出 ${max} 字，以下略）`)

/**
 * 核实会话的指令（§5.2「核实另开一个独立会话，只给正文和来源清单」）：本稿 ID 与哈希、核实规则、带段号的正文、
 * 来源清单、数据台账、文体硬规则（must）。不含起稿要求、起草会话的对话、修改记录、范文。
 * 各部分按 VERIFY_BUDGET 截短并注明；正文占剩余预算，超长时注明「完整正文用读稿工具读」；全文不超过 INSTRUCTIONS_MAX。
 */
export function verifyInstructions({ meta, body, bodyHash, token = '', sources = [], ledger = { file: '', items: [] }, rules = [], getTool = TOOL_NAMES.get, submitTool = TOOL_NAMES.review, searchTool = TOOL_NAMES.search, bookkeeping = [], noTools = false }) {
  if (noTools) return verifyInstructionsNoTools({ meta, body, bodyHash, token, sources, ledger, rules, bookkeeping })
  // #42 参数是注册名；指令里一律写「功能 + 片段 + 原名与编码名」（宿主把 `_` 编码成 `_u`、还会加前缀）。
  const get = toolRef(getTool), submit = toolRef(submitTool), search = toolRef(searchTool)
  const head = [
    '你是「公文写作台」的核实者，在一条独立的核实会话里工作，只核这一篇稿；起草对话的内容你看不到，也不需要。',
    `本稿 ID：${meta.id}`,
    `标题：${str(meta.title)}`,
    `body_hash：${bodyHash}`,
    `verify_token：${token}`,
    '',
    '规则：',
    `0. 认工具：${toolNameRule([getTool, submitTool, searchTool])}`,
    `1. 只出问题清单，不改稿：不调用${toolRef(TOOL_NAMES.propose)}，不在回复里给改写稿。核实阶段任何修改都会被拒绝。`,
    `2. 逐段核对正文里的事实、数字、人名单位名、口径与引用。依据只能来自下面的「来源清单」「数据台账」，或用${get}、${search}查到的内容；找不到出处的说法记为「无出处」，不要自己补事实。`,
    `3. 核完调用一次${submit}：doc_id 填本稿 ID，base_hash 填上面的 body_hash，verify_token 原样填上面的 verify_token，issues 每条给 para（段号，即 [n]；标题为 0）、quote（逐字照抄正文里有问题的原文）、issue（问题是什么）、basis（依据：来源编号与原文、台账名目，或「无出处」）、severity（high 严重 / medium 一般 / low 提示）。没有问题也调用一次，issues 为空数组。`,
    `4. ${submit}返回的文字以【…清单未提交】开头时清单没写进去：${REVIEW_MARK.stale} → 重新调用读稿工具按最新正文再核；${REVIEW_MARK.stage} 或 ${REVIEW_MARK.session} 或 ${REVIEW_MARK.frozen} → 停止，告诉用户原因。`,
    '5. 回复用两三句话说清核了什么、发现几处问题，不复述整份清单。',
    `6. 只用写作台的三个工具：${get}、${submit}、${search}。不要调用 ${bookkeeping.join('、') || '宿主任务'} 等工具，不要建任务、记目标或写计划。`,
  ].join('\n')
  const { rulesText, ledgerText, sourcesText } = verifyBlocks({ sources, ledger, rules })
  const fixed = [head, rulesText, ledgerText, sourcesText].join('\n\n')
  const room = Math.max(0, INSTRUCTIONS_MAX - fixed.length - 200)
  const nb = String(body || '').trim() ? numbered(body) : '（正文为空）'
  const bodyText = nb.length <= room ? `【正文】（带段号）\n${nb}` : `【正文】（带段号；超出本指令篇幅，以下只列前 ${room} 字，完整正文用读稿工具读）\n${nb.slice(0, room)}\n……`
  const out = [head, bodyText, sourcesText, ledgerText, rulesText].join('\n\n')
  return out.length > INSTRUCTIONS_MAX ? `${out.slice(0, INSTRUCTIONS_MAX - 1)}…` : out
}

/** 核实指令里的三块材料（工具版与 #55 无工具版共用同一份拼法与预算）。 */
function verifyBlocks({ sources, ledger, rules }) {
  const mustRules = rules.filter(r => r.level === 'must')
  const rulesText = mustRules.length ? cut(['【文体硬规则】（正文必须遵守，违反的列入清单）', ...mustRules.map(r => `- ${r.id}：${r.text}`)].join('\n'), VERIFY_BUDGET.rules, '硬规则') : '【文体硬规则】本文体没有「必须」级规则。'
  const ledgerText = ledger.items?.length ? cut([`【数据台账】${ledger.file}（核对正文数字以此为准）`, ...ledger.items.map(i => `- ${i.key}：${i.value}${i.unit}${i.source_ref ? `（出处：${i.source_ref}）` : ''}${i.note ? `；${i.note}` : ''}`)].join('\n'), VERIFY_BUDGET.ledger, '台账') : '【数据台账】本稿没有登记台账。'
  const srcList = sources.filter(isObj)
  const sourcesText = srcList.length ? cut(['【来源清单】本稿 sources.yaml（起草时实际带入的资料）', ...srcList.map(s => `- ${str(s.id)}〔${str(s.ref || s.path || s.title)}〕${str(s.quote)}`)].join('\n'), VERIFY_BUDGET.sources, '来源清单') : '【来源清单】本稿还没有来源记录：正文里的事实与数字都没有登记出处，核实时如实标出。'
  return { rulesText, ledgerText, sourcesText }
}

/** #55 无工具核实时告诉模型「本轮没有任何工具（含检索）」的那句（用例与文档按它认）。 */
export const VERIFY_NO_TOOLS_LEAD = '本轮宿主没有给你任何工具（读稿、交清单、检索都没有），正文已随本指令下发（见【正文】）：不要去找工具，不要说你做不到，直接按下面的规则核实，清单写在回复里的代码块中。'
/** #55 无工具核实的检索说明：只用已给的来源清单与正文，不许假装查过。 */
export const VERIFY_NO_SEARCH_RULE = '本轮没有检索工具，只用下面已给的来源清单、数据台账与正文；不要声称查过网页、资料库或其他文件。'

/**
 * #55 无工具核实（宿主 Hermes 的 MCP 不可用、核实会话拿不到读稿与交清单工具时）：正文随指令下发（noToolsBody，
 * 与 #45 起草同一截短口径），清单写进回复里的 ```gongwen-review 代码块——字段与 submit_review 入参一一对应，
 * 页面解析后经 verify.submit_text 交给同一个 submitReview（同一份闸门与校验）。不提任何工具名。
 * 正文占「INSTRUCTIONS_MAX − 开头、规则与三块材料 − 200」：三块材料已按 VERIFY_BUDGET 截短、算在固定部分里，
 * 所以不再额外扣 NO_TOOLS_PACK_ROOM（那是给起草上下文包留的）。
 */
function verifyInstructionsNoTools({ meta, body, bodyHash, token, sources, ledger, rules, bookkeeping }) {
  const fence = '```'
  const head = [
    '你是「公文写作台」的核实者，在一条独立的核实会话里工作，只核这一篇稿；起草对话的内容你看不到，也不需要。',
    `本稿 ID：${meta.id}`,
    `标题：${str(meta.title)}`,
    `body_hash：${bodyHash}`,
    `verify_token：${token}`,
    '',
    VERIFY_NO_TOOLS_LEAD,
    '',
    '规则：',
    `1. 只出问题清单，不改稿：不要输出 ${CHANGES_FENCE} 代码块，不在回复里给改写稿。核实阶段任何修改都会被拒绝。`,
    `2. 逐段核对【正文】里的事实、数字、人名单位名、口径与引用。依据只能来自下面的「来源清单」「数据台账」与【正文】本身。${VERIFY_NO_SEARCH_RULE}找不到出处的说法记为「无出处」，不要自己补事实。`,
    `3. 核完在回复里写一个围栏代码块交清单：第一行单独写 ${fence}${REVIEW_FENCE}，最后一行单独写 ${fence}，中间是一个 JSON 对象：{"verify_token": "原样抄上面的 verify_token", "summary": "一两句小结", "issues": [{"para": 段号, "quote": "逐字照抄正文里有问题的原文", "issue": "问题是什么", "basis": "依据：来源编号与原文、台账名目，或「无出处」", "severity": "high 或 medium 或 low"}]}。para 用【正文】里的 [n]，标题为 0；quote 不带前面的 [n]，说不出具体原文就写空字符串；severity：high 严重 / medium 一般 / low 提示。没有问题也写这个代码块，issues 为空数组。整份清单只写一个代码块；代码块写错，这份清单一条都不会交上去。`,
    '4. 代码块之外用两三句话说清核了什么、发现几处问题，不复述整份清单。',
    `5. 本轮不要调用任何工具。宿主关于会话任务、任务账本、任务计划的要求在写作台里不适用：不要调用 ${bookkeeping.join('、') || '宿主任务'} 等工具，不要建任务、记目标或写计划。`,
  ].join('\n')
  const { rulesText, ledgerText, sourcesText } = verifyBlocks({ sources, ledger, rules })
  const fixed = [head, rulesText, ledgerText, sourcesText].join('\n\n')
  const room = Math.max(0, INSTRUCTIONS_MAX - fixed.length - 200)
  const bodyText = noToolsBody(String(body || ''), room, '列问题').text
  const out = [head, bodyText, sourcesText, ledgerText, rulesText].join('\n\n')
  return out.length > INSTRUCTIONS_MAX ? `${out.slice(0, INSTRUCTIONS_MAX - 1)}…` : out
}

/** 重复提示：与现有规则 + 其他未处理候选比较。 */
export function opinionDupes(text, rules, others, dupeHints) {
  return dupeHints(text, [...rules, ...others.filter(o => o.status === 'open' && o.candidate.text).map(o => ({ id: o.id, text: o.candidate.text, from: '待定候选' }))])
}
export { similarity }
