// #64 内置纯 JS .doc（Word 97-2003 OLE2/CFB + MS-DOC FIB/PieceTable）文本抽取，零外部 CLI 依赖。
// 兼容常见伪装格式（.rtf 改名 .doc、Word 6/95），明确识别加密与损坏文件并抛出清晰中文错误。

const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
const ENDOFCHAIN = 0xfffffffe
const FREESECT = 0xffffffff
const MAXREGSECT = 0xfffffffa

const abortError = () => { const e = new Error('转换已中止'); e.name = 'AbortError'; return e }
const checkAbort = signal => { if (signal?.aborted) throw abortError() }

// ---------------------------------------------------------------- OLE2 / CFB 读取
function readSector(buf, secId, secSize) {
  const off = (secId + 1) * secSize
  if (off < 0 || off >= buf.length) return Buffer.alloc(0)
  return buf.subarray(off, Math.min(off + secSize, buf.length))
}

function readChain(buf, startSec, table, secSize, maxBytes = 64 * 1024 * 1024) {
  const chunks = []
  let total = 0
  let s = startSec >>> 0
  const seen = new Set()
  while (s <= MAXREGSECT && s < table.length && !seen.has(s)) {
    seen.add(s)
    const sec = readSector(buf, s, secSize)
    if (!sec.length) break
    chunks.push(sec)
    total += sec.length
    if (total >= maxBytes) break
    s = table[s] >>> 0
  }
  return Buffer.concat(chunks)
}

function readMiniChain(miniStream, startSec, miniFat, miniSize, maxBytes = 64 * 1024 * 1024) {
  const chunks = []
  let total = 0
  let s = startSec >>> 0
  const seen = new Set()
  while (s <= MAXREGSECT && s < miniFat.length && !seen.has(s)) {
    seen.add(s)
    const off = s * miniSize
    if (off >= miniStream.length) break
    const slice = miniStream.subarray(off, Math.min(off + miniSize, miniStream.length))
    chunks.push(slice)
    total += slice.length
    if (total >= maxBytes) break
    s = miniFat[s] >>> 0
  }
  return Buffer.concat(chunks)
}

/** 解析 OLE2 / CFB 复合文档，返回 { getStream(name) → Buffer|null, names }。 */
export function openOle2(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (buf.length < 512 || !buf.subarray(0, 8).equals(OLE_MAGIC)) {
    throw new Error('不是有效的 Word 97-2003（.doc）文档（文件头不对，可能已损坏或不是此格式）')
  }
  const secShift = buf.readUInt16LE(30)
  const miniShift = buf.readUInt16LE(32)
  if (secShift < 7 || secShift > 16 || miniShift < 3 || miniShift > secShift) {
    throw new Error('Word 97-2003 文档结构损坏（扇区大小非法）')
  }
  const secSize = 1 << secShift
  const miniSize = 1 << miniShift
  const dirStart = buf.readUInt32LE(48)
  const miniCutoff = buf.readUInt32LE(56)
  const miniFatStart = buf.readUInt32LE(60)
  const difatStart = buf.readUInt32LE(68)
  const difatCount = buf.readUInt32LE(72)

  // 收集 FAT 扇区编号（109 个头部项 + DIFAT 链）
  const fatSecIds = []
  for (let i = 0; i < 109; i++) {
    const id = buf.readUInt32LE(76 + i * 4)
    if (id <= MAXREGSECT) fatSecIds.push(id)
  }
  let ds = difatStart
  const seenDifat = new Set()
  const entriesPerSec = Math.floor(secSize / 4) - 1
  for (let k = 0; k < difatCount && ds <= MAXREGSECT && !seenDifat.has(ds); k++) {
    seenDifat.add(ds)
    const sec = readSector(buf, ds, secSize)
    if (sec.length < secSize) break
    for (let i = 0; i < entriesPerSec; i++) {
      const id = sec.readUInt32LE(i * 4)
      if (id <= MAXREGSECT) fatSecIds.push(id)
    }
    ds = sec.readUInt32LE(entriesPerSec * 4)
  }

  // 构建 FAT 表
  const fat = []
  for (const id of fatSecIds) {
    const sec = readSector(buf, id, secSize)
    for (let i = 0; i + 4 <= sec.length; i += 4) fat.push(sec.readUInt32LE(i))
  }
  if (!fat.length) throw new Error('Word 97-2003 文档结构损坏（缺少 FAT 分区表）')

  // 构建 MiniFAT 表
  const miniFat = []
  if (miniFatStart <= MAXREGSECT) {
    const mfBuf = readChain(buf, miniFatStart, fat, secSize)
    for (let i = 0; i + 4 <= mfBuf.length; i += 4) miniFat.push(mfBuf.readUInt32LE(i))
  }

  // 读目录扇区
  const dirBuf = readChain(buf, dirStart, fat, secSize)
  const entries = new Map()
  let rootEntry = null
  for (let off = 0; off + 128 <= dirBuf.length; off += 128) {
    const type = dirBuf[off + 66]
    if (type === 0) continue
    const nlen = Math.min(dirBuf.readUInt16LE(off + 64), 64)
    const name = nlen >= 2 ? dirBuf.subarray(off, off + nlen - 2).toString('utf16le') : ''
    const start = dirBuf.readUInt32LE(off + 116)
    const size = dirBuf.readUInt32LE(off + 120)
    const entry = { name, type, start, size }
    if (type === 5 && !rootEntry) rootEntry = entry
    if (type === 2 && name) entries.set(name.toLowerCase(), entry)
  }

  const miniStream = rootEntry && rootEntry.start <= MAXREGSECT && rootEntry.size > 0
    ? readChain(buf, rootEntry.start, fat, secSize, rootEntry.size + secSize).subarray(0, rootEntry.size)
    : Buffer.alloc(0)

  const getStream = name => {
    const e = entries.get(String(name).toLowerCase())
    if (!e || e.size === 0 || e.start === ENDOFCHAIN || e.start === FREESECT) return null
    const raw = e.size < miniCutoff && miniStream.length > 0 && miniFat.length > 0
      ? readMiniChain(miniStream, e.start, miniFat, miniSize, e.size + miniSize)
      : readChain(buf, e.start, fat, secSize, e.size + secSize)
    return raw.subarray(0, Math.min(e.size, raw.length))
  }

  return { names: [...entries.values()].map(e => e.name), getStream }
}

