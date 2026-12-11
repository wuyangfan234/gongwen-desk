// #64 内置纯 JS PDF 文字抽取（基于 unpdf / serverless pdfjs，完整打包进 dist/server.mjs，零外部 CLI 依赖）。
// 额外补齐 pdf.js 忽略的 /ActualText 标记内容（常见于无中文字体环境由 LibreOffice 生成的中文 PDF）。
import { inflateSync } from 'node:zlib'
import { getDocumentProxy } from 'unpdf'

const abortError = () => { const e = new Error('转换已中止'); e.name = 'AbortError'; return e }
const checkAbort = signal => { if (signal?.aborted) throw abortError() }

const CJK_END = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]$/
const CJK_START = /^[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/

/** PDF 十六进制串 <...> 或括号字面量 (...) → Unicode 字符串。 */
function decodePdfString(hex, lit) {
  if (hex !== undefined) {
    const clean = hex.replace(/\s+/g, '')
    const padded = clean.length % 2 ? `${clean}0` : clean
    const b = Buffer.from(padded, 'hex')
    if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
      let out = ''
      for (let i = 2; i + 1 < b.length; i += 2) out += String.fromCharCode((b[i] << 8) | b[i + 1])
      return out
    }
    return b.toString('latin1')
  }
  const s = String(lit || '')
  let out = ''
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') { out += s[i]; continue }
    const nx = s[++i]
    if (nx === undefined) break
    if (nx === 'n') out += '\n'
    else if (nx === 'r') out += '\r'
    else if (nx === 't') out += '\t'
    else if (nx === 'b') out += '\b'
    else if (nx === 'f') out += '\f'
    else if (nx === '\n') continue
    else if (nx === '\r') { if (s[i + 1] === '\n') i++; continue }
    else if (nx >= '0' && nx <= '7') {
      let oct = nx
      for (let k = 0; k < 2 && s[i + 1] >= '0' && s[i + 1] <= '7'; k++) oct += s[++i]
      out += String.fromCharCode(parseInt(oct, 8) & 0xff)
    } else out += nx
  }
  if (out.length >= 2 && out.charCodeAt(0) === 0xfe && out.charCodeAt(1) === 0xff) {
    let u = ''
    for (let i = 2; i + 1 < out.length; i += 2) u += String.fromCharCode((out.charCodeAt(i) << 8) | out.charCodeAt(i + 1))
    return u
  }
  return out
}

/** 从一段内容流中按出现顺序提取所有 BDC 操作符对应的 ActualText（没有则为 null）。 */
function parseContentStreamBdc(streamText) {
  const out = []
  // 匹配 `/Tag << ... >> BDC` 或 `/Tag /Name BDC`（支持字典里含嵌套字符串）
  const re = /\/[^\s/<>\[\]()]+[\s]*(?:<<([\s\S]*?)>>|\/[^\s/<>\[\]()]+)[\s]*BDC\b/g
  let m
  while ((m = re.exec(streamText))) {
    const dict = m[1]
    if (!dict) { out.push(null); continue }
    const am = /\/ActualText\s*(?:<([0-9A-Fa-f\s]+)>|\(((?:\\.|[^\\)])*)\))/.exec(dict)
    out.push(am ? decodePdfString(am[1], am[2]) : null)
  }
  return out
}

/**
 * 轻量级页面内容流扫描器（仅在原 PDF 含 /ActualText 时触发）：
 * 按 /Type /Page 对象的 /Contents 引用解出每页的内容流，返回 Map<pageIndex0, Array<string|null>>。
 */
