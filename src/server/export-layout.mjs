// #64 公文出件公共层（对标 scripts/export/gw_common.py）：
// layout.yaml 加载/校验/文体深合并、单位换算、公文表格列宽、Markdown 解析、公文要素识别、
// 字体回退预览映射、独立可见文本抽取与数字串提取。
import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import YAML from 'yaml'

export const TWIPS_PER_INCH = 1440
export const MM_PER_INCH = 25.4
export const EMU_PER_MM = 36000

/** 与 Python 内置 round() 一致的银行家舍入（半入偶），保证边界值与 Python 脚本 100% 一致。 */
export function roundHalfEven(val) {
  const n = Number(val)
  const floor = Math.floor(n)
  const diff = n - floor
  if (Math.abs(diff - 0.5) < 1e-12) return floor % 2 === 0 ? floor : floor + 1
  return Math.round(n)
}

export const mmToTwips = mm => roundHalfEven(Number(mm) * TWIPS_PER_INCH / MM_PER_INCH)
export const ptToTwips = pt => roundHalfEven(Number(pt) * 20)
export const ptToHalfPoints = pt => roundHalfEven(Number(pt) * 2)
export const mmToEmu = mm => roundHalfEven(Number(mm) * EMU_PER_MM)

export const ALIGN_MAP = { left: 'left', center: 'center', right: 'right', justify: 'both', both: 'both' }

/** 版式元素 → Word 样式名（与 md2docx.py / verify_docx.py 保持一致）。 */
export const STYLE_NAMES = {
  body: 'Normal',
  title: 'Title',
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  ulist: 'List Bullet',
  olist: 'GW List Number',
  table: 'GW Table Text',
  image: 'GW Image',
  footer: 'Footer',
  addressee: 'GW Addressee',
  table_caption: 'GW Table Caption',
  table_note: 'GW Table Note',
  signature: 'GW Signature',
}

/** 样式名 → Word styleId（与 python-docx 内置及自定义 styleId 一致）。 */
export const STYLE_IDS = {
  Normal: 'Normal',
  Title: 'Title',
  'Heading 1': 'Heading1',
  'Heading 2': 'Heading2',
  'Heading 3': 'Heading3',
  'List Bullet': 'ListBullet',
  'GW List Number': 'GWListNumber',
  'GW Table Text': 'GWTableText',
  'GW Image': 'GWImage',
  Footer: 'Footer',
  'GW Addressee': 'GWAddressee',
  'GW Table Caption': 'GWTableCaption',
  'GW Table Note': 'GWTableNote',
  'GW Signature': 'GWSignature',
  'Table Grid': 'TableGrid',
}

export const HEADING_KINDS = ['title', 'h1', 'h2', 'h3']
export const PARA_KINDS = [...HEADING_KINDS, 'body', 'ulist', 'olist', 'addressee', 'table_caption', 'table_note', 'signature']
export const BULLET_DOT = '\u00b7'

// ---------------------------------------------------------------- 版式加载与校验
const isPlainObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const deepClone = v => structuredClone(v)

function deepMerge(base, over) {
  const out = deepClone(base)
  for (const [k, v] of Object.entries(over || {})) {
    if (isPlainObj(v) && isPlainObj(out[k])) out[k] = deepMerge(out[k], v)
    else out[k] = deepClone(v)
  }
  return out
}

const REQUIRED_KEYS = [
  ['page', 'width_mm'], ['page', 'height_mm'], ['page', 'margin_mm'],
  ['latin_font'], ['title', 'font'], ['title', 'size_pt'],
  ['body', 'font'], ['body', 'size_pt'], ['body', 'line_spacing_pt'],
  ['body', 'first_line_indent_chars'], ['heading1', 'font'], ['heading2', 'font'],
  ['footer', 'page_number'],
]

const setDefault = (obj, key, val) => {
  if (obj[key] === undefined) obj[key] = val
  return obj[key]
}

