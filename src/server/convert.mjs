// #58 内置文档转换：把导入 / 附件 / 范文的原件转成 Markdown，不再强依赖 anydoc。
//
// 分层：
// 1. 内置（纯 Node，零外部命令）：.docx .xlsx .pptx .odt（zip + XML，node:zlib 解压）、.rtf、.md .markdown .txt .csv。
//    内置解析失败（文件损坏、加密、非标准变体）时，若本机装了 anydoc 再试一次，仍失败就报中文原因。
// 2. 外部工具（按顺序找本机已有的，第一个成功的为准）：
//    .pdf  anydoc → pdftotext（poppler）→ Python 的 fitz / pdfplumber / pypdf（探测到的解释器）
//    .doc  anydoc → textutil（macOS 自带）→ antiword → catdoc → LibreOffice（soffice）
//    全不可用时报「装哪个工具 / 怎么另存」的中文指引。
// 所有子进程与解压都挂 AbortSignal：中止时杀子进程、立即抛 AbortError，不再试下一个工具。
// extractPlainText 给 P3A 的本地多格式全文索引复用（同一套解析，去掉 Markdown 标记）。
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, writeFile, readFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRaw } from 'node:zlib'
import { promisify } from 'node:util'
import { pythonCandidates, findCommand } from './export.mjs'

const inflateRawAsync = promisify(inflateRaw)

/** 内置能转的扩展名（不需要任何外部命令）。 */
export const BUILTIN_EXTS = ['docx', 'xlsx', 'pptx', 'odt', 'rtf', 'md', 'markdown', 'txt', 'csv']
/** 文本类：直接解码（UTF-8 / 带 BOM 的 UTF-16 / 不是 UTF-8 时按 GB18030）。 */
export const TEXT_EXTS = ['md', 'markdown', 'txt']
/** 需要外部工具的格式及候选工具（顺序即优先级）。 */
export const TOOL_CHAIN = {
  pdf: ['anydoc', 'pdftotext', 'python'],
  doc: ['anydoc', 'textutil', 'antiword', 'catdoc', 'soffice'],
}
/** 单个外部工具的时限（与旧 anydoc 调用一致）。 */
export const TOOL_TIMEOUT_MS = 100000
/** 解压后单个 zip 部件的上限：防 zip 炸弹（1.4MB 的原件解出 64MB 已远超正常文档）。 */
export const ZIP_PART_MAX = 64 * 1024 * 1024
/** 表格类输出上限：每张表最多行数（超出注明省略）。 */
export const TABLE_ROWS_MAX = 2000
/** 每张表最多列数。 */
export const TABLE_COLS_MAX = 60

export const extOf = name => (/\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''))?.[1] || '').toLowerCase()

const abortError = () => { const e = new Error('转换已中止'); e.name = 'AbortError'; return e }
const checkAbort = signal => { if (signal?.aborted) throw abortError() }

// ---------------------------------------------------------------- zip
/**
 * 读 zip 中央目录，返回 { names, read(name) → Promise<Buffer> }。只支持存储（0）与 deflate（8）；
 * 加密或结构损坏抛中文错误。read 解压异步进行，中止时尽快抛出。
 */
export function openZip(buffer, { signal } = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('不是有效的 zip 文档（文件头不对，可能已损坏或不是这个格式）')
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('zip 结构损坏（找不到目录区）')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const entries = new Map()
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip 结构损坏（目录项不完整）')
    const flags = buf.readUInt16LE(p + 8)
    const method = buf.readUInt16LE(p + 10)
    const csize = buf.readUInt32LE(p + 20)
    const usize = buf.readUInt32LE(p + 24)
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nlen)
    entries.set(name, { flags, method, csize, usize, local })
    p += 46 + nlen + xlen + clen
  }
  return {
    names: [...entries.keys()],
    has: name => entries.has(name),
    async read(name) {
      checkAbort(signal)
      const e = entries.get(name)
      if (!e) throw new Error(`文档缺少部件 ${name}`)
      if (e.flags & 1) throw new Error('文档已加密，请先在 Word / WPS 里取消密码再导入')
      if (e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== 0x04034b50) throw new Error('zip 结构损坏（部件头不对）')
      const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28)
      const raw = buf.subarray(start, start + e.csize)
      if (raw.length < e.csize) throw new Error('zip 结构损坏（部件被截断）')
      if (e.usize > ZIP_PART_MAX) throw new Error(`文档部件 ${name} 过大`)
      let out
      if (e.method === 0) out = Buffer.from(raw)
      else if (e.method === 8) {
        try { out = await inflateRawAsync(raw, { maxOutputLength: ZIP_PART_MAX }) } catch (error) { throw new Error(`zip 解压失败（${String(error?.code || error?.message || error).slice(0, 80)}）`) }
      } else throw new Error(`不支持的 zip 压缩方式 ${e.method}`)
      checkAbort(signal)
      return out
    },
  }
}

// ---------------------------------------------------------------- XML
const ENTITY = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
export const decodeEntities = s => String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_, e) => {
  if (e[0] !== '#') return ENTITY[e]
  const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
  try { return String.fromCodePoint(code) } catch { return '' }
})
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
const ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

/**
 * 极简 XML → 树：元素 {n: 名, a: 属性, c: 子节点}，文本节点是字符串。不校验、不处理命名空间（名字保留前缀）。
 * 未闭合的标签按到文末闭合处理，多余的闭合标签忽略（坏文档尽量读出能读的部分）。
 */
