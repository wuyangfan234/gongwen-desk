// #26 第 8 期：派生 PPT（设计文档 §11 第 8 期「逐页稿、文体 PPT 规则检查、交接 PPT Master」；§2.4「PPT | 本机 PPT Master | 只交接逐页稿」）。
//
// 纯函数，不读写文件、不调模型（模型调用在页面，ctx.host.models.respond；落盘在 index.mjs ppt.save）：
// - pptSections：冻结稿正文按一级结构（# / ## 标题，或「一、」序号行）切节，每节带段号原文；一节对应一页（内容多时模型可拆两页）。
// - outlinePrompts：按节分块拼 outline 角色的提示词（每块不超过 OUTLINE_CHUNK_CHARS 字），要求只输出 JSON。
// - parseOutline：模型输出 → 页列表（去围栏、找 JSON；容错 {pages:[…]} 与裸数组）。
// - factCheck：逐页把数字（值 + 单位）与专名对回正文；对不上的要点删掉、讲稿删掉那一句、标题对不上整页删掉，删了什么逐条记进 removed。
//   每页留 facts（这页用到的数字与专名各出自正文第几段），「只含冻结稿里的事实」由此可查。
// - pptRuleChecks：文体 preset.yaml 的 ppt_rules 当检查项跑一遍（认得出的程序查，认不出的列「需人工对照」），外加两条内置项。
// - pagesDoc / outlineMarkdown：out/pages.yaml 与 out/逐页稿.md 的内容。
import { paragraphs } from './text.mjs'
import { numbersIn, nameGroups, formHits } from './check-core.mjs'
import { outlineLevel } from './preset-core.mjs'

export const PPT_FILES = { yaml: 'out/pages.yaml', md: 'out/逐页稿.md' }
export const OUTLINE_CHUNK_CHARS = 10000
export const PPT_LIMITS = { pages: 40, bullets: 8, bullet: 160, title: 60, notes: 800 }
/** 内置检查（文体没写 ppt_rules 时也跑）：每页要点不超过 6 条、标题不超过 30 字。 */
export const BUILTIN_PPT_RULES = [{ text: '每页要点不超过 6 条', max_bullets: 6 }, { text: '每页标题不超过 30 字', max_title_chars: 30 }]

const str = v => (v === null || v === undefined ? '' : String(v))
const clip = (v, n) => str(v).replace(/\s+/g, ' ').trim().slice(0, n)

