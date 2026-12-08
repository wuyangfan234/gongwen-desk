// #25 第 6 期：自动校验与对照（设计文档 §8.3、§13 建议一）。全是纯函数，不经模型、不读文件。
//
// - 数字：正文里「名目 + 数字」对台账（ledger/）与来源清单（稿件 sources.yaml 的 quote）；中文数字按值换算后比较，
//   值相同而写法不同也报一条「提示」（宁可多报，不静默放过）。
// - 专名：同一组说法（口径库 lexicon/ 的全称与简称、内置的本单位自称）在正文里出现两种以上写法时标出少数写法的每一处。
// - 文体规则：preset 里 check: program 的规则按规则文字认出对应的检查器；认不出的列进 skipped 并写明原因。
// - 润色拦截：一条修改前后的数字（值 + 单位）或专名有变即拦截（§8.3 第 1 条）。
// - 对照：本稿段落 ↔ 来源条目（数字相同 / 数字冲突 / 原文重合），本稿与上一版按段比较。
import { paragraphs } from './text.mjs'

const CN_DIGIT = { 〇: 0, 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
const CN_SMALL = { 十: 10, 百: 100, 千: 1000 }
const CN_BIG = { 万: 1e4, 亿: 1e8 }

/** 汉字数字 → 数值：「六」6、「十二」12、「一百零五」105、「三万」30000、「二〇二六」2026；认不出返回 null。 */
export function cnToNumber(s) {
  const t = String(s || '')
  if (!t) return null
  for (const ch of t) if (!(ch in CN_DIGIT) && !(ch in CN_SMALL) && !(ch in CN_BIG)) return null
  // 只有「万」「亿」「百」没有数字（「数万人」「上百家」）：不是确数。
  if (!/[〇零一二三四五六七八九两十]/.test(t)) return null
  // 没有十百千万亿：逐位读（年份「二〇二六」）。
  if (![...t].some(ch => ch in CN_SMALL || ch in CN_BIG)) return Number([...t].map(ch => CN_DIGIT[ch]).join(''))
  let total = 0
  let section = 0
  let num = 0
  for (const ch of t) {
    if (ch in CN_DIGIT) num = CN_DIGIT[ch]
    else if (ch in CN_SMALL) { section += (num || 1) * CN_SMALL[ch]; num = 0 } else if (ch === '万') { total += (section + num) * 1e4; section = 0; num = 0 } else { total = (total + section + num) * 1e8; section = 0; num = 0 }
  }
  return total + section + num
}

/** 单位（长的在前）。万/亿/千 作为倍数单独认，单位本身不含倍数（「万元」= 万 × 元）。 */
export const UNITS = ['平方公里', '平方米', '平米', '人次', '场次', '公顷', '公里', '千米', '小时', '分钟', '个月', '元', '%', '％', '个', '年', '月', '日', '号', '项', '人', '次', '届', '条', '家', '场', '名', '位', '天', '期', '批', '类', '所', '座', '台', '种', '篇', '份', '成', '倍', '亩', '米', '岁', '户', '件', '套', '间', '辆', '部', '吨', '架', '幅', '处']
const UNIT_RE = UNITS.map(u => u.replace(/[%％]/g, m => `\\${m}`)).join('|')
const CN_CHARS = '〇零一二三四五六七八九十百千万亿两'
/** 一个数字：阿拉伯（可带千分位、小数、万/亿/千 倍数、单位）或汉字数字（必须带单位，「一是」「统一」不算）。 */
const NUM_RE = new RegExp(`(?<![\\d.])(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(万|亿|千)?\\s*(${UNIT_RE})?|(?<![${CN_CHARS}第])([${CN_CHARS}]+)(${UNIT_RE})`, 'g')

/**
 * 一段文字里的数字：[{raw, start, end, value, unit, form, digits}]。value 已乘倍数（「118万人次」= 1180000、单位「人次」）；
 * form = arabic | chinese；digits 是阿拉伯写法的原数字串（小数位判断用）。百分号统一记作「%」。
 */
export function numbersIn(text) {
  const out = []
  const s = String(text || '')
  NUM_RE.lastIndex = 0
  let m
  while ((m = NUM_RE.exec(s))) {
    if (m[1] !== undefined) {
      const base = Number(m[1].replace(/,/g, ''))
      if (!Number.isFinite(base)) continue
      const mult = m[2] ? { 万: 1e4, 亿: 1e8, 千: 1e3 }[m[2]] : 1
      out.push({ raw: m[0].trim(), start: m.index, end: m.index + m[0].trimEnd().length, value: round(base * mult), unit: normUnit(m[3] || ''), form: 'arabic', digits: m[1], mult: m[2] || '' })
    } else {
      const v = cnToNumber(m[4])
      if (v === null) continue
      // 单个「一」紧跟在汉字后面多半是词的一部分（统一部署、唯一、进一步），不当数字。
      if (m[4] === '一' && m.index > 0 && /[\u4e00-\u9fa5]/.test(s[m.index - 1])) continue
      out.push({ raw: m[0], start: m.index, end: m.index + m[0].length, value: v, unit: normUnit(m[5]), form: 'chinese', digits: m[4], mult: '' })
    }
  }
  return out
}
const round = n => Math.round(n * 1e6) / 1e6
const normUnit = u => (u === '％' ? '%' : u === '平米' ? '平方米' : u)
const sameValue = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
const show = n => `${n.raw}`

/** 句子边界（数字只在同一句里找名目）。 */
const SENT_END = /[。；！？!?;\n]/
/** 名目后到数字之间允许的字数。 */
export const TERM_WINDOW = 24
/** 名目前缀里常见的动词与虚词（取名目时从尾部剥掉）。 */
const TAIL_WORDS = ['达到', '超过', '突破', '实现', '累计', '共计', '合计', '约为', '约', '达', '为', '是', '共', '近', '逾', '超', '计', '有', '了', '的', '在', '至', '到', '和', '与', '及']
/** 太泛、不能当名目对来源的词。 */
const STOP_TERMS = new Set(['同比', '环比', '增长', '其中', '全年', '比上年', '较上年', '分别', '以上', '左右', '其余', '另有', '合计', '共计', '累计', '我们'])

/** 数字前面紧挨的名目（同一句内、连续汉字，剥掉尾部虚词后取最后 2–6 字）；取不到返回 ''。 */
export function termBefore(text, index) {
  let i = index
  let j = index
  while (j > 0 && /[\u4e00-\u9fa5]/.test(text[j - 1]) && index - j < 12) j--
  let t = text.slice(j, i)
  for (let changed = true; changed && t;) {
    changed = false
    for (const w of TAIL_WORDS) if (t.endsWith(w) && t.length > w.length) { t = t.slice(0, -w.length); changed = true; break }
  }
  t = t.slice(-6)
  if (t.length < 2 || STOP_TERMS.has(t)) return ''
  return t
}

/** 子句边界：名目后面找数字只到这里为止（「，」也算，免得跨到下一个分句）。 */
const CLAUSE_END = /[，,、：:。；！？!?;\n]/
/**
 * 名目 term 在 text 里每次出现时对应的数字：[{at, num}]。先看紧挨在名目前面的数字（「6 个展馆」，数字结尾到名目开头不超过 2 字），
 * 再看名目之后同一分句 TERM_WINDOW 字以内的第一个数字（「观展人次达 118 万」）。
 */
export function numbersAfter(text, term) {
  const out = []
  if (!term) return out
  let i = text.indexOf(term)
  while (i !== -1) {
    let clauseStart = i
    while (clauseStart > 0 && !CLAUSE_END.test(text[clauseStart - 1]) && i - clauseStart < TERM_WINDOW) clauseStart--
    // 名目前面的数字要自带单位（「6 个展馆」）；光秃秃的数字（「2025 年观展人次」里的 2025）是别的意思。
    const before = numbersIn(text.slice(clauseStart, i)).filter(n => n.unit && i - (n.end + clauseStart) <= 2).at(-1)
    if (before) out.push({ at: i, num: { ...before, start: before.start + clauseStart, end: before.end + clauseStart } })
    else {
      const from = i + term.length
      let end = from
      while (end < text.length && end - from < TERM_WINDOW && !CLAUSE_END.test(text[end])) end++
      const nums = numbersIn(text.slice(from, end))
      if (nums.length) { const n = nums[0]; out.push({ at: i, num: { ...n, start: n.start + from, end: n.end + from } }) }
    }
    i = text.indexOf(term, i + term.length)
  }
  return out
}

/**
 * 正文名目在一条来源原文里的对应数字：名目从长到短取后缀（至少 4 字；名目本身不足 4 字就只用全名目），
 * 取来源里出现的最长那个后缀之后的第一个数字。没有返回 null。
 */
export function sourceNumber(quote, term) {
  const min = Math.min(term.length, 4)
  for (let len = term.length; len >= min; len--) {
    const t = term.slice(-len)
    const hit = numbersAfter(quote, t)[0]
    if (!hit) continue
    // 显示用的名目取同一处最短的后缀（「文化节参与人次」对上时写「参与人次」），数字以最长那次匹配为准。
    let label = t
    for (let k = min; k < t.length; k++) { const u = t.slice(-k); if (numbersAfter(quote, u)[0]?.num.start === hit.num.start) { label = u; break } }
    return { term: label, num: hit.num }
  }
  return null
}

/** 正文的段落（含标题，标题 para = 0），与 text.mjs 同一套段号。 */
const blocksOf = body => paragraphs(String(body || ''))
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))
/** 原文片段：数字所在句子（最长 120 字）。 */
function sentenceAround(text, start, end) {
  let a = start
  let b = end
  while (a > 0 && !SENT_END.test(text[a - 1]) && start - a < 60) a--
  while (b < text.length && !SENT_END.test(text[b]) && b - end < 60) b++
  return clip(text.slice(a, Math.min(text.length, b + 1)).trim(), 120)
}

