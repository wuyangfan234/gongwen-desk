// #64 纯 Node 公文 Word（.docx）生成引擎（对标 scripts/export/md2docx.py）：
// 零 Python / 零外部依赖，直接按 layout.yaml 生成规范 OOXML 部件并打成 1980-01-01 确定性 ZIP。
import { createHash } from 'node:crypto'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { buildDeterministicZip, escapeXml } from './zip-util.mjs'
import {
  ALIGN_MAP, BULLET_DOT, HEADING_KINDS, PARA_KINDS, STYLE_IDS, STYLE_NAMES,
  colLongText, fontReport, layoutFonts, loadLayout, mmToEmu, mmToTwips,
  normalizeLayout, parseMarkdown, plainText, previewLayout, ptToHalfPoints,
  ptToTwips, roundHalfEven, tableColWidths, textWidthTwips,
} from './export-layout.mjs'
import { detectFonts, fontInstallHint } from './fonts.mjs'

export class ExportError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ExportError'
  }
}

// ---------------------------------------------------------------- 图片尺寸与沙箱解析
function withinDir(path, root) {
  let real, base
  try { real = realpathSync(path) } catch { real = resolve(path) }
  try { base = realpathSync(root) } catch { base = resolve(root) }
  const prefix = base.endsWith(sep) ? base : base + sep
  return real === base || real.startsWith(prefix)
}

/** 稿件图片引用 → 实际路径；传 docDir 时严格禁止绝对路径、.. 与目录外软链接（与 md2docx.py 对齐）。 */
export function resolveImage(src, mdDir, docDir = null) {
  if (!docDir) return isAbsolute(src) ? src : join(mdDir, src)
  const norm = String(src).replace(/\\/g, '/')
  if (isAbsolute(src) || norm.startsWith('/') || /^[A-Za-z]:/.test(norm) || norm.startsWith('~')) {
    throw new ExportError(`图片路径不允许写绝对路径：${src}（请把图片放进稿件目录的 assets/，稿件里写 assets/图片名）`)
  }
  if (norm.split('/').includes('..')) {
    throw new ExportError(`图片路径不允许用 ../ 跳出稿件目录：${src}（请把图片放进稿件目录的 assets/）`)
  }
  const full = join(mdDir, src)
  if (!withinDir(full, docDir)) {
    throw new ExportError(`图片不在稿件目录内：${src}（可能是指向目录外的链接；请把图片放进稿件目录的 assets/）`)
  }
  return full
}