/** 正文 → 节：[{title, paras:[n…], text（带 [n] 段号）}]；第一个结构标题之前的内容归入「（开篇）」。 */
export function pptSections(body, docTitle = '') {
  const out = []
  let cur = null
  const start = title => { cur = { title, paras: [], lines: [] }; out.push(cur) }
  for (const p of paragraphs(String(body ?? ''))) {
    const first = p.text.split('\n')[0]
    const h = /^(#{1,2})\s+(.*)$/.exec(first)
    if (p.heading && h) { start(h[2].trim().slice(0, 100)); continue }
    if (!p.heading && outlineLevel(first) === 1 && p.text.split('\n').length === 1) { start(first.trim().slice(0, 100)); cur.paras.push(p.n); cur.lines.push(`[${p.n}] ${p.text}`); continue }
    if (!cur) start(docTitle ? `${docTitle}（开篇）` : '（开篇）')
    if (p.heading) cur.lines.push(`[标题] ${p.text}`)
    else { cur.paras.push(p.n); cur.lines.push(`[${p.n}] ${p.text}`) }
  }
  return out.filter(s => s.paras.length || s.lines.length).map(s => ({ title: s.title, paras: s.paras, text: s.lines.join('\n\n') }))
}

/** 节 → 若干块（每块合计不超过 OUTLINE_CHUNK_CHARS 字；单节超长自成一块）。 */
export function chunkSections(sections, max = OUTLINE_CHUNK_CHARS) {
  const chunks = []
  let cur = []
  let len = 0
  for (const s of sections) {
    if (cur.length && len + s.text.length > max) { chunks.push(cur); cur = []; len = 0 }
    cur.push(s)
    len += s.text.length
  }
  if (cur.length) chunks.push(cur)
  return chunks
}

/** 一块的提示词：只依据给出的正文写逐页稿，严格 JSON。roleNote 是 roles/outline.md 的说明（可空）。 */
export function outlinePrompt({ title, sections, rules = [], roleNote = '', part = 1, parts = 1 }) {
  return [
    '你负责把一篇已定稿的公文改写成 PPT 逐页稿。',
    roleNote ? `角色说明：${roleNote}` : null,
    `稿件标题：${title}`,
    parts > 1 ? `正文较长，分 ${parts} 次给你，这是第 ${part} 次；只写这一部分的页。` : null,
    '',
    '要求：',
    '1. 只能使用下面正文里写明的事实。不许新增任何数字、日期、人名、单位名、项目名或结论；正文没有的不要写，宁可少写。',
    '2. 每一节写 1 页（内容多时可拆成 2 页）。每页给：title（页标题，不超过 30 字）、bullets（要点，3–6 条，每条一句、不超过 60 字）、notes（讲稿备注，2–4 句口语化说明，同样只用正文事实）、paras（这页内容出自的段号，即正文里的 [n]）。',
    '3. 数字照正文原样写（正文写「3.2万人次」就写「3.2万人次」），不要换算、不要四舍五入。',
    rules.length ? `4. 本文体的 PPT 规则：${rules.map(r => r.text).join('；')}` : null,
    '',
    '只输出 JSON，不要任何解释或代码围栏，格式：{"pages":[{"title":"…","bullets":["…"],"notes":"…","paras":[1,2]}]}',
    '',
    '正文（[n] 是段号，[标题] 是标题行）：',
    ...sections.map(s => `【${s.title}】\n${s.text}`),
  ].filter(line => line !== null).join('\n')
}

/** 模型输出文字 → [{title, bullets, notes, paras}]；解析不出抛中文错误（页面如实显示，不当成功）。 */
export function parseOutline(text) {
  let t = str(text).trim()
  const fence = t.match(/```(?:json)?\s*\n?([\s\S]*?)```/)
  if (fence) t = fence[1].trim()
  const a = t.indexOf('{')
  const b = t.indexOf('[')
  const start = a < 0 ? b : b < 0 ? a : Math.min(a, b)
  if (start < 0) throw new Error('模型输出里没有 JSON 逐页稿')
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'))
  let v
  try { v = JSON.parse(t.slice(start, end + 1)) } catch { throw new Error('模型输出的逐页稿不是合法 JSON') }
  const list = Array.isArray(v) ? v : Array.isArray(v?.pages) ? v.pages : null
  if (!list) throw new Error('模型输出里没有 pages 列表')
  return list.filter(p => p && typeof p === 'object').map(p => ({
    title: clip(p.title, PPT_LIMITS.title),
    bullets: (Array.isArray(p.bullets) ? p.bullets : typeof p.bullets === 'string' ? [p.bullets] : []).map(x => clip(x, PPT_LIMITS.bullet)).filter(Boolean).slice(0, PPT_LIMITS.bullets),
    notes: clip(p.notes, PPT_LIMITS.notes),
    paras: (Array.isArray(p.paras) ? p.paras : []).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 30),
  })).filter(p => p.title || p.bullets.length)
}

// ---------- 事实回溯 ----------

/** 机构名后缀：以这些字结尾的词当专名，要能在正文里找到（从左往右削字，削剩不少于「后缀 + 3 字」仍找不到才算对不上）。 */
const ORG_RE = /[\u4e00-\u9fa5A-Za-z0-9]{2,24}?(股份有限公司|有限公司|公司|集团|中心|协会|学会|委员会|管委会|组委会|办公室|人民政府|政府|研究院|研究所|大学|学院|学校|银行|博物馆|展览馆|基金会|联盟|医院)/g
/** 书名号、引号里的名称，与拉丁字母缩写（WCG、G20），要在正文里原样出现。 */
const QUOTED_RE = /《[^》]{1,40}》|「[^」]{1,40}」|“[^”]{1,40}”/g
const LATIN_RE = /(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9-]{1,30}(?![A-Za-z0-9])/g