function extractActualTextQueues(buf) {
  const raw = buf.toString('latin1')
  if (!raw.includes('/ActualText') && !raw.includes('/FlateDecode')) return null

  // 收集间接对象：objNum -> { dict, streamBuf }
  const objects = new Map()
  const objRe = /(?:^|[\r\n])(\d+)\s+(\d+)\s+obj\b/g
  let m
  while ((m = objRe.exec(raw))) {
    const num = Number(m[1])
    const start = m.index + m[0].length
    const endIdx = raw.indexOf('endobj', start)
    if (endIdx < 0) continue
    const body = raw.slice(start, endIdx)
    const stIdx = body.indexOf('stream')
    let dict = body
    let streamBuf = null
    if (stIdx >= 0) {
      dict = body.slice(0, stIdx)
      let sStart = stIdx + 6
      if (body[sStart] === '\r' && body[sStart + 1] === '\n') sStart += 2
      else if (body[sStart] === '\n' || body[sStart] === '\r') sStart += 1
      let sEnd = body.lastIndexOf('endstream')
      if (sEnd > sStart) {
        if (body[sEnd - 1] === '\n') sEnd--
        if (body[sEnd - 1] === '\r') sEnd--
        streamBuf = buf.subarray(start + sStart, start + sEnd)
      }
    }
    objects.set(num, { dict, streamBuf })
  }

  const inflateObj = num => {
    const o = objects.get(num)
    if (!o?.streamBuf) return ''
    if (/\/FlateDecode\b/.test(o.dict)) {
      try { return inflateSync(o.streamBuf).toString('latin1') } catch { return '' }
    }
    return o.streamBuf.toString('latin1')
  }

  // 按 /Pages 树的 /Kids 顺序遍历页面；找不到的回退按对象号顺序
  const pageNums = []
  const visited = new Set()
  const walkPages = num => {
    if (visited.has(num)) return
    visited.add(num)
    const o = objects.get(num)
    if (!o) return
    if (/\/Type\s*\/Pages\b/.test(o.dict)) {
      const km = /\/Kids\s*\[([^\]]*)\]/.exec(o.dict)
      if (km) {
        for (const r of km[1].matchAll(/(\d+)\s+\d+\s+R/g)) walkPages(Number(r[1]))
      }
    } else if (/\/Type\s*\/Page\b/.test(o.dict)) {
      pageNums.push(num)
    }
  }
  for (const [num, o] of objects) {
    if (/\/Type\s*\/Pages\b/.test(o.dict) && !/\/Parent\b/.test(o.dict)) walkPages(num)
  }
  if (!pageNums.length) {
    for (const [num, o] of objects) {
      if (/\/Type\s*\/Page\b(?!s)/.test(o.dict)) pageNums.push(num)
    }
  }

  let hasAnyActualText = false
  const perPage = new Map()
  pageNums.forEach((pNum, idx) => {
    const o = objects.get(pNum)
    if (!o) return
    const refs = []
    const arrM = /\/Contents\s*\[([^\]]*)\]/.exec(o.dict)
    if (arrM) {
      for (const r of arrM[1].matchAll(/(\d+)\s+\d+\s+R/g)) refs.push(Number(r[1]))
    } else {
      const singleM = /\/Contents\s+(\d+)\s+\d+\s+R/.exec(o.dict)
      if (singleM) refs.push(Number(singleM[1]))
    }
    const content = refs.map(inflateObj).join('\n')
    if (content.includes('/ActualText')) {
      const q = parseContentStreamBdc(content)
      if (q.some(v => v !== null)) {
        hasAnyActualText = true
        perPage.set(idx, q)
      }
    }
  })
  return hasAnyActualText ? perPage : null
}

