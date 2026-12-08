// #23 第 3 期：文体预设（设计文档 §6）与上下文包（§7.4）的纯函数。
//
// 这里不碰文件系统、不 import node:*：服务端（presets.mjs、index.mjs）与页面（settings-presets.mjs、index.mjs）共用，
// 单测直接调。凡是「怎么算」都在这里；「存在哪、怎么提交」在 presets.mjs。
//
// - normalizePreset：preset.yaml 的原始对象 → 本期消费的字段（其余键原样留在文件里，不经这里）。
// - resolvePresetChain：extends 继承（父在前、子覆盖），禁止成环；逐项记下来自哪一层。
// - sampleStats / aggregateMeasured：范文的程序统计（不调模型）。
// - diffExtraction / applyExtraction：「重新提取」的差异（新增 / 修改 / 未变），人改过的默认保留。
// - pickSamples / sampleExcerpt / buildContextPack：上下文包拼装（§7.4 顺序），面板与运行指令同一份数据。

import { materialText, MATERIALS_MAX_CHARS, TYPE_LABEL } from './sources-core.mjs'
import { TOOL_NAMES, toolRef } from './toolnames.mjs'

export const PRESETS_DIR = 'presets'
export const BLANK_ID = 'blank'
/** 预设 ID：小写字母、数字、连字符，1–40 位，字母或数字开头（目录名，也写进稿件 meta.preset）。 */
export const PRESET_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
export const RULE_LEVELS = ['must', 'should']
export const RULE_CHECKS = ['program', 'model']
export const RULE_LEVEL_LABEL = { must: '必须', should: '建议' }
export const DEFAULT_SAMPLE_POLICY = { pick: 2, by: 'similarity', excerpt_chars: 1500 }
/** 上下文包（不含「角色指令与运行规则」那一块）的总长上限；运行指令契约上限 20000，留给运行规则。 */
export const CONTEXT_MAX_CHARS = 14000
/** 运行指令（chatPrepareOutput.instructions）与单块（contextItem.text）的契约上限：base + 包装文字 + 全部启用块合计不得超过它。 */
export const INSTRUCTIONS_MAX = 20000
export const ITEM_TEXT_MAX = 20000
/** 一篇范文在上下文包里最多占多少字（结构 + 节选）。 */
export const SAMPLE_ITEM_MAX = 4000
export const LIMITS = { skeleton: 60, rules: 80, patterns: 40, samples: 50, basis: 5, text: 500, quote: 300 }

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const s = v => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const clip = (v, n) => s(v).slice(0, n)

// ---------- preset.yaml ----------

/** 依据：{sample: 'samples/x.md', at: '第 3 段' | '标题「…」', quote: 原文片段}；不合法返回 null。 */
export function normalizeBasis(raw) {
  if (!isObj(raw)) return null
  const out = { sample: clip(raw.sample, 200), at: clip(raw.at, 100), quote: clip(raw.quote, LIMITS.quote) }
  if (typeof raw.verified === 'boolean') out.verified = raw.verified
  return out.sample || out.quote ? out : null
}
const basisList = raw => (Array.isArray(raw) ? raw : raw ? [raw] : []).map(normalizeBasis).filter(Boolean).slice(0, LIMITS.basis)

/**
 * preset.yaml 原始对象 → 规范形态（本期消费的字段给全，缺省给默认值），并返回给人看的问题。
 * 其余字段（skills / sources / gates / ppt_rules / output / style.params_ref …）只在 raw 里，保存时原样保留。
 */