// ---------- 台账 ----------

/** 台账一项的数值：value + unit 当成一段文字解析（「118」+「万人次」= 1180000 人次）；解析不出返回 null。 */
export function ledgerNumber(item) {
  const nums = numbersIn(`${String(item?.value ?? '').trim()}${String(item?.unit ?? '').trim()}`)
  if (nums.length !== 1) return null
  return nums[0]
}

/**
 * 数字一致性。body：正文；ledger：[{key, value, unit, source_ref, note, aliases?}]（file 为台账文件路径）；
 * sources：稿件 sources.yaml 的条目（取 id/ref/quote）。返回 issue 列表：
 * - error：正文「名目 + 数字」与台账 / 来源里同一名目的数字不同；
 * - info：值相同、写法不同（「六个」对台账「6 个」），提醒统一写法。
 */
export function checkNumbers(body, { ledger = [], ledgerFile = '', sources = [] } = {}) {
  const issues = []
  const seen = new Set()
  const push = issue => { const k = `${issue.para}\u0000${issue.quote}\u0000${issue.message}`; if (!seen.has(k)) { seen.add(k); issues.push(issue) } }
  const blocks = blocksOf(body)
  // 1) 台账：名目（key 与 aliases）后面跟的第一个数字。
  for (const item of ledger) {
    const want = ledgerNumber(item)
    if (!want) continue
    const terms = [item.key, ...(Array.isArray(item.aliases) ? item.aliases : [])].map(t => String(t || '').trim()).filter(t => t.length >= 2)
    for (const b of blocks) for (const term of terms) for (const hit of numbersAfter(b.text, term)) {
      const got = hit.num
      const quote = sentenceAround(b.text, hit.at, got.end)
      const basis = `台账 ${ledgerFile || 'ledger/'} ·「${item.key}」${item.value}${item.unit || ''}${item.source_ref ? `（出处：${item.source_ref}）` : ''}`
      if (got.unit && want.unit && got.unit !== want.unit) {
        push({ kind: 'number', level: 'error', para: b.n, quote, message: `「${term}」写的是「${show(got)}」，台账记的是「${item.value}${item.unit || ''}」，单位对不上`, basis })
      } else if (!sameValue(got.value, want.value)) {
        push({ kind: 'number', level: 'error', para: b.n, quote, message: `「${term}」写的是「${show(got)}」，台账记的是「${item.value}${item.unit || ''}」，数字不一致`, basis })
      } else if (got.form !== want.form || (got.form === 'arabic' && got.mult !== want.mult)) {
        push({ kind: 'number', level: 'info', para: b.n, quote, message: `「${term}」的「${show(got)}」与台账「${item.value}${item.unit || ''}」数值一致、写法不同，按文体统一写法`, basis })
      }
    }
  }
  // 2) 来源清单：正文数字前的名目在来源原文里出现、且后面跟着不同的数字。
  const srcs = sources.filter(s => s && typeof s.quote === 'string' && s.quote)
  for (const b of blocks) for (const num of numbersIn(b.text)) {
    const term = termBefore(b.text, num.start)
    if (!term) continue
    for (const src of srcs) {
      const hit = sourceNumber(src.quote, term)
      if (!hit) continue
      const other = hit.num
      if (other.unit && num.unit && other.unit !== num.unit) continue // 不同口径（如「人」与「人次」），不比
      if (sameValue(other.value, num.value)) continue
      push({ kind: 'number', level: 'error', para: b.n, quote: sentenceAround(b.text, num.start, num.end),
        message: `「${hit.term}」写的是「${show(num)}」，来源 ${src.id || ''} 里是「${show(other)}」，数字不一致`, basis: clip(`来源 ${src.id || ''}〔${src.ref || src.path || src.title || ''}〕${src.quote}`, 300) })
    }
  }
  return issues
}