/** 解析并校验 layout 对象，按 preset 深合并 overrides，补齐全部默认值（与 gw_common.py load_layout 对齐）。 */
export function normalizeLayout(rawInput, preset = '') {
  const raw = rawInput == null ? {} : deepClone(rawInput)
  if (!isPlainObj(raw)) throw new Error(`layout.yaml 顶层应为键值表，实际为 ${Array.isArray(raw) ? 'list' : typeof raw}`)
  const overrides = raw.overrides ?? {}
  delete raw.overrides
  let layout = raw
  if (preset) {
    if (!isPlainObj(overrides) || !Object.prototype.hasOwnProperty.call(overrides, preset)) {
      const avail = isPlainObj(overrides) ? Object.keys(overrides).sort().join(', ') : ''
      throw new Error(`layout.yaml 的 overrides 里没有文体 ${JSON.stringify(preset)}（已有：${avail || '无'}）`)
    }
    layout = deepMerge(layout, overrides[preset] || {})
  }
  for (const keys of REQUIRED_KEYS) {
    let node = layout
    for (const k of keys) {
      if (!isPlainObj(node) || !Object.prototype.hasOwnProperty.call(node, k)) {
        throw new Error(`layout.yaml 缺少必填项：${keys.join('.')}`)
      }
      node = node[k]
    }
  }
  for (const side of ['top', 'bottom', 'left', 'right']) {
    if (!isPlainObj(layout.page.margin_mm) || !Object.prototype.hasOwnProperty.call(layout.page.margin_mm, side)) {
      throw new Error(`layout.yaml 缺少必填项：page.margin_mm.${side}`)
    }
  }

  const body = layout.body
  for (const key of ['heading1', 'heading2', 'heading3']) {
    const h = setDefault(layout, key, {})
    setDefault(h, 'size_pt', body.size_pt)
    setDefault(h, 'bold', false)
    setDefault(h, 'align', 'left')
    setDefault(h, 'first_line_indent_chars', 0)
    setDefault(h, 'font', body.font)
    setDefault(h, 'keep_with_next', false)
  }
  setDefault(layout.title, 'align', 'center')
  setDefault(layout.title, 'bold', false)
  setDefault(layout.title, 'blank_line_after', true)
  setDefault(layout.title, 'line_spacing_pt', body.line_spacing_pt)

  setDefault(body, 'align', 'justify')
  setDefault(body, 'bold', false)
  setDefault(body, 'space_before_pt', 0)
  setDefault(body, 'space_after_pt', 0)
  setDefault(body, 'strip_bold', true)

  const lst = setDefault(layout, 'list', {})
  setDefault(lst, 'indent_chars', 2)
  setDefault(lst, 'bullet', 'none')
  if (lst.bullet !== 'none' && lst.bullet !== 'dot') {
    throw new Error(`list.bullet 只能是 none 或 dot，实际为 ${JSON.stringify(lst.bullet)}`)
  }

  const tf = setDefault(layout, 'theme_font', {})
  setDefault(tf, 'east_asia', body.font)
  setDefault(tf, 'latin', layout.latin_font)

  const ad = setDefault(layout, 'addressee', {})
  setDefault(ad, 'font', body.font)
  setDefault(ad, 'size_pt', body.size_pt)

  const sg = setDefault(layout, 'signature', {})
  setDefault(sg, 'font', body.font)
  setDefault(sg, 'size_pt', body.size_pt)
  setDefault(sg, 'right_indent_chars', 4)

  const t = setDefault(layout, 'table', {})
  setDefault(t, 'font', body.font)
  setDefault(t, 'size_pt', 14)
  setDefault(t, 'header_bold', true)
  setDefault(t, 'style', 'Table Grid')
  setDefault(t, 'header_align', 'center')
  setDefault(t, 'long_text_chars', 20)
  setDefault(t, 'min_col_twips', 800)
  const cm = setDefault(t, 'cell_margin_twips', {})
  for (const [side, v] of [['top', 28], ['bottom', 28], ['left', 108], ['right', 108]]) setDefault(cm, side, v)
  setDefault(t, 'caption_font', t.font)
  setDefault(t, 'caption_size_pt', 12)
  setDefault(t, 'note_font', t.font)
  setDefault(t, 'note_size_pt', 10.5)

  const fb = setDefault(layout, 'font_fallback', {})
  if (!isPlainObj(fb)) throw new Error('font_fallback 应为「官方字体: 本机字体」的键值表')
  for (const [k, v] of Object.entries(fb)) {
    const ok = typeof v === 'string' || (Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string'))
    if (!ok) throw new Error(`font_fallback.${k} 应为字体名或字体名列表`)
  }

  const img = setDefault(layout, 'image', {})
  setDefault(img, 'align', 'center')
  setDefault(img, 'max_width_ratio', 1.0)

  const ft = layout.footer
  setDefault(ft, 'align', 'center')
  setDefault(ft, 'font', '宋体')
  setDefault(ft, 'size_pt', 14)
  setDefault(ft, 'format', '{PAGE}')
  setDefault(ft, 'odd_even', false)
  if (!String(ft.format).includes('{PAGE}')) throw new Error('footer.format 必须含 {PAGE}')

  const doc = setDefault(layout, 'document', {})
  setDefault(doc, 'created', '2000-01-01T00:00:00Z')
  setDefault(doc, 'author', '公文写作台')

  return layout
}

export async function loadLayout(layoutPath, preset = '') {
  const raw = YAML.parse(await readFile(layoutPath, 'utf8'))
  return normalizeLayout(raw, preset)
}

export function loadLayoutSync(layoutPath, preset = '') {
  const raw = YAML.parse(readFileSync(layoutPath, 'utf8'))
  return normalizeLayout(raw, preset)
}

// ---------------------------------------------------------------- 字体字段与预览替换
export const FONT_FIELDS = [
  ['latin_font'], ['title', 'font'], ['body', 'font'], ['heading1', 'font'], ['heading2', 'font'],
  ['heading3', 'font'], ['addressee', 'font'], ['signature', 'font'], ['table', 'font'],
  ['table', 'caption_font'], ['table', 'note_font'], ['footer', 'font'],
  ['theme_font', 'east_asia'], ['theme_font', 'latin'],
]

function getField(layout, keys) {
  let node = layout
  for (const k of keys) node = node[k]
  return node
}

/** 版式里出现的全部字体名（去重保序）。 */
export function layoutFonts(layout) {
  const seen = []
  for (const keys of FONT_FIELDS) {
    const n = getField(layout, keys)
    if (!seen.includes(n)) seen.push(n)
  }
  return seen
}

export function fallbackCandidates(fb, name) {
  const v = fb?.[name]
  if (!v) return []
  return typeof v === 'string' ? [v] : [...v]
}

/** 取第一个本机已装的替代字体；have=null（无法检测）时取第一个候选；都没有返回 null。 */
export function pickFallback(fb, name, have) {
  const cands = fallbackCandidates(fb, name)
  if (have === null || have === undefined) return cands[0] || null
  for (const c of cands) if (have.has(c)) return c
  return null
}

/**
 * 本机预览版：按 font_fallback 把本机没装的字体换成本机有的字体。
 * 返回 { layout, mapping, unresolved }，只换字体名，版式其余参数原样不变。
 */
export function previewLayout(layout, have) {
  const fb = layout.font_fallback || {}
  const out = deepClone(layout)
  const mapping = {}
  const unresolved = []
  for (const name of layoutFonts(layout)) {
    if (have && have.has(name)) continue
    const target = pickFallback(fb, name, have)
    if (target) mapping[name] = target
    else if (!unresolved.includes(name)) unresolved.push(name)
  }
  for (const keys of FONT_FIELDS) {
    let node = out
    for (let i = 0; i < keys.length - 1; i++) node = node[keys[i]]
    const last = keys[keys.length - 1]
    if (Object.prototype.hasOwnProperty.call(mapping, node[last])) node[last] = mapping[node[last]]
  }
  return { layout: out, mapping, unresolved }
}

/** 本机字体可用性报告：[{ name, installed, preview }]。have=null 时 installed=null。 */
export function fontReport(layout, have) {
  const fb = layout.font_fallback || {}
  return layoutFonts(layout).map(name => {
    const installed = have === null || have === undefined ? null : have.has(name)
    const preview = installed === false ? pickFallback(fb, name, have) : null
    return { name, installed, preview }
  })
}

// ---------------------------------------------------------------- 版心与表格列宽
export function textWidthTwips(layout) {
  const pg = layout.page
  const m = pg.margin_mm
  return mmToTwips(pg.width_mm) - mmToTwips(m.left) - mmToTwips(m.right)
}

export function displayWidth(text) {
  let w = 0
  for (const ch of String(text || '')) {
    const cp = ch.codePointAt(0)
    w += cp < 0x2e80 && ch !== '—' && ch !== '…' && ch !== '\u3000' ? 0.5 : 1.0
  }
  return w
}

/** 列宽按内容加权分配，总和恰为 total（twips 整数），每列不少于 minCol（与 gw_common.py 完全一致）。 */
export function tableColWidths(rowsText, total, minCol, charTwips = 280, padTwips = 216) {
  const n = Math.max(0, ...rowsText.map(r => r.length))
  if (n === 0) return []
  if (n * minCol >= total) {
    const base = Math.floor(total / n)
    const out = Array(n).fill(base)
    out[n - 1] += total - base * n
    return out
  }
  const natural = []
  for (let c = 0; c < n; c++) {
    let wmax = 0
    for (const r of rowsText) {
      const w = c < r.length ? displayWidth(r[c]) : 0
      if (w > wmax) wmax = w
    }
    natural.push(Math.max(Number(minCol), Math.max(wmax, 1.0) * charTwips + padTwips))
  }
  const fixed = new Map()
  const sumNatural = natural.reduce((a, b) => a + b, 0)
  if (sumNatural > total) {
    for (;;) {
      const free = []
      for (let c = 0; c < n; c++) if (!fixed.has(c)) free.push(c)
      if (!free.length) break
      let fixedSum = 0
      for (const v of fixed.values()) fixedSum += v
      const share = (total - fixedSum) / free.length
      const newly = free.filter(c => natural[c] <= share)
      if (!newly.length) break
      for (const c of newly) fixed.set(c, natural[c])
    }
  }
  const free = []
  for (let c = 0; c < n; c++) if (!fixed.has(c)) free.push(c)
  let fixedSum = 0
  for (const v of fixed.values()) fixedSum += v
  const rest = total - fixedSum
  const wsum = free.reduce((a, c) => a + natural[c], 0)
  const out = []
  for (let c = 0; c < n; c++) {
    if (fixed.has(c)) out.push(Math.trunc(fixed.get(c)))
    else out.push(wsum ? Math.max(minCol, Math.trunc(rest * natural[c] / wsum)) : minCol)
  }
  let widest = 0
  for (let c = 1; c < n; c++) if (out[c] > out[widest]) widest = c
  const sumOut = out.reduce((a, b) => a + b, 0)
  out[widest] += total - sumOut
  return out
}

export function colLongText(rowsText, threshold) {
  const n = Math.max(0, ...rowsText.map(r => r.length))
  const out = []
  for (let c = 0; c < n; c++) {
    let mx = 0
    for (const r of rowsText) {
      const len = c < r.length ? [...String(r[c])].length : 0
      if (len > mx) mx = len
    }
    out.push(mx >= threshold)
  }
  return out
}

// ---------------------------------------------------------------- Markdown 解析与公文要素识别
const RE_HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const RE_OLIST = /^\s{0,3}(\d+[.)、．])\s+(.*)$/
const RE_ULIST = /^\s{0,3}[-*+]\s+(.*)$/
const RE_IMAGE = /^\s*!\[([^\]]*)\]\(\s*<?([^)>\s]+)>?(?:\s+"[^"]*")?\s*\)\s*$/
const RE_TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/
const RE_HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/
// Python re 的 \w 包含 Unicode 字母数字与汉字；JS 用 \p{L}\p{N}_ + /u 标志精确对齐，保护「2027年__月__日」下划线留白。
const RE_UNDERSCORE_BOLD = /(?<![\p{L}\p{N}_])__(?![\s_])(.+?)(?<![\s_])__(?![\p{L}\p{N}_])/gu
const RE_BOLD = /\*\*(.+?)\*\*|(?<![\p{L}\p{N}_])__(?![\s_])(.+?)(?<![\s_])__(?![\p{L}\p{N}_])/gu

