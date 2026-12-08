#!/usr/bin/env node
// 公开包检查与导出（#61）。只读检查本仓库「要公开的那部分文件」有没有个人信息与密钥，或把这部分复制成一棵干净的公开树。
//
//   node scripts/pack-public.mjs --check [--json] [--terms <词表文件>]
//   node scripts/pack-public.mjs --out <空目录> [--terms <词表文件>]
//
// - 公开范围 = 仓库里的文件（有 .git 时取 `git ls-files -co --exclude-standard`，没有就遍历目录）减去 EXCLUDE_RULES：
//   内部开发证据 docs/evidence/、依赖 node_modules/、.git/、.env 与 .env.*、*.log、开发用 .agents/ 与 .hermes/、.DS_Store。
//   本地仓库里的这些文件一个都不删，只是不进公开包。
// - 检查项：① 本机用户目录（当前机器的 HOME 与 /Users/<名>、/home/<名>、C:\Users\<名>，示例名放行）；
//   ② 密钥形态（sk-…、ghp_…、xox…、AKIA…、Dify app-…、私钥块、长 Bearer 令牌、JWT）；③ 私有字样：
//   通用词表 PLAIN_TERMS 原样比对，个人标识（姓名、私有域名、内网主机等）只存 SHA-256 前 16 位（HASHED_*），
//   脚本里不出现原文；④ --terms 或环境变量 GONGWEN_PRIVATE_TERMS 指向的本地词表（一行一个词，不进仓库）。
// - Office / OpenDocument 文件（zip 容器）逐个解开条目再查（作者等元数据也在里面）；其他二进制按 latin1 与 UTF-16LE（奇偶两种对齐）读法查。
// - --out 先跑同一遍检查，有命中就拒绝导出；目标必须在仓库外且为空目录（或不存在）。导出后写一份 PUBLIC_MANIFEST.txt（文件清单 + sha256）。
// 退出码：0 通过；1 有命中；2 用法错误或目标不合规。
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, copyFile, writeFile, stat } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

/** 不进公开包的路径（相对仓库根，`/` 分隔）。目录以 `/` 结尾，`*` 只匹配一段文件名。 */
export const EXCLUDE_RULES = ['docs/evidence/', 'node_modules/', '.git/', '.agents/', '.hermes/', '.env', '.env.*', '*.log', '.DS_Store']

/** 通用私有字样（公开插件里不该再出现的旧称），原样比对。 */
// 写成转义，免得本脚本自己命中自己（依次是早期私有知识库名、同步盘名的中文与拼音、自用标注）。
export const PLAIN_TERMS = ['\u5c55\u667a\u5e93', '\u575a\u679c\u4e91', 'jianguo' + 'yun', '\u7eaf\u81ea\u7528']

/** 个人标识的 SHA-256 前 16 位（小写后算）：ASCII 词按 [A-Za-z0-9]+ 切词比对，中文按连续汉字滑窗比对，IP 按完整点分四段比对。 */
export const HASHED_TOKENS = ['4bff8bdfe03d9645', 'b2c2209a98059467', '307784d323640f5f', 'a522822e2aad5e7e', '8a88fbb234ec0452']
export const HASHED_CJK = [{ len: 3, h: 'b23f50f1982ea44f' }, { len: 3, h: 'f1a085d3fd2e3004' }, { len: 7, h: '8b729e19c52a6d2f' }, { len: 4, h: '7e0602361c618c11' }]
export const HASHED_IPS = ['369c77ad3efc57b2', '2df53811907d3adb', 'be3d4d7df23f0b05', '482f81d06a43f682']

/** 文档与测试里用作示例的用户目录名，不算泄露。 */
export const EXAMPLE_USERS = new Set(['u', 'user', 'me', 'you', 'name', 'example', 'demo', 'test', 'runner', 'username', 'xxx'])