export function parseXml(xml) {
  const root = { n: '#root', a: {}, c: [] }
  const stack = [root]
  TOKEN.lastIndex = 0
  let m
  while ((m = TOKEN.exec(xml))) {
    const top = stack[stack.length - 1]
    if (m[6] !== undefined) { top.c.push(decodeEntities(m[6])); continue }
    if (m[1] !== undefined) { top.c.push(m[1]); continue }
    if (m[3] === undefined) continue // 注释、声明、DOCTYPE
    if (m[2] === '/') {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].n === m[3]) { stack.length = i; break }
      continue
    }
    const a = {}
    ATTR.lastIndex = 0
    let am
    while ((am = ATTR.exec(m[4] || ''))) a[am[1]] = decodeEntities(am[2] ?? am[3] ?? '')
    const el = { n: m[3], a, c: [] }
    top.c.push(el)
    if (m[5] !== '/') stack.push(el)
  }
  return root
}
const kids = (el, name) => (el?.c || []).filter(x => typeof x !== 'string' && (!name || x.n === name))
const kid = (el, name) => (el?.c || []).find(x => typeof x !== 'string' && x.n === name)
function find(el, name, out = []) {
  for (const x of el?.c || []) if (typeof x !== 'string') { if (x.n === name) out.push(x); else find(x, name, out) }
  return out
}
const relsOf = xml => new Map(find(parseXml(xml), 'Relationship').map(r => [r.a.Id, r.a.Target]))
const joinPart = (base, target) => {
  if (target.startsWith('/')) return target.slice(1)
  const parts = base.split('/').filter(Boolean)
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg) }
  return parts.join('/')
}

// ---------------------------------------------------------------- Markdown 小件
const cellText = s => String(s).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()
/** 二维文本 → Markdown 表格；首行作表头。去掉全空行与右侧全空列；超限截断并注明。 */
export function markdownTable(rows) {
  let body = rows.map(r => r.map(c => cellText(c ?? ''))).filter(r => r.some(Boolean))
  if (!body.length) return ''
  let cols = Math.min(TABLE_COLS_MAX, Math.max(...body.map(r => r.length)))
  while (cols > 1 && body.every(r => !r[cols - 1])) cols--
  let more = 0
  if (body.length > TABLE_ROWS_MAX + 1) { more = body.length - TABLE_ROWS_MAX - 1; body = body.slice(0, TABLE_ROWS_MAX + 1) }
  const line = r => `| ${Array.from({ length: cols }, (_, i) => r[i] || ' ').join(' | ')} |`
  const out = [line(body[0]), `| ${Array(cols).fill('---').join(' | ')} |`, ...body.slice(1).map(line)]
  if (more) out.push('', `（表格过长，以下省略 ${more} 行）`)
  return out.join('\n')
}
const joinBlocks = blocks => blocks.map(b => b.replace(/[ \t]+$/gm, '')).filter(b => b.trim()).join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'

// ---------------------------------------------------------------- 编号（docx numbering.xml）
const CN_DIGIT = '〇一二三四五六七八九'
function chineseCount(n) {
  if (n <= 0) return String(n)
  if (n < 10) return CN_DIGIT[n]
  if (n < 20) return `十${n % 10 ? CN_DIGIT[n % 10] : ''}`
  if (n < 100) return `${CN_DIGIT[Math.floor(n / 10)]}十${n % 10 ? CN_DIGIT[n % 10] : ''}`
  if (n < 1000) {
    const rest = n % 100
    return `${CN_DIGIT[Math.floor(n / 100)]}百${rest === 0 ? '' : rest < 10 ? `零${CN_DIGIT[rest]}` : rest < 20 ? `一${chineseCount(rest)}` : chineseCount(rest)}`
  }
  return String(n)
}
const roman = n => {
  if (n <= 0 || n >= 4000) return String(n)
  const t = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let s = ''
  for (const [v, r] of t) while (n >= v) { s += r; n -= v }
  return s
}
const letters = n => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26) } return s }
/** Word 编号格式 → 文字（常见几种；不认识的按阿拉伯数字）。 */
export function formatNumber(n, fmt) {
  switch (fmt) {
    case 'chineseCounting': case 'chineseCountingThousand': case 'chineseLegalSimplified': case 'ideographTraditional': return chineseCount(n)
    case 'ideographDigital': return String(n).split('').map(d => CN_DIGIT[d]).join('')
    case 'decimalEnclosedCircle': case 'decimalEnclosedCircleChinese': return n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : String(n)
    case 'decimalFullWidth': case 'decimalFullWidth2': return String(n).replace(/\d/g, d => String.fromCharCode(0xff10 + Number(d)))
    case 'lowerLetter': return letters(n)
    case 'upperLetter': return letters(n).toUpperCase()
    case 'lowerRoman': return roman(n).toLowerCase()
    case 'upperRoman': return roman(n)
    case 'decimalZero': return n < 10 ? `0${n}` : String(n)
    default: return String(n)
  }
}

function readNumbering(xml) {
  const abstract = new Map(), nums = new Map()
  if (!xml) return { abstract, nums }
  const root = parseXml(xml)
  for (const an of find(root, 'w:abstractNum')) {
    const lv = new Map()
    for (const l of kids(an, 'w:lvl')) {
      lv.set(Number(l.a['w:ilvl'] || 0), {
        start: Number(kid(l, 'w:start')?.a['w:val'] ?? 1),
        fmt: kid(l, 'w:numFmt')?.a['w:val'] || 'decimal',
        text: kid(l, 'w:lvlText')?.a['w:val'] ?? '',
        suff: kid(l, 'w:suff')?.a['w:val'] || 'tab',
      })
    }
    abstract.set(an.a['w:abstractNumId'], lv)
  }
  for (const n of find(root, 'w:num')) {
    const starts = new Map()
    for (const o of kids(n, 'w:lvlOverride')) {
      const so = kid(o, 'w:startOverride')
      if (so) starts.set(Number(o.a['w:ilvl'] || 0), Number(so.a['w:val']))
    }
    nums.set(n.a['w:numId'], { abs: kid(n, 'w:abstractNumId')?.a['w:val'], starts })
  }
  return { abstract, nums }
}