// ---------------------------------------------------------------- MS-DOC FIB 与 PieceTable（CLX）解析
const cp1252Decoder = new TextDecoder('windows-1252', { fatal: false })
const gbkDecoder = new TextDecoder('gb18030', { fatal: false })

function extractFromPieceTable(wordDoc, tableStream, fcClx, lcbClx, ccpText) {
  if (!tableStream || !lcbClx || fcClx + lcbClx > tableStream.length) return null
  let pos = fcClx
  const end = fcClx + lcbClx
  // 跳过 Prc 记录（类型 0x01）
  while (pos < end && tableStream[pos] === 0x01) {
    if (pos + 3 > end) return null
    const cbGrpprl = tableStream.readUInt16LE(pos + 1)
    pos += 3 + cbGrpprl
  }
  if (pos + 5 > end || tableStream[pos] !== 0x02) return null
  const lcb = tableStream.readUInt32LE(pos + 1)
  pos += 5
  if (lcb < 16 || pos + lcb > tableStream.length || (lcb - 4) % 12 !== 0) return null
  const n = (lcb - 4) / 12
  const cpBase = pos
  const pcdBase = pos + (n + 1) * 4

  const pieces = []
  let charTotal = 0
  for (let i = 0; i < n; i++) {
    const cpStart = tableStream.readUInt32LE(cpBase + i * 4)
    const cpEnd = tableStream.readUInt32LE(cpBase + (i + 1) * 4)
    const count = cpEnd - cpStart
    if (count <= 0) continue
    const fc = tableStream.readUInt32LE(pcdBase + i * 8 + 2)
    const compressed = (fc & 0x40000000) !== 0
    if (compressed) {
      const byteOff = (fc & 0x3fffffff) >>> 1
      if (byteOff < wordDoc.length) {
        const slice = wordDoc.subarray(byteOff, Math.min(byteOff + count, wordDoc.length))
        pieces.push(cp1252Decoder.decode(slice))
      }
    } else {
      const byteOff = fc & 0x3fffffff
      if (byteOff < wordDoc.length) {
        const slice = wordDoc.subarray(byteOff, Math.min(byteOff + count * 2, wordDoc.length))
        pieces.push(slice.toString('utf16le'))
      }
    }
    charTotal += count
    if (ccpText > 0 && charTotal >= ccpText) break
  }
  const full = pieces.join('')
  return ccpText > 0 && ccpText < full.length ? full.slice(0, ccpText) : full
}