// ---------- 专名 ----------

/** 内置的一组：本单位自称。口径库没写时也查（「我司」「本公司」「我公司」混用）。 */
export const BUILTIN_NAME_GROUPS = [{ name: '本单位自称', forms: ['我司', '我公司', '本公司'], builtin: true }]

/** 口径库 lexicon/*.yaml 的 names 条目 → 组：{name, forms:[全称, ...简称]}。 */
export function nameGroups(lexicon = []) {
  const out = []
  for (const e of lexicon) {
    const full = String(e?.name || '').trim()
    const aliases = (Array.isArray(e?.aliases) ? e.aliases : []).map(a => String(a || '').trim()).filter(Boolean)
    const forms = [...new Set([full, ...aliases].filter(f => f.length >= 2))]
    if (forms.length >= 2) out.push({ name: full || forms[0], forms, prefer: full })
  }
  return [...out, ...BUILTIN_NAME_GROUPS]
}

/** 一组说法在 text 里各自的出现位置；长的先占位，短的落在长的里面不算（「市体育发展中心」里的「体育发展中心」）。 */
export function formHits(text, forms) {
  const taken = []
  const hits = new Map(forms.map(f => [f, []]))
  for (const f of [...forms].sort((a, b) => b.length - a.length)) {
    let i = text.indexOf(f)
    while (i !== -1) {
      const end = i + f.length
      if (!taken.some(([a, b]) => i < b && a < end)) { taken.push([i, end]); hits.get(f).push(i) }
      i = text.indexOf(f, i + 1)
    }
  }
  return hits
}