function readStyles(xml) {
  const styles = new Map()
  if (!xml) return styles
  for (const s of find(parseXml(xml), 'w:style')) {
    const name = String(kid(s, 'w:name')?.a['w:val'] || '')
    const ppr = kid(s, 'w:pPr')
    const numPr = kid(ppr, 'w:numPr')
    styles.set(s.a['w:styleId'], {
      name, basedOn: kid(s, 'w:basedOn')?.a['w:val'] || '',
      numId: kid(numPr, 'w:numId')?.a['w:val'], ilvl: kid(numPr, 'w:ilvl')?.a['w:val'],
    })
  }
  return styles
}
/** 段落样式 → 标题级别（1–6）；Title / 标题 → 1；不是标题 → 0。只认样式名，不认大纲级别（公文「一、」常带大纲级别）。 */
export function headingLevel(styleId, styles) {
  for (let id = styleId, i = 0; id && i < 8; i++) {
    const s = styles.get(id)
    const name = (s?.name || id).trim()
    let m = /^(?:heading|标题)\s*([1-6])$/i.exec(name)
    if (m) return Number(m[1])
    if (/^(?:title|标题)$/i.test(name)) return 1
    if (!s) { m = /^Heading([1-6])$/.exec(id); return m ? Number(m[1]) : 0 }
    id = s.basedOn
  }
  return 0
}

// ---------------------------------------------------------------- docx
async function docxToMarkdown(zip) {
  if (!zip.has('word/document.xml')) throw new Error('不是 Word 文档（缺少 word/document.xml）')
  const [doc, stylesXml, numXml] = await Promise.all([
    zip.read('word/document.xml').then(String),
    zip.has('word/styles.xml') ? zip.read('word/styles.xml').then(String) : '',
    zip.has('word/numbering.xml') ? zip.read('word/numbering.xml').then(String) : '',
  ])
  const styles = readStyles(stylesXml)
  const numbering = readNumbering(numXml)
  const counters = new Map()
  const listLabel = (numId, ilvl) => {
    const n = numbering.nums.get(numId)
    const lv = n && numbering.abstract.get(n.abs)
    if (!lv || !lv.has(ilvl)) return ''
    const key = numId
    const c = counters.get(key) || []
    for (let i = 0; i < ilvl; i++) if (c[i] === undefined) c[i] = (n.starts.get(i) ?? lv.get(i)?.start ?? 1)
    c[ilvl] = c[ilvl] === undefined ? (n.starts.get(ilvl) ?? lv.get(ilvl).start) : c[ilvl] + 1
    c.length = ilvl + 1
    counters.set(key, c)
    const cur = lv.get(ilvl)
    if (cur.fmt === 'bullet') return '- '
    if (cur.fmt === 'none') return ''
    const label = cur.text.replace(/%([1-9])/g, (_, k) => formatNumber(c[k - 1] ?? 1, lv.get(k - 1)?.fmt || 'decimal'))
    // Word 在编号后默认跟一个制表位：转成一个空格；以中文标点收尾（「一、」「（一）」）或 suff=nothing 时不加
    return !label || cur.suff === 'nothing' || /[、，．。）)\u3001]$/.test(label) ? label : `${label} `
  }
  const runText = (el) => {
    let s = ''
    for (const x of el.c) {
      if (typeof x === 'string') continue
      switch (x.n) {
        case 'w:t': s += x.c.filter(t => typeof t === 'string').join(''); break
        case 'w:tab': case 'w:ptab': s += ' '; break
        case 'w:br': case 'w:cr': if (x.a['w:type'] !== 'page' && x.a['w:type'] !== 'column') s += '\n'; break
        case 'w:noBreakHyphen': s += '-'; break
        // 不取：删除的修订、域代码、脚注引用、图片、mc:Fallback（与 mc:Choice 内容重复）
        case 'w:delText': case 'w:instrText': case 'w:del': case 'w:footnoteReference': case 'w:endnoteReference':
        case 'w:drawing': case 'w:pict': case 'w:object': case 'mc:Fallback': case 'w:rPr': case 'w:pPr': break
        case 'w:txbxContent': break // 文本框里的段落由外层另起块处理
        default: s += runText(x)
      }
    }
    return s
  }
  const blocks = []
  // 用了「标题 / Title」样式时它是 #，各级标题顺延一级（写作台口径：# 文件标题，## 一级标题）
  const usesTitle = find(parseXml(doc), 'w:pStyle').some(ps => { const n = (styles.get(ps.a['w:val'])?.name || ps.a['w:val'] || '').trim(); return /^(?:title|标题)$/i.test(n) })
  const paragraph = (p) => {
    const ppr = kid(p, 'w:pPr')
    const styleId = kid(ppr, 'w:pStyle')?.a['w:val'] || ''
    const numPr = kid(ppr, 'w:numPr')
    const st = styles.get(styleId)
    const numId = kid(numPr, 'w:numId')?.a['w:val'] ?? st?.numId
    const ilvl = Number(kid(numPr, 'w:ilvl')?.a['w:val'] ?? st?.ilvl ?? 0)
    const text = runText(p).replace(/[ \u00a0]+\n/g, '\n').trim()
    // 文本框（w:txbxContent）里的段落单独成块，跟在本段后面
    const boxes = find(p, 'w:txbxContent').filter(b => !find(p, 'mc:Fallback').some(f => find(f, 'w:txbxContent').includes(b)))
    if (text) {
      const label = numId && numId !== '0' ? listLabel(numId, ilvl) : ''
      const raw = headingLevel(styleId, styles)
      const isTitle = raw === 1 && /^(?:title|标题)$/i.test((st?.name || styleId).trim())
      const level = raw && usesTitle && !isTitle ? Math.min(6, raw + 1) : raw
      blocks.push(level ? `${'#'.repeat(level)} ${label}${text.replace(/\n+/g, ' ')}` : `${label}${text}`)
    }
    for (const b of boxes) walk(b)
  }
  const tableRows = (tbl) => kids(tbl, 'w:tr').map(tr => {
    const row = []
    for (const tc of kids(tr, 'w:tc')) {
      const pr = kid(tc, 'w:tcPr')
      const span = Math.max(1, Number(kid(pr, 'w:gridSpan')?.a['w:val'] || 1))
      const vm = kid(pr, 'w:vMerge')
      const cont = vm && vm.a['w:val'] !== 'restart'
      const t = cont ? '' : find(tc, 'w:p').map(p => runText(p).trim()).filter(Boolean).join(' ')
      row.push(t)
      for (let i = 1; i < span; i++) row.push('')
    }
    return row
  })
  const walk = (el) => {
    for (const x of el.c) {
      if (typeof x === 'string') continue
      if (x.n === 'w:p') paragraph(x)
      else if (x.n === 'w:tbl') { const t = markdownTable(tableRows(x)); if (t) blocks.push(t) }
      else if (x.n === 'w:sectPr' || x.n === 'mc:Fallback') continue
      else walk(x)
    }
  }
  const body = find(parseXml(doc), 'w:body')[0]
  if (!body) throw new Error('Word 文档没有正文（w:body）')
  walk(body)
  return joinBlocks(blocks)
}

