// #64 纯 Node 出件 Word XML 校验（对标 scripts/export/verify_docx.py）：
// 直接解开 .docx ZIP 读取 document.xml / styles.xml / settings.xml / theme1.xml / footer，
// 逐项断言纸张、页边距、字体、字号、行距、缩进、对齐、公文要素、表格、页码域、逐字保真与数字串。
import { readFile } from 'node:fs/promises'
import { posix } from 'node:path'
import { openZip, parseXml } from './zip-util.mjs'
import {
  BULLET_DOT, HEADING_KINDS, digitRuns, fontReport, loadLayout, mmToTwips,
  normalizeLayout, parseMarkdown, ptToHalfPoints, ptToTwips, roundHalfEven,
  squash, tableColWidths, visibleTextIndependent,
} from './export-layout.mjs'
import { detectFonts } from './fonts.mjs'

const STYLE_KIND = {
  normal: 'body', title: 'title', 'heading 1': 'h1', 'heading 2': 'h2', 'heading 3': 'h3',
  'list bullet': 'ulist', 'gw list number': 'olist', 'gw image': 'image',
  'gw addressee': 'addressee', 'gw table caption': 'table_caption', 'gw table note': 'table_note',
  'gw signature': 'signature',
}
const KIND_LABEL = {
  title: '标题', blank: '标题后空行', body: '正文', h1: '一级标题', h2: '二级标题',
  h3: '三级标题', ulist: '无序列表', olist: '有序列表', image: '图片', table: '表格',
  addressee: '主送机关', table_caption: '表标题', table_note: '表注', signature: '落款',
}
const JC_EXPECT = {
  left: ['left', 'start', null],
  center: ['center'],
  right: ['right', 'end'],
  justify: ['both'],
  both: ['both'],
}

// ---------------------------------------------------------------- XML 树查询小工具
const kids = (el, name) => (el?.c || []).filter(x => typeof x !== 'string' && (!name || x.n === name))
const kid = (el, name) => (el?.c || []).find(x => typeof x !== 'string' && x.n === name) || null
function iterTag(el, name, out = []) {
  if (!el || typeof el === 'string') return out
  for (const x of el.c || []) {
    if (typeof x === 'string') continue
    if (x.n === name) out.push(x)
    iterTag(x, name, out)
  }
  return out
}
const textOf = el => {
  if (!el) return ''
  if (typeof el === 'string') return el
  return (el.c || []).map(textOf).join('')
}
const wa = (el, attr) => (el?.a?.[`w:${attr}`] !== undefined ? el.a[`w:${attr}`] : null)

function parseStyles(root) {
  const stylesEl = kid(root, 'w:styles') || root
  const byId = new Map()
  const nameOf = new Map()
  let defaultPara = null
  for (const st of kids(stylesEl, 'w:style')) {
    const sid = wa(st, 'styleId')
    byId.set(sid, st)
    const nm = kid(st, 'w:name')
    nameOf.set(sid, nm ? wa(nm, 'val') : sid)
    if (wa(st, 'type') === 'paragraph' && (wa(st, 'default') === '1' || wa(st, 'default') === 'true')) {
      defaultPara = sid
    }
  }
  const dd = kid(stylesEl, 'w:docDefaults')
  const defRpr = dd ? kid(kid(dd, 'w:rPrDefault'), 'w:rPr') : null
  const defPpr = dd ? kid(kid(dd, 'w:pPrDefault'), 'w:pPr') : null
  const chain = sid => {
    const out = []
    const seen = new Set()
    let cur = sid
    while (cur && byId.has(cur) && !seen.has(cur)) {
      seen.add(cur)
      const st = byId.get(cur)
      out.push(st)
      const b = kid(st, 'w:basedOn')
      cur = b ? wa(b, 'val') : null
    }
    return out
  }
  return { byId, nameOf, defaultPara, defRpr, defPpr, chain }
}