const HEADING_KIND = { 2: 'h1', 3: 'h2', 4: 'h3' }

export function parseInline(text) {
  const src = String(text || '')
  const runs = []
  let pos = 0
  RE_BOLD.lastIndex = 0
  let m
  while ((m = RE_BOLD.exec(src))) {
    if (m.index > pos) runs.push([src.slice(pos, m.index), false])
    runs.push([m[1] !== undefined ? m[1] : m[2], true])
    pos = m.index + m[0].length
  }
  if (pos < src.length) runs.push([src.slice(pos), false])
  return runs.filter(r => r[0])
}

function splitRow(line) {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map(c => c.trim())
}

export function tableStart(lines, i) {
  if (!lines[i].includes('|') || i + 1 >= lines.length || !RE_TABLE_SEP.test(lines[i + 1])) return false
  return splitRow(lines[i]).length === splitRow(lines[i + 1]).length
}

function joinLines(lines) {
  let out = ''
  for (const raw of lines) {
    const ln = raw.trim()
    if (!out) out = ln
    else if (/^[A-Za-z0-9]/.test(ln) && /[A-Za-z0-9,.;:]$/.test(out)) out += ` ${ln}`
    else out += ln
  }
  return out
}

const RE_CAPTION = /^(附表|表\s*[0-9０-９一二三四五六七八九十]+)/
const RE_NOTE = /^(注\s*[0-9０-９]*\s*[：:]|说明\s*[：:])/
const RE_DATE = /^(\d{4}年\d{1,2}月\d{1,2}日|[〇零○一二三四五六七八九十]{4}年[〇零○一二三四五六七八九十]{1,3}月[〇零○一二三四五六七八九十]{1,3}日)$/
const SIGN_END_PUNCT = new Set([...'。；;：:，,！？!?、'])
const SIGN_NOT_PREFIX = ['附件', '特此', '妥否', '以上', '请']
const SIGN_NOT_CHARS = ['：', '，']
export const CAPTION_MAX = 80
export const ADDRESSEE_MAX = 40
export const SIGNER_MAX = 40