/**
 * 专名口径一致：每组说法在全文出现两种以上写法时，标出少数写法（次数少的；并列时除第一种以外）的每一处，level = warn。
 * 另外自动找「××有限公司」与「××公司」同一主干的两种写法。
 */
export function checkNames(body, { lexicon = [] } = {}) {
  const issues = []
  const blocks = blocksOf(body)
  const groups = nameGroups(lexicon)
  // 自动：××有限公司 与 ××公司
  const text = String(body || '')
  const stems = new Set()
  for (const m of text.matchAll(/([\u4e00-\u9fa5]{2,16}?)(?:股份)?有限公司/g)) stems.add(m[1])
  for (const stem of stems) {
    const full = text.match(new RegExp(`${stem}(?:股份)?有限公司`))?.[0]
    if (full && new RegExp(`${stem}公司`).test(text.replace(new RegExp(full, 'g'), ''))) groups.push({ name: full, forms: [full, `${stem}公司`], prefer: full, auto: true })
  }
  for (const g of groups) {
    const total = new Map(g.forms.map(f => [f, 0]))
    const where = []
    for (const b of blocks) {
      const hits = formHits(b.text, g.forms)
      for (const [f, list] of hits) { total.set(f, total.get(f) + list.length); for (const i of list) where.push({ b, f, i }) }
    }
    const used = g.forms.filter(f => total.get(f) > 0)
    if (used.length < 2) continue
    const major = g.prefer && used.includes(g.prefer) ? g.prefer : [...used].sort((a, b) => total.get(b) - total.get(a))[0]
    const summary = used.map(f => `「${f}」${total.get(f)} 处`).join('、')
    for (const w of where) {
      if (w.f === major) continue
      issues.push({ kind: 'name', level: 'warn', para: w.b.n, quote: sentenceAround(w.b.text, w.i, w.i + w.f.length),
        message: `「${w.f}」与「${major}」是同一${g.builtin ? '自称' : '对象'}的不同写法（全文 ${summary}），前后统一`,
        basis: g.builtin ? '内置口径：本单位自称' : g.auto ? '自动识别：同一主干的「有限公司」与「公司」' : `口径库：${g.name}` })
    }
  }
  return issues
}