const SECRET_RES = [
  ['OpenAI 类密钥', /\bsk-[A-Za-z0-9_-]{20,}/g],
  ['GitHub 令牌', /\bgh[pousr]_[A-Za-z0-9]{30,}/g],
  ['Slack 令牌', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['AWS 访问键', /\bAKIA[0-9A-Z]{16}\b/g],
  ['Dify API Key', /\bapp-[A-Za-z0-9]{20,}/g],
  ['私钥', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['Bearer 令牌', /\bBearer\s+[A-Za-z0-9._~+/-]{32,}/g],
  ['JWT', /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/g],
]

/**
 * 内部工程痕（#62）：开发者本机的研发流程名、取证脚本、事故记录、看板实体 ID、个人邮箱域名。
 * 写成转义 / 拼接，免得本脚本自己命中自己。实体 ID 的 8 位十六进制全为同一字符（如 00000000、aaaaaaaa）视为占位放行。
 */
export const INTERNAL_RES = [
  ['内部服务名', new RegExp('\\bekko' + '-todo\\b', 'g')],
  ['内部取证脚本', new RegExp('isolated' + '_host', 'g')],
  ['内部事故记录', new RegExp('事故' + '处置', 'g')],
  ['内部实体 ID', new RegExp('\\b(?:proj|agent|reviewer|chief|td|topic)-([0-9a-f]{8})\\b', 'g'), m => !/^(.)\1{7}$/.test(m[1])],
  ['个人邮箱', new RegExp('[A-Za-z0-9._%+-]+@' + 'gmail\\.com', 'gi')],
]

const h16 = s => createHash('sha256').update(s.toLowerCase()).digest('hex').slice(0, 16)
const posix = p => p.split(sep).join('/')

/** 一条排除规则是否命中：目录规则不含 `/` 时任一层同名目录都算（如嵌套的 node_modules/），含 `/` 时只认仓库根下那条路径。 */
export function matchRule(rel, rule) {
  const p = posix(rel), parts = p.split('/')
  if (rule.endsWith('/')) { const d = rule.slice(0, -1); return p.startsWith(rule) || (!d.includes('/') && parts.slice(0, -1).includes(d)) }
  return new RegExp('^' + rule.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$').test(parts[parts.length - 1])
}
export const isExcluded = rel => EXCLUDE_RULES.some(r => matchRule(rel, r))

function lineOf(text, index) { let n = 1; for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n }

/** 文本里的命中：[{kind, line, what}]。what 只写类别或已知的公开词，个人标识写「个人标识（已哈希）」，不回显原文。 */
export function scanText(text, opts = {}) {
  const out = []
  const add = (kind, index, what) => out.push({ kind, line: lineOf(text, index), what })
  const home = opts.home === undefined ? homedir() : opts.home
  const user = opts.user === undefined ? safeUser() : opts.user
  if (home && home.length > 3) for (let i = text.indexOf(home); i >= 0; i = text.indexOf(home, i + 1)) add('本机目录', i, '当前用户的 HOME 路径')
  for (const m of text.matchAll(/(?:\/Users\/|\/home\/|[A-Za-z]:\\\\?Users\\\\?)([A-Za-z0-9._-]+)/g)) {
    const name = m[1]
    if (EXAMPLE_USERS.has(name.toLowerCase()) || name.startsWith('.') || /^(Shared|Documents|Library)$/.test(name)) continue
    if (user && name === user && home && text.startsWith(home, m.index)) continue // 已在上面按 HOME 记过
    add('本机目录', m.index, '用户目录 ' + (name === user ? '（当前用户）' : name))
  }
  for (const [label, re] of SECRET_RES) for (const m of text.matchAll(re)) add('密钥', m.index, label)
  for (const [label, re, keep] of INTERNAL_RES) for (const m of text.matchAll(re)) if (!keep || keep(m)) add('内部痕迹', m.index, label)
  for (const t of [...PLAIN_TERMS, ...(opts.terms || [])]) { if (!t) continue; for (let i = text.indexOf(t); i >= 0; i = text.indexOf(t, i + t.length)) add('私有字样', i, opts.terms?.includes(t) && !PLAIN_TERMS.includes(t) ? '本地词表命中' : t) }
  const tok = new Set(HASHED_TOKENS)
  for (const m of text.matchAll(/[A-Za-z0-9]+/g)) if (m[0].length >= 4 && tok.has(h16(m[0]))) add('私有字样', m.index, '个人标识（已哈希）')
  const lens = [...new Set(HASHED_CJK.map(x => x.len))], cjk = new Set(HASHED_CJK.map(x => x.h))
  for (const m of text.matchAll(/[\u4e00-\u9fff]+/g)) {
    const run = m[0]
    for (const L of lens) for (let i = 0; i + L <= run.length; i++) if (cjk.has(h16(run.slice(i, i + L)))) add('私有字样', m.index + i, '个人标识（已哈希）')
  }
  const ips = new Set(HASHED_IPS)
  for (const m of text.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)) if (ips.has(h16(m[0]))) add('私有字样', m.index, '私有主机地址（已哈希）')
  return out
}

function safeUser() { try { return userInfo().username } catch { return '' } }

/** 解开 zip（docx/xlsx/pptx/odt）里的每个条目：[{name, text}]；解不开返回 null。 */
export function unzipTexts(buf) {
  const out = []
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) return null
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  for (let k = 0; k < count && p + 46 <= buf.length; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20)
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nlen)
    p += 46 + nlen + xlen + clen
    const data = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28)
    const raw = buf.subarray(data, data + csize)
    let body
    try { body = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null } catch { body = null }
    if (body) out.push({ name, text: body.toString('utf8') })
  }
  return out
}

/** 一个文件的命中；二进制标 mode。 */
export async function scanFile(abs, opts = {}) {
  const buf = await readFile(abs)
  const head = buf.subarray(0, 8192)
  if (!head.includes(0) && !(buf[0] === 0x50 && buf[1] === 0x4b)) return { mode: 'text', hits: scanText(buf.toString('utf8'), opts) }
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const entries = unzipTexts(buf)
    if (entries) return { mode: 'zip', hits: entries.flatMap(e => scanText(e.text, opts).map(x => ({ ...x, entry: e.name }))) }
  }
  // UTF-16LE 文字可能从奇数字节开始：两种对齐都读一遍
  return { mode: 'binary', hits: [...scanText(buf.toString('latin1'), opts), ...scanText(buf.toString('utf16le'), opts), ...scanText(buf.subarray(1).toString('utf16le'), opts)] }
}