// ---------------------------------------------------------------- xlsx
const colIndex = ref => { const m = /^([A-Z]+)/.exec(String(ref || '')); if (!m) return -1; let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1 }
const textOf = (el, skip = new Set()) => (el?.c || []).map(x => typeof x === 'string' ? x : skip.has(x.n) ? '' : textOf(x, skip)).join('')
async function xlsxToMarkdown(zip, signal) {
  if (!zip.has('xl/workbook.xml')) throw new Error('不是 Excel 文档（缺少 xl/workbook.xml）')
  const wb = parseXml(String(await zip.read('xl/workbook.xml')))
  const rels = zip.has('xl/_rels/workbook.xml.rels') ? relsOf(String(await zip.read('xl/_rels/workbook.xml.rels'))) : new Map()
  const shared = zip.has('xl/sharedStrings.xml')
    ? find(parseXml(String(await zip.read('xl/sharedStrings.xml'))), 'si').map(si => textOf(si, new Set(['rPh', 'phoneticPr'])))
    : []
  const blocks = []
  const sheets = find(wb, 'sheet')
  for (const [i, sh] of sheets.entries()) {
    checkAbort(signal)
    const target = rels.get(sh.a['r:id']) || `worksheets/sheet${i + 1}.xml`
    const part = joinPart('xl', target)
    if (!zip.has(part)) continue
    const ws = parseXml(String(await zip.read(part)))
    const rows = []
    for (const r of find(ws, 'row')) {
      const row = []
      let next = 0
      for (const c of kids(r, 'c')) {
        const at = colIndex(c.a.r)
        const col = at >= 0 ? at : next
        next = col + 1
        if (col >= TABLE_COLS_MAX) continue
        const v = textOf(kid(c, 'v'))
        const t = c.a.t
        row[col] = t === 's' ? (shared[Number(v)] ?? '') : t === 'inlineStr' ? textOf(kid(c, 'is'), new Set(['rPh'])) : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v
      }
      rows.push(Array.from(row, x => x ?? ''))
      if (rows.length > TABLE_ROWS_MAX + 50) break
    }
    const table = markdownTable(rows)
    blocks.push(`## ${sh.a.name || `工作表 ${i + 1}`}`, table || '（空表）')
  }
  if (!blocks.length) throw new Error('Excel 文档里没有工作表')
  return joinBlocks(blocks)
}

// ---------------------------------------------------------------- pptx
async function pptxToMarkdown(zip, signal) {
  if (!zip.has('ppt/presentation.xml')) throw new Error('不是 PowerPoint 文档（缺少 ppt/presentation.xml）')
  const pres = parseXml(String(await zip.read('ppt/presentation.xml')))
  const rels = zip.has('ppt/_rels/presentation.xml.rels') ? relsOf(String(await zip.read('ppt/_rels/presentation.xml.rels'))) : new Map()
  let parts = find(pres, 'p:sldId').map(s => rels.get(s.a['r:id'])).filter(Boolean).map(t => joinPart('ppt', t))
  if (!parts.length) parts = zip.names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
  const blocks = []
  const para = p => (p.c || []).map(x => typeof x === 'string' ? '' : x.n === 'a:r' || x.n === 'a:fld' ? textOf(kid(x, 'a:t')) : x.n === 'a:br' ? '\n' : '').join('').trim()
  const walk = (el, out) => {
    for (const x of el.c || []) {
      if (typeof x === 'string') continue
      if (x.n === 'a:tbl') { out.push(markdownTable(kids(x, 'a:tr').map(tr => kids(tr, 'a:tc').map(tc => find(tc, 'a:p').map(para).filter(Boolean).join(' '))))); continue }
      if (x.n === 'a:p') { const t = para(x); if (t) out.push(t); continue }
      if (x.n === 'mc:Fallback') continue
      walk(x, out)
    }
  }
  for (const [i, part] of parts.entries()) {
    checkAbort(signal)
    if (!zip.has(part)) continue
    const out = []
    walk(parseXml(String(await zip.read(part))), out)
    blocks.push(`## 第 ${i + 1} 页`, ...(out.length ? out : ['（本页无文字）']))
  }
  if (!blocks.length) throw new Error('PowerPoint 文档里没有幻灯片')
  return joinBlocks(blocks)
}