// ---------- 文体规则（check: program） ----------

const TABLE_LINE = /^\s*\|.*\|\s*$/
const BULLET_LINE = /^\s*[-*+•·]\s+\S/
const ORDERED_LINE = /^\s*\d+[.)]\s+\S/
/** 认得出的程序规则：按规则文字匹配；每条给出检查器 id。顺序即优先级。 */
export const PROGRAM_CHECKERS = [
  { id: 'no_table_list', test: t => /表格|列表|项目符号|列表符号|分条符号/.test(t) },
  { id: 'money_wan_2dp', test: t => /万元/.test(t) && /(两|2)\s*位小数/.test(t) },
  { id: 'arabic_numbers', test: t => /阿拉伯数字/.test(t) },
  { id: 'no_first_person', test: t => /第一人称|不用.{0,4}我们/.test(t) },
  { id: 'no_exclamation', test: t => /感叹号|叹号/.test(t) },
]
export const checkerFor = text => PROGRAM_CHECKERS.find(c => c.test(String(text || '')))?.id || ''

function runChecker(id, blocks) {
  const hits = []
  for (const b of blocks) {
    const lines = b.text.split('\n')
    if (id === 'no_table_list') {
      for (const line of lines) if (TABLE_LINE.test(line) || BULLET_LINE.test(line) || ORDERED_LINE.test(line)) hits.push({ para: b.n, quote: clip(line.trim(), 120), what: TABLE_LINE.test(line) ? '表格行' : '列表符号' })
      continue
    }
    if (b.heading) continue
    if (id === 'arabic_numbers') {
      for (const n of numbersIn(b.text)) {
        if (n.form !== 'chinese') continue
        // 「一个」「两个」这类数词定型短语（GB/T 15835 允许汉字），不报。
        if (n.value <= 2 && n.digits.length === 1) continue
        hits.push({ para: b.n, quote: sentenceAround(b.text, n.start, n.end), what: `「${n.raw}」宜写作「${n.value}${n.unit === '%' ? '%' : ` ${n.unit}`}」` })
      }
    } else if (id === 'money_wan_2dp') {
      for (const n of numbersIn(b.text)) {
        if (n.unit !== '元') continue
        if (n.form === 'arabic' && n.mult === '万' && /^\d+(?:,\d{3})*\.\d{2}$/.test(n.digits)) continue
        hits.push({ para: b.n, quote: sentenceAround(b.text, n.start, n.end), what: `「${n.raw}」应写成「${(n.value / 1e4).toFixed(2)}万元」` })
      }
    } else if (id === 'no_first_person') {
      for (const m of b.text.matchAll(/我们|咱们|我(?![国省市区县司局委厅部院校方])/g)) hits.push({ para: b.n, quote: sentenceAround(b.text, m.index, m.index + m[0].length), what: `用了第一人称「${m[0]}」` })
    } else if (id === 'no_exclamation') {
      for (const m of b.text.matchAll(/[！!]/g)) hits.push({ para: b.n, quote: sentenceAround(b.text, m.index, m.index + 1), what: '用了感叹号' })
    }
  }
  return hits
}