async function walk(root, dir = root, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name), rel = posix(relative(root, p))
    if (e.isDirectory()) { if (!isExcluded(rel + '/x')) await walk(root, p, out) } else if (e.isFile()) out.push(rel)
  }
  return out
}

/** 仓库里的全部文件（相对路径）：有 .git 用 git，没有就遍历。 */
export async function listFiles(root) {
  if (existsSync(join(root, '.git'))) {
    try {
      const s = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '-z', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 })
      const files = []
      for (const f of s.split('\0').filter(Boolean)) if (existsSync(join(root, f))) files.push(f)
      return [...new Set(files)].sort()
    } catch { /* fall through */ }
  }
  return (await walk(root)).sort()
}

export async function readTerms(file) {
  if (!file) return []
  return (await readFile(file, 'utf8')).split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'))
}

/** 检查整棵树：{files（公开）, excluded, findings:[{file, kind, line, what, entry?}], modes}。 */
export async function checkTree(root, opts = {}) {
  const all = await listFiles(root)
  const files = [], excluded = [], findings = [], modes = { text: 0, zip: 0, binary: 0 }
  for (const f of all) (isExcluded(f) ? excluded : files).push(f)
  for (const f of files) {
    const r = await scanFile(join(root, f), opts)
    modes[r.mode]++
    for (const x of r.hits) findings.push({ file: f, ...x })
  }
  return { files, excluded, findings, modes }
}

/** 导出干净树：先检查；目标须在仓库外、为空或不存在。返回 {written, manifest}。 */
export async function exportTree(root, out, opts = {}) {
  const r = await checkTree(root, opts)
  if (r.findings.length) { const e = new Error(`公开检查有 ${r.findings.length} 处命中，没有导出`); e.code = 'findings'; e.result = r; throw e }
  const R = resolve(root), O = resolve(out)
  if (O === R || O.startsWith(R + sep)) { const e = new Error('导出目录不能在仓库里面'); e.code = 'usage'; throw e }
  if (existsSync(O) && (await readdir(O)).length) { const e = new Error('导出目录不是空的'); e.code = 'usage'; throw e }
  const lines = []
  for (const f of r.files) {
    const dst = join(O, f)
    await mkdir(dirname(dst), { recursive: true })
    await copyFile(join(R, f), dst)
    const st = await stat(dst)
    lines.push(`${createHash('sha256').update(await readFile(dst)).digest('hex')}  ${st.size}  ${f}`)
  }
  const manifest = join(O, 'PUBLIC_MANIFEST.txt')
  await writeFile(manifest, `# 公文写作台公开包清单（scripts/pack-public.mjs 生成）\n# sha256  字节  路径\n${lines.join('\n')}\n`)
  return { ...r, written: r.files.length, manifest }
}

function report(r) {
  const lines = [`公开文件 ${r.files.length} 个（文本 ${r.modes.text} / Office 压缩包 ${r.modes.zip} / 其他二进制 ${r.modes.binary}），排除 ${r.excluded.length} 个`]
  const byRule = {}
  for (const f of r.excluded) { const rule = EXCLUDE_RULES.find(x => matchRule(f, x)) || '?'; byRule[rule] = (byRule[rule] || 0) + 1 }
  lines.push('排除明细：' + Object.entries(byRule).map(([k, v]) => `${k} ${v}`).join('，'))
  if (!r.findings.length) lines.push('命中 0 处：可以公开')
  else { lines.push(`命中 ${r.findings.length} 处：`); for (const x of r.findings) lines.push(`  ${x.file}${x.entry ? '!' + x.entry : ''}:${x.line}  ${x.kind}：${x.what}`) }
  return lines.join('\n')
}

async function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const arg = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }
  const terms = [...await readTerms(arg('--terms')), ...await readTerms(process.env.GONGWEN_PRIVATE_TERMS)]
  if (argv.includes('--check')) {
    const r = await checkTree(root, { terms })
    console.log(argv.includes('--json') ? JSON.stringify({ files: r.files.length, excluded: r.excluded.length, modes: r.modes, findings: r.findings }, null, 1) : report(r))
    return r.findings.length ? 1 : 0
  }
  const out = arg('--out')
  if (out) {
    try { const r = await exportTree(root, out, { terms }); console.log(report(r) + `\n已导出到 ${resolve(out)}，清单 ${r.manifest}`); return 0 } catch (e) {
      console.error(e.result ? report(e.result) : e.message); return e.code === 'findings' ? 1 : 2
    }
  }
  console.error('用法：node scripts/pack-public.mjs --check [--json] [--terms <词表>] | --out <空目录> [--terms <词表>]')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