/** 纯 Node 解析 PNG / JPEG / GIF / BMP / WebP 像素尺寸与水平 DPI。 */
export function readImageInfo(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf)
  if (b.length < 10) throw new ExportError('文件过短，不是可识别的图片格式')

  // PNG
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    if (b.toString('ascii', 12, 16) !== 'IHDR') throw new ExportError('PNG 缺少 IHDR 头')
    const width = b.readUInt32BE(16)
    const height = b.readUInt32BE(20)
    if (!width || !height) throw new ExportError('PNG 尺寸非法')
    let horzDpi = 72
    let off = 8
    while (off + 12 <= b.length) {
      const len = b.readUInt32BE(off)
      const type = b.toString('ascii', off + 4, off + 8)
      if (type === 'pHYs' && len === 9 && off + 21 <= b.length) {
        const ppuX = b.readUInt32BE(off + 8)
        const unit = b[off + 16]
        if (unit === 1 && ppuX > 0) horzDpi = Math.max(1, Math.round(ppuX * 0.0254))
        break
      }
      if (type === 'IDAT' || type === 'IEND') break
      off += 12 + len
    }
    return { ext: 'png', mime: 'image/png', width, height, horzDpi }
  }

  // JPEG
  if (b[0] === 0xff && b[1] === 0xd8) {
    let horzDpi = 72
    let off = 2
    while (off + 4 <= b.length) {
      while (off < b.length && b[off] !== 0xff) off++
      while (off < b.length && b[off] === 0xff) off++
      if (off >= b.length) break
      const marker = b[off++]
      if (marker === 0xd9 || marker === 0xda) break
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
      if (off + 2 > b.length) break
      const segLen = b.readUInt16BE(off)
      if (segLen < 2 || off + segLen > b.length) break
      if (marker === 0xe0 && segLen >= 16 && b.toString('ascii', off + 2, off + 7) === 'JFIF\0') {
        const units = b[off + 9]
        const xDensity = b.readUInt16BE(off + 10)
        if (units === 1 && xDensity > 0) horzDpi = xDensity
        else if (units === 2 && xDensity > 0) horzDpi = Math.max(1, Math.round(xDensity * 2.54))
      }
      const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)
        || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)
      if (isSof && segLen >= 9) {
        const height = b.readUInt16BE(off + 3)
        const width = b.readUInt16BE(off + 5)
        if (width && height) return { ext: 'jpeg', mime: 'image/jpeg', width, height, horzDpi }
      }
      off += segLen
    }
    throw new ExportError('JPEG 缺少帧尺寸段（SOF）')
  }

  // GIF
  const head6 = b.toString('ascii', 0, 6)
  if (head6 === 'GIF87a' || head6 === 'GIF89a') {
    const width = b.readUInt16LE(6)
    const height = b.readUInt16LE(8)
    if (!width || !height) throw new ExportError('GIF 尺寸非法')
    return { ext: 'gif', mime: 'image/gif', width, height, horzDpi: 72 }
  }

  // BMP
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) {
    const dibSize = b.readUInt32LE(14)
    let width = 0, height = 0, horzDpi = 72
    if (dibSize === 12) {
      width = b.readUInt16LE(18)
      height = b.readUInt16LE(20)
    } else if (b.length >= 26) {
      width = Math.abs(b.readInt32LE(18))
      height = Math.abs(b.readInt32LE(22))
      if (b.length >= 42) {
        const ppm = b.readInt32LE(38)
        if (ppm > 0) horzDpi = Math.max(1, Math.round(ppm * 0.0254))
      }
    }
    if (!width || !height) throw new ExportError('BMP 尺寸非法')
    return { ext: 'bmp', mime: 'image/bmp', width, height, horzDpi }
  }

  // WebP
  if (b.length >= 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = b.toString('ascii', 12, 16)
    if (chunk === 'VP8X') {
      const width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16))
      const height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16))
      return { ext: 'webp', mime: 'image/webp', width, height, horzDpi: 72 }
    }
    if (chunk === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      const width = b.readUInt16LE(26) & 0x3fff
      const height = b.readUInt16LE(28) & 0x3fff
      if (width && height) return { ext: 'webp', mime: 'image/webp', width, height, horzDpi: 72 }
    }
    if (chunk === 'VP8L' && b[20] === 0x2f) {
      const bits = b.readUInt32LE(21)
      const width = (bits & 0x3fff) + 1
      const height = ((bits >> 14) & 0x3fff) + 1
      return { ext: 'webp', mime: 'image/webp', width, height, horzDpi: 72 }
    }
  }

  throw new ExportError('不是可识别的图片格式')
}

// ---------------------------------------------------------------- OOXML 片段构造
const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS_PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture'

function rprXml(east, latin, sizePt, bold, { lang = false } = {}) {
  const hp = ptToHalfPoints(sizePt)
  const bVal = bold ? 1 : 0
  return `<w:rPr><w:rFonts w:ascii="${escapeXml(latin)}" w:hAnsi="${escapeXml(latin)}" w:eastAsia="${escapeXml(east)}" w:cs="${escapeXml(latin)}" w:hint="eastAsia"/><w:b w:val="${bVal}"/><w:bCs w:val="${bVal}"/><w:i w:val="0"/><w:color w:val="000000"/><w:sz w:val="${hp}"/><w:szCs w:val="${hp}"/>${lang ? '<w:lang w:val="en-US" w:eastAsia="zh-CN" w:bidi="ar-SA"/>' : ''}</w:rPr>`
}