export const plainText = block => (block?.runs || []).map(r => r[0]).join('')
export const isDateLine = text => RE_DATE.test(String(text || '').replace(/\s+/g, ''))

function signerOk(text) {
  const t = String(text || '').trim()
  if (!t || t.length > SIGNER_MAX || SIGN_END_PUNCT.has(t[t.length - 1]) || isDateLine(t)) return false
  if (SIGN_NOT_CHARS.some(ch => t.includes(ch))) return false
  return !SIGN_NOT_PREFIX.some(pre => t.startsWith(pre))
}

function asKind(block, kind, text = null) {
  const out = { ...block, kind }
  if (text !== null) {
    out.text = text
    out.runs = parseInline(text)
  }
  delete out.lines
  return out
}

export function classifyElements(blocks) {
  const n = blocks.length
  for (let i = 0; i < n; i++) {
    const b = blocks[i]
    if (b.kind !== 'body') continue
    const txt = plainText(b).trim()
    const nxt = i + 1 < n ? blocks[i + 1].kind : null
    const prv = i > 0 ? blocks[i - 1].kind : null
    if (nxt === 'table' && txt.length <= CAPTION_MAX && RE_CAPTION.test(txt)) {
      blocks[i] = asKind(b, 'table_caption')
    } else if ((prv === 'table' || prv === 'table_note') && RE_NOTE.test(txt)) {
      blocks[i] = asKind(b, 'table_note')
    }
  }
  if (blocks.length && blocks[0].kind === 'title' && n > 1 && blocks[1].kind === 'body') {
    const txt = plainText(blocks[1]).trim()
    if (txt.endsWith('：') && txt.length <= ADDRESSEE_MAX) {
      blocks[1] = asKind(blocks[1], 'addressee')
    }
  }
  if (!blocks.length || blocks[blocks.length - 1].kind !== 'body') return
  const last = blocks[blocks.length - 1]
  const lines = (last.lines || []).filter(Boolean)
  if (!lines.length || !isDateLine(lines[lines.length - 1])) return
  if (lines.length === 2) {
    const head = signerOk(lines[0]) ? 'signature' : 'body'
    blocks.splice(blocks.length - 1, 1, asKind(last, head, lines[0]), asKind(last, 'signature', lines[1]))
    return
  }
  if (lines.length !== 1) return
  blocks[blocks.length - 1] = asKind(last, 'signature')
  if (blocks.length >= 2 && blocks[blocks.length - 2].kind === 'body') {
    const prevLines = (blocks[blocks.length - 2].lines || []).filter(Boolean)
    if (prevLines.length === 1 && signerOk(prevLines[0])) {
      blocks[blocks.length - 2] = asKind(blocks[blocks.length - 2], 'signature')
    }
  }
}