export function normalizePreset(raw, id = '') {
  const problems = []
  const r = isObj(raw) ? raw : {}
  if (raw !== undefined && raw !== null && !isObj(raw)) problems.push('preset.yaml 应是一组键值，已按空预设读取')
  const name = clip(r.name, 60) || id
  let ext = r.extends === null || r.extends === undefined ? '' : s(r.extends)
  if (ext && !PRESET_ID_RE.test(ext)) { problems.push(`extends「${ext.slice(0, 40)}」不是合法的预设 ID，已忽略`); ext = '' }
  if (ext && ext === id) { problems.push('extends 不能指向自己，已忽略'); ext = '' }
  const skeleton = []
  for (const item of Array.isArray(r.skeleton) ? r.skeleton : []) {
    const it = typeof item === 'string' ? { title: item } : item
    const title = clip(it?.title, 100)
    if (!title) { problems.push('skeleton 里有一项缺 title，已忽略'); continue }
    const level = Number.isInteger(it.level) && it.level >= 1 && it.level <= 3 ? it.level : 1
    const out = { title, level }
    const note = clip(it.note, 200)
    if (note) out.note = note
    const basis = basisList(it.basis)
    if (basis.length) out.basis = basis
    skeleton.push(out)
  }
  if (skeleton.length > LIMITS.skeleton) { problems.push(`skeleton 超过 ${LIMITS.skeleton} 项，只取前 ${LIMITS.skeleton} 项`); skeleton.length = LIMITS.skeleton }
  const rules = []
  const seen = new Set()
  for (const item of Array.isArray(r.rules) ? r.rules : []) {
    const text = clip(item?.text, LIMITS.text)
    if (!text) { problems.push('rules 里有一条缺 text，已忽略'); continue }
    let rid = clip(item.id, 40) || `rule-${rules.length + 1}`
    while (seen.has(rid)) rid = `${rid}-2`
    seen.add(rid)
    const level = RULE_LEVELS.includes(s(item.level)) ? s(item.level) : 'should'
    if (item.level !== undefined && !RULE_LEVELS.includes(s(item.level))) problems.push(`规则 ${rid} 的 level「${s(item.level).slice(0, 20)}」不认识（可选 must/should），按 should`)
    const check = RULE_CHECKS.includes(s(item.check)) ? s(item.check) : 'model'
    const out = { id: rid, text, level, check }
    const basis = basisList(item.basis)
    if (basis.length) out.basis = basis
    rules.push(out)
  }
  if (rules.length > LIMITS.rules) { problems.push(`rules 超过 ${LIMITS.rules} 条，只取前 ${LIMITS.rules} 条`); rules.length = LIMITS.rules }
  const title_patterns = []
  for (const item of Array.isArray(r.title_patterns) ? r.title_patterns : []) {
    const it = typeof item === 'string' ? { text: item } : item
    const text = clip(it?.text, 200)
    if (!text) continue
    const out = { text }
    const example = clip(it.example, 200)
    if (example) out.example = example
    const basis = basisList(it.basis)
    if (basis.length) out.basis = basis
    title_patterns.push(out)
  }
  title_patterns.length = Math.min(title_patterns.length, LIMITS.patterns)
  const style = isObj(r.style) ? r.style : {}
  const measured = isObj(style.measured) ? style.measured : {}
  const samples = (Array.isArray(r.samples) ? r.samples : []).map(v => s(v)).filter(v => /^samples\/[^/\\]+\.md$/.test(v) && !v.includes('..'))
  if ((Array.isArray(r.samples) ? r.samples.length : 0) !== samples.length) problems.push('samples 里有不在 samples/ 下或不是 .md 的路径，已忽略')
  const sp = isObj(r.sample_policy) ? r.sample_policy : {}
  const sample_policy = {
    pick: Number.isInteger(sp.pick) && sp.pick >= 0 && sp.pick <= 5 ? sp.pick : DEFAULT_SAMPLE_POLICY.pick,
    by: s(sp.by) || DEFAULT_SAMPLE_POLICY.by,
    excerpt_chars: Number.isInteger(sp.excerpt_chars) && sp.excerpt_chars >= 200 && sp.excerpt_chars <= 4000 ? sp.excerpt_chars : DEFAULT_SAMPLE_POLICY.excerpt_chars,
  }
  const roles = isObj(r.roles) ? r.roles : {}
  return {
    value: { id, name, extends: ext, skeleton, rules, title_patterns, style: { params_ref: s(style.params_ref), measured }, samples: samples.slice(0, LIMITS.samples), sample_policy, roles },
    problems,
  }
}

/** 预设库里的全部预设：Map<id, normalizePreset(...).value>（presets.mjs 读文件后给进来）。 */
export function presetChain(id, all) {
  const chain = []
  const seen = []
  let cur = id
  while (cur) {
    if (seen.includes(cur)) {
      const err = new Error(`文体预设继承成环：${[...seen, cur].join(' → ')}`)
      err.code = 'extends_cycle'
      throw err
    }
    seen.push(cur)
    const p = all.get(cur)
    if (!p) {
      if (cur === id) { const err = new Error(`找不到文体预设「${id}」`); err.code = 'not_found'; throw err }
      chain.push({ missing: cur })
      break
    }
    chain.push(p)
    cur = p.extends
  }
  return chain.reverse() // 根（最上层的父）在前
}

/**
 * 继承后的生效值：父在前、子覆盖。
 * - skeleton：按顺序合并（父的条目在前）；子里与父同名（title 相同）的条目就地替换父的那条。
 * - rules：按 id 覆盖（同 id 子盖父、位置不变），新 id 追加。
 * - title_patterns：按 text 去重合并。
 * - roles：逐角色、逐字段覆盖（子写了 draft.model 只换 model，draft 其他字段仍继承父）。
 * - style.measured / sample_policy：子有就用子的；name 永远是本预设自己的。
 * - samples：本预设自己的在前，父的在后（路径带上所属预设 ID）。
 * 每项带 from（来自哪个预设），fields 记录标量字段来自哪一层。
 */
export function resolvePresetChain(id, all) {
  const chain = presetChain(id, all)
  const problems = chain.filter(p => p.missing).map(p => `继承的父预设「${p.missing}」不存在，从这里往上不再继承`)
  const layers = chain.filter(p => !p.missing)
  const out = { id, name: '', extends: '', layers: layers.map(p => ({ id: p.id, name: p.name })), skeleton: [], rules: [], title_patterns: [], style: { params_ref: '', measured: {} }, samples: [], sample_policy: { ...DEFAULT_SAMPLE_POLICY }, roles: {}, fields: {}, problems }
  for (const p of layers) {
    for (const item of p.skeleton) {
      const i = out.skeleton.findIndex(x => x.title === item.title)
      if (i >= 0) out.skeleton[i] = { ...item, from: p.id }
      else out.skeleton.push({ ...item, from: p.id })
    }
    for (const rule of p.rules) {
      const i = out.rules.findIndex(x => x.id === rule.id)
      if (i >= 0) out.rules[i] = { ...rule, from: p.id }
      else out.rules.push({ ...rule, from: p.id })
    }
    for (const t of p.title_patterns) if (!out.title_patterns.some(x => x.text === t.text)) out.title_patterns.push({ ...t, from: p.id })
    if (Object.keys(p.style.measured || {}).length) { out.style.measured = p.style.measured; out.fields.measured = p.id }
    if (p.style.params_ref) { out.style.params_ref = p.style.params_ref; out.fields.params_ref = p.id }
    if (p.sample_policy) { out.sample_policy = { ...p.sample_policy }; out.fields.sample_policy = p.id }
    for (const [role, conf] of Object.entries(p.roles || {})) {
      if (!isObj(conf)) continue
      const cur = out.roles[role] || {}
      for (const [k, v] of Object.entries(conf)) { cur[k] = v; out.fields[`roles.${role}.${k}`] = p.id }
      out.roles[role] = cur
    }
  }
  const self = layers.at(-1)
  out.name = self?.name || id
  out.extends = self?.extends || ''
  // 自己的范文在前（离本文体最近），再依次往上。
  for (const p of [...layers].reverse()) for (const path of p.samples) out.samples.push({ preset: p.id, path })
  return out
}