function pprXml({ align = 'left', linePt = null, indentChars = 0, sizePt = 16, leftChars = 0, rightChars = 0, keepNext = false, outline = null, styleId = '' } = {}) {
  const parts = []
  if (styleId) parts.push(`<w:pStyle w:val="${escapeXml(styleId)}"/>`)
  if (keepNext) parts.push('<w:keepNext/>')
  if (linePt === null || linePt === undefined) {
    parts.push('<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>')
  } else {
    parts.push(`<w:spacing w:before="0" w:after="0" w:line="${ptToTwips(linePt)}" w:lineRule="exact"/>`)
  }
  const charTw = ptToTwips(sizePt)
  const indAttrs = [
    `w:leftChars="${roundHalfEven(leftChars * 100)}"`,
    `w:left="${roundHalfEven(leftChars * charTw)}"`,
    `w:firstLineChars="${roundHalfEven(indentChars * 100)}"`,
    `w:firstLine="${roundHalfEven(indentChars * charTw)}"`,
  ]
  if (rightChars) {
    indAttrs.push(`w:rightChars="${roundHalfEven(rightChars * 100)}"`)
    indAttrs.push(`w:right="${roundHalfEven(rightChars * charTw)}"`)
  }
  parts.push(`<w:ind ${indAttrs.join(' ')}/>`)
  parts.push(`<w:jc w:val="${escapeXml(ALIGN_MAP[align] || align)}"/>`)
  if (outline !== null && outline !== undefined) parts.push(`<w:outlineLvl w:val="${outline}"/>`)
  return `<w:pPr>${parts.join('')}</w:pPr>`
}

function textRunXml(text, { bold = false } = {}) {
  const escaped = escapeXml(text)
  const rpr = bold ? '<w:rPr><w:b/><w:bCs/></w:rPr>' : ''
  return `<w:r>${rpr}<w:t xml:space="preserve">${escaped}</w:t></w:r>`
}

function runsXml(runs, { keepBold = true } = {}) {
  return runs.map(([t, b]) => textRunXml(t, { bold: Boolean(b && keepBold) })).join('')
}

function paragraphXml(styleId, innerXml, { jc = '' } = {}) {
  const ppr = `<w:pPr><w:pStyle w:val="${escapeXml(styleId)}"/>${jc ? `<w:jc w:val="${escapeXml(ALIGN_MAP[jc] || jc)}"/>` : ''}</w:pPr>`
  return `<w:p>${ppr}${innerXml}</w:p>`
}