export function parseMarkdown(mdText) {
  const lines = String(mdText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const blocks = []
  const warnings = []
  const para = []
  let seenTitle = false
  let i = 0

  const flush = () => {
    if (!para.length) return
    const text = joinLines(para)
    blocks.push({ kind: 'body', runs: parseInline(text), text, lines: para.map(ln => ln.trim()) })
    para.length = 0
  }

  while (i < lines.length) {
    let line = lines[i]
    if (!line.trim()) { flush(); i++; continue }
    let m = RE_HEADING.exec(line)
    if (m) {
      flush()
      const level = m[1].length
      const text = m[2]
      let kind
      if (level === 1 && !seenTitle) { kind = 'title'; seenTitle = true }
      else if (level === 1) { kind = 'h1'; warnings.push(`第 ${i + 1} 行：出现第二个 #，按一级标题处理`) }
      else {
        kind = HEADING_KIND[level] || 'h3'
        if (level > 4) warnings.push(`第 ${i + 1} 行：${level} 级标题按三级标题处理`)
      }
      blocks.push({ kind, runs: parseInline(text), text })
      i++
      continue
    }
    if (RE_HR.test(line) && !para.length) { i++; continue }
    m = RE_IMAGE.exec(line)
    if (m) {
      flush()
      blocks.push({ kind: 'image', alt: m[1], src: m[2], runs: [], text: '' })
      i++
      continue
    }
    if (tableStart(lines, i)) {
      flush()
      const rows = [splitRow(line)]
      i += 2
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]))
        i++
      }
      const width = Math.max(...rows.map(r => r.length))
      const padded = rows.map(r => (r.length < width ? [...r, ...Array(width - r.length).fill('')] : r))
      blocks.push({ kind: 'table', rows: padded.map(r => r.map(c => parseInline(c))), raw_rows: padded, runs: [], text: '' })
      continue
    }
    m = RE_OLIST.exec(line)
    if (m) {
      flush()
      const cont = [`${m[1]} ${m[2]}`]
      i++
      while (i < lines.length && lines[i].trim() && (lines[i].startsWith(' ') || lines[i].startsWith('\t'))
        && !RE_OLIST.test(lines[i]) && !RE_ULIST.test(lines[i])) {
        cont.push(lines[i])
        i++
      }
      const text = joinLines(cont)
      blocks.push({ kind: 'olist', runs: parseInline(text), text })
      continue
    }
    m = RE_ULIST.exec(line)
    if (m) {
      flush()
      const cont = [m[1]]
      i++
      while (i < lines.length && lines[i].trim() && (lines[i].startsWith(' ') || lines[i].startsWith('\t'))
        && !RE_OLIST.test(lines[i]) && !RE_ULIST.test(lines[i])) {
        cont.push(lines[i])
        i++
      }
      const text = joinLines(cont)
      blocks.push({ kind: 'ulist', runs: parseInline(text), text })
      continue
    }
    if (line.trimStart().startsWith('>')) line = line.trimStart().slice(1)
    para.push(line)
    i++
  }
  flush()
  classifyElements(blocks)
  return { blocks, warnings }
}

