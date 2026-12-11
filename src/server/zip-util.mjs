// 共享 ZIP 与极简 XML 工具：供文档转换（convert.mjs）、纯 Node 出件（docx-gen.mjs）与 XML 校验（docx-verify.mjs）复用。
import { inflateRaw, deflateRawSync, crc32 } from 'node:zlib'
import { promisify } from 'node:util'

const inflateRawAsync = promisify(inflateRaw)

/** 解压后单个 zip 部件的上限：防 zip 炸弹（1.4MB 的原件解出 64MB 已远超正常文档）。 */
export const ZIP_PART_MAX = 64 * 1024 * 1024

const abortError = () => { const e = new Error('转换已中止'); e.name = 'AbortError'; return e }
const checkAbort = signal => { if (signal?.aborted) throw abortError() }

// ---------------------------------------------------------------- ZIP 读取
/**
 * 读 zip 中央目录，返回 { names, has, entries, read(name) → Promise<Buffer> }。
 * 只支持存储（0）与 deflate（8）；加密或结构损坏抛中文错误。read 解压异步进行，中止时尽快抛出。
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
    const modTime = buf.readUInt16LE(p + 12)
    const modDate = buf.readUInt16LE(p + 14)
    const csize = buf.readUInt32LE(p + 20)
    const usize = buf.readUInt32LE(p + 24)
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nlen)
    entries.set(name, { flags, method, modTime, modDate, csize, usize, local })
    p += 46 + nlen + xlen + clen
  }
  return {
    names: [...entries.keys()],
    has: name => entries.has(name),
    stat: name => entries.get(name) || null,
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

// ---------------------------------------------------------------- 确定性 ZIP 打包
/** DOS 固定时间戳：1980-01-01 00:00:00（与 md2docx.py deterministic_bytes 对齐）。 */
export const ZIP_FIXED_DOS_TIME = 0x0000
export const ZIP_FIXED_DOS_DATE = 0x0021 // ((1980 - 1980) << 9) | (1 << 5) | 1

/**
 * 确定性 ZIP 打包：固定时间戳 1980-01-01 00:00:00、固定权限 0644、DEFLATE 压缩、UTF-8 文件名。
 * entries: [{ name: string, data: Buffer | Uint8Array | string }]，保持输入顺序；同输入逐字节一致。
 */
export function buildDeterministicZip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, 'utf8')
    const raw = typeof item.data === 'string' ? Buffer.from(item.data, 'utf8') : Buffer.from(item.data)
    const compressed = deflateRawSync(raw, { level: 6 })
    const crc = crc32(raw) >>> 0
    const flags = 0x0800 // UTF-8
    const method = 8 // DEFLATE

    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(20, 4)
    lh.writeUInt16LE(flags, 6)
    lh.writeUInt16LE(method, 8)
    lh.writeUInt16LE(ZIP_FIXED_DOS_TIME, 10)
    lh.writeUInt16LE(ZIP_FIXED_DOS_DATE, 12)
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(compressed.length, 18)
    lh.writeUInt32LE(raw.length, 22)
    lh.writeUInt16LE(nameBuf.length, 26)
    lh.writeUInt16LE(0, 28)

    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt16LE((3 << 8) | 20, 4) // Unix + 2.0
    ch.writeUInt16LE(20, 6)
    ch.writeUInt16LE(flags, 8)
    ch.writeUInt16LE(method, 10)
    ch.writeUInt16LE(ZIP_FIXED_DOS_TIME, 12)
    ch.writeUInt16LE(ZIP_FIXED_DOS_DATE, 14)
    ch.writeUInt32LE(crc, 16)
    ch.writeUInt32LE(compressed.length, 20)
    ch.writeUInt32LE(raw.length, 24)
    ch.writeUInt16LE(nameBuf.length, 28)
    ch.writeUInt16LE(0, 30)
    ch.writeUInt16LE(0, 32)
    ch.writeUInt16LE(0, 34)
    ch.writeUInt16LE(0, 36)
    ch.writeUInt32LE((0o644 << 16) >>> 0, 38)
    ch.writeUInt32LE(offset, 42)

    locals.push(lh, nameBuf, compressed)
    centrals.push(ch, nameBuf)
    offset += 30 + nameBuf.length + compressed.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...locals, cd, eocd])
}

// ---------------------------------------------------------------- XML 极简解析与转义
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

/** 剥离 XML 1.0 非法控制字符并做属性/文本实体转义。 */
export function escapeXml(s) {
  return String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