// ---------- 程序统计（§6.2，不调模型） ----------

const HEADING_LINE = /^(#{1,6})\s+(.*)$/
/**
 * 公文序号标题（anydoc 从 Word 转出的范文多半没有 # 标记，结构靠序号）：「一、…」为一级、「（一）…」为二级。
 * 只认 50 字以内的整行（再长就是以序号开头的正文段落）。
 */
const OUTLINE_L1 = /^\s*[一二三四五六七八九十]{1,3}、\S/
const OUTLINE_L2 = /^\s*[（(][一二三四五六七八九十]{1,3}[）)]\S/
export const outlineLevel = line => {
  const t = String(line).trim()
  if (!t || t.length > 50) return 0
  return OUTLINE_L1.test(t) ? 1 : OUTLINE_L2.test(t) ? 2 : 0
}
/** 结构行：Markdown 标题或公文序号标题。 */
export const isStructureLine = line => HEADING_LINE.test(line) || outlineLevel(line) > 0
const TABLE_LINE = /^\s*\|.*\|\s*$/
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const BULLET_LINE = /^\s*[-*+]\s+\S/
const ORDERED_LINE = /^\s*\d+[.)]\s+\S/
const SENTENCE_END = /[。！？；!?;]/
/**
 * 中文数字：连续的数字字符，后面紧跟一个量词/单位字（「两个」「三万人次」「第一项」算；「一是」「统一」不算）。
 * 前面紧挨阿拉伯数字的不算（「12万人次」是阿拉伯写法，「万」只是单位）。口径见 docs/CONTRACTS.md「范文统计」。
 */
export const CN_NUMBER_RE = /(?<![\d.,])[〇零一二三四五六七八九十百千万亿两]+(?=[个年月日号项人次元届条家场名位天期批类所座台种篇份成倍%％万亿千百])/g
export const ARABIC_NUMBER_RE = /\d+(?:[.,]\d+)*/g

