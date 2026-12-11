// #64 跨平台纯 Node 字体检测：不依赖 Python，也不强依赖 fc-list。
// 策略与 scripts/export/gw_common.py 一致：扫描系统/用户字体目录读 SFNT name 表（nameID 1/16，
// 支持 .ttf/.otf/.ttc/.otc 及各语言族名），并集可选的 fc-list 与 Windows 注册表 Fonts 键。
import { execFile } from 'node:child_process'
import { openSync, readSync, closeSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, delimiter, isAbsolute } from 'node:path'

export const FONT_EXTS = ['.ttf', '.otf', '.ttc', '.otc']
export const FONT_SCAN_MAX = 20000

const MAC_ENCODINGS = { 0: 'macintosh', 1: 'shift_jis', 2: 'big5', 3: 'euc-kr', 25: 'gbk' }

function findExecutable(cmd, { searchPath, platform = process.platform } = {}) {
  if (isAbsolute(cmd)) { try { return statSync(cmd).isFile() ? cmd : '' } catch { return '' } }
  const path = searchPath ?? process.env.PATH ?? ''
  const exts = platform === 'win32' ? ['', ...(process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean).map(e => e.toLowerCase())] : ['']
  for (const dir of String(path).split(platform === 'win32' ? ';' : delimiter).filter(Boolean)) {
    for (const e of exts) {
      const p = join(dir, cmd + e)
      try { if (statSync(p).isFile()) return p } catch { /* next */ }
    }
  }
  return ''
}

/** 各平台的系统 / 用户字体目录（与 gw_common.py font_dirs 对齐）。 */
export function fontDirs({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (platform.startsWith('win')) {
    const windir = env.WINDIR || env.SystemRoot || 'C:\\Windows'
    const dirs = [join(windir, 'Fonts')]
    if (env.LOCALAPPDATA) dirs.push(join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'))
    return dirs
  }
  if (platform === 'darwin') {
    const dirs = ['/System/Library/Fonts', '/Library/Fonts', join(home, 'Library', 'Fonts'), '/Network/Library/Fonts']
    const assets = '/System/Library/AssetsV2'
    try {
      const items = readdirSync(assets).filter(d => d.startsWith('com_apple_MobileAsset_Font')).sort()
      for (const d of items) dirs.push(join(assets, d))
    } catch { /* ignore */ }
    return dirs
  }
  const xdg = env.XDG_DATA_HOME || join(home, '.local', 'share')
  return ['/usr/share/fonts', '/usr/local/share/fonts', join(xdg, 'fonts'), join(home, '.fonts')]
}

function decodeUtf16Be(buf) {
  let out = ''
  for (let i = 0; i + 1 < buf.length; i += 2) {
    const code = (buf[i] << 8) | buf[i + 1]
    if (code !== 0) out += String.fromCharCode(code)
  }
  return out
}

function decodeMacName(buf, eid) {
  const enc = MAC_ENCODINGS[eid]
  if (!enc) return ''
  try {
    return new TextDecoder(enc, { fatal: false }).decode(buf).replace(/\0/g, '')
  } catch {
    return eid === 0 ? buf.toString('latin1').replace(/\0/g, '') : ''
  }
}

function sfntNames(rd, base) {
  const names = new Set()
  const head = rd(base, 12)
  if (head.length < 12) return names
  const numTables = Math.min(head.readUInt16BE(4), 512)
  const recs = rd(base + 12, 16 * numTables)
  for (let i = 0; i + 16 <= recs.length; i += 16) {
    if (recs.toString('ascii', i, i + 4) !== 'name') continue
    const off = recs.readUInt32BE(i + 8)
    const length = Math.min(recs.readUInt32BE(i + 12), 1 << 20)
    const tbl = rd(off, length)
    if (tbl.length < 6) break
    const count = tbl.readUInt16BE(2)
    const strOff = tbl.readUInt16BE(4)
    for (let j = 0; j < count; j++) {
      const r = 6 + 12 * j
      if (r + 12 > tbl.length) break
      const pid = tbl.readUInt16BE(r)
      const eid = tbl.readUInt16BE(r + 2)
      const nid = tbl.readUInt16BE(r + 6)
      const ln = tbl.readUInt16BE(r + 8)
      const so = tbl.readUInt16BE(r + 10)
      if (nid !== 1 && nid !== 16) continue
      const start = strOff + so
      if (start < 0 || start + ln > tbl.length) continue
      const raw = tbl.subarray(start, start + ln)
      let s = ''
      if (pid === 0 || pid === 3) s = decodeUtf16Be(raw)
      else if (pid === 1) s = decodeMacName(raw, eid)
      s = s.replace(/\0/g, '').trim()
      if (s) names.add(s)
    }
    break
  }
  return names
}

/** 读一个字体文件（.ttf/.otf/.ttc/.otc）的全部族名（nameID 1/16，含中英文各语言版本）；按需读文件头与 name 表。 */
export function fontFileFamilies(filePath) {
  let fd
  try { fd = openSync(filePath, 'r') } catch { return new Set() }
  try {
    const rd = (off, n) => {
      if (off < 0 || n <= 0) return Buffer.alloc(0)
      const buf = Buffer.allocUnsafe(n)
      const got = readSync(fd, buf, 0, n, off)
      return got === n ? buf : buf.subarray(0, got)
    }
    const tag = rd(0, 12)
    if (tag.length < 12) return new Set()
    const magic = tag.toString('latin1', 0, 4)
    if (magic === 'ttcf') {
      const n = Math.min(tag.readUInt32BE(8), 64)
      const offs = rd(12, 4 * n)
      const names = new Set()
      for (let i = 0; i + 4 <= offs.length; i += 4) {
        for (const name of sfntNames(rd, offs.readUInt32BE(i))) names.add(name)
      }
      return names
    }
    if (magic === '\x00\x01\x00\x00' || magic === 'OTTO' || magic === 'true' || magic === 'typ1') {
      return sfntNames(rd, 0)
    }
    return new Set()
  } catch {
    return new Set()
  } finally {
    try { closeSync(fd) } catch { /* ignore */ }
  }
}

/** 递归扫描若干目录里的字体文件，返回 { names: Set|null, count: number }。目录都不存在时 names=null。 */
export function scanFontFamilies(dirs, limit = FONT_SCAN_MAX) {
  const names = new Set()
  let count = 0
  let anyDir = false
  const walk = dir => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const ent of entries) {
      if (count >= limit) return
      const full = join(dir, ent.name)
      if (ent.isDirectory()) {
        walk(full)
      } else if (ent.isFile() || ent.isSymbolicLink()) {
        const lower = ent.name.toLowerCase()
        if (!FONT_EXTS.some(ext => lower.endsWith(ext))) continue
        count += 1
        if (count > limit) return
        for (const fam of fontFileFamilies(full)) names.add(fam)
      }
    }
  }
  for (const d of dirs || []) {
    try { if (!statSync(d).isDirectory()) continue } catch { continue }
    anyDir = true
    walk(d)
    if (count >= limit) break
  }
  return { names: anyDir ? names : null, count }
}