/**
 * 文体规则里 check: program 的项。rules：[{id, text, level, check}]（继承后的生效值）。
 * 返回 {issues, skipped}：must → error、should → warn；认不出检查器的规则进 skipped，写明原因，不静默。
 */
export function checkStyle(body, rules = []) {
  const blocks = blocksOf(body)
  const issues = []
  const skipped = []
  for (const r of rules) {
    if (r?.check !== 'program') continue
    const id = checkerFor(r.text)
    if (!id) { skipped.push({ rule_id: String(r.id || ''), text: clip(r.text, 200), reason: '这条规则的写法程序认不出对应的检查（本期能查：不用表格与列表符号、数字用阿拉伯数字、金额万元两位小数、不用第一人称、不用感叹号）；请人工把关或改为 check: model' }); continue }
    for (const h of runChecker(id, blocks)) {
      issues.push({ kind: 'style', level: r.level === 'must' ? 'error' : 'warn', para: h.para, quote: h.quote, message: `${h.what}，不合规则「${clip(r.text, 80)}」`, basis: `文体规则 ${r.id}${r.from ? `（${r.from}）` : ''}`, rule_id: String(r.id || '') })
    }
  }
  return { issues, skipped }
}

/** 全部校验，编号 n1/m1/s1…，按段号排序。 */
export function runChecks(body, { ledger = [], ledgerFile = '', sources = [], lexicon = [], rules = [] } = {}) {
  const numbers = checkNumbers(body, { ledger, ledgerFile, sources })
  const names = checkNames(body, { lexicon })
  const style = checkStyle(body, rules)
  const tag = (list, p) => list.sort((a, b) => a.para - b.para).map((x, i) => ({ id: `${p}${i + 1}`, ...x }))
  const all = [...numbers, ...names, ...style.issues]
  const counts = { error: all.filter(x => x.level === 'error').length, warn: all.filter(x => x.level === 'warn').length, info: all.filter(x => x.level === 'info').length }
  return { numbers: tag(numbers, 'n'), names: tag(names, 'm'), style: tag(style.issues, 's'), skipped: style.skipped, counts, passed: counts.error === 0 }
}

// ---------- 润色拦截（§8.3 第 1 条） ----------

/** 一段文字的「数值 + 单位」多重集合（排序后的键列表）。 */
const numberKeys = text => numbersIn(text).map(n => `${n.value}\u0000${n.unit}`).sort()

/**
 * 一条修改前后：数字（值 + 单位）多重集合不同 → number_changed；专名（各组说法的出现次数）不同 → name_changed；都没变返回 null。
 * reason 写给人看：原文与修改后各是哪些数字 / 专名。
 */