const numKey = n => `${n.value}\u0000${n.unit}`
/** 正文的事实底：数字键 → 首见段号；文本（去空白）用于找专名；每段文本用于给专名标段号。 */
export function factBase(body) {
  const paras = paragraphs(String(body ?? ''))
  const nums = new Map()
  for (const p of paras) for (const n of numbersIn(p.text)) if (!nums.has(numKey(n))) nums.set(numKey(n), p.n)
  return { nums, text: String(body ?? ''), paras }
}
const paraOf = (base, s) => base.paras.find(p => p.text.includes(s))?.n ?? 0

/** 一段文字里正文找不到的事实：[{kind: number|name, text}]；同时返回找得到的 facts:[{kind, text, para}]。 */
export function factsIn(text, base, { lexicon = [] } = {}) {
  const bad = []
  const good = []
  const t = str(text)
  for (const n of numbersIn(t)) {
    if (base.nums.has(numKey(n))) good.push({ kind: 'number', text: n.raw, para: base.nums.get(numKey(n)) })
    else bad.push({ kind: 'number', text: n.raw })
  }
  for (const m of t.matchAll(ORG_RE)) {
    const w = m[0]
    // 从左削字：「由市体育发展中心」→「市体育发展中心」也算对上。削剩的至少要「后缀 + 3 字」（名字短于此则须整词出现），
    // 免得「某省体育发展中心」削到「发展中心」就算对上。
    const min = Math.min(w.length, m[1].length + 3)
    let hit = ''
    for (let i = 0; i <= w.length - min && !hit; i++) if (base.text.includes(w.slice(i))) hit = w.slice(i)
    if (hit) good.push({ kind: 'name', text: hit, para: paraOf(base, hit) })
    else bad.push({ kind: 'name', text: w })
  }
  for (const m of t.matchAll(QUOTED_RE)) {
    const inner = m[0].slice(1, -1)
    if (base.text.includes(inner)) good.push({ kind: 'name', text: m[0], para: paraOf(base, inner) })
    else bad.push({ kind: 'name', text: m[0] })
  }
  const low = base.text.toLowerCase()
  for (const m of t.matchAll(LATIN_RE)) {
    if (low.includes(m[0].toLowerCase())) good.push({ kind: 'name', text: m[0], para: paraOf(base, m[0]) })
    else bad.push({ kind: 'name', text: m[0] })
  }
  for (const g of nameGroups(lexicon)) {
    for (const [f, hits] of formHits(t, g.forms)) {
      if (!hits.length) continue
      if (base.text.includes(f)) good.push({ kind: 'name', text: f, para: paraOf(base, f) })
      else bad.push({ kind: 'name', text: f })
    }
  }
  return { bad, good }
}

const why = bad => bad.map(b => `${b.kind === 'number' ? '数字' : '专名'}「${b.text}」正文里没有`).join('；')

/**
 * 逐页对回正文：标题有对不上的事实 → 整页删；要点有 → 删那一条；讲稿按句删。段号只留正文里真有的。
 * 返回 {pages:[{no, title, bullets, notes, paras, facts}], removed:[{page, field, text, reason}]}；no 从 1 起按留下的页重排。
 * 模型给的页数超过 PPT_LIMITS.pages（40）时只处理前 40 页，其余记一条 field=overflow 放在 removed 最前（不静默丢）。
 * 注意：程序只回溯数字与专名；「新增结论」（如没有数字的「主要做了若干工作」）程序查不出，只靠提示词约束，由人核。
 */