// ---------------------------------------------------------------- odt
async function odtToMarkdown(zip) {
  if (!zip.has('content.xml')) throw new Error('不是 OpenDocument 文档（缺少 content.xml）')
  const root = parseXml(String(await zip.read('content.xml')))
  const office = find(root, 'office:text')[0]
  if (!office) throw new Error('OpenDocument 文档没有正文（office:text）')
  const inline = el => (el.c || []).map(x => {
    if (typeof x === 'string') return x
    switch (x.n) {
      case 'text:s': return ' '.repeat(Math.min(50, Number(x.a['text:c'] || 1)))
      case 'text:tab': return ' '
      case 'text:line-break': return '\n'
      case 'text:note': case 'office:annotation': case 'text:bookmark-ref': return ''
      default: return inline(x)
    }
  }).join('')
  const blocks = []
  // 自动样式（P1…）的父样式是 Title 时也算标题段；用了 Title 时 text:h 顺延一级（与 docx 同口径）
  const parentOf = new Map(find(root, 'style:style').map(st => [st.a['style:name'], st.a['style:parent-style-name'] || '']))
  const isTitle = name => { for (let n = name, i = 0; n && i < 5; i++, n = parentOf.get(n)) if (/^title$/i.test(n)) return true; return false }
  const usesTitle = find(office, 'text:p').some(p => isTitle(p.a['text:style-name']))
  const walk = (el, depth = 0) => {
    for (const x of el.c || []) {
      if (typeof x === 'string') continue
      if (x.n === 'text:h') {
        const t = inline(x).trim()
        const lv = Math.max(1, Number(x.a['text:outline-level'] || 1)) + (usesTitle ? 1 : 0)
        if (t) blocks.push(`${'#'.repeat(Math.min(6, lv))} ${t.replace(/\n+/g, ' ')}`)
      } else if (x.n === 'text:p') {
        const t = inline(x).trim()
        if (t) blocks.push(isTitle(x.a['text:style-name']) ? `# ${t.replace(/\n+/g, ' ')}` : t)
      } else if (x.n === 'text:list') {
        for (const item of kids(x, 'text:list-item')) {
          const before = blocks.length
          walk(item, depth + 1)
          if (blocks.length > before) blocks[before] = `${'  '.repeat(depth)}- ${blocks[before]}`
        }
      } else if (x.n === 'table:table') {
        const rows = find(x, 'table:table-row').map(r => {
          const row = []
          for (const c of kids(r).filter(c => c.n === 'table:table-cell' || c.n === 'table:covered-table-cell')) {
            const t = find(c, 'text:p').map(p => inline(p).trim()).filter(Boolean).join(' ')
            const rep = Math.min(TABLE_COLS_MAX, Number(c.a['table:number-columns-repeated'] || 1))
            for (let i = 0; i < rep && row.length < TABLE_COLS_MAX; i++) row.push(i ? '' : t)
          }
          return row
        })
        const t = markdownTable(rows)
        if (t) blocks.push(t)
      } else if (x.n === 'office:annotation' || x.n === 'text:tracked-changes' || x.n === 'text:sequence-decls') continue
      else walk(x, depth)
    }
  }
  walk(office)
  return joinBlocks(blocks)
}

// ---------------------------------------------------------------- 文本类
/** 文本解码：UTF-8 / UTF-16 BOM；不是合法 UTF-8 时按 GB18030（Windows 记事本存的中文 .txt 常是 GBK）。 */
export function decodeText(buffer) {
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.subarray(3).toString('utf8')
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2))
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2))
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch {
    try { return new TextDecoder('gb18030').decode(b) } catch { return b.toString('utf8') }
  }
}