export function polishGuard(quote, after, { lexicon = [] } = {}) {
  const a = numberKeys(quote)
  const b = numberKeys(after)
  if (a.join('|') !== b.join('|')) {
    const fmt = t => numbersIn(t).map(n => n.raw).join('、') || '无'
    return { blocked_by: 'number_changed', reason: `数字有变：原文「${fmt(quote)}」→ 修改后「${fmt(after)}」` }
  }
  for (const g of nameGroups(lexicon)) {
    const ha = formHits(quote, g.forms)
    const hb = formHits(after, g.forms)
    const diff = g.forms.filter(f => ha.get(f).length !== hb.get(f).length)
    if (diff.length) return { blocked_by: 'name_changed', reason: `专名有变：${diff.map(f => `「${f}」${ha.get(f).length}→${hb.get(f).length} 处`).join('、')}` }
  }
  return null
}

// ---------- 对照：本稿对来源 ----------

/** 两段文字最长公共子串的长度与位置（只看汉字与数字；O(n·m)，调用方限长）。 */
export function longestCommon(a, b) {
  let best = { len: 0, ai: 0, bi: 0 }
  if (!a || !b) return best
  const prev = new Array(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    let diag = 0
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0
      if (prev[j] > best.len) best = { len: prev[j], ai: i - prev[j], bi: j - prev[j] }
      diag = tmp
    }
  }
  return best
}
/** 原文重合至少这么多字才算「出自这条来源」。 */
export const TEXT_MATCH_MIN = 10

/**
 * 本稿对来源：每条来源（sources.yaml）在正文里对得上的段落。
 * match = number（名目与数字都对上）| conflict（名目对上、数字不同）| text（原文重合 ≥ TEXT_MATCH_MIN 字）| used_in（来源条目自己写了段号）。
 * 返回 {rows: [{para, quote, source_id, ref, source_quote, match, detail}], unmatched: [来源 id]}。
 */
export function matchSources(body, sources = []) {
  const blocks = blocksOf(body).filter(b => !b.heading)
  const rows = []
  const matched = new Set()
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue
    const sq = String(src.quote || '')
    const ref = String(src.ref || src.path || src.title || '')
    const sid = String(src.id || '')
    const before = rows.length
    for (const b of blocks) {
      let row = null
      for (const num of numbersIn(b.text)) {
        const term = termBefore(b.text, num.start)
        if (!term) continue
        const hit = sourceNumber(sq, term)
        const other = hit?.num
        if (!other || (other.unit && num.unit && other.unit !== num.unit)) continue
        const ok = sameValue(other.value, num.value)
        row = { para: b.n, quote: sentenceAround(b.text, num.start, num.end), match: ok ? 'number' : 'conflict', detail: ok ? `「${hit.term}」${num.raw} 与来源一致` : `「${hit.term}」正文 ${num.raw}，来源 ${other.raw}` }
        if (!ok) break
      }
      if (!row && sq) {
        const lc = longestCommon(b.text.slice(0, 2000), sq.slice(0, 600))
        if (lc.len >= TEXT_MATCH_MIN) row = { para: b.n, quote: clip(b.text.slice(lc.ai, lc.ai + lc.len), 120), match: 'text', detail: `与来源原文重合 ${lc.len} 字` }
      }
      if (!row && Array.isArray(src.used_in) && src.used_in.includes(b.n)) row = { para: b.n, quote: clip(b.text, 120), match: 'used_in', detail: '来源清单记录用于这一段' }
      if (row) rows.push({ ...row, source_id: sid, ref: clip(ref, 300), source_quote: clip(sq, 300) })
    }
    if (rows.length > before) matched.add(sid)
  }
  rows.sort((a, b) => a.para - b.para || a.source_id.localeCompare(b.source_id))
  return { rows, unmatched: sources.filter(s => s && !matched.has(String(s.id || ''))).map(s => String(s.id || '')) }
}

// ---------- 对照：本轮修改对上一版 ----------

/**
 * 按段比较两版正文（段 = text.mjs 的块，标题也算一块）：最长公共子序列对齐，相邻的删与增配成「改」。
 * 返回 {blocks: [{para, kind: changed|added|removed, before, after}], stats: {changed, added, removed}}；para 是新版段号（删除的块记前一段的段号）。
 */