export function factCheck(rawPages, body, { lexicon = [] } = {}) {
  const base = factBase(body)
  const maxPara = base.paras.reduce((m, p) => Math.max(m, p.n), 0)
  const removed = []
  const pages = []
  rawPages.slice(0, PPT_LIMITS.pages).forEach((p, i) => {
    const page = i + 1
    const t = factsIn(p.title, base, { lexicon })
    if (t.bad.length) { removed.push({ page, field: 'title', text: p.title, reason: `${why(t.bad)}，整页删去` }); return }
    const facts = [...t.good]
    const bullets = []
    for (const b of p.bullets) {
      const f = factsIn(b, base, { lexicon })
      if (f.bad.length) removed.push({ page, field: 'bullet', text: b, reason: why(f.bad) })
      else { bullets.push(b); facts.push(...f.good) }
    }
    const kept = []
    for (const s of str(p.notes).split(/(?<=[。！？；!?;])/).map(x => x.trim()).filter(Boolean)) {
      const f = factsIn(s, base, { lexicon })
      if (f.bad.length) removed.push({ page, field: 'notes', text: s, reason: why(f.bad) })
      else { kept.push(s); facts.push(...f.good) }
    }
    if (!p.title && !bullets.length) return
    const seen = new Set()
    pages.push({
      no: pages.length + 1, title: p.title, bullets, notes: kept.join(''),
      paras: [...new Set(p.paras.filter(n => n >= 1 && n <= maxPara))],
      facts: facts.filter(f => { const k = `${f.kind}\u0000${f.text}`; if (seen.has(k)) return false; seen.add(k); return true }).slice(0, 40),
    })
  })
  // 超过页数上限的部分不生成，但要留记录（排在最前，removed 截到 100 条时也不会被挤掉）。
  const over = rawPages.length - PPT_LIMITS.pages
  if (over > 0) {
    const rest = rawPages.slice(PPT_LIMITS.pages)
    removed.unshift({ page: PPT_LIMITS.pages + 1, field: 'overflow', text: clip(`第 ${PPT_LIMITS.pages + 1}–${rawPages.length} 页：${rest.map(p => p.title || '（无标题）').join('、')}`, 800), reason: `只处理前 ${PPT_LIMITS.pages} 页，其余 ${over} 页未生成` })
  }
  return { pages, removed }
}

// ---------- 文体 PPT 规则 ----------

const NUM = s => Number(String(s).replace(/[^\d]/g, '')) || 0
/** preset.yaml 的 ppt_rules 原始值 → [{text, max_pages?, max_bullets?, max_bullet_chars?, max_title_chars?, notes_required?}]；字符串当规则文字，从文字里认上限。 */
export function normalizePptRules(raw) {
  const out = []
  for (const r of Array.isArray(raw) ? raw : []) {
    const o = typeof r === 'string' ? { text: r } : r && typeof r === 'object' ? { ...r } : null
    if (!o) continue
    const text = clip(o.text || '', 200)
    if (!text) continue
    const rule = { text }
    for (const k of ['max_pages', 'max_bullets', 'max_bullet_chars', 'max_title_chars']) if (Number.isInteger(o[k]) && o[k] > 0) rule[k] = o[k]
    if (o.notes_required === true) rule.notes_required = true
    let m
    if (!rule.max_pages && (m = /不超过\s*(\d+)\s*页|(\d+)\s*页以内/.exec(text))) rule.max_pages = NUM(m[1] || m[2])
    if (!rule.max_bullets && (m = /每页[^，。；]{0,6}?(?:不超过|最多|至多)\s*(\d+)\s*(?:条|点|个要点)/.exec(text))) rule.max_bullets = NUM(m[1])
    if (!rule.max_title_chars && (m = /标题[^，。；]{0,6}?(?:不超过|最多)\s*(\d+)\s*字/.exec(text))) rule.max_title_chars = NUM(m[1])
    if (!rule.max_bullet_chars && (m = /(?:每条|要点)[^，。；]{0,6}?(?:不超过|最多)\s*(\d+)\s*字/.exec(text))) rule.max_bullet_chars = NUM(m[1])
    if (!rule.notes_required && /(讲稿|备注)/.test(text) && /(每页|必须|都要)/.test(text)) rule.notes_required = true
    out.push(rule)
    if (out.length >= 40) break
  }
  return out
}