function makePara(p, styles) {
  const ppr = kid(p, 'w:pPr')
  const ps = ppr ? kid(ppr, 'w:pStyle') : null
  const styleId = ps ? wa(ps, 'val') : styles.defaultPara
  const styleName = styles.nameOf.get(styleId) || styleId
  const ch = styles.chain(styleId)
  const pprs = [ppr, ...ch.map(s => kid(s, 'w:pPr')), styles.defPpr]
  const styleRprs = [...ch.map(s => kid(s, 'w:rPr')), styles.defRpr]
  const text = iterTag(p, 'w:t').map(textOf).join('')
  const runs = kids(p, 'w:r')
  const hasDrawing = iterTag(p, 'w:drawing').length > 0

  const pAttr = (childTag, attr) => {
    for (const pr of pprs) {
      if (!pr) continue
      const c = kid(pr, `w:${childTag}`)
      if (c && wa(c, attr) !== null) return wa(c, attr)
    }
    return null
  }
  const rprsOf = run => [run ? kid(run, 'w:rPr') : null, ...styleRprs]
  const font = (attr, run = null) => {
    for (const rpr of rprsOf(run)) {
      if (!rpr) continue
      const f = kid(rpr, 'w:rFonts')
      if (!f) continue
      if (wa(f, `${attr}Theme`) !== null) return `主题字体:${wa(f, `${attr}Theme`)}`
      if (wa(f, attr) !== null) return wa(f, attr)
    }
    return null
  }
  const rVal = (tag, run = null) => {
    for (const rpr of rprsOf(run)) {
      if (!rpr) continue
      const c = kid(rpr, `w:${tag}`)
      if (c) return wa(c, 'val') ?? '1'
    }
    return null
  }
  const bold = (run = null) => {
    const v = rVal('b', run)
    return v !== null && v !== '0' && v !== 'false' && v !== 'off'
  }
  const textRuns = () => {
    const tr = runs.filter(r => kid(r, 'w:t') !== null)
    return tr.length ? tr : [null]
  }
  return { p, styleId, styleName, pprs, text, runs, hasDrawing, pAttr, font, rVal, bold, textRuns }
}

function makeChecker() {
  const rows = []
  const add = (item, expect, actual, ok, level = 'FAIL') => {
    rows.push({ item, expect: String(expect), actual: String(actual), result: ok ? 'PASS' : level })
  }
  const eq = (item, expect, actual) => add(item, expect, actual, String(expect) === String(actual))
  return { rows, add, eq, failed: () => rows.filter(r => r.result === 'FAIL') }
}

function uniform(values) {
  const uniq = []
  const seen = new Set()
  for (const v of values) {
    const s = String(v)
    if (!seen.has(s)) { seen.add(s); uniq.push(v) }
  }
  uniq.sort((a, b) => String(a).localeCompare(String(b)))
  return uniq.length === 1 ? uniq[0] : uniq.map(String).join(' / ')
}

const cellText = tc => iterTag(tc, 'w:t').map(textOf).join('')