/** 可选调用 fc-list 补充族名；没有 fc-list 或失败返回 null。 */
export function fcListFamilies({ searchPath, platform = process.platform, timeout = 15000 } = {}) {
  const fc = findExecutable('fc-list', { searchPath, platform })
  if (!fc) return Promise.resolve(null)
  return new Promise(resolve => {
    execFile(fc, [':', 'family'], { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve(null)
      const names = new Set()
      for (const line of String(stdout || '').split(/\r?\n/)) {
        for (const part of line.split(/(?<!\\),/)) {
          const clean = part.replace(/\\/g, '').trim()
          if (clean) names.add(clean)
        }
      }
      resolve(names)
    })
  })
}

/** Windows 注册表 Fonts 键补充族名（仅 win32）；其他平台返回空集合。 */
export function windowsRegistryFamilies({ platform = process.platform, timeout = 10000 } = {}) {
  if (!platform.startsWith('win')) return Promise.resolve(new Set())
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
    'HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
  ]
  return Promise.all(keys.map(k => new Promise(resolve => {
    execFile('reg', ['query', k], { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve([])
      const out = []
      for (const line of String(stdout || '').split(/\r?\n/)) {
        const m = /^\s+(.+?)\s+REG_\w+\s+/.exec(line)
        if (!m) continue
        const label = m[1].replace(/\s*\((TrueType|OpenType|All res)\)\s*$/i, '')
        for (const part of label.split('&')) {
          const t = part.trim()
          if (t) out.push(t)
        }
      }
      resolve(out)
    })
  }))).then(lists => new Set(lists.flat()))
}

/**
 * 本机字体检测：返回 { families: Set|null, method: string }。
 * 优先保证纯 Node 字体目录扫描可用（不强依赖 fc-list），若本机装了 fc-list 或在 Windows 注册表有记录则取并集。
 */
export async function detectFonts({ platform = process.platform, dirs, useFc = true, searchPath, env = process.env, home = homedir() } = {}) {
  const methods = []
  const have = new Set()
  if (useFc) {
    const fc = await fcListFamilies({ searchPath, platform })
    if (fc !== null) {
      for (const n of fc) have.add(n)
      methods.push('fc-list')
    }
  }
  const targetDirs = dirs !== undefined ? dirs : fontDirs({ platform, env, home })
  const scanned = scanFontFamilies(targetDirs)
  if (scanned.names !== null) {
    for (const n of scanned.names) have.add(n)
    methods.push(`扫描字体目录（${scanned.count} 个文件）`)
  }
  if (platform.startsWith('win') && dirs === undefined) {
    const reg = await windowsRegistryFamilies({ platform })
    if (reg.size) {
      for (const n of reg) have.add(n)
      methods.push('注册表')
    }
  }
  if (!methods.length) return { families: null, method: '' }
  return { families: have, method: methods.join(' + ') }
}

/** 缺公文字体时的中文指引（与 gw_common.py font_install_hint 对齐）。 */
export function fontInstallHint(platform = process.platform) {
  const how = platform.startsWith('win')
    ? 'Windows：右键字体文件选「为所有用户安装」'
    : platform === 'darwin'
      ? 'macOS：双击字体文件，在「字体册」里点「安装」'
      : 'Linux：把字体文件复制到 ~/.local/share/fonts，再运行 fc-cache -f'
  return `正式件仍按 GB/T 9704 写规定字体名，装了这些字体的电脑打开即显示正确；要在本机看准版式，可勾选「本机预览版」按字体回退表替代，或从单位/字体厂商的正版渠道取得字体文件后安装（${how}），装好后重新导出。`
}