/** 将 pdf.js 单页 getTextContent({ includeMarkedContent: true }) 的 items 重排为按行/段文本。 */
export function pageItemsToText(items, bdcQueue = null) {
  let effectiveQueue = Array.isArray(bdcQueue) ? bdcQueue : null
  if (effectiveQueue) {
    // 严格校验 BDC 标记数一致：若本页含嵌套 XObject 等导致数量不等，整页放弃 /ActualText 补齐，避免错位替换
    let propsCount = 0
    for (const it of items || []) {
      if (it.type === 'beginMarkedContentProps') propsCount++
    }
    if (propsCount !== effectiveQueue.length) effectiveQueue = null
  }
  const stack = []
  let bdcPos = 0
  const tokens = []

  for (const it of items || []) {
    if (it.type === 'beginMarkedContent') {
      stack.push({ actualText: null, emitted: false })
      continue
    }
    if (it.type === 'beginMarkedContentProps') {
      const actual = effectiveQueue && bdcPos < effectiveQueue.length ? effectiveQueue[bdcPos++] : null
      stack.push({ actualText: actual, emitted: false })
      continue
    }
    if (it.type === 'endMarkedContent') {
      stack.pop()
      continue
    }
    if (typeof it.str !== 'string') continue
    let str = it.str
    if (str !== '') {
      let activeActual = null
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].actualText !== null) { activeActual = stack[i]; break }
      }
      if (activeActual) {
        if (!activeActual.emitted) {
          str = activeActual.actualText
          activeActual.emitted = true
        } else {
          str = ''
        }
      }
    }
    const tr = Array.isArray(it.transform) ? it.transform : [12, 0, 0, 12, 0, 0]
    const fontSize = Math.max(Math.hypot(tr[0], tr[1]), Math.hypot(tr[2], tr[3]), Number(it.height) || 12)
    tokens.push({ str, x: tr[4] || 0, y: tr[5] || 0, w: Number(it.width) || 0, fontSize, hasEOL: Boolean(it.hasEOL) })
  }

  const lines = []
  let cur = ''
  let prev = null
  const flush = () => {
    const t = cur.trim()
    if (t) lines.push(t)
    cur = ''
  }

  for (const tk of tokens) {
    if (!tk.str) {
      if (tk.hasEOL && cur) { flush(); prev = null }
      continue
    }
    if (prev) {
      const dy = prev.y - tk.y
      const refSize = Math.max(prev.fontSize, tk.fontSize, 8)
      if (Math.abs(dy) > refSize * 0.45) {
        flush()
        if (dy > refSize * 1.75) lines.push('')
      } else {
        const gap = tk.x - (prev.x + prev.w)
        if (cur && !/\s$/.test(cur) && !/^\s/.test(tk.str)) {
          const bothCjk = CJK_END.test(cur) && CJK_START.test(tk.str)
          if (gap > refSize * (bothCjk ? 0.55 : 0.25)) cur += ' '
        }
      }
    }
    cur += tk.str
    prev = tk
    if (tk.hasEOL) { flush(); prev = null }
  }
  flush()
  return lines.join('\n')
}

function classifyPdfError(error) {
  const name = String(error?.name || '')
  const msg = String(error?.message || error || '')
  if (name === 'PasswordException' || /password|encrypted|No password given/i.test(msg)) {
    return new Error('PDF 文档已加密，请先取消密码保护再导入')
  }
  if (name === 'InvalidPDFException' || name === 'FormatError' || /Invalid PDF|Missing PDF/i.test(msg)) {
    return new Error('不是有效的 PDF 文档（文件已损坏或结构异常）')
  }
  return new Error(msg.slice(0, 300) || 'PDF 解析失败')
}

/**
 * 纯 JS 抽取 PDF 文字层，返回整理后的纯文本（供 convert.mjs 的 pdfTextToMarkdown 进一步成段）。
 * 加密、损坏、纯扫描无文字层均抛出清晰中文错误；支持 AbortSignal。
 */
export async function extractPdfText(buffer, { signal } = {}) {
  checkAbort(signal)
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  const head = buf.subarray(0, Math.min(buf.length, 1024)).toString('latin1')
  if (!head.includes('%PDF-')) {
    throw new Error('不是有效的 PDF 文档（文件头不对，可能已损坏或不是 PDF）')
  }

  let doc
  try {
    doc = await getDocumentProxy(new Uint8Array(buf), {
      useWorkerFetch: false,
      isEvalSupported: false,
      disableFontFace: true,
      verbosity: 0,
    })
  } catch (error) {
    if (signal?.aborted) throw abortError()
    throw classifyPdfError(error)
  }

  try {
    checkAbort(signal)
    const actualQueues = extractActualTextQueues(buf)
    const pages = []
    for (let p = 1; p <= doc.numPages; p++) {
      checkAbort(signal)
      const page = await doc.getPage(p)
      const tc = await page.getTextContent({ includeMarkedContent: true })
      const text = pageItemsToText(tc.items, actualQueues?.get(p - 1) || null)
      if (text.trim()) pages.push(text)
    }
    const joined = pages.join('\n\n').trim()
    if (!joined) {
      throw new Error('PDF 文档不含可提取的文字层（可能是纯扫描件或图片 PDF，请先 OCR 后再导入）')
    }
    return joined
  } catch (error) {
    if (error?.name === 'AbortError' || signal?.aborted) throw abortError()
    if (/PDF 文档/.test(error?.message || '')) throw error
    throw classifyPdfError(error)
  } finally {
    try { await doc.destroy() } catch { /* ignore */ }
  }
}