// ---------------------------------------------------------------- 独立逐字保真与数字串提取
export function visibleTextIndependent(mdText) {
  const out = []
  const lines = String(mdText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const cells = ln => {
    let t = ln.trim()
    if (t.startsWith('|')) t = t.slice(1)
    if (t.endsWith('|')) t = t.slice(0, -1)
    return t.split('|').length
  }
  const tableRows = new Set()
  let i = 0
  while (i < lines.length) {
    if (lines[i].includes('|') && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1]) && cells(lines[i]) === cells(lines[i + 1])) {
      tableRows.add(i)
      tableRows.add(i + 1)
      i += 2
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) { tableRows.add(i); i++ }
      continue
    }
    i++
  }
  for (let idx = 0; idx < lines.length; idx++) {
    let s = lines[idx].trim()
    if (!s) continue
    if (tableRows.has(idx) && RE_TABLE_SEP.test(s)) continue
    if (/^([-*_])(\s*\1){2,}$/.test(s)) continue
    if (/^!\[[^\]]*\]\([^)]*\)$/.test(s)) continue
    s = s.replace(/^#{1,6}\s+/, '')
    s = s.replace(/\s+#+$/, '')
    s = s.replace(/^>\s?/, '')
    s = s.replace(/^[-*+]\s+/, '')
    s = s.replaceAll('**', '')
    s = s.replace(RE_UNDERSCORE_BOLD, '$1')
    if (tableRows.has(idx)) s = s.replaceAll('|', '')
    out.push(s)
  }
  return out.join('')
}

export const squash = text => String(text || '').replace(/\s+/g, '')
export const digitRuns = text => String(text || '').match(/\d+(?:[.,．]\d+)*%?/g) || []