export function diffBlocks(before, after) {
  const A = blocksOf(before)
  const B = blocksOf(after)
  const n = A.length
  const m = B.length
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i].text === B[j].text ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const ops = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && A[i].text === B[j].text) { ops.push({ op: '=', a: A[i], b: B[j] }); i++; j++ } else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) { ops.push({ op: '+', b: B[j] }); j++ } else { ops.push({ op: '-', a: A[i] }); i++ }
  }
  const blocks = []
  let lastPara = 0
  // 连续一段非「=」的操作里，删与增按顺序两两配成「改」，多出来的照实记删或增。
  for (let k = 0; k < ops.length;) {
    if (ops[k].op === '=') { if (!ops[k].b.heading) lastPara = ops[k].b.n; k++; continue }
    const run = []
    while (k < ops.length && ops[k].op !== '=') run.push(ops[k++])
    const dels = run.filter(o => o.op === '-')
    const adds = run.filter(o => o.op === '+')
    for (let x = 0; x < Math.max(dels.length, adds.length); x++) {
      const a = dels[x]?.a
      const b = adds[x]?.b
      if (a && b) blocks.push({ para: b.heading ? 0 : b.n, kind: 'changed', before: a.text, after: b.text })
      else if (b) blocks.push({ para: b.heading ? 0 : b.n, kind: 'added', before: '', after: b.text })
      else blocks.push({ para: lastPara, kind: 'removed', before: a.text, after: '' })
      if (b && !b.heading) lastPara = b.n
    }
  }
  return { blocks, stats: { changed: blocks.filter(b => b.kind === 'changed').length, added: blocks.filter(b => b.kind === 'added').length, removed: blocks.filter(b => b.kind === 'removed').length } }
}

// ---------- 领导意见 → 规则候选（§13 建议二） ----------

/** 字符二元组 Dice 系数（0–1），判断规则是否重复用。 */
export function similarity(a, b) {
  const grams = s => { const t = String(s || '').replace(/[\s，。、；：「」“”‘’（）()《》,.;:!?！？]/g, ''); const out = new Map(); for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1) } return out }
  const ga = grams(a)
  const gb = grams(b)
  const na = [...ga.values()].reduce((x, y) => x + y, 0)
  const nb = [...gb.values()].reduce((x, y) => x + y, 0)
  if (!na || !nb) return 0
  let common = 0
  for (const [g, c] of ga) common += Math.min(c, gb.get(g) || 0)
  return (2 * common) / (na + nb)
}
/** 相似度达到这个值即提示「可能重复」。 */
export const DUP_THRESHOLD = 0.5

/** 领导改过的一处 → 规则候选文字。说明（note）优先；否则按改动写成「用 A，不用 B」或「参照领导改法」。 */
export function ruleCandidate({ before = '', after = '', note = '' } = {}) {
  const n = String(note || '').trim()
  if (n) return clip(n, 500)
  const a = String(before || '').trim()
  const b = String(after || '').trim()
  if (a && b && a.length <= 30 && b.length <= 30) return `用「${b}」，不用「${a}」`
  if (a && !b) return clip(`不写「${a}」这类内容`, 500)
  return clip(`参照领导改法：原「${clip(a, 80)}」改为「${clip(b, 80)}」`, 500)
}

/** 候选与现有规则（及其他候选）的重复提示：相似度 ≥ DUP_THRESHOLD 或一方包含另一方，按相似度降序最多 3 条。 */
export function duplicateHints(text, rules = []) {
  const t = String(text || '').trim()
  const out = []
  for (const r of rules) {
    const rt = String(r?.text || '').trim()
    if (!rt) continue
    const score = rt.includes(t) || t.includes(rt) ? 1 : similarity(t, rt)
    if (score >= DUP_THRESHOLD) out.push({ rule_id: String(r.id || ''), text: clip(rt, 200), score: Math.round(score * 100) / 100, ...(r.from ? { preset: String(r.from) } : {}) })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 3)
}