function imageDrawingXml({ rId, docPrId, name, descr, cx, cy }) {
  const descrAttr = descr ? ` descr="${escapeXml(descr)}"` : ''
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="${escapeXml(name)}"${descrAttr}/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${NS_A}" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="${NS_A}"><a:graphicData uri="${NS_PIC}"><pic:pic xmlns:pic="${NS_PIC}"><pic:nvPicPr><pic:cNvPr id="0" name="${escapeXml(name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${escapeXml(rId)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
}

function buildStylesXml(L, usedStyleIds, hasTable) {
  const latin = L.latin_font
  const body = L.body
  const t = L.title
  const lst = L.list
  const tb = L.table
  const ad = L.addressee
  const sg = L.signature
  const ft = L.footer

  const defs = new Map()
  const addPara = (name, ppr, rpr, { isDefault = false, basedOn = 'Normal' } = {}) => {
    const id = STYLE_IDS[name]
    const defAttr = isDefault ? ' w:default="1"' : ''
    const baseTag = !isDefault && basedOn ? `<w:basedOn w:val="${escapeXml(basedOn)}"/>` : ''
    defs.set(id, `<w:style w:type="paragraph"${defAttr} w:styleId="${escapeXml(id)}"><w:name w:val="${escapeXml(name)}"/>${baseTag}${ppr}${rpr}</w:style>`)
  }

  addPara('Normal', pprXml({ align: body.align, linePt: body.line_spacing_pt, indentChars: body.first_line_indent_chars, sizePt: body.size_pt }), rprXml(body.font, latin, body.size_pt, body.bold), { isDefault: true, basedOn: '' })
  addPara('Title', pprXml({ align: t.align, linePt: t.line_spacing_pt, indentChars: 0, sizePt: t.size_pt }), rprXml(t.font, latin, t.size_pt, t.bold))
  for (const [kind, key, lvl] of [['h1', 'heading1', 0], ['h2', 'heading2', 1], ['h3', 'heading3', 2]]) {
    const h = L[key]
    addPara(STYLE_NAMES[kind], pprXml({ align: h.align, linePt: h.line_spacing_pt ?? body.line_spacing_pt, indentChars: h.first_line_indent_chars, sizePt: h.size_pt, keepNext: Boolean(h.keep_with_next), outline: lvl }), rprXml(h.font, latin, h.size_pt, h.bold))
  }
  addPara('List Bullet', pprXml({ align: body.align, linePt: body.line_spacing_pt, indentChars: 0, sizePt: body.size_pt, leftChars: lst.indent_chars }), rprXml(body.font, latin, body.size_pt, body.bold))
  addPara('GW List Number', pprXml({ align: body.align, linePt: body.line_spacing_pt, indentChars: 0, sizePt: body.size_pt, leftChars: lst.indent_chars }), rprXml(body.font, latin, body.size_pt, body.bold))
  addPara('GW Table Text', pprXml({ align: 'center', linePt: null, indentChars: 0, sizePt: tb.size_pt }), rprXml(tb.font, latin, tb.size_pt, false))
  addPara('GW Table Caption', pprXml({ align: 'center', linePt: null, indentChars: 0, sizePt: tb.caption_size_pt, keepNext: true }), rprXml(tb.caption_font, latin, tb.caption_size_pt, false))
  addPara('GW Table Note', pprXml({ align: 'left', linePt: null, indentChars: 0, sizePt: tb.note_size_pt }), rprXml(tb.note_font, latin, tb.note_size_pt, false))
  addPara('GW Addressee', pprXml({ align: body.align, linePt: body.line_spacing_pt, indentChars: 0, sizePt: ad.size_pt }), rprXml(ad.font, latin, ad.size_pt, false))
  addPara('GW Signature', pprXml({ align: 'right', linePt: null, indentChars: 0, sizePt: sg.size_pt, rightChars: sg.right_indent_chars }), rprXml(sg.font, latin, sg.size_pt, false))
  addPara('GW Image', pprXml({ align: L.image.align, linePt: null, indentChars: 0, sizePt: body.size_pt }), rprXml(body.font, latin, body.size_pt, false))
  addPara('Footer', pprXml({ align: ft.align, linePt: null, indentChars: 0, sizePt: ft.size_pt }), rprXml(ft.font, latin, ft.size_pt, false))

  const keep = new Set(['Normal', ...usedStyleIds])
  const paraStyles = [...defs.entries()].filter(([id]) => keep.has(id)).map(([, xml]) => xml)

  const charDefault = '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style>'
  const tblNormal = '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
  const tblGrid = hasTable
    ? '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders></w:tblPr></w:style>'
    : ''

  const docDefaults = `<w:docDefaults><w:rPrDefault>${rprXml(body.font, latin, body.size_pt, false, { lang: true })}</w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
  return `${XML_DECL}<w:styles xmlns:w="${NS_W}">${docDefaults}${paraStyles.join('')}${charDefault}${tblNormal}${tblGrid}</w:styles>`
}

function buildThemeXml(L) {
  const lat = escapeXml(L.theme_font.latin)
  const ea = escapeXml(L.theme_font.east_asia)
  const fontBlock = tag => `<a:${tag}><a:latin typeface="${lat}"/><a:ea typeface="${ea}"/><a:cs typeface=""/><a:font script="Hans" typeface="${ea}"/></a:${tag}>`
  return `${XML_DECL}<a:theme xmlns:a="${NS_A}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4F81BD"/></a:accent1><a:accent2><a:srgbClr val="C0504D"/></a:accent2><a:accent3><a:srgbClr val="9BBB59"/></a:accent3><a:accent4><a:srgbClr val="8064A2"/></a:accent4><a:accent5><a:srgbClr val="4BACC6"/></a:accent5><a:accent6><a:srgbClr val="F79646"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Gongwen">${fontBlock('majorFont')}${fontBlock('minorFont')}</a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
}

function buildFooterXml(ft, { alignOverride = null, leftChars = 0, rightChars = 0 } = {}) {
  const [before, after] = String(ft.format).split('{PAGE}')
  const ppr = alignOverride
    ? pprXml({ styleId: 'Footer', align: alignOverride, linePt: null, indentChars: 0, sizePt: ft.size_pt, leftChars, rightChars })
    : '<w:pPr><w:pStyle w:val="Footer"/></w:pPr>'
  const runs = []
  if (before) runs.push(textRunXml(before))
  runs.push('<w:r><w:fldChar w:fldCharType="begin"/></w:r>')
  runs.push('<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>')
  runs.push('<w:r><w:fldChar w:fldCharType="separate"/></w:r>')
  runs.push('<w:r><w:t>1</w:t></w:r>')
  runs.push('<w:r><w:fldChar w:fldCharType="end"/></w:r>')
  if (after) runs.push(textRunXml(after))
  return `${XML_DECL}<w:ftr xmlns:w="${NS_W}" xmlns:r="${NS_R}"><w:p>${ppr}${runs.join('')}</w:p></w:ftr>`
}

function buildSettingsXml(oddEven) {
  return `${XML_DECL}<w:settings xmlns:w="${NS_W}">${oddEven ? '<w:evenAndOddHeaders/>' : ''}<w:defaultTabStop w:val="420"/><w:characterSpacingControl w:val="doNotCompress"/></w:settings>`
}

function buildCoreXml(L, title) {
  const rawCreated = String(L.document.created || '2000-01-01T00:00:00Z')
  const iso = rawCreated.endsWith('Z') ? rawCreated : `${rawCreated}Z`
  const author = escapeXml(L.document.author || '公文写作台')
  return `${XML_DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(title)}</dc:title><dc:creator>${author}</dc:creator><cp:lastModifiedBy>${author}</cp:lastModifiedBy><cp:revision>1</cp:revision><cp:lastPrinted>${escapeXml(iso)}</cp:lastPrinted><dcterms:created xsi:type="dcterms:W3CDTF">${escapeXml(iso)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${escapeXml(iso)}</dcterms:modified></cp:coreProperties>`
}

function buildAppXml() {
  return `${XML_DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>公文写作台</Application></Properties>`
}

function buildTableXml(rawRows, L, stripBold, usedStyleIds) {
  const tb = L.table
  const total = textWidthTwips(L)
  const cm = tb.cell_margin_twips
  const texts = rawRows.map(row => row.map(cellRuns => plainText({ runs: cellRuns })))
  const widths = tableColWidths(texts, total, Number(tb.min_col_twips), ptToTwips(tb.size_pt), Number(cm.left) + Number(cm.right))
  const longCols = colLongText(texts, Number(tb.long_text_chars))

  const tblStyleId = STYLE_IDS[tb.style] || ''
  const tblStyleTag = tblStyleId ? `<w:tblStyle w:val="${escapeXml(tblStyleId)}"/>` : ''
  const tblPr = `<w:tblPr>${tblStyleTag}<w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${Number(cm.top)}" w:type="dxa"/><w:left w:w="${Number(cm.left)}" w:type="dxa"/><w:bottom w:w="${Number(cm.bottom)}" w:type="dxa"/><w:right w:w="${Number(cm.right)}" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>`
  const tblGrid = `<w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`

  usedStyleIds.add(STYLE_IDS[STYLE_NAMES.table])
  const trXmls = rawRows.map((row, ri) => {
    const trPr = `<w:trPr><w:cantSplit/>${ri === 0 ? '<w:tblHeader/>' : ''}</w:trPr>`
    const tcXmls = row.map((cellRuns, ci) => {
      const tcPr = `<w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>`
      const align = ri === 0 ? tb.header_align : (longCols[ci] ? 'left' : 'center')
      const runs = ri === 0 ? cellRuns.map(([t]) => [t, Boolean(tb.header_bold)]) : cellRuns
      const keepBold = ri === 0 ? true : !stripBold
      const p = paragraphXml(STYLE_IDS[STYLE_NAMES.table], runsXml(runs, { keepBold }), { jc: align })
      return `<w:tc>${tcPr}${p}</w:tc>`
    }).join('')
    return `<w:tr>${trPr}${tcXmls}</w:tr>`
  }).join('')
  return `<w:tbl>${tblPr}${tblGrid}${trXmls}</w:tbl>`
}

/** 字体告警行（与 md2docx.py font_messages 口径一致）。 */
export function fontMessages(report, previewMapping = null, platform = process.platform) {
  const msgs = []
  if (report.some(r => r.installed === null)) {
    return ['【字体告警】本机无法检测字体（没有 fc-list，系统字体目录也读不到），未核对字体是否安装。Word 文件里照常写规定字体名。']
  }
  for (const r of report) {
    if (r.installed) continue
    const tail = r.preview ? `本机预览可用替代字体：${r.name} 将用 ${r.preview} 替代。` : '本机没有可用的替代字体。'
    msgs.push(`【字体告警】本机未安装字体：${r.name}。Word 文件里仍写该字体名；没装该字体的电脑会用替代字体显示，版式可能与预期不同。${tail}`)
  }
  const have = report.filter(r => r.installed).map(r => r.name)
  const miss = report.filter(r => !r.installed).map(r => r.name)
  msgs.push(`【字体】本机字体可用性：已装 ${have.length}/${report.length}（${have.join('、') || '无'}）；缺 ${miss.length}（${miss.join('、') || '无'}）`)
  if (miss.length) msgs.push(`【字体指引】${fontInstallHint(platform)}`)
  if (previewMapping !== null) {
    const pairs = Object.entries(previewMapping).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}→${v}`).join('、')
    msgs.push(`【预览件】按 font_fallback 换字体：${pairs || '无需替换'}。只供本机看效果，不是正式件。`)
  }
  return msgs
}

/**
 * 纯 Node 构建 .docx Buffer（确定性 ZIP，1980-01-01 时间戳）。
 * 可直接传 mdText + layoutPath/layoutObj，或传 mdPath；传 outPath 时自动落盘。
 */
export async function generateDocx({
  mdText,
  mdPath = '',
  layoutPath = '',
  layoutObj = null,
  preset = '',
  docDir = null,
  outPath = '',
  previewFonts = false,
  strictFonts = false,
  haveFonts = 'detect',
  platform = process.platform,
  signal,
} = {}) {
  if (signal?.aborted) throw new ExportError('出件已中止')
  let L = layoutObj ? normalizeLayout(layoutObj, preset) : await loadLayout(layoutPath, preset)
  const have = haveFonts === 'detect' ? (await detectFonts({ platform })).families : haveFonts
  if (signal?.aborted) throw new ExportError('出件已中止')
  const report = fontReport(L, have)
  let mapping = null
  if (previewFonts) {
    const prev = previewLayout(L, have)
    L = prev.layout
    mapping = prev.mapping
  }
  const fontWarnings = fontMessages(report, mapping, platform)
  const missing = have === null ? [] : layoutFonts(L).filter(n => !have.has(n))
  if (missing.length && strictFonts) {
    throw new ExportError(`严格字体模式：本机缺少版式字体 ${missing.join('、')}`)
  }

  const rawMd = mdText !== undefined ? String(mdText) : await readFile(mdPath, 'utf8')
  const mdDir = mdPath ? dirname(resolve(mdPath)) : (docDir ? resolve(docDir) : process.cwd())
  const { blocks, warnings } = parseMarkdown(rawMd)
  if (!blocks.length) throw new ExportError('稿件为空')
  if (!blocks.some(b => b.kind === 'title')) warnings.push('稿件没有 # 文件标题，出件不含标题段')

  const textWidthMm = L.page.width_mm - L.page.margin_mm.left - L.page.margin_mm.right
  const maxImgEmu = mmToEmu(textWidthMm * Number(L.image.max_width_ratio))
  const stripBold = Boolean(L.body.strip_bold)

  const usedStyleIds = new Set(['Normal'])
  const bodyNodes = []
  const mediaParts = [] // { rId, target, zipPath, ext, mime, data }
  let titleText = ''
  let hasTable = false
  let nextDocPrId = 1

  const rels = [
    { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', target: 'styles.xml' },
    { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings', target: 'settings.xml' },
    { id: 'rId3', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme', target: 'theme/theme1.xml' },
  ]
  let nextRelId = 4
  let defaultFooterRid = ''
  let evenFooterRid = ''
  const ft = L.footer
  if (ft.page_number) {
    usedStyleIds.add('Footer')
    defaultFooterRid = `rId${nextRelId++}`
    rels.push({ id: defaultFooterRid, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer', target: 'footer1.xml' })
    if (ft.odd_even) {
      evenFooterRid = `rId${nextRelId++}`
      rels.push({ id: evenFooterRid, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer', target: 'footer2.xml' })
    }
  }

  for (let bi = 0; bi < blocks.length; bi++) {
    if (signal && bi > 0 && bi % 200 === 0) await new Promise(r => setImmediate(r))
    if (signal?.aborted) throw new ExportError('出件已中止')
    const b = blocks[bi]
    const kind = b.kind
    if (PARA_KINDS.includes(kind)) {
      const styleId = STYLE_IDS[STYLE_NAMES[kind]]
      usedStyleIds.add(styleId)
      const prefix = kind === 'ulist' && L.list.bullet === 'dot' ? textRunXml(BULLET_DOT) : ''
      const keepBold = !HEADING_KINDS.includes(kind) && !stripBold
      bodyNodes.push(paragraphXml(styleId, prefix + runsXml(b.runs, { keepBold })))
      if (kind === 'title') {
        titleText = b.text
        if (L.title.blank_line_after) bodyNodes.push(paragraphXml('Normal', ''))
      }
    } else if (kind === 'table') {
      hasTable = true
      if (L.table.style && !STYLE_IDS[L.table.style]) {
        warnings.push(`表格样式 ${JSON.stringify(L.table.style)} 不存在，使用默认表格样式`)
      }
      bodyNodes.push(buildTableXml(b.rows, L, stripBold, usedStyleIds))
    } else if (kind === 'image') {
      const imgPath = resolveImage(b.src, mdDir, docDir)
      let isFile = false
      try { isFile = existsSync(imgPath) && statSync(imgPath).isFile() } catch { isFile = false }
      if (!isFile) throw new ExportError(`图片不存在：${imgPath}（稿件中写作 ${b.src}）`)
      let imgBuf, info
      try {
        imgBuf = await readFile(imgPath)
        info = readImageInfo(imgBuf)
      } catch (e) {
        const msg = e instanceof ExportError ? e.message : String(e?.message || e)
        throw new ExportError(`图片文件损坏或无法识别：${imgPath}（${msg}；稿件中写作 ${b.src}）`)
      }
      const nativeCx = Math.trunc(info.width * 914400 / Math.max(info.horzDpi, 1))
      const cx = Math.max(1, Math.min(nativeCx, maxImgEmu))
      const cy = Math.max(1, Math.round(cx * info.height / info.width))
      const rId = `rId${nextRelId++}`
      const idx = mediaParts.length + 1
      const target = `media/image${idx}.${info.ext}`
      mediaParts.push({ rId, target, zipPath: `word/${target}`, ext: info.ext, mime: info.mime, data: imgBuf })
      rels.push({ id: rId, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', target })
      const styleId = STYLE_IDS[STYLE_NAMES.image]
      usedStyleIds.add(styleId)
      bodyNodes.push(paragraphXml(styleId, imageDrawingXml({ rId, docPrId: nextDocPrId++, name: `Picture ${idx}`, descr: b.alt || '', cx, cy })))
    } else {
      throw new ExportError(`未知块类型 ${kind}`)
    }
  }

  // sectPr
  const pg = L.page
  const m = pg.margin_mm
  const footerRefs = []
  if (defaultFooterRid) footerRefs.push(`<w:footerReference w:type="default" r:id="${defaultFooterRid}"/>`)
  if (evenFooterRid) footerRefs.push(`<w:footerReference w:type="even" r:id="${evenFooterRid}"/>`)
  const sectPr = `<w:sectPr>${footerRefs.join('')}<w:pgSz w:w="${mmToTwips(pg.width_mm)}" w:h="${mmToTwips(pg.height_mm)}"/><w:pgMar w:top="${mmToTwips(m.top)}" w:right="${mmToTwips(m.right)}" w:bottom="${mmToTwips(m.bottom)}" w:left="${mmToTwips(m.left)}" w:header="${mmToTwips(pg.header_distance_mm ?? 15)}" w:footer="${mmToTwips(pg.footer_distance_mm ?? 15)}" w:gutter="0"/></w:sectPr>`

  const documentXml = `${XML_DECL}<w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}" xmlns:wp="${NS_WP}" xmlns:a="${NS_A}" xmlns:pic="${NS_PIC}"><w:body>${bodyNodes.join('')}${sectPr}</w:body></w:document>`
  const docRelsXml = `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(r => `<Relationship Id="${r.id}" Type="${r.type}" Target="${escapeXml(r.target)}"/>`).join('')}</Relationships>`
  const rootRelsXml = `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`

  const imgExts = new Map()
  for (const mp of mediaParts) imgExts.set(mp.ext, mp.mime)
  const defaultTypes = [
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    ...[...imgExts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ext, mime]) => `<Default Extension="${ext}" ContentType="${mime}"/>`),
  ]
  const overrides = [
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>',
    '<Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
  ]
  if (defaultFooterRid) overrides.push('<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>')
  if (evenFooterRid) overrides.push('<Override PartName="/word/footer2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>')
  const contentTypesXml = `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${defaultTypes.join('')}${overrides.join('')}</Types>`

  const entries = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'docProps/core.xml', data: buildCoreXml(L, titleText) },
    { name: 'docProps/app.xml', data: buildAppXml() },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
    { name: 'word/styles.xml', data: buildStylesXml(L, usedStyleIds, hasTable) },
    { name: 'word/settings.xml', data: buildSettingsXml(Boolean(ft.page_number && ft.odd_even)) },
    { name: 'word/theme/theme1.xml', data: buildThemeXml(L) },
  ]
  if (defaultFooterRid) {
    entries.push({
      name: 'word/footer1.xml',
      data: ft.odd_even ? buildFooterXml(ft, { alignOverride: 'right', rightChars: 1 }) : buildFooterXml(ft),
    })
  }
  if (evenFooterRid) {
    entries.push({
      name: 'word/footer2.xml',
      data: buildFooterXml(ft, { alignOverride: 'left', leftChars: 1 }),
    })
  }
  for (const mp of mediaParts) entries.push({ name: mp.zipPath, data: mp.data })

  if (signal?.aborted) throw new ExportError('出件已中止')
  const buffer = buildDeterministicZip(entries)
  if (signal?.aborted) throw new ExportError('出件已中止')
  if (outPath) {
    await mkdir(dirname(resolve(outPath)), { recursive: true })
    await writeFile(outPath, buffer)
  }

  const counts = {}
  for (const b of blocks) counts[b.kind] = (counts[b.kind] || 0) + 1
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  const allWarnings = [...fontWarnings, ...warnings.map(w => `【提示】${w}`)]
  return {
    out: outPath,
    buffer,
    sha256,
    bytes: buffer.length,
    blocks: counts,
    missing_fonts: missing,
    warnings,
    all_warnings: allWarnings,
    fonts: report,
    preview_fonts: Boolean(previewFonts),
    font_substitutions: mapping,
    effective_layout: L,
  }
}