/** 清理 Word 二进制正文里的域代码（\x13..\x14..\x15）与特殊控制符，还原段落与表格。 */
function cleanWordText(raw) {
  // 1. 剥离域指令：保留 \x14（结果分隔符）与 \x15（域结束）之间的可见文字，去掉 \x13..\x14 指令
  let out = ''
  const fieldStack = [] // 'instr' | 'result'
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    const code = raw.charCodeAt(i)
    if (code === 0x13) { fieldStack.push('instr'); continue }
    if (code === 0x14) { if (fieldStack.length) fieldStack[fieldStack.length - 1] = 'result'; continue }
    if (code === 0x15) { fieldStack.pop(); continue }
    if (fieldStack.includes('instr')) continue
    // 跳过内嵌对象/脚注/批注锚点
    if (code === 0x00 || code === 0x01 || code === 0x02 || code === 0x05 || code === 0x08 || code === 0x1f) continue
    out += ch
  }

  // 2. 拆段与表格（MS-DOC 表格单元格以 \x07 结束，每行末尾紧跟一个空 \x07 作为行结束标志）
  const blocks = []
  const cleanCell = s => String(s || '').replace(/[\x00-\x08\x0e-\x1f]/g, '').replace(/\t+/g, ' ').trim()
  const emitTable = rows => {
    const cleanRows = rows.filter(r => r.some(Boolean))
    if (!cleanRows.length) return
    const cols = Math.max(...cleanRows.map(r => r.length))
    if (cols <= 1) {
      for (const r of cleanRows) { const t = r.join(' ').trim(); if (t) blocks.push(t) }
      return
    }
    const fmt = s => cleanCell(s).replace(/\|/g, '\\|') || ' '
    const line = r => `| ${Array.from({ length: cols }, (_, i) => fmt(r[i])).join(' | ')} |`
    blocks.push([line(cleanRows[0]), `| ${Array(cols).fill('---').join(' | ')} |`, ...cleanRows.slice(1).map(line)].join('\n'))
  }

  for (const para of out.split(/\r\n|\r|\x0b|\x0c/)) {
    if (!para.includes('\x07')) {
      const clean = cleanCell(para).replace(/[ ]{2,}/g, ' ')
      if (clean) blocks.push(clean)
      continue
    }
    // 含 \x07 的段可能包含一整张或多行表格 + 表尾紧跟的普通段（最后一块没有尾随 \x07）
    const parts = para.split('\x07')
    const tailText = cleanCell(parts.pop())
    const rows = []
    let row = []
    let expectedCols = 0
    for (let i = 0; i < parts.length; i++) {
      const val = cleanCell(parts[i])
      if (expectedCols > 0) {
        if (row.length === expectedCols && val === '') {
          rows.push(row)
          row = []
        } else {
          row.push(val)
        }
      } else {
        // 首行以连续 \x07\x07（即非空单元后的空串）收尾，确定列数
        if (val === '' && row.length > 0) {
          expectedCols = row.length
          rows.push(row)
          row = []
        } else {
          row.push(val)
        }
      }
    }
    if (row.length) rows.push(row)
    emitTable(rows)
    if (tailText) blocks.push(tailText)
  }
  return blocks.join('\n\n')
}

/**
 * 纯 JS 抽取二进制 .doc（Word 97-2003）正文并返回 Markdown。
 * 支持 AbortSignal；遇到加密、损坏或无正文时抛出清晰中文错误。
 */
export function extractDocMarkdown(buffer, { signal } = {}) {
  checkAbort(signal)
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  const ole = openOle2(buf)
  checkAbort(signal)

  const wordDoc = ole.getStream('WordDocument')
  if (!wordDoc || wordDoc.length < 68) {
    throw new Error('不是 Word 97-2003 文档（缺少有效的 WordDocument 数据流）')
  }
  const wIdent = wordDoc.readUInt16LE(0)
  if (wIdent !== 0xa5ec && wIdent !== 0xa5dc) {
    throw new Error('不是有效的 Word 97-2003 文档（FIB 标识不匹配）')
  }
  const nFib = wordDoc.readUInt16LE(2)
  const flags = wordDoc.readUInt16LE(10)
  if ((flags & 0x0100) !== 0) {
    throw new Error('Word 97-2003 文档已加密，请先在 Word / WPS 里取消密码再导入')
  }

  let rawText = null
  if (nFib >= 0x00c1) {
    let pos = 32
    if (pos + 2 <= wordDoc.length) {
      const csw = wordDoc.readUInt16LE(pos); pos += 2 + csw * 2
      if (pos + 2 <= wordDoc.length) {
        const cslw = wordDoc.readUInt16LE(pos)
        const ccpText = cslw > 3 && pos + 2 + 16 <= wordDoc.length ? wordDoc.readInt32LE(pos + 2 + 12) : 0
        pos += 2 + cslw * 4
        if (pos + 2 <= wordDoc.length) {
          const cbRgFcLcb = wordDoc.readUInt16LE(pos)
          const clxOff = pos + 2 + 33 * 8 // FibRgFcLcb97 中 fcClx / lcbClx 为第 33 项
          if (cbRgFcLcb > 33 && clxOff + 8 <= wordDoc.length) {
            const fcClx = wordDoc.readUInt32LE(clxOff)
            const lcbClx = wordDoc.readUInt32LE(clxOff + 4)
            const tableName = (flags & 0x0200) !== 0 ? '1Table' : '0Table'
            const tableStream = ole.getStream(tableName) || ole.getStream(tableName === '1Table' ? '0Table' : '1Table')
            rawText = extractFromPieceTable(wordDoc, tableStream, fcClx, lcbClx, ccpText)
          }
        }
      }
    }
  }

  // Word 6/95 或无 CLX 表的简单 .doc 回退：读 FibBase fcMin..fcMac
  if (rawText === null) {
    const fcMin = wordDoc.readUInt32LE(24)
    const fcMac = wordDoc.readUInt32LE(28)
    if (fcMac > fcMin && fcMac <= wordDoc.length) {
      rawText = gbkDecoder.decode(wordDoc.subarray(fcMin, fcMac))
    }
  }

  checkAbort(signal)
  if (rawText === null) throw new Error('无法从 Word 97-2003 文档解析文本表（可能已损坏或格式不受支持）')
  const md = cleanWordText(rawText).trim()
  if (!md) throw new Error('Word 97-2003 文档没有可提取的正文内容')
  return `${md}\n`
}