/** 一行 Markdown → 可见文字（去标题符、列表符、引用符、表格竖线、强调符、链接语法）。 */
function plainLine(line) {
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[|*_`~]/g, '')
}
const countChars = text => (String(text).match(/[^\s]/g) || []).length
const round1 = n => Math.round(n * 10) / 10

/**
 * 一篇范文的统计。口径（docs/CONTRACTS.md「范文统计」逐条写明，夹具测试逐数字断言）：
 * - chars：正文可见字符数（去掉 Markdown 标记与一切空白后的字符个数，标题文字也算）。
 * - paragraphs：非标题、非表格分隔行的文字块数（空行分块）。
 * - sentences / sentence_len：正文（不含标题行与表格）按 。！？；!?; 切句，句长=去空白字符数，平均保留 1 位小数。
 * - headings：{h1,h2,h3,h4}（h4 含 4–6 级），只数 Markdown 的 # 标题。
 * - outline：公文序号标题 {l1:「一、」行数, l2:「（一）」行数}（50 字以内的整行；它们仍算正文段落与句子）。
 * - table：有表格行（| … |）即 true，tables 为表格块数；list：有列表行即 true，bullets/ordered 为行数。
 * - numbers：{arabic, chinese, style}，style = arabic（阿拉伯 ≥ 中文 2 倍）| chinese（反之）| mixed | none。
 * - openers：句首 2–4 字（只取汉字）出现 ≥2 次的前缀，长的优先、同次数时被更长前缀覆盖的短前缀不列；按次数降序，最多 8 个。
 */
export function sampleStats(md) {
  const text = String(md ?? '').replace(/\r\n?/g, '\n')
  const lines = text.split('\n')
  const headings = { h1: 0, h2: 0, h3: 0, h4: 0 }
  let tables = 0
  let bullets = 0
  let ordered = 0
  let inTable = false
  const outline = { l1: 0, l2: 0 }
  const proseLines = []
  let chars = 0
  for (const line of lines) {
    const hm = line.match(HEADING_LINE)
    if (hm) {
      const lv = hm[1].length
      headings[lv >= 4 ? 'h4' : `h${lv}`]++
      chars += countChars(plainLine(line))
      inTable = false
      proseLines.push('')
      continue
    }
    if (TABLE_LINE.test(line) || (inTable && TABLE_SEP.test(line))) {
      if (!inTable) tables++
      inTable = true
      if (!TABLE_SEP.test(line)) chars += countChars(plainLine(line))
      proseLines.push('')
      continue
    }
    inTable = false
    const ol = outlineLevel(line)
    if (ol) outline[`l${ol}`]++
    if (BULLET_LINE.test(line)) bullets++
    else if (ORDERED_LINE.test(line)) ordered++
    chars += countChars(plainLine(line))
    proseLines.push(plainLine(line))
  }
  const paragraphs = proseLines.join('\n').split(/\n\s*\n/).filter(b => b.trim()).length
  const prose = proseLines.filter(l => l.trim()).join('\n')
  const sentences = []
  let buf = ''
  for (const ch of prose) {
    if (ch === '\n') { if (buf.trim()) sentences.push(buf.trim()); buf = ''; continue }
    buf += ch
    if (SENTENCE_END.test(ch)) { if (buf.trim()) sentences.push(buf.trim()); buf = '' }
  }
  if (buf.trim()) sentences.push(buf.trim())
  const lens = sentences.map(countChars).filter(n => n > 0)
  const sentence_len = lens.length ? round1(lens.reduce((a, b) => a + b, 0) / lens.length) : 0
  const arabic = (prose.match(ARABIC_NUMBER_RE) || []).length + headingsText(lines, ARABIC_NUMBER_RE)
  const chinese = (prose.match(CN_NUMBER_RE) || []).length + headingsText(lines, CN_NUMBER_RE)
  const style = !arabic && !chinese ? 'none' : arabic >= 2 * chinese ? 'arabic' : chinese >= 2 * arabic ? 'chinese' : 'mixed'
  return {
    chars, paragraphs, sentences: lens.length, sentence_len, headings, outline,
    table: tables > 0, tables, list: bullets + ordered > 0, bullets, ordered,
    numbers: { arabic, chinese, style }, openers: openers(sentences),
  }
}
function headingsText(lines, re) {
  let n = 0
  for (const line of lines) { const m = line.match(HEADING_LINE); if (m) n += (m[2].match(re) || []).length }
  return n
}
function openers(sentences) {
  const counts = new Map()
  for (const sen of sentences) {
    const han = (sen.match(/^[\u4e00-\u9fff]+/) || [''])[0]
    for (let len = 2; len <= 4; len++) if (han.length >= len) counts.set(han.slice(0, len), (counts.get(han.slice(0, len)) || 0) + 1)
  }
  const cands = [...counts].filter(([, n]) => n >= 2).sort((a, b) => b[0].length - a[0].length || b[1] - a[1] || a[0].localeCompare(b[0]))
  const kept = []
  for (const [t, n] of cands) if (!kept.some(k => k.text.startsWith(t) && k.count === n)) kept.push({ text: t, count: n })
  return kept.sort((a, b) => b.count - a.count || b.text.length - a.text.length || a.text.localeCompare(b.text)).slice(0, 8)
}

/** 多篇统计 → style.measured（范围与合计）。没有范文返回 {}。 */
export function aggregateMeasured(list) {
  const stats = list.filter(Boolean)
  if (!stats.length) return {}
  const range = key => { const v = stats.map(x => x[key]); return [Math.min(...v), Math.max(...v)] }
  const opener = new Map()
  for (const st of stats) for (const o of st.openers || []) opener.set(o.text, (opener.get(o.text) || 0) + o.count)
  const nums = stats.reduce((a, st) => ({ arabic: a.arabic + st.numbers.arabic, chinese: a.chinese + st.numbers.chinese }), { arabic: 0, chinese: 0 })
  return {
    samples: stats.length,
    chars: range('chars'),
    sentence_len: range('sentence_len'),
    headings: { h1: range2(stats, 'h1'), h2: range2(stats, 'h2'), h3: range2(stats, 'h3') },
    outline: { l1: rangeOf(stats, st => st.outline?.l1 || 0), l2: rangeOf(stats, st => st.outline?.l2 || 0) },
    table: stats.filter(st => st.table).length,
    list: stats.filter(st => st.list).length,
    numbers: !nums.arabic && !nums.chinese ? 'none' : nums.arabic >= 2 * nums.chinese ? 'arabic' : nums.chinese >= 2 * nums.arabic ? 'chinese' : 'mixed',
    openers: [...opener].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([text, count]) => ({ text, count })),
  }
}
const range2 = (stats, k) => rangeOf(stats, x => x.headings[k])
const rangeOf = (stats, f) => { const v = stats.map(f); return [Math.min(...v), Math.max(...v)] }

/** style.measured → 给人和模型读的一段话（上下文包「文风参数」）。 */
export function measuredText(m) {
  if (!m || !m.samples) return ''
  const NUM = { arabic: '以阿拉伯数字为主', chinese: '以汉字数字为主', mixed: '阿拉伯数字与汉字数字混用', none: '基本不出现数字' }
  const r = v => (Array.isArray(v) ? (v[0] === v[1] ? `${v[0]}` : `${v[0]}–${v[1]}`) : String(v))
  const lines = [
    `据 ${m.samples} 篇范文统计（程序计算，不经模型）：`,
    `篇幅 ${r(m.chars)} 字；平均句长 ${r(m.sentence_len)} 字。`,
    m.headings ? `标题：一级 ${r(m.headings.h1)} 个，二级 ${r(m.headings.h2)} 个，三级 ${r(m.headings.h3)} 个。` : '',
    m.outline ? `序号标题：「一、」级 ${r(m.outline.l1)} 个，「（一）」级 ${r(m.outline.l2)} 个。` : '',
    `表格：${m.table ? `${m.table} 篇用了` : '范文均未使用'}；列表符号：${m.list ? `${m.list} 篇用了` : '范文均未使用'}。`,
    `数字写法：${NUM[m.numbers] || m.numbers}。`,
    m.openers?.length ? `常用起句：${m.openers.map(o => `「${o.text}」(${o.count})`).join('、')}。` : '',
  ]
  return lines.filter(Boolean).join('\n')
}

// ---------- 提取草稿与「重新提取」差异（§6.2） ----------

const nkey = v => String(v ?? '').replace(/[\s，。、；：:,.;「」“”"']/g, '')
export const KINDS = ['skeleton', 'rules', 'title_patterns']
export const KIND_LABEL = { skeleton: '骨架', rules: '硬规则', title_patterns: '标题句式' }
/** 条目的比对键：骨架按标题，规则按规则文字，标题句式按句式（去空白与标点）。 */
export const itemKey = (kind, item) => nkey(kind === 'skeleton' ? item?.title : item?.text)
/** 比对内容（不含依据与来源）：人改的是这些字段。 */
function itemBody(kind, item) {
  if (kind === 'skeleton') return JSON.stringify([s(item.title), Number(item.level) || 1, s(item.note)])
  if (kind === 'rules') return JSON.stringify([s(item.text), s(item.level), s(item.check)])
  return JSON.stringify([s(item.text), s(item.example)])
}

/**
 * 「重新提取」的差异。三方：current（preset.yaml 现值，可能被人改过）、baseline（上次提取生效时的机器结果，
 * presets/<id>/extracted.yaml）、fresh（这次提取的结果）。逐类逐条：
 * - added：fresh 有、current 没有。若 baseline 里有（= 人删掉过），flag=deleted_before、默认不加回。
 * - modified：fresh 与 current 同键但内容不同。若 current 与 baseline 不同（= 人改过），flag=edited、默认保留人改的。
 * - unchanged：同键同内容。
 * 只在 current 里、这次没提取到的条目不列（保持原样，不删）。take = 默认是否采用 fresh 的这一条。
 */
export function diffExtraction(current = {}, baseline = {}, fresh = {}) {
  const out = []
  for (const kind of KINDS) {
    const cur = new Map((current[kind] || []).map(i => [itemKey(kind, i), i]))
    const base = new Map((baseline[kind] || []).map(i => [itemKey(kind, i), i]))
    for (const item of fresh[kind] || []) {
      const key = itemKey(kind, item)
      if (!key) continue
      const c = cur.get(key)
      const b = base.get(key)
      if (!c) {
        out.push({ kind, key, change: 'added', take: !b, ...(b ? { flag: 'deleted_before' } : {}), item })
        continue
      }
      if (itemBody(kind, c) === itemBody(kind, item)) { out.push({ kind, key, change: 'unchanged', take: false, item, current: c }); continue }
      const edited = !b || itemBody(kind, b) !== itemBody(kind, c)
      out.push({ kind, key, change: 'modified', take: !edited, ...(edited ? { flag: 'edited' } : {}), item, current: c })
    }
  }
  return out
}

/**
 * 按用户勾选把差异并进当前值：takeKeys 为 `${kind}\u0001${key}` 的集合（省略 = 用 diff 的默认 take）。
 * 采用的 added 追加到末尾、modified 就地替换（规则保留原 id）；没勾的一律不动。返回新的 {skeleton, rules, title_patterns}。
 */
export function applyExtraction(current = {}, diff = [], takeKeys = null) {
  const taken = d => (takeKeys ? takeKeys.has(`${d.kind}\u0001${d.key}`) : d.take)
  const out = {}
  for (const kind of KINDS) {
    const list = (current[kind] || []).map(i => ({ ...i }))
    for (const d of diff.filter(x => x.kind === kind && taken(x))) {
      if (d.change === 'added') list.push(kind === 'rules' ? { ...d.item, id: freeRuleId(list, d.item.id) } : { ...d.item })
      else if (d.change === 'modified') {
        const i = list.findIndex(x => itemKey(kind, x) === d.key)
        if (i >= 0) list[i] = kind === 'rules' ? { ...d.item, id: list[i].id } : { ...d.item }
      }
    }
    out[kind] = list
  }
  return out
}
function freeRuleId(list, want) {
  const ids = new Set(list.map(r => r.id))
  if (want && !ids.has(want)) return want
  let n = list.length + 1
  while (ids.has(`rule-${n}`)) n++
  return `rule-${n}`
}

// ---------- 上下文包（§7.4、§6.4） ----------

/** 中文按二字切、英文数字按词：标题 / 项目名的关键字。 */
export function keywords(text) {
  const out = new Set()
  for (const run of String(text ?? '').match(/[\u4e00-\u9fff]+|[A-Za-z0-9]{2,}/g) || []) {
    if (/^[\u4e00-\u9fff]+$/.test(run)) { for (let i = 0; i + 2 <= run.length; i++) out.add(run.slice(i, i + 2)) }
    else out.add(run.toLowerCase())
  }
  for (const stop of ['关于', '情况', '有关', '工作', '汇报', '报告', '的汇', '的报']) out.delete(stop)
  return out
}

/**
 * §6.4 挑范文：按稿件标题、项目名、起稿要求的关键字在每篇范文的文件名与各级标题里命中几个打分，取前 pick 篇；
 * 同分按 samples 原顺序（本预设自己的在前）。samples：[{preset, path, text}]。返回 [{...sample, score, hits}]。
 */
export function pickSamples(samples, { title = '', project = '', brief = '' } = {}, pick = DEFAULT_SAMPLE_POLICY.pick) {
  const kw = keywords(`${title} ${project} ${brief}`)
  const scored = samples.map((smp, i) => {
    const heads = String(smp.text ?? '').split('\n').filter(isStructureLine).join(' ')
    const hay = `${smp.path} ${heads}`
    const hits = [...kw].filter(k => hay.toLowerCase().includes(k))
    return { ...smp, score: hits.length, hits, i }
  })
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, Math.max(0, pick)).map(({ i, ...rest }) => rest)
}

/** §6.4 不整篇塞：结构（Markdown 标题与公文序号标题，最多 30 行）+ 正文开头节选（按段截到 chars 字以内）。 */
export function sampleExcerpt(md, chars = DEFAULT_SAMPLE_POLICY.excerpt_chars) {
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n')
  const structure = lines.filter(isStructureLine).map(l => l.trim()).slice(0, 30)
  const blocks = lines.join('\n').split(/\n\s*\n/).map(b => b.trim()).filter(b => b && !isStructureLine(b))
  const picked = []
  let used = 0
  for (const b of blocks) {
    if (used + b.length > chars) { if (!picked.length) picked.push(`${b.slice(0, chars)}…`); break }
    picked.push(b)
    used += b.length
  }
  return { structure, excerpt: picked.join('\n\n'), truncated: picked.length < blocks.length }
}

export const CONTEXT_KINDS = ['role', 'skeleton', 'rules', 'style', 'sample', 'lexicon', 'materials', 'tools']
export const CONTEXT_LABEL = { role: '角色指令', skeleton: '文体骨架', rules: '硬规则', style: '文风参数', sample: '范文节选', lexicon: '口径条目', materials: '资料', tools: '检索工具说明' }
const MATERIAL_STATUS = { ok: '已命中', empty: '没有命中', unavailable: '不可用' }
const preview = t => String(t).replace(/\s+/g, ' ').trim().slice(0, 300)

/**
 * §7.4 上下文包。输入都是已经读好的数据（presets.mjs / index.mjs 负责读文件），这里只排顺序、截长度、拼文字：
 *   角色指令 → 文体骨架 → 硬规则 → 文风参数 → 范文节选 → 口径条目 → 本稿资料目录 → 检索工具说明
 * - base：chatInstructions(meta, role) 的全文（角色、本稿 ID、工具规则）。它是第一块「角色指令」，不可取消（取消后助手不会用工具）。
 * - preset：resolvePresetChain 的结果；sampleTexts：Map<'<preset>/<path>', 范文全文>。
 * - off：本次临时取消的块 id（只作用于这一次运行，不写文件）。
 * - materials（#24）：sources.mjs gatherMaterials 的资料块（每个数据源一块，按登记顺序）；null = 本次没有检索（如核实阶段），
 *   此时出一块占位并写 materialsNote。
 * 返回 {items, instructions}：items 每块 {id, kind, label, source, chars, preview, enabled, locked?, placeholder?, note?, text,
 *   资料块另有 status / entries}；instructions = 启用块的文字按顺序拼接，面板与运行指令同出这一份。
 */
export function buildContextPack({ base = '', preset = null, sampleTexts = new Map(), doc = {}, off = [], maxChars = CONTEXT_MAX_CHARS, materials = null, materialsNote = '' } = {}) {
  const offSet = new Set(off)
  const items = []
  const add = (id, kind, source, text, extra = {}) => items.push({ id, kind, label: CONTEXT_LABEL[kind], source, text, chars: text.length, preview: preview(text), enabled: !extra.placeholder && (extra.locked || !offSet.has(id)), ...extra })
  add('role', 'role', 'roles.yaml + roles/<角色>.md + 本稿 meta.yaml', base, { locked: true, note: '本稿 ID、当前角色、工具用法；不可取消' })
  const pid = preset?.id || BLANK_ID
  const pdir = `presets/${pid}/preset.yaml`
  // 骨架与规则按条目保留一份，超上限时逐条删减后重新成文（见文末「总长上限」）。
  let skel = (preset?.skeleton || []).map(k => ({ ...k }))
  const skelText = list => ['【文体骨架】本文体的正文按以下结构写（标题措辞可按本稿内容调整，层级与顺序照此）：',
    ...list.map((k, i) => `${'  '.repeat((k.level || 1) - 1)}${i + 1}. ${k.title}${k.note ? `（${k.note}）` : ''}`)].join('\n')
  if (skel.length) add('skeleton', 'skeleton', layerSource(preset, preset.skeleton), skelText(skel))
  let musts = (preset?.rules || []).filter(r => r.level === 'must')
  let shoulds = (preset?.rules || []).filter(r => r.level !== 'must')
  const rulesText = () => ['【硬规则】起草与修改都要遵守（「必须」不得违反）：', ...[...musts, ...shoulds].map(r => `- [${RULE_LEVEL_LABEL[r.level] || r.level}] ${r.text}`)].join('\n')
  if (musts.length + shoulds.length) add('rules', 'rules', layerSource(preset, preset.rules), rulesText())
  const patterns = preset?.title_patterns || []
  const mtext = measuredText(preset?.style?.measured)
  if (mtext || patterns.length) {
    const text = ['【文风参数】', mtext, patterns.length ? `标题句式：${patterns.map(p => `「${p.text}」${p.example ? `（例：${p.example}）` : ''}`).join('；')}` : ''].filter(Boolean).join('\n')
    add('style', 'style', `${pdir} style.measured${patterns.length ? ' + title_patterns' : ''}`, text, preset?.style?.params_ref ? { note: `参数卡引用 ${preset.style.params_ref} 本期只登记、不读取` } : {})
  }
  // 范文节选：按 sample_policy 挑篇，各取结构与限长节选；总长超上限时从后往前截。
  if (preset?.samples?.length && (preset.sample_policy?.pick ?? DEFAULT_SAMPLE_POLICY.pick) > 0) {
    const pool = preset.samples.map(smp => ({ ...smp, text: sampleTexts.get(`${smp.preset}/${smp.path}`) ?? '' })).filter(smp => smp.text)
    const chosen = pickSamples(pool, doc, preset.sample_policy?.pick ?? DEFAULT_SAMPLE_POLICY.pick)
    chosen.forEach((smp, i) => {
      const ex = sampleExcerpt(smp.text, preset.sample_policy?.excerpt_chars ?? DEFAULT_SAMPLE_POLICY.excerpt_chars)
      let text = [`【范文节选 ${i + 1}】${smp.path.replace(/^samples\//, '')}（只学结构与写法，事实与数字不得照搬）`,
        ex.structure.length ? `结构：\n${ex.structure.join('\n')}` : '', `节选：\n${ex.excerpt}${ex.truncated ? '\n……（以下略）' : ''}`].filter(Boolean).join('\n')
      if (text.length > SAMPLE_ITEM_MAX) text = `${text.slice(0, SAMPLE_ITEM_MAX - 1)}…`
      add(`sample:${smp.preset}/${smp.path}`, 'sample', `presets/${smp.preset}/${smp.path}`, text, { note: smp.score ? `标题关键字命中 ${smp.score} 个：${smp.hits.slice(0, 6).join('、')}` : '无关键字命中，按范文顺序选入' })
    })
  }
  add('lexicon', 'lexicon', '口径库（未接入起草）', '', { placeholder: true, note: '口径库还没有接入起草上下文包（目前只用于自动校验的专名口径），本块为空' })
  // #24 资料（§7.1 顺序即优先级）：每个数据源一块，条目带来源类型与出处；不可用的数据源也出一块，如实写原因。
  if (materials) {
    for (const m of materials) {
      add(m.id, 'materials', `${m.name}（${m.sourceId}，${TYPE_LABEL[m.sourceType] || m.sourceType}）`, materialText(m), {
        status: m.status, entries: m.entries.map(e => ({ ...e })), block: m,
        note: `${MATERIAL_STATUS[m.status] || m.status}${m.entries.length ? ` ${m.entries.length} 条` : ''}${m.status === 'unavailable' ? `：${m.reason}` : m.reason ? `；${m.reason}` : ''}`,
      })
    }
  } else add('materials', 'materials', '数据源登记（sources.yaml）', '', { placeholder: true, note: materialsNote || '本次没有检索资料' })
  add('tools', 'tools', '插件 MCP 工具登记', [
    '【可用检索工具】',
    // #42 不写死原名：宿主显示的是编码名（search_ulocal 等），按片段认
    `- ${toolRef(TOOL_NAMES.search)}：在稿件仓库已有稿件的正文里查说法，返回片段与稿件 ID；查不到就照实说，不要编。`,
    '- 本地文件库与 MCP 知识库的命中已按数据源顺序列在「资料」块里（每条方括号里是出处）；本次你不能再自行检索这两处，资料块里没有的就说没查到，不要编。',
  ].join('\n'))
  // ---- 总长上限（两道：块合计 ≤ maxChars；base + 包装文字 + 启用块合计 ≤ INSTRUCTIONS_MAX）----
  // 依次：① 从最后一篇范文往前截短、再不够停用；② 「建议」规则从后往前逐条停用；③ 去掉骨架的说明（note）；
  // ④ 骨架从尾部逐项截去，直到骨架块不超过 4000 字；⑤ 「必须」规则从后往前逐条截去；⑥ 骨架继续截尾；
  // ⑦ 文风参数截短再停用；⑧ 检索工具说明停用。每处都在块的 note 里写明截了什么，不静默。
  const header = `以下是本稿文体「${preset?.name || '空白'}」的上下文包（写作台按设计 §7.4 拼装；用户可在「引用内容」里查看与临时增减）。`
  const live = () => items.filter(i => i.enabled && i.kind !== 'role')
  const blocks = () => live().reduce((n, i) => n + i.text.length, 0)
  const full = () => { const on = live(); return base.length + (on.length ? 2 + header.length + on.reduce((n, i) => n + 2 + i.text.length, 0) : 0) }
  const over = () => blocks() > maxChars || full() > INSTRUCTIONS_MAX
  const excess = () => Math.max(blocks() - maxChars, full() - INSTRUCTIONS_MAX)
  const noteOn = (it, s) => { it.note = `${it.note ? `${it.note}；` : ''}${s}` }
  const byId = id => items.find(i => i.id === id && i.enabled)
  // #24 资料：先把资料块合计封顶 MATERIALS_MAX_CHARS（从优先级最低的数据源的最后一条往前逐条去掉），整体仍超时在范文之后再去。
  const matLive = () => items.filter(i => i.kind === 'materials' && i.enabled && i.block && i.entries.length)
  const matChars = () => items.filter(i => i.kind === 'materials' && i.enabled).reduce((n, i) => n + i.text.length, 0)
  const dropEntry = it => {
    it.entries.pop()
    it.cut = (it.cut || 0) + 1
    if (it.entries.length) it.text = materialText({ ...it.block, entries: it.entries })
    else it.enabled = false
  }
  while (matChars() > MATERIALS_MAX_CHARS && matLive().length) dropEntry(matLive().at(-1))
  for (const it of [...items].reverse()) {
    if (!over()) break
    if (!it.enabled || it.kind !== 'sample') continue
    const cut = excess()
    if (it.text.length - cut >= 400) { it.text = `${it.text.slice(0, it.text.length - cut - 1)}…`; noteOn(it, '超出上下文上限，已截短') }
    else { it.enabled = false; noteOn(it, '超出上下文上限，本次未带入') }
  }
  while (over() && matLive().length) dropEntry(matLive().at(-1))
  for (const it of items) if (it.cut) noteOn(it, `超出资料或上下文上限，已截去末尾 ${it.cut} 条${it.enabled ? '' : '，本块本次未带入'}`)
  const rulesIt = byId('rules')
  const skelIt = byId('skeleton')
  const cut = { should: 0, must: 0, skel: 0, notes: false }
  const syncRules = () => { if (!rulesIt) return; if (musts.length + shoulds.length) rulesIt.text = rulesText(); else rulesIt.enabled = false }
  const syncSkel = () => { if (!skelIt) return; if (skel.length) skelIt.text = skelText(skel); else skelIt.enabled = false }
  if (rulesIt?.enabled) while (over() && shoulds.length) { shoulds.pop(); cut.should++; syncRules() }
  if (skelIt?.enabled && over() && skel.some(k => k.note)) { skel = skel.map(({ note, ...k }) => k); cut.notes = true; syncSkel() }
  if (skelIt?.enabled) while (over() && skel.length > 1 && skelIt.text.length > 4000) { skel.pop(); cut.skel++; syncSkel() }
  if (rulesIt?.enabled) while (over() && musts.length) { musts.pop(); cut.must++; syncRules() }
  if (skelIt?.enabled) while (over() && skel.length) { skel.pop(); cut.skel++; syncSkel() }
  if (rulesIt && (cut.should || cut.must)) noteOn(rulesIt, `超出上下文上限，已截去${[cut.should ? ` ${cut.should} 条「建议」规则` : '', cut.must ? `末尾 ${cut.must} 条「必须」规则` : ''].filter(Boolean).join('、')}${rulesIt.enabled ? '' : '，本块本次未带入'}`)
  if (skelIt && (cut.notes || cut.skel)) noteOn(skelIt, `超出上下文上限，已${[cut.notes ? '去掉各项说明' : '', cut.skel ? `截去末尾 ${cut.skel} 项` : ''].filter(Boolean).join('、')}${skelIt.enabled ? '' : '，本块本次未带入'}`)
  for (const kind of ['style', 'tools']) {
    const it = items.find(i => i.kind === kind && i.enabled)
    if (!it || !over()) continue
    const c = excess()
    if (kind === 'style' && it.text.length - c >= 200) { it.text = `${it.text.slice(0, it.text.length - c - 1)}…`; noteOn(it, '超出上下文上限，已截短') }
    else { it.enabled = false; noteOn(it, '超出上下文上限，本次未带入') }
  }
  const pack = live().map(i => i.text)
  let instructions = [base, ...(pack.length ? ['', header, ...pack.flatMap(t => ['', t])] : [])].join('\n')
  // 只剩角色指令仍超（起稿要求极长）：截短并在角色块注明，保证契约 20000 字不破。
  const role = items[0]
  if (instructions.length > INSTRUCTIONS_MAX) { instructions = `${instructions.slice(0, INSTRUCTIONS_MAX - 1)}…`; noteOn(role, `运行指令超出 ${INSTRUCTIONS_MAX} 字，已截短`) }
  // 单块也不得超过契约上限（被临时取消、未截的大块也一样）：面板只显示前 ITEM_TEXT_MAX 字并注明。
  for (const it of items) {
    if (it.text.length > ITEM_TEXT_MAX) { it.text = `${it.text.slice(0, ITEM_TEXT_MAX - 1)}…`; noteOn(it, `全文超出 ${ITEM_TEXT_MAX} 字，这里只列前 ${ITEM_TEXT_MAX} 字`) }
    it.chars = it.text.length
    it.preview = preview(it.text)
  }
  return { items, instructions }
}
function layerSource(preset, list) {
  const from = [...new Set(list.map(x => x.from).filter(Boolean))]
  return from.map(id => `presets/${id}/preset.yaml`).join(' + ') || `presets/${preset.id}/preset.yaml`
}