async function checkPackage(zip, L, ck) {
  const names = zip.names
  const ct = (await zip.read('[Content_Types].xml')).toString('utf8')
  const rels = (await zip.read('word/_rels/document.xml.rels')).toString('utf8')
  const ctCount = (ct.match(/stylesWithEffects/g) || []).length
  const relsCount = (rels.match(/stylesWithEffects/g) || []).length
  const hasSwe = names.includes('word/stylesWithEffects.xml')
  ck.add('不含 stylesWithEffects.xml（部件 / 类型登记 / 关系引用）', '无 / 0 / 0', `${hasSwe ? '有' : '无'} / ${ctCount} / ${relsCount}`, !hasSwe && ctCount + relsCount === 0)

  const tf = L.theme_font
  if (names.includes('word/theme/theme1.xml')) {
    const th = (await zip.read('word/theme/theme1.xml')).toString('utf8')
    const got = []
    for (const blk of ['majorFont', 'minorFont']) {
      const m = new RegExp(`<a:${blk}>([\\s\\S]*?)</a:${blk}>`).exec(th)
      const seg = m ? m[1] : ''
      const lat = /<a:latin\s+typeface="([^"]*)"/.exec(seg)?.[1] ?? ''
      const ea = /<a:ea\s+typeface="([^"]*)"/.exec(seg)?.[1] ?? ''
      const hans = /<a:font\s+script="Hans"\s+typeface="([^"]*)"/.exec(seg)?.[1] ?? ''
      got.push(`${blk}:${lat}/${ea}/${hans}`)
    }
    const want = ['majorFont', 'minorFont'].map(b => `${b}:${tf.latin}/${tf.east_asia}/${tf.east_asia}`).join('；')
    ck.eq('主题字体 theme1.xml（major/minor latin/ea/Hans）', want, got.join('；'))
  }

  const st = (await zip.read('word/styles.xml')).toString('utf8')
  const themeRefs = st.match(/Theme="[^"]+"/g) || []
  ck.add('styles.xml 不含主题字体引用（*Theme）', '0 处', `${themeRefs.length} 处`, themeRefs.length === 0)

  const ids = new Set([...st.matchAll(/w:styleId="([^"]+)"/g)].map(m => m[1]))
  if (names.includes('word/numbering.xml')) {
    const nb = (await zip.read('word/numbering.xml')).toString('utf8')
    const dangling = [...new Set([...nb.matchAll(/<w:pStyle\s+w:val="([^"]+)"/g)].map(m => m[1]).filter(v => !ids.has(v)))].sort()
    ck.add('编号定义不指向不存在的样式（numbering.xml pStyle）', '无', dangling.join('、') || '无', !dangling.length)
  }
  const swr = [...new Set([...st.matchAll(/<w:(?:link|next|basedOn)\s+w:val="([^"]+)"/g)].map(m => m[1]).filter(v => !ids.has(v)))].sort()
  ck.add('样式引用都能解析（link / next / basedOn）', '无悬空', swr.join('、') || '无悬空', !swr.length)

  const rootRels = (await zip.read('_rels/.rels')).toString('utf8')
  const thumb = names.includes('docProps/thumbnail.jpeg') || rootRels.includes('thumbnail')
  ck.add('不含模板缩略图（docProps/thumbnail.jpeg）', '无', thumb ? '有' : '无', !thumb)

  const numStyles = [...st.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"(?:(?!<\/w:style>)[\s\S])*?<w:numPr/g)].map(m => m[1])
  ck.add('样式不带编号（numPr）', '无', numStyles.join('、') || '无', !numStyles.length)
}

function checkTables(body, sect, L, ck) {
  const tbls = kids(body, 'w:tbl')
  if (!tbls.length) return
  const pgsz = kid(sect, 'w:pgSz'), mar = kid(sect, 'w:pgMar')
  const width = (wa(pgsz, 'w') && wa(mar, 'left') && wa(mar, 'right'))
    ? Number(wa(pgsz, 'w')) - Number(wa(mar, 'left')) - Number(wa(mar, 'right'))
    : null
  const tb = L.table
  const cm = tb.cell_margin_twips
  tbls.forEach((tbl, idx) => {
    const tag = `表格${idx + 1}·`
    const tp = kid(tbl, 'w:tblPr')
    const tw = tp ? kid(tp, 'w:tblW') : null
    ck.eq(`${tag}表宽（dxa，版心宽）`, `${width} dxa`, `${wa(tw, 'w')} ${wa(tw, 'type')}`)
    const lay = tp ? kid(tp, 'w:tblLayout') : null
    ck.eq(`${tag}固定布局（tblLayout）`, 'fixed', wa(lay, 'type'))
    const cmar = tp ? kid(tp, 'w:tblCellMar') : null
    const gotM = ['top', 'bottom', 'left', 'right'].map(sd => String(wa(cmar ? kid(cmar, `w:${sd}`) : null, 'w'))).join('/')
    ck.eq(`${tag}单元格边距 上/下/左/右（twips）`, ['top', 'bottom', 'left', 'right'].map(sd => String(cm[sd])).join('/'), gotM)

    const rows = kids(tbl, 'w:tr')
    const texts = rows.map(tr => kids(tr, 'w:tc').map(cellText))
    const grid = kids(kid(tbl, 'w:tblGrid'), 'w:gridCol').map(g => Number(wa(g, 'w') || 0))
    ck.eq(`${tag}列宽合计 = 表宽`, width, grid.reduce((a, b) => a + b, 0))
    const expect = width ? tableColWidths(texts, width, Number(tb.min_col_twips), ptToTwips(tb.size_pt), Number(cm.left) + Number(cm.right)) : []
    ck.eq(`${tag}列宽按内容分配（twips）`, expect.join(' '), grid.join(' '))

    const badW = []
    rows.forEach((tr, ri) => {
      kids(tr, 'w:tc').forEach((tc, ci) => {
        const tcw = kid(kid(tc, 'w:tcPr'), 'w:tcW')
        const wantW = ci < grid.length ? String(grid[ci]) : null
        if (wa(tcw, 'type') !== 'dxa' || wa(tcw, 'w') !== wantW) {
          badW.push(`${ri + 1}行${ci + 1}列=${wa(tcw, 'w')} ${wa(tcw, 'type')}`)
        }
      })
    })
    ck.add(`${tag}单元格宽 tcW = 列宽（dxa）`, '全部一致', badW.length ? badW.slice(0, 5).join('；') : '全部一致', !badW.length)
    if (grid.length > 1 && new Set(grid).size === 1 && new Set(expect).size !== 1) {
      ck.add(`${tag}列宽不全等`, '不全等', `全等 ${grid[0]}`, false)
    }
    const hdr = rows.length ? kid(kid(rows[0], 'w:trPr'), 'w:tblHeader') : null
    ck.add(`${tag}表头跨页重复（首行 tblHeader）`, '有', hdr ? '有' : '无', Boolean(hdr))
    const extra = rows.slice(1).map((tr, i) => (kid(kid(tr, 'w:trPr'), 'w:tblHeader') ? i + 2 : 0)).filter(Boolean)
    ck.add(`${tag}只有首行是表头`, '首行', extra.length ? `另有第 ${extra.join(',')} 行` : '首行', !extra.length)
    const nosplit = rows.map((tr, i) => (kid(kid(tr, 'w:trPr'), 'w:cantSplit') ? 0 : i + 1)).filter(Boolean)
    ck.add(`${tag}行不跨页断开（每行 cantSplit）`, `全部 ${rows.length} 行`, nosplit.length ? `缺第 ${nosplit.join(',')} 行` : '全部', !nosplit.length)

    const n = texts.length ? Math.max(...texts.map(r => r.length)) : 0
    const longCols = Array.from({ length: n }, (_, c) => Math.max(0, ...texts.map(r => (c < r.length ? [...r[c]].length : 0))) >= Number(tb.long_text_chars))
    const badAlign = []
    rows.forEach((tr, ri) => {
      kids(tr, 'w:tc').forEach((tc, ci) => {
        const want = ri === 0 ? tb.header_align : (longCols[ci] ? 'left' : 'center')
        for (const p of kids(tc, 'w:p')) {
          const got = wa(kid(kid(p, 'w:pPr'), 'w:jc'), 'val')
          if (!(JC_EXPECT[want] || [want]).includes(got)) badAlign.push(`${ri + 1}行${ci + 1}列=${got}`)
        }
      })
    })
    ck.add(`${tag}单元格对齐（表头 ${tb.header_align}；≥${tb.long_text_chars} 字的列左对齐，其余居中）`, '全部符合', badAlign.length ? badAlign.slice(0, 5).join('；') : '全部符合', !badAlign.length)
  })
}

/**
 * 独立校验 .docx（支持文件路径或 Buffer）。
 * 返回与 verify_docx.py 一致的 { ok, rows, counts, chars? }。
 */
export async function verifyDocx(docxInput, {
  layoutPath = '',
  layoutObj = null,
  preset = '',
  mdPath = '',
  mdText = null,
  haveFonts = 'detect',
  platform = process.platform,
  signal,
} = {}) {
  const L = layoutObj ? normalizeLayout(layoutObj, preset) : await loadLayout(layoutPath, preset)
  const buf = Buffer.isBuffer(docxInput) ? docxInput : await readFile(docxInput)
  const zip = openZip(buf, { signal })
  const ck = makeChecker()

  const docRoot = parseXml((await zip.read('word/document.xml')).toString('utf8'))
  const stylesRoot = parseXml((await zip.read('word/styles.xml')).toString('utf8'))
  const relsRoot = parseXml((await zip.read('word/_rels/document.xml.rels')).toString('utf8'))
  const styles = parseStyles(stylesRoot)

  await checkPackage(zip, L, ck)

  const docEl = kid(docRoot, 'w:document')
  const body = docEl ? kid(docEl, 'w:body') : null
  if (!body) throw new Error('word/document.xml 没有 w:body，不是有效的 Word 正文')
  const sect = kid(body, 'w:sectPr')
  if (!sect) throw new Error('word/document.xml 没有节属性 w:sectPr，无法校验纸张与页边距')

  // 纸张与页边距
  const pg = L.page
  const pgsz = kid(sect, 'w:pgSz')
  ck.eq(`纸张宽（twips，${pg.width_mm}mm）`, mmToTwips(pg.width_mm), wa(pgsz, 'w'))
  ck.eq(`纸张高（twips，${pg.height_mm}mm）`, mmToTwips(pg.height_mm), wa(pgsz, 'h'))
  ck.eq('纸张方向', 'portrait', wa(pgsz, 'orient') || 'portrait')
  const mar = kid(sect, 'w:pgMar')
  for (const [side, label] of [['top', '上'], ['bottom', '下'], ['left', '左'], ['right', '右']]) {
    const mm = pg.margin_mm[side]
    ck.eq(`页边距·${label}（twips，${mm}mm）`, mmToTwips(mm), wa(mar, side))
  }

  // 段落分类
  const paras = []
  const bodyKids = kids(body)
  for (let ki = 0; ki < bodyKids.length; ki++) {
    if (signal && ki > 0 && ki % 200 === 0) await new Promise(r => setImmediate(r))
    if (signal?.aborted) throw new Error('出件已中止')
    const ch = bodyKids[ki]
    if (ch.n === 'w:p') paras.push(makePara(ch, styles))
    else if (ch.n === 'w:tbl') paras.push('TABLE')
  }
  const kinds = paras.map(p => {
    if (p === 'TABLE') return 'table'
    let k = STYLE_KIND[String(p.styleName || '').toLowerCase()] || `other:${p.styleName}`
    if (k === 'body' && !p.text.trim() && !p.hasDrawing) k = 'blank'
    return k
  })
  const latin = L.latin_font

  const checkGroup = (kind, spec, label, indentChars, lineExact = true) => {
    const ps = paras.filter((p, i) => kinds[i] === kind)
    if (!ps.length) return
    const fe = [], fa = [], fh = [], sz = [], b = [], line = [], rule = [], flc = [], fl = [], jc = []
    for (const p of ps) {
      for (const r of p.textRuns()) {
        fe.push(p.font('eastAsia', r))
        fa.push(p.font('ascii', r))
        fh.push(p.font('hAnsi', r))
        sz.push(p.rVal('sz', r))
        b.push(p.bold(r))
      }
      line.push(p.pAttr('spacing', 'line'))
      rule.push(p.pAttr('spacing', 'lineRule'))
      flc.push(p.pAttr('ind', 'firstLineChars') || '0')
      fl.push(p.pAttr('ind', 'firstLine') || '0')
      jc.push(p.pAttr('jc', 'val'))
    }
    const n = ps.length
    ck.eq(`${label}字体（中文，${n} 段）`, spec.font, uniform(fe))
    ck.eq(`${label}字号（半磅，${spec.size_pt} 磅）`, ptToHalfPoints(spec.size_pt), uniform(sz))
    ck.eq(`${label}西文字体 ascii/hAnsi`, `${latin} / ${latin}`, `${uniform(fa)} / ${uniform(fh)}`)
    if (HEADING_KINDS.includes(kind)) ck.eq(`${label}加粗`, Boolean(spec.bold), uniform(b))
    if (lineExact) {
      const lpt = spec.line_spacing_pt ?? L.body.line_spacing_pt
      ck.eq(`${label}行距（固定值 ${lpt} 磅）`, `${ptToTwips(lpt)} exact`, `${uniform(line)} ${uniform(rule)}`)
    }
    ck.eq(`${label}首行缩进（字符×100 / twips）`, `${roundHalfEven(indentChars * 100)} / ${roundHalfEven(indentChars * ptToTwips(spec.size_pt))}`, `${uniform(flc)} / ${uniform(fl)}`)
    const align = spec.align || 'left'
    const got = uniform(jc)
    ck.add(`${label}对齐`, align, got, (JC_EXPECT[align] || [align]).includes(got))
  }

  // 标题与正文层级
  const tidx = kinds.map((k, i) => (k === 'title' ? i : -1)).filter(i => i >= 0)
  ck.eq('标题段数', 1, tidx.length)
  if (tidx.length) {
    ck.eq('标题位于首段', 0, tidx[0])
    checkGroup('title', L.title, '标题', 0)
    if (L.title.blank_line_after) {
      ck.eq('标题后空一行', 'blank', tidx[0] + 1 < kinds.length ? kinds[tidx[0] + 1] : null)
    }
  }
  checkGroup('body', L.body, '正文', L.body.first_line_indent_chars)
  checkGroup('h1', L.heading1, '一级标题', L.heading1.first_line_indent_chars)
  checkGroup('h2', L.heading2, '二级标题', L.heading2.first_line_indent_chars)
  checkGroup('h3', L.heading3, '三级标题', L.heading3.first_line_indent_chars)

  // styles.xml 层标题加粗与 keepNext
  for (const [sid, key, label] of [['Title', 'title', '标题'], ['Heading1', 'heading1', '一级标题'], ['Heading2', 'heading2', '二级标题'], ['Heading3', 'heading3', '三级标题']]) {
    const stEl = styles.byId.get(sid)
    if (!stEl) continue
    const bEl = kid(kid(stEl, 'w:rPr'), 'w:b')
    const sb = bEl !== null && !['0', 'false', 'off'].includes(wa(bEl, 'val') ?? '1')
    ck.eq(`${label}样式加粗（styles.xml ${sid}）`, Boolean(L[key].bold), sb)
    if (key !== 'title') {
      const kn = kid(kid(stEl, 'w:pPr'), 'w:keepNext') !== null
      ck.eq(`${label}与下段同页 keepNext（编辑标记小黑块）`, Boolean(L[key].keep_with_next), kn)
    }
  }

  // 公文要素
  const elemGroup = (kind, label, font, sizePt, align, extraCheck, line = '') => {
    const ps = paras.filter((p, i) => kinds[i] === kind)
    if (!ps.length) return
    const fe = ps.flatMap(p => p.textRuns().map(r => p.font('eastAsia', r)))
    const sz = ps.flatMap(p => p.textRuns().map(r => p.rVal('sz', r)))
    const jc = ps.map(p => p.pAttr('jc', 'val'))
    ck.eq(`${label}字体（中文，${ps.length} 段）`, font, uniform(fe))
    ck.eq(`${label}字号（半磅，${sizePt} 磅）`, ptToHalfPoints(sizePt), uniform(sz))
    const got = uniform(jc)
    ck.add(`${label}对齐`, align, got, (JC_EXPECT[align] || [align]).includes(got))
    const flc = uniform(ps.map(p => p.pAttr('ind', 'firstLineChars') || '0'))
    const fl = uniform(ps.map(p => p.pAttr('ind', 'firstLine') || '0'))
    ck.eq(`${label}首行缩进（字符×100 / twips）`, '0 / 0', `${flc} / ${fl}`)
    if (line === 'single') {
      ck.eq(`${label}行距（单倍）`, '240 auto', `${uniform(ps.map(p => p.pAttr('spacing', 'line')))} ${uniform(ps.map(p => p.pAttr('spacing', 'lineRule')))}`)
    }
    if (extraCheck) extraCheck(ps)
  }

  const tb = L.table
  elemGroup('addressee', '主送机关', L.addressee.font, L.addressee.size_pt, L.body.align, null)
  elemGroup('table_caption', '表标题', tb.caption_font, tb.caption_size_pt, 'center', ps => {
    const kn = ps.map(p => p.pprs.some(pp => pp && kid(pp, 'w:keepNext') !== null))
    ck.add('表标题与表格同页（keepNext）', true, uniform(kn), kn.every(Boolean))
    const nxtOk = kinds.every((k, i) => k !== 'table_caption' || (i + 1 < kinds.length && kinds[i + 1] === 'table'))
    ck.add('表标题紧贴表格上方', true, nxtOk, nxtOk)
  })
  elemGroup('table_note', '表注', tb.note_font, tb.note_size_pt, 'left', null, 'single')
  elemGroup('signature', '落款', L.signature.font, L.signature.size_pt, 'right', ps => {
    const n = L.signature.right_indent_chars
    const rc = uniform(ps.map(p => p.pAttr('ind', 'rightChars') || '0'))
    const rt = uniform(ps.map(p => p.pAttr('ind', 'right') || '0'))
    ck.eq(`落款右空（字符×100 / twips，${n} 字）`, `${roundHalfEven(n * 100)} / ${roundHalfEven(n * ptToTwips(L.signature.size_pt))}`, `${rc} / ${rt}`)
    const idxs = kinds.map((k, i) => (k === 'signature' ? i : -1)).filter(i => i >= 0)
    const tail = idxs.every((v, j) => v === kinds.length - idxs.length + j)
    ck.add('落款位于文末', true, tail, tail)
  }, 'single')

  // 段落无 numPr
  const nump = paras.filter(p => p !== 'TABLE' && kid(kid(p.p, 'w:pPr'), 'w:numPr') !== null).map(p => p.text.slice(0, 10))
  ck.add('段落无编号 / 项目符号（numPr）', '0', nump.length ? nump.slice(0, 5).join('、') : '0', !nump.length)

  // 正文去粗体 & 表头加粗
  if (L.body.strip_bold) {
    const badB = []
    paras.forEach((p, i) => {
      const k = kinds[i]
      if (p === 'TABLE' || HEADING_KINDS.includes(k)) return
      for (const r of p.runs) {
        if (kid(r, 'w:t') !== null && p.bold(r)) badB.push(`${KIND_LABEL[k] || k}「${iterTag(r, 'w:t').map(textOf).join('').slice(0, 12)}」`)
      }
    })
    for (const tbl of kids(body, 'w:tbl')) {
      for (const tr of kids(tbl, 'w:tr').slice(1)) {
        for (const pEl of iterTag(tr, 'w:p')) {
          const pp = makePara(pEl, styles)
          for (const r of pp.runs) {
            if (kid(r, 'w:t') !== null && pp.bold(r)) badB.push(`表体「${iterTag(r, 'w:t').map(textOf).join('').slice(0, 12)}」`)
          }
        }
      }
    }
    ck.add('正文无非层级加粗（body.strip_bold）', '0 处', badB.length ? badB.slice(0, 5).join('；') : '0 处', !badB.length)
  }
  const hb = []
  for (const tbl of kids(body, 'w:tbl')) {
    const rows = kids(tbl, 'w:tr')
    if (rows.length) {
      for (const pEl of iterTag(rows[0], 'w:p')) {
        const pp = makePara(pEl, styles)
        for (const r of pp.runs) if (kid(r, 'w:t') !== null) hb.push(pp.bold(r))
      }
    }
  }
  if (hb.length) ck.eq('表头加粗', Boolean(tb.header_bold), uniform(hb))

  checkTables(body, sect, L, ck)

  // 全文西文字体
  const badLat = []
  for (const pEl of iterTag(body, 'w:p')) {
    const pp = makePara(pEl, styles)
    for (const r of pp.textRuns()) {
      if (r === null && !pp.text) continue
      for (const attr of ['ascii', 'hAnsi']) {
        const f = pp.font(attr, r)
        if (f !== latin) badLat.push(`${pp.text.slice(0, 8)}[${attr}]=${f}`)
      }
    }
  }
  ck.add('全文西文字体', latin, badLat.length ? badLat.slice(0, 5).join('；') : '全部一致', !badLat.length)

  const others = kinds.filter(k => k.startsWith('other:'))
  ck.add('无未知样式段落', '0', others.length ? others.join(',') : '0', !others.length)

  // 页脚页码
  const ft = L.footer
  if (ft.page_number) {
    const relMap = new Map(iterTag(relsRoot, 'Relationship').map(r => [r.a.Id, r.a.Target]))
    const findFooter = type => {
      const fr = kids(sect, 'w:footerReference').find(x => (wa(x, 'type') || 'default') === type)
      const rid = fr?.a?.['r:id']
      if (!rid || !relMap.has(rid)) return null
      return posix.normalize(posix.join('word', relMap.get(rid)))
    }
    const target = findFooter('default')
    ck.add('页脚已挂到节（default footerReference）', '存在', target || '无', Boolean(target))
    if (target) {
      const froot = parseXml((await zip.read(target)).toString('utf8'))
      const instr = iterTag(froot, 'w:instrText').map(textOf).join(' ')
      const simple = iterTag(froot, 'w:fldSimple').map(e => wa(e, 'instr') || '').join(' ')
      const hasPage = `${instr} ${simple}`.toUpperCase().split(/\s+/).includes('PAGE')
      ck.add('页脚 PAGE 域', 'PAGE', (instr || simple).trim() || '无', hasPage)
      const fp = iterTag(froot, 'w:p').map(p => makePara(p, styles)).find(p => iterTag(p.p, 'w:instrText').length || iterTag(p.p, 'w:fldSimple').length)
      if (fp) {
        const jcv = fp.pAttr('jc', 'val')
        const wantJc = ft.odd_even ? 'right' : ft.align
        ck.add(`页码对齐${ft.odd_even ? '（单页）' : ''}`, wantJc, jcv, (JC_EXPECT[wantJc] || [wantJc]).includes(jcv))
        ck.eq('页码字号（半磅）', ptToHalfPoints(ft.size_pt), fp.rVal('sz'))
        ck.eq('页码字体', ft.font, fp.font('eastAsia'))
        const shown = iterTag(fp.p, 'w:t').map(textOf).join('')
        ck.eq('页码格式（footer.format，域结果按第 1 页）', String(ft.format).replace('{PAGE}', '1'), shown)
      }
      const odd = zip.has('word/settings.xml') && (await zip.read('word/settings.xml')).toString('utf8').includes('evenAndOddHeaders')
      ck.eq('奇偶页不同页脚（evenAndOddHeaders）', Boolean(ft.odd_even), odd)
      if (ft.odd_even) {
        const etarget = findFooter('even')
        ck.add('双页页脚已挂到节（even footerReference）', '存在', etarget || '无', Boolean(etarget))
        if (etarget) {
          const eroot = parseXml((await zip.read(etarget)).toString('utf8'))
          const ep = iterTag(eroot, 'w:p').map(p => makePara(p, styles)).find(p => iterTag(p.p, 'w:instrText').length)
          const ejc = ep ? ep.pAttr('jc', 'val') : null
          ck.add('页码对齐（双页）', 'left', ejc, JC_EXPECT.left.includes(ejc))
          const etext = ep ? iterTag(ep.p, 'w:t').map(textOf).join('') : ''
          ck.eq('双页页码格式', String(ft.format).replace('{PAGE}', '1'), etext)
        }
      }
    }
  }

  // 段落数与逐字保真
  const counts = {}
  for (const k of kinds) counts[k] = (counts[k] || 0) + 1
  const result = { counts }
  const sourceMd = mdText !== null && mdText !== undefined ? String(mdText) : (mdPath ? await readFile(mdPath, 'utf8') : null)
  if (sourceMd !== null) {
    const { blocks } = parseMarkdown(sourceMd)
    const exp = {}
    for (const b of blocks) exp[b.kind] = (exp[b.kind] || 0) + 1
    if (L.title.blank_line_after && exp.title) exp.blank = 1
    for (const k of [...new Set([...Object.keys(exp), ...Object.keys(counts)])].sort()) {
      ck.eq(`段落数·${KIND_LABEL[k] || k}`, exp[k] || 0, counts[k] || 0)
    }
    ck.eq('段落数·合计（含表格）', Object.values(exp).reduce((a, b) => a + b, 0), kinds.length)

    const want = squash(visibleTextIndependent(sourceMd))
    const pieces = []
    for (const pEl of iterTag(body, 'w:p')) {
      let ts = iterTag(pEl, 'w:t').map(textOf)
      const psEl = kid(kid(pEl, 'w:pPr'), 'w:pStyle')
      if (L.list.bullet === 'dot' && psEl && String(styles.nameOf.get(wa(psEl, 'val')) || '').toLowerCase() === 'list bullet' && ts.length && ts[0] === BULLET_DOT) {
        ts = ts.slice(1)
      }
      pieces.push(...ts)
    }
    const got = squash(pieces.join(''))
    ck.add('正文逐字一致（去空白）', `${want.length} 字`, `${got.length} 字`, want === got)
    const dw = digitRuns(want), dg = digitRuns(got)
    const eqDigits = dw.length === dg.length && dw.every((v, i) => v === dg[i])
    ck.add(`数字串一致（${dw.length} 处）`, dw.slice(0, 6).join(' ') + (dw.length > 6 ? ' …' : ''), eqDigits ? '一致' : dg.slice(0, 6).join(' '), eqDigits)
    result.chars = { md: want.length, docx: got.length }
  } else {
    ck.add('段落数（未给 --md，只统计）', '-', JSON.stringify(counts), true)
  }

  // 本机字体检测（只告警 WARN）
  const have = haveFonts === 'detect' ? (await detectFonts({ platform })).families : haveFonts
  if (have === null) {
    ck.add('本机字体检测', '可检测', '没有 fc-list，系统字体目录也读不到，未检测', false, 'WARN')
  } else {
    const rep = fontReport(L, have)
    const miss = rep.filter(r => !r.installed).map(r => (r.preview ? `${r.name}（本机预览可用 ${r.preview} 替代）` : `${r.name}（无可用替代）`))
    ck.add('本机已装版式字体', '全部已装', miss.length ? `缺：${miss.join('、')}` : '全部已装', !miss.length, 'WARN')
  }

  result.rows = ck.rows
  result.ok = ck.failed().length === 0
  return result
}