/**
 * 逐页稿过 PPT 规则：[{rule, source: preset|builtin, status: pass|fail|manual, detail}]。
 * 一条规则带几个上限就逐个查；一个都认不出的列为 manual（需人工对照），不静默当通过。
 */
export function pptRuleChecks(pages, rules = []) {
  const all = [...rules.map(r => ({ ...r, source: 'preset' })), ...BUILTIN_PPT_RULES.map(r => ({ ...r, source: 'builtin' }))]
  return all.map(r => {
    const fails = []
    let known = false
    if (r.max_pages) { known = true; if (pages.length > r.max_pages) fails.push(`共 ${pages.length} 页（上限 ${r.max_pages}）`) }
    if (r.max_bullets) { known = true; for (const p of pages) if (p.bullets.length > r.max_bullets) fails.push(`第 ${p.no} 页 ${p.bullets.length} 条要点（上限 ${r.max_bullets}）`) }
    if (r.max_title_chars) { known = true; for (const p of pages) if ([...p.title].length > r.max_title_chars) fails.push(`第 ${p.no} 页标题 ${[...p.title].length} 字（上限 ${r.max_title_chars}）`) }
    if (r.max_bullet_chars) { known = true; for (const p of pages) p.bullets.forEach((b, i) => { if ([...b].length > r.max_bullet_chars) fails.push(`第 ${p.no} 页第 ${i + 1} 条 ${[...b].length} 字（上限 ${r.max_bullet_chars}）`) }) }
    if (r.notes_required) { known = true; for (const p of pages) if (!p.notes) fails.push(`第 ${p.no} 页没有讲稿备注`) }
    if (!known) return { rule: r.text, source: r.source, status: 'manual', detail: '程序认不出这条规则的检查方式，请人工对照逐页稿' }
    return { rule: r.text, source: r.source, status: fails.length ? 'fail' : 'pass', detail: fails.length ? fails.slice(0, 10).join('；') : '全部页符合' }
  })
}

// ---------- 产物 ----------

/** out/pages.yaml 的对象（index.mjs 用 YAML.stringify 写）。 */
export function pagesDoc({ doc, bodyHash, model, generatedAt, pages, removed, checks }) {
  return {
    doc_id: doc.id, title: doc.title, stage: doc.stage, frozen_commit: doc.frozen_commit || '', body_hash: bodyHash,
    generated_at: generatedAt, model: { provider: str(model?.provider), model: str(model?.model) },
    note: '逐页稿只含冻结稿里的事实：每页 facts 标出数字与专名出自正文第几段；对不上的已删去并记在 removed。交 PPT Master 生成 PPTX。',
    pages, removed, checks,
  }
}

/** out/逐页稿.md：给人看、也是交给 PPT Master 的源材料（每页一节，--- 分隔，讲稿写在「讲稿」下）。 */
export function outlineMarkdown({ doc, pages, checks }) {
  const lines = [`# ${doc.title}`, '', `> 逐页稿（由冻结稿派生，只含定稿里的事实）。稿件 ${doc.id}${doc.frozen_commit ? ` @ ${doc.frozen_commit.slice(0, 7)}` : ''}；共 ${pages.length} 页。交 PPT Master 生成 PPTX。`, '']
  for (const p of pages) {
    lines.push('---', '', `## 第 ${p.no} 页 · ${p.title}`, '')
    for (const b of p.bullets) lines.push(`- ${b}`)
    if (p.notes) lines.push('', `讲稿：${p.notes}`)
    if (p.paras.length) lines.push('', `出处：正文第 ${p.paras.join('、')} 段`)
    lines.push('')
  }
  const fails = checks.filter(c => c.status !== 'pass')
  if (fails.length) lines.push('---', '', '## PPT 规则检查（未通过 / 需人工对照）', '', ...fails.map(c => `- ${c.status === 'fail' ? '未通过' : '需人工对照'}：${c.rule}——${c.detail}`), '')
  return lines.join('\n')
}