/** RFC 4180 风格 CSV 解析（双引号转义）；分隔符按首行逗号 / 制表符 / 分号多者定。 */
export function parseCsv(text) {
  const first = text.split(/\r?\n/, 1)[0] || ''
  const count = ch => first.split(ch).length - 1
  const sep = [',', '\t', ';'].sort((a, b) => count(b) - count(a))[0]
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
      if (rows.length > TABLE_ROWS_MAX + 50) break
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

// ---------------------------------------------------------------- rtf
const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'rsidtbl', 'listtable', 'listoverridetable', 'generator', 'xmlnstbl', 'mmathPr', 'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'filetbl', 'revtbl', 'pgdsctbl', 'fldinst', 'bkmkstart', 'bkmkend', 'footnote', 'annotation', 'atnid', 'atnauthor', 'xe', 'tc', 'shppict', 'nonshppict', 'protusertbl', 'wgrffmtfilter', 'defchp', 'defpap'])
const CODEPAGE = { 936: 'gbk', 54936: 'gb18030', 950: 'big5', 932: 'shift_jis', 949: 'euc-kr', 1252: 'windows-1252', 1251: 'windows-1251', 1250: 'windows-1250', 65001: 'utf-8', 10008: 'gb18030' }
/** RTF → 纯文本段落（不依赖外部工具）：去控制字与跳过组，\uN 与 \'hh（按 \ansicpg 代码页解码，默认 GBK 回退）。 */
export function rtfToText(input) {
  const src = Buffer.isBuffer(input) ? input.toString('latin1') : String(input)
  if (!/^\s*\{\\rtf/.test(src)) throw new Error('不是有效的 RTF 文档（缺少 {\\rtf 文件头）')
  let decoder = new TextDecoder('gbk')
  let out = ''
  let bytes = []
  const flush = () => { if (bytes.length) { out += decoder.decode(Uint8Array.from(bytes)); bytes = [] } }
  const stack = []
  let skip = false, uc = 1, pendingSkip = 0, i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    if (ch === '{') { flush(); stack.push({ skip, uc }); i++; continue }
    if (ch === '}') { flush(); const st = stack.pop(); if (st) { skip = st.skip; uc = st.uc } i++; continue }
    if (ch === '\\') {
      const nx = src[i + 1]
      if (nx === "'") {
        const hex = src.slice(i + 2, i + 4)
        i += 4
        if (pendingSkip > 0) { pendingSkip--; continue }
        if (!skip && /^[0-9a-fA-F]{2}$/.test(hex)) bytes.push(parseInt(hex, 16))
        continue
      }
      if (nx === '*') { skip = true; i += 2; continue }
      if (nx === '\\' || nx === '{' || nx === '}') { flush(); if (!skip) out += nx; i += 2; continue }
      if (nx === '~') { flush(); if (!skip) out += ' '; i += 2; continue }
      if (nx === '-' || nx === '_') { i += 2; continue }
      if (nx === '\n' || nx === '\r') { flush(); if (!skip) out += '\n'; i += 2; continue }
      const m = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(src.slice(i + 1, i + 50))
      if (!m) { i += 2; continue }
      i += 1 + m[0].length
      const word = m[1], arg = m[2] === undefined ? null : Number(m[2])
      flush()
      if (RTF_SKIP.has(word)) { skip = true; continue }
      if (word === 'ansicpg' && arg && CODEPAGE[arg]) { try { decoder = new TextDecoder(CODEPAGE[arg]) } catch { /* keep */ } continue }
      if (word === 'uc') { uc = arg ?? 1; continue }
      if (word === 'u') { if (!skip) out += String.fromCodePoint(arg < 0 ? arg + 65536 : arg); pendingSkip = uc; continue }
      if (skip) continue
      if (word === 'par' || word === 'sect' || word === 'row') out += '\n\n'
      else if (word === 'line') out += '\n'
      else if (word === 'tab' || word === 'cell') out += ' '
      else if (word === 'emdash') out += '—'
      else if (word === 'endash') out += '–'
      else if (word === 'lquote') out += '‘'
      else if (word === 'rquote') out += '’'
      else if (word === 'ldblquote') out += '“'
      else if (word === 'rdblquote') out += '”'
      else if (word === 'bullet') out += '•'
      continue
    }
    if (ch === '\r' || ch === '\n') { i++; continue }
    if (pendingSkip > 0) { pendingSkip--; i++; continue }
    if (!skip) { flush(); out += ch }
    i++
  }
  flush()
  return out.split(/\n{2,}/).map(s => s.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n\n') + '\n'
}

// ---------------------------------------------------------------- 外部工具
export { findCommand }

function run(file, args, { signal, timeout = TOOL_TIMEOUT_MS, cwd } = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, maxBuffer: 32 * 1024 * 1024, signal, cwd, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }, (error, stdout, stderr) => {
      if (signal?.aborted || error?.name === 'AbortError') return reject(abortError())
      if (error) return reject(new Error(String(stderr || error.message).trim().split('\n').slice(-3).join(' ').slice(0, 300) || (error.killed ? '超时' : `退出码 ${error.code}`)))
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

/** Python 抽 PDF 文字：依次试 fitz（PyMuPDF）/ pdfplumber / pypdf；一个都没有退出码 3。 */
const PDF_PY = `import sys
p = sys.argv[1]
def out(t):
    sys.stdout.write(t)
try:
    import fitz
    d = fitz.open(p)
    out("\\n\\n".join(pg.get_text() for pg in d)); sys.exit(0)
except ImportError:
    pass
try:
    import pdfplumber
    with pdfplumber.open(p) as d:
        out("\\n\\n".join((pg.extract_text() or "") for pg in d.pages)); sys.exit(0)
except ImportError:
    pass
try:
    import pypdf
    r = pypdf.PdfReader(p)
    out("\\n\\n".join((pg.extract_text() or "") for pg in r.pages)); sys.exit(0)
except ImportError:
    pass
sys.exit(3)
`

const CJK_END = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]$/
const CJK_START = /^[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/
/**
 * PDF 抽出的文字整理成段落：去换页符，按空行分块；块内的排版折行接回去——上一行以句末标点（。！？；：）收尾、
 * 或明显短于本块最长行（不到 80%，多为标题或段尾）时另起一段，否则接上（两边都是中文直接相连，否则补一个空格）。
 */
export function pdfTextToMarkdown(text) {
  const out = []
  for (const block of String(text).replace(/\f/g, '\n\n').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean)
    const max = Math.max(0, ...lines.map(l => l.length))
    let cur = '', last = 0
    for (const l of lines) {
      if (cur && (/[。！？；：:!?]$/.test(cur) || last < 0.8 * max)) { out.push(cur); cur = '' }
      cur = !cur ? l : cur + (CJK_END.test(cur) && CJK_START.test(l) ? '' : ' ') + l
      last = l.length
    }
    if (cur) out.push(cur)
  }
  return out.join('\n\n') + '\n'
}
/** 逐行即逐段的纯文本（textutil / antiword / catdoc / LibreOffice 的输出）：每个非空行一段。 */
export function linesToMarkdown(text) {
  return String(text).replace(/\f/g, '\n').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean).join('\n\n') + '\n'
}

/**
 * 各外部工具的调用方式：返回 Markdown 文本。src 是写好的临时原件路径，dir 是临时目录。
 * 找不到命令返回 null（视为「没装」，不算失败）。
 */
const TOOLS = {
  async anydoc(src, dir, o) {
    const bin = findCommand('anydoc', o); if (!bin) return null
    const out = join(dir, 'anydoc.md')
    await run(bin, [src, '-o', out], o)
    return readFile(out, 'utf8')
  },
  async pdftotext(src, dir, o) {
    const bin = findCommand('pdftotext', o); if (!bin) return null
    const out = join(dir, 'pdftotext.txt')
    await run(bin, ['-enc', 'UTF-8', src, out], o)
    return pdfTextToMarkdown(await readFile(out, 'utf8'))
  },
  async python(src, dir, o) {
    const script = join(dir, 'pdf_text.py')
    await writeFile(script, PDF_PY)
    const tried = []
    const list = pythonCandidates({ ...(o.python || {}), dataDir: o.dataDir || '' })
    for (const c of list) {
      checkAbort(o.signal)
      if (!c.path) continue
      try {
        const { stdout } = await run(c.path, [script, src], o)
        return pdfTextToMarkdown(stdout)
      } catch (error) {
        if (error.name === 'AbortError') throw error
        tried.push(c.path)
      }
    }
    // 有 Python 但都没装 PDF 库：算「没装这个工具」，由上层给安装指引
    return null
  },
  async textutil(src, _dir, o) {
    if ((o.platform || process.platform) !== 'darwin') return null
    const bin = findCommand('textutil', o) || (existsSync('/usr/bin/textutil') && o.searchPath === undefined ? '/usr/bin/textutil' : '')
    if (!bin) return null
    const { stdout } = await run(bin, ['-convert', 'txt', '-stdout', src], o)
    return linesToMarkdown(stdout)
  },
  async antiword(src, _dir, o) {
    const bin = findCommand('antiword', o); if (!bin) return null
    const { stdout } = await run(bin, ['-m', 'UTF-8.txt', src], o)
    return linesToMarkdown(stdout)
  },
  async catdoc(src, _dir, o) {
    const bin = findCommand('catdoc', o); if (!bin) return null
    const { stdout } = await run(bin, ['-d', 'utf-8', src], o)
    return linesToMarkdown(stdout)
  },
  async soffice(src, dir, o) {
    const bin = findCommand('soffice', o) || findCommand('libreoffice', o); if (!bin) return null
    const outDir = join(dir, 'soffice')
    await run(bin, ['--headless', '--convert-to', 'txt:Text (encoded):UTF8', '--outdir', outDir, src], o)
    const files = (await readdir(outDir).catch(() => [])).filter(f => f.endsWith('.txt'))
    if (!files.length) throw new Error('没有输出')
    return linesToMarkdown(await readFile(join(outDir, files[0]), 'utf8'))
  },
}
export const TOOL_LABEL = { anydoc: 'anydoc', pdftotext: 'pdftotext', python: 'Python（fitz / pdfplumber / pypdf）', textutil: 'textutil', antiword: 'antiword', catdoc: 'catdoc', soffice: 'LibreOffice' }

/** 某格式全部工具都没装时的中文指引。 */
export function missingToolHint(ext, platform = process.platform) {
  if (ext === 'pdf') {
    const poppler = platform === 'darwin' ? 'brew install poppler' : platform === 'win32' ? '下载 poppler for Windows 并把 bin 目录加入 PATH' : 'sudo apt install poppler-utils（或 dnf install poppler-utils）'
    return `本机没有可转 PDF 的工具。任选其一安装后重试：① pdftotext（${poppler}）；② Python 库 pypdf（${platform === 'win32' ? 'py -m pip install pypdf' : 'python3 -m pip install pypdf'}）。也可以在 WPS / Word 里把 PDF 另存为 .docx 再导入；扫描件要先 OCR。`
  }
  if (ext === 'doc') {
    const tools = platform === 'darwin' ? 'macOS 自带的 textutil 本该可用，请确认 /usr/bin/textutil 存在' : platform === 'win32' ? '安装 LibreOffice 并把 soffice 加入 PATH' : 'sudo apt install antiword（或 catdoc / libreoffice）'
    return `.doc（Word 97-2003）需要外部工具才能转：${tools}。最简单的办法是在 Word / WPS 里另存为 .docx 再导入。`
  }
  return `不支持的格式 .${ext || '?'}，请另存为 .docx / .md / .txt 再导入。`
}

async function runTools(chain, buffer, name, o) {
  const dir = await mkdtemp(join(tmpdir(), 'gongwen-convert-'))
  const failures = []
  try {
    const src = join(dir, `source.${extOf(name) || 'bin'}`)
    await writeFile(src, buffer)
    for (const tool of chain) {
      checkAbort(o.signal)
      try {
        const md = await TOOLS[tool](src, dir, o)
        if (md === null) continue
        if (!String(md).trim()) { failures.push(`${TOOL_LABEL[tool]}：结果为空`); continue }
        return { markdown: String(md), tool }
      } catch (error) {
        if (error.name === 'AbortError' || o.signal?.aborted) throw abortError()
        failures.push(`${TOOL_LABEL[tool]}：${String(error.message || error).slice(0, 300)}`)
      }
    }
    return { markdown: '', failures }
  } finally { await rm(dir, { recursive: true, force: true }) }
}

const ZIP_CONVERTERS = { docx: docxToMarkdown, xlsx: xlsxToMarkdown, pptx: pptxToMarkdown, odt: odtToMarkdown }
const FORMAT_LABEL = { pdf: 'PDF 文档', doc: 'Word 97-2003 文档', docx: 'Word 文档', xlsx: 'Excel 表格', pptx: 'PowerPoint 演示文稿', odt: 'OpenDocument 文档', rtf: 'RTF 文档', csv: 'CSV 表格' }

/** 内置转换（不调任何外部命令）；不是内置格式返回 null。 */
export async function convertBuiltin(buffer, name, { signal } = {}) {
  checkAbort(signal)
  const ext = extOf(name)
  if (TEXT_EXTS.includes(ext)) return decodeText(buffer)
  if (ext === 'csv') return `${markdownTable(parseCsv(decodeText(buffer).replace(/^\uFEFF/, ''))) || ''}\n`
  if (ext === 'rtf') return rtfToText(buffer)
  const fn = ZIP_CONVERTERS[ext]
  if (!fn) return null
  const zip = openZip(buffer, { signal })
  const md = await fn(zip, signal)
  checkAbort(signal)
  return md
}

/**
 * 原件 → Markdown（导入、附件、范文共用）。返回字符串；失败抛中文 Error（中止抛 name=AbortError）。
 * opts.searchPath：找外部工具用的 PATH（默认 process.env.PATH，单测注入空目录模拟「什么都没装」）；
 * opts.dataDir：PDF 的 Python 兜底与出件用同一套候选（pythonCandidates，含插件数据目录 venv）；
 * opts.python：传给 pythonCandidates 的 env / searchPath / common（单测注入，模拟「没有 Python」）。
 */
export async function convertToMarkdown(buffer, name, opts = {}) {
  const { signal } = opts
  checkAbort(signal)
  const ext = extOf(name)
  const label = FORMAT_LABEL[ext] || `.${ext || '?'} 文件`
  let builtinError = null
  if (BUILTIN_EXTS.includes(ext)) {
    try { return await convertBuiltin(buffer, name, opts) } catch (error) {
      if (error.name === 'AbortError' || signal?.aborted) throw abortError()
      builtinError = error
    }
    // 内置失败：装了 anydoc 再给一次机会。不用 textutil 兜底：它把坏文件当纯文本照抄，会把乱码当正文导进来。
    const r = TEXT_EXTS.includes(ext) || ext === 'csv' ? { markdown: '', failures: [] } : await runTools(['anydoc'], buffer, name, opts)
    if (r.markdown) return r.markdown
    throw new Error(`${label}转换失败：${String(builtinError.message || builtinError).slice(0, 300)}${r.failures.length ? `；${r.failures.join('；')}` : ''}`)
  }
  const chain = TOOL_CHAIN[ext]
  if (!chain) throw new Error(missingToolHint(ext, opts.platform))
  const r = await runTools(chain, buffer, name, opts)
  if (r.markdown) return r.markdown
  if (!r.failures.length) throw new Error(missingToolHint(ext, opts.platform))
  throw new Error(`${label}转换失败：${r.failures.join('；')}`.slice(0, 1500))
}

/** 去 Markdown 标记的纯文本（P3A 本地多格式全文索引用）：标题井号、列表符、表格竖线与分隔行。 */
export async function extractPlainText(buffer, name, opts = {}) {
  const md = await convertToMarkdown(buffer, name, opts)
  return md.split('\n')
    .filter(l => !/^\|(\s*:?-{3,}:?\s*\|)+\s*$/.test(l))
    .map(l => l.replace(/^#{1,6}\s+/, '').replace(/^\s*[-*+]\s+/, '').replace(/^\|\s*|\s*\|$/g, '').replace(/\s*(?<!\\)\|\s*/g, '  ').replace(/\\\|/g, '|'))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

/**
 * env.info 用：各格式当前会用什么转（不实际转换）。tools：本机找得到的外部工具名单。
 * 返回 [{formats, via, ok, hint?}]：内置的一行；pdf / doc 各一行（via 为第一个可用工具，没有时 ok=false 并带 hint）。
 */
export function converterStatus({ searchPath, platform = process.platform, pythonHasPdf = false } = {}) {
  const o = { searchPath, platform }
  const have = {
    anydoc: Boolean(findCommand('anydoc', o)),
    pdftotext: Boolean(findCommand('pdftotext', o)),
    python: Boolean(pythonHasPdf),
    textutil: platform === 'darwin' && Boolean(findCommand('textutil', o) || (searchPath === undefined && existsSync('/usr/bin/textutil'))),
    antiword: Boolean(findCommand('antiword', o)),
    catdoc: Boolean(findCommand('catdoc', o)),
    soffice: Boolean(findCommand('soffice', o) || findCommand('libreoffice', o)),
  }
  const rows = [{ formats: BUILTIN_EXTS.filter(e => e !== 'markdown').map(e => `.${e}`).join(' '), via: '内置（无需安装）', ok: true }]
  for (const [ext, chain] of Object.entries(TOOL_CHAIN)) {
    const tool = chain.find(t => have[t])
    rows.push({ formats: `.${ext}`, via: tool ? TOOL_LABEL[tool] : '', ok: Boolean(tool), ...(tool ? {} : { hint: missingToolHint(ext, platform) }) })
  }
  return rows
}
