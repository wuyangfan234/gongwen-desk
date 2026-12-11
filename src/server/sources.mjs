// #24 第 4 期：数据源登记、令牌、稿件来源清单与起草前检索（设计文档 §7.1–§7.4、§3.4）。
//
// 存放位置（docs/CONTRACTS.md「知识底座」）：
// - 全局登记：稿件仓库根 sources.yaml（与 roles.yaml、presets/ 同一处，随仓库提交）。不存在时按出厂登记（sources-core defaultSources）读，
//   不建文件、不提交；第一次在设置页保存才写入并提交「更新数据源配置」。保存只写已知字段，同 ID 条目的其他键原样保留。
// - 令牌 / API Key（MCP 数据源与 #59 HTTP 知识库）：插件私有目录 ctx.paths.dataDir/source-secrets.json（0600）。绝不写进稿件仓库、不进提交、不进日志、不经 RPC 回传（只回「已配置」）。
// - 索引：ctx.paths.dataDir/index/<数据源 ID>.sqlite（fts.mjs）。
// - 稿件来源清单：docs/YYYY/MM/<id>/sources.yaml，起草/润色运行实际带入的条目按 type+path+locator 去重追加并提交。

import { readFile, writeFile, rename, mkdir, readdir, stat, lstat, realpath, chmod } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve, dirname, parse, relative, isAbsolute, sep } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import YAML from 'yaml'
import { DeskError } from './repo.mjs'
import { normalizeSources, checkSourceRows, mergeRecords, SOURCES_FILE, RECORD_TYPE, TYPE_LABEL, MATERIAL_PICK, snippetAround, SNIPPET_MAX, extractTerms, excludeList, excludedBy, globToRegExp, LIMITS, DEFAULT_INCLUDE, COMMON_DOC_INCLUDES, SEARCH_TYPES, EXCLUDE_TYPES, mcpFields, httpKbFields } from './sources-core.mjs'
import { SKIP_DIR } from './fts.mjs'
import { PREFETCH_TIMEOUT_MS } from './zzk.mjs'

/** 起草前资料检索的总时限（含所有数据源）：超了的数据源标「检索超时」，不串行等每个数据源各自的超时。 */
export const MATERIALS_DEADLINE_MS = 25000
export const SOURCES_UNREADABLE = '本稿 sources.yaml 无法解析，本次未记录来源'
/** #65 目录浏览默认/最大返回子目录条数，以及当前目录与子目录的浅层文档扫描上限（防阻塞宿主主线程）。 */
export const BROWSE_DEFAULT_LIMIT = 100
export const BROWSE_MAX_LIMIT = 200
export const BROWSE_FILE_SCAN_CAP = 500
export const BROWSE_SUB_SCAN_CAP = 200

const SHORTCUT_DEFS = [
  { label: '主目录', sub: '' },
  { label: '文稿', sub: 'Documents' },
  { label: '桌面', sub: 'Desktop' },
  { label: '下载', sub: 'Downloads' },
]
function toDisplayPath(abs, homeAbs, homeReal) {
  for (const base of [homeReal, homeAbs]) {
    if (!base) continue
    if (abs === base) return '~'
    if (abs.startsWith(base + sep)) return `~/${abs.slice(base.length + 1).split(sep).join('/')}`
  }
  return abs
}
function ancestorSet(paths) {
  const set = new Set()
  for (const p of paths) {
    if (!p) continue
    let cur = resolve(p)
    while (cur && !set.has(cur)) {
      set.add(cur)
      const up = dirname(cur)
      if (up === cur) break
      cur = up
    }
  }
  return set
}
async function safeRealpath(p) {
  try { return await realpath(p) } catch { return resolve(p) }
}
function isSubpath(base, target) {
  const diff = relative(base, target)
  return Boolean(diff) && !diff.startsWith('..') && !diff.split(sep).includes('..') && !isAbsolute(diff)
}
function mapFsError(error, fallback) {
  const code = error?.code
  if (code === 'ENOENT') return new DeskError('not_found', '文件夹不存在')
  if (code === 'ENOTDIR') return new DeskError('invalid_input', '该路径不是文件夹')
  if (code === 'EACCES' || code === 'EPERM') return new DeskError('forbidden', '没有权限读取该文件夹')
  return new DeskError('unavailable', fallback)
}
async function countDirectDocs(dir, matchers, cap, { prefix = '', signal } = {}) {
  let entries
  try { entries = await readdir(dir, { withFileTypes: true }) } catch { return { count: 0, capped: false } }
  let scanned = 0
  let count = 0
  for (const e of entries) {
    if (signal?.aborted) break
    if (++scanned > cap) return { count, capped: true }
    if (!e.isFile() || e.isSymbolicLink() || e.name.startsWith('.')) continue
    if (matchers.some(re => re.test(e.name) || (prefix && re.test(`${prefix}/${e.name}`)))) count++
  }
  return { count, capped: false }
}

/**
 * #65 只读浏览本机可见子文件夹与浅层匹配文档数预览。
 * 安全约束：拒绝空字节、相对路径、含 .. 路径段、符号链接目录穿透，以及宿主基础路径之下的隐藏目录 / node_modules；
 * 子目录列表过滤 . 开头、node_modules 与符号链接，并用 realpath 复核子目录归属；限制返回条数与单目录扫描数。
 */
export async function browseDirs(input = {}, { signal, home = homedir() } = {}) {
  if (signal?.aborted) throw new DeskError('aborted', '目录读取已中止')
  const raw = typeof input?.path === 'string' ? input.path.trim() : ''
  if (raw.includes('\0')) throw new DeskError('invalid_input', '目录路径包含非法字符')
  const homeAbs = resolve(home)
  const homeReal = await safeRealpath(homeAbs)
  const tmpAbs = resolve(tmpdir())
  const tmpReal = await safeRealpath(tmpAbs)
  let targetAbs = homeAbs
  if (raw) {
    const segs = raw.split(/[\\/]+/).filter(Boolean)
    if (segs.includes('..')) throw new DeskError('invalid_input', '目录路径不能包含「..」')
    if (raw === '~') targetAbs = homeAbs
    else if (raw.startsWith('~/') || raw.startsWith('~\\')) targetAbs = resolve(homeAbs, raw.slice(2))
    else if (isAbsolute(raw)) targetAbs = resolve(raw)
    else throw new DeskError('invalid_input', '请提供绝对路径或以 ~/ 开头的目录路径')
  }
  const exempt = ancestorSet([homeAbs, homeReal, tmpAbs, tmpReal, ...(process.platform === 'darwin' ? ['/tmp', '/var'] : [])])
  const rootPart = parse(targetAbs).root
  const tailSegs = targetAbs.slice(rootPart.length).split(sep).filter(Boolean)
  let cur = rootPart
  for (const seg of tailSegs) {
    if (signal?.aborted) throw new DeskError('aborted', '目录读取已中止')
    cur = join(cur, seg)
    const trustedAncestor = exempt.has(cur)
    if (!trustedAncestor && SKIP_DIR(seg)) throw new DeskError('forbidden', '不支持浏览隐藏目录或 node_modules')
    let lst
    try { lst = await lstat(cur) } catch (error) { throw mapFsError(error, '无法读取该文件夹') }
    if (!trustedAncestor && lst.isSymbolicLink()) throw new DeskError('invalid_input', '不支持浏览或穿过符号链接目录')
  }
  let targetStat
  try { targetStat = await lstat(targetAbs) } catch (error) { throw mapFsError(error, '无法读取该文件夹') }
  if (targetStat.isSymbolicLink() && !exempt.has(targetAbs)) throw new DeskError('invalid_input', '不支持浏览符号链接目录')
  let realDir
  try { realDir = await realpath(targetAbs) } catch (error) { throw mapFsError(error, '无法读取该文件夹') }
  if ((raw === '~' || raw.startsWith('~/') || raw.startsWith('~\\')) && realDir !== homeReal && !isSubpath(homeReal, realDir)) {
    throw new DeskError('invalid_input', '目录路径超出主目录边界，已拒绝')
  }
  let realStat
  try { realStat = await stat(realDir) } catch (error) { throw mapFsError(error, '无法读取该文件夹') }
  if (!realStat.isDirectory()) throw new DeskError('invalid_input', '该路径不是文件夹')
  let dirents
  try { dirents = await readdir(realDir, { withFileTypes: true }) } catch (error) { throw mapFsError(error, '无法列出该文件夹内容') }

  const rawInc = Array.isArray(input?.include) ? input.include.map(s => String(s || '').trim()).filter(Boolean).slice(0, LIMITS.include) : []
  const matchers = (rawInc.length ? rawInc : COMMON_DOC_INCLUDES).map(globToRegExp)
  const rawLimit = Number(input?.limit)
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, BROWSE_MAX_LIMIT) : BROWSE_DEFAULT_LIMIT

  let docCount = 0
  let docScanned = 0
  let docCapped = false
  const dirCandidates = []
  for (const e of dirents) {
    if (signal?.aborted) throw new DeskError('aborted', '目录读取已中止')
    if (e.isSymbolicLink()) continue
    if (e.isDirectory()) {
      if (!SKIP_DIR(e.name)) dirCandidates.push(e.name)
    } else if (e.isFile() && !e.name.startsWith('.')) {
      if (++docScanned > BROWSE_FILE_SCAN_CAP) { docCapped = true; continue }
      if (matchers.some(re => re.test(e.name))) docCount++
    }
  }
  dirCandidates.sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const entries = []
  let validDirs = 0
  for (const name of dirCandidates) {
    if (signal?.aborted) throw new DeskError('aborted', '目录读取已中止')
    const child = join(realDir, name)
    let childReal
    try {
      const lst = await lstat(child)
      if (lst.isSymbolicLink() || !lst.isDirectory()) continue
      childReal = await realpath(child)
    } catch { continue }
    if (!isSubpath(realDir, childReal)) continue
    validDirs++
    if (entries.length < limit) {
      const sub = await countDirectDocs(childReal, matchers, BROWSE_SUB_SCAN_CAP, { prefix: name, signal })
      entries.push({
        name: name.slice(0, 260),
        path: childReal,
        display_path: toDisplayPath(childReal, homeAbs, homeReal),
        doc_count: sub.count,
        doc_capped: sub.capped,
      })
    }
  }
  const shortcuts = []
  for (const s of SHORTCUT_DEFS) {
    const p = s.sub ? join(homeReal, s.sub) : homeReal
    try {
      const lst = await lstat(p)
      if (lst.isSymbolicLink() || !lst.isDirectory()) continue
      const rp = await realpath(p)
      if (rp !== homeReal && !isSubpath(homeReal, rp)) continue
      shortcuts.push({ label: s.label, path: rp, display_path: toDisplayPath(rp, homeAbs, homeReal) })
    } catch { /* skip missing or unreadable shortcut */ }
  }
  const parentDir = dirname(realDir)
  return {
    path: realDir,
    display_path: toDisplayPath(realDir, homeAbs, homeReal),
    parent: parentDir === realDir ? '' : parentDir,
    doc_count: docCount,
    doc_capped: docCapped,
    entries,
    total_dirs: validDirs,
    truncated: validDirs > limit,
    shortcuts,
  }
}

/**
 * 给人看的错误：DeskError（插件自己拼好的中文）原样；其他异常（SQLite、文件系统等的英文原文）换成 fallback，
 * 原文只进插件日志（log.warn），不展示、不回传。
 */
export function humanError(error, fallback, log) {
  if (error instanceof DeskError) return String(error.message).replace(/^[a-z_]+: /, '')
  try { log?.warn?.(`${fallback}：${String(error?.message || error).slice(0, 500)}`) } catch { /* 日志失败不影响 */ }
  return fallback
}

export const SECRETS_FILE = 'source-secrets.json'
/** 本稿资料（origin/、assets/）里按文本检索的扩展名；其他文件只列在目录里。 */
const DOC_TEXT_EXT = /\.(md|markdown|txt|csv)$/i
const DOC_TEXT_MAX = 1024 * 1024

async function writeAtomic(file, content, mode) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, { encoding: 'utf8', ...(mode ? { mode } : {}) })
  if (mode) await chmod(tmp, mode)
  await rename(tmp, file)
}
const errMsg = e => String(e?.message || e).replace(/^[a-z_]+: /, '')

const HEADER = [
  '# 公文写作台 · 数据源登记（设计文档 §7.1）',
  '# 顺序即优先级。由设置页「数据源」维护，也可以手改；保存时只改各项的已知字段（见 docs/CONTRACTS.md「知识底座」），其他键原样保留。',
  '# exclude：排除规则（通配 ** / * / ?；本地文件库按相对根目录的路径、MCP / HTTP 知识库按命中标题匹配）。不写这个键＝用建议值；写成 [] ＝不排除。',
  '# type：folder-of-doc 本稿资料 | fts 本地文件库（本机全文索引，include 可含 docx/xlsx/pptx/pdf 等）| mcp MCP 知识库（mcp_preset: weknora 或 generic）',
  '#       | http-kb HTTP 知识库（provider: dify / ragflow / fastgpt / custom）| preset-samples 范文 | host-tool 联网（本期只登记不启用）',
  '# 令牌与 API Key 不在这里：只存在插件私有目录，界面只显示「已配置」；通用 REST 的请求头里用 {{api_key}} 占位。',
  '',
].join('\n')

/** 读全局登记。返回 { sources, problems, path, exists }。 */
export async function loadSources(repo) {
  await repo.ensure()
  const file = join(repo.root, SOURCES_FILE)
  if (!existsSync(file)) return { ...normalizeSources(undefined), path: file, exists: false }
  let raw
  try { raw = YAML.parse(await readFile(file, 'utf8')) } catch (error) {
    return { ...normalizeSources(undefined), problems: [`sources.yaml 解析失败（${errMsg(error).slice(0, 200)}），已按出厂登记读取`], path: file, exists: true }
  }
  return { ...normalizeSources(raw), path: file, exists: true }
}

/** 设置页保存：rows 为规范形态的完整列表（顺序即优先级）。先整体校验，有问题整批不写。 */
export async function saveSources(repo, rows) {
  const problems = checkSourceRows(rows)
  if (problems.length) throw new DeskError('invalid_input', `数据源没有保存：${problems.join('；')}`)
  await repo.ensure()
  return repo.exclusive(async () => {
    const file = join(repo.root, SOURCES_FILE)
    let old = []
    if (existsSync(file)) { try { const v = YAML.parse(await readFile(file, 'utf8')); if (Array.isArray(v)) old = v } catch { /* 坏文件整体按新登记覆盖 */ } }
    const byId = new Map(old.filter(x => x && typeof x === 'object' && !Array.isArray(x) && typeof x.id === 'string').map(x => [x.id, x]))
    const list = rows.map(r => {
      const keep = { ...(byId.get(r.id) || {}) }
      delete keep.always; delete keep.default // 设计稿写法，统一成 enabled
      const item = { ...keep, id: r.id, type: r.type, name: String(r.name).trim(), enabled: r.type === 'folder-of-doc' ? true : Boolean(r.enabled) }
      if (r.type === 'fts') { item.roots = (r.roots || []).map(s => String(s).trim()).filter(Boolean); item.include = (r.include || []).map(s => String(s).trim()).filter(Boolean); if (!item.include.length) item.include = [...DEFAULT_INCLUDE] }
      if (r.type === 'mcp') {
        item.url = String(r.url || '').trim(); item.mode = r.mode || 'hybrid'; item.wiki = r.wiki !== false
        // #59 接法：给了 mcp_preset 才改（旧页面不带它时保留文件里原有的接法与绑定）；改回 weknora 时去掉 generic 专用键。
        if (r.mcp_preset !== undefined) {
          const f = mcpFields(r)
          for (const k of MCP_GENERIC_KEYS) delete item[k]
          if (f.mcp_preset === 'generic') Object.assign(item, { mcp_preset: 'generic', tool_name: f.tool_name, query_param: f.query_param, ...(f.limit_param ? { limit_param: f.limit_param } : {}), ...(Object.keys(f.extra_args).length ? { extra_args: f.extra_args } : {}) })
        }
      }
      if (r.type === 'http-kb') {
        // #59 HTTP 知识库：页面给了的字段按规范形态写；没给的保留文件原值。API Key 从不写进这里。
        const f = httpKbFields({ ...keep, ...r })
        delete item.dataset_id
        for (const k of HTTP_KEYS) if (f[k] !== undefined && (HTTP_BASE_KEYS.includes(k) || r[k] !== undefined || keep[k] !== undefined)) item[k] = f[k]
      }
      // #26 排除规则：给了就照写（空列表也写，表示用户清空了建议值）；没给（旧页面）保留文件里原有的键。
      if (EXCLUDE_TYPES.includes(r.type) && Array.isArray(r.exclude)) item.exclude = excludeList(r.exclude, r.type)
      return item
    })
    await writeAtomic(file, HEADER + YAML.stringify(list))
    const commit = await repo.commit([SOURCES_FILE], '更新数据源配置')
    return { commit, ...normalizeSources(list), path: file, exists: true }
  })
}

const MCP_GENERIC_KEYS = ['mcp_preset', 'tool_name', 'query_param', 'limit_param', 'extra_args']
const HTTP_BASE_KEYS = ['provider', 'url', 'dataset_ids', 'top_k']
const HTTP_KEYS = ['provider', 'url', 'dataset_ids', 'top_k', 'method', 'headers', 'body_template', 'result_path', 'title_field', 'content_field', 'score_field']

/**
 * #26「不再从这个文件取」：给一个数据源追加一条排除规则。读、判、写、提交全在写锁里（与 saveSources 同一把锁），
 * 设置页同时保存的改动不会被这里拿锁外读到的旧副本盖掉。
 * 只改这一个数据源的 exclude 键（没写过 exclude 的，先展开成建议值再加这一条），文件里其他数据源一个字不动——
 * 不像设置页整套保存那样把所有数据源的建议值都显式写进去。sources.yaml 不存在或解析失败（读到的是出厂登记）时只能整份写出：
 * 这时只有这一个数据源带 exclude 键，其他数据源省略该键（照旧按建议值）。
 * plan(src) 由调用方给：返回 {rule, already}（already 为命中的已有规则时不写不提交）。返回 {loaded, rule, added, commit}。
 */
export async function addExcludeRule(repo, id, plan) {
  await repo.ensure()
  return repo.exclusive(async () => {
    const file = join(repo.root, SOURCES_FILE)
    let raw
    if (existsSync(file)) { try { raw = YAML.parse(await readFile(file, 'utf8')) } catch { raw = undefined } }
    const loaded = { ...normalizeSources(Array.isArray(raw) ? raw : undefined), path: file, exists: existsSync(file) }
    const src = loaded.sources.find(s => s.id === id)
    if (!src) throw new DeskError('not_found', `数据源「${id}」没有登记`)
    if (!EXCLUDE_TYPES.includes(src.type)) throw new DeskError('invalid_input', `「${src.name}」不是本地文件库、MCP 知识库或 HTTP 知识库，没有排除规则`)
    const { rule, already } = plan(src)
    if (already) return { loaded, rule: already, added: false, commit: '' }
    if (!rule) throw new DeskError('invalid_input', '没有给出要排除的文件')
    if (src.exclude.length >= LIMITS.exclude) throw new DeskError('invalid_input', `「${src.name}」的排除规则已有 ${LIMITS.exclude} 条（上限），先在设置页删掉几条`)
    const exclude = excludeList([...src.exclude, rule], src.type)
    let list
    const at = Array.isArray(raw) ? raw.findIndex(x => x && typeof x === 'object' && !Array.isArray(x) && x.id === id) : -1
    if (at >= 0) { list = raw.slice(); list[at] = { ...raw[at], exclude } }
    else list = loaded.sources.map(s => { if (s.id === id) return { ...s, exclude }; const { exclude: _drop, ...rest } = s; return rest })
    await writeAtomic(file, HEADER + YAML.stringify(list))
    const commit = await repo.commit([SOURCES_FILE], '更新数据源配置')
    return { loaded: { ...normalizeSources(list), path: file, exists: true }, rule, added: true, commit }
  })
}

/** 令牌存放：插件私有目录下一个 0600 的 JSON（{数据源 ID: 令牌}）。没有 dataDir 时不可用（get 返回空、set 报错）。 */
export class SecretStore {
  constructor(dataDir) { this.file = dataDir ? join(dataDir, SECRETS_FILE) : '' }
  async all() {
    if (!this.file) return {}
    try { const v = JSON.parse(await readFile(this.file, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} }
  }
  async get(id) { const v = (await this.all())[id]; return typeof v === 'string' ? v : '' }
  async has(id) { return Boolean(await this.get(id)) }
  async set(id, token) {
    if (!this.file) throw new DeskError('unavailable', '插件没有私有数据目录，令牌无处保存')
    const all = await this.all()
    if (token) all[id] = token; else delete all[id]
    await mkdir(join(this.file, '..'), { recursive: true })
    await writeAtomic(this.file, JSON.stringify(all), 0o600)
  }
  /** 只保留仍登记着的数据源的令牌（删掉的数据源，令牌一并删）。 */
  async prune(ids) {
    if (!this.file) return
    const all = await this.all()
    let changed = false
    for (const k of Object.keys(all)) if (!ids.includes(k)) { delete all[k]; changed = true }
    if (changed) await writeAtomic(this.file, JSON.stringify(all), 0o600)
  }
}

// ---------- 稿件来源清单 ----------

export async function readDocSources(repo, id) {
  try { const v = YAML.parse(await readFile(join(repo.dirOf(id), 'sources.yaml'), 'utf8')); return Array.isArray(v) ? v : [] } catch { return [] }
}

/**
 * 追加本次运行实际带入的条目（去重），有新增才写文件并提交。validate(rec) 用契约校验每条新记录。
 * 文件不存在：从空列表开始。文件存在但解析失败、或解析出来不是列表（手改成了映射等）：本次不写、不提交，
 * 返回 {added: 0, commit: '', problem}——绝不整份覆盖用户的文件。
 */
export async function recordDocSources(repo, id, entries, { validate = r => r, now = () => new Date().toISOString() } = {}) {
  if (!entries.length) return { added: 0, commit: '' }
  return repo.exclusive(async () => {
    // #54 先在锁里确认稿还在（readMeta 不在则 not_found）：对话回来晚了、稿已被删时不往已删的目录写 sources.yaml。
    const meta = await repo.readMeta(id)
    const file = join(repo.dirOf(id), 'sources.yaml')
    let existing = []
    if (existsSync(file)) {
      let v
      try { v = YAML.parse(await readFile(file, 'utf8')) } catch { return { added: 0, commit: '', problem: SOURCES_UNREADABLE } }
      if (v === null || v === undefined) v = []
      if (!Array.isArray(v)) return { added: 0, commit: '', problem: SOURCES_UNREADABLE }
      existing = v
    }
    const { list, added } = mergeRecords(existing, entries, now())
    if (!added.length) return { added: 0, commit: '' }
    added.forEach(validate)
    await writeAtomic(file, YAML.stringify(list))
    const commit = await repo.commit([repo.relOf(id)], `来源清单：${meta.title || id} +${added.length} 条`)
    return { added: added.length, commit }
  })
}

/** #26 MCP 知识库命中按标题（知识库里的文档路径）过排除规则：返回 {list（留下的）, excluded（略去条数）}。 */
export function filterExcluded(entries, exclude = []) {
  if (!exclude.length) return { list: entries, excluded: 0 }
  const list = entries.filter(e => !excludedBy(e.title || e.path || '', exclude))
  return { list, excluded: entries.length - list.length }
}

// ---------- 起草前检索（§7.1 顺序即优先级） ----------

async function docFiles(dir) {
  const out = []
  for (const sub of ['origin', 'assets']) {
    let names = []
    try { names = await readdir(join(dir, sub)) } catch { continue }
    for (const n of names.sort()) if (!n.startsWith('.')) out.push(`${sub}/${n}`)
  }
  return out
}

/** 本稿资料：列 origin/、assets/ 目录；其中的文本文件逐行找检索词，带行号。 */
export async function searchDocFolder(repo, docId, terms, limit = MATERIAL_PICK.doc) {
  const dir = repo.dirOf(docId)
  const files = await docFiles(dir)
  const hits = []
  for (const rel of files.filter(f => DOC_TEXT_EXT.test(f))) {
    let text
    try { if ((await stat(join(dir, rel))).size > DOC_TEXT_MAX) continue; text = await readFile(join(dir, rel), 'utf8') } catch { continue }
    text.split('\n').forEach((ln, i) => {
      const low = ln.toLowerCase()
      const matched = terms.filter(t => low.includes(t.toLowerCase()))
      if (matched.length) hits.push({ rel, line: i + 1, text: ln, matched })
    })
  }
  hits.sort((a, b) => b.matched.length - a.matched.length || a.rel.localeCompare(b.rel) || a.line - b.line)
  return { files, entries: hits.slice(0, limit).map(h => ({ path: h.rel, locator: `第 ${h.line} 行`, quote: snippetAround(h.text, h.matched, SNIPPET_MAX), mode: 'grep' })) }
}

/**
 * 按登记顺序逐个数据源检索，返回资料块列表（每个数据源一块）：
 * { id: 'materials:<数据源 ID>', name, sourceId, sourceType, status: ok|empty|unavailable, reason, query, mode, entries, catalog? }
 * entries 每条 { type（doc/local/zzk/http）, title?, path?, locator, quote, mode, heading?, source_id }。
 * httpFor(src)：#59 HTTP 知识库客户端工厂（未配置抛 unavailable）。
 * 范文由 #23 的范文节选块负责、联网本期不启用，这两类不出块。任何一处失败只影响自己那一块（status=unavailable，原因如实写）。
 */
export async function gatherMaterials({ repo, docId, sources, queryText, indexFor, zzkFor, httpFor, signal, deadlineMs = MATERIALS_DEADLINE_MS, prefetchMs = PREFETCH_TIMEOUT_MS, log }) {
  // 总时限：一个计时器管全部数据源；到点即中止进行中的远端请求，后面的数据源不再发请求。
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), deadlineMs)
  const sig = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal
  const timedOut = `检索超时（资料检索总时限 ${Math.round(deadlineMs / 1000)} 秒已用完）`
  try { return await gatherAll() } finally { clearTimeout(timer) }
  async function gatherAll() {
  const terms = extractTerms(queryText)
  const short = String(queryText || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const termLabel = terms.slice(0, 6).join(' ')
  const blocks = []
  for (const src of sources) {
    if (!src.enabled || !SEARCH_TYPES.includes(src.type)) continue
    const type = RECORD_TYPE[src.type]
    const block = { id: `materials:${src.id}`, name: src.name, sourceId: src.id, sourceType: src.type, status: 'ok', reason: '', query: termLabel, mode: '', entries: [] }
    blocks.push(block)
    const tag = e => ({ ...e, type, source_id: src.id })
    try {
      if (src.type === 'folder-of-doc') {
        const r = await searchDocFolder(repo, docId, terms)
        block.mode = '逐行匹配'
        block.catalog = r.files
        block.entries = r.entries.map(tag)
        if (!r.files.length) { block.status = 'empty'; block.reason = '本稿 origin/、assets/ 下没有资料文件' }
      } else if (src.type === 'fts') {
        const index = indexFor(src)
        if (!index) throw new DeskError('unavailable', '插件没有私有数据目录，本地文件库无法建索引')
        const st = await index.status()
        if (!st.files) throw new DeskError('unavailable', '本地文件库还没有建索引（到设置页「数据源」点「重建索引」）')
        if (!terms.length) { block.status = 'empty'; block.reason = '没有可用的检索词'; continue }
        const r = await index.search(terms, { limit: MATERIAL_PICK.local, exclude: src.exclude || [] })
        block.mode = { fts: 'FTS5 trigram', like: 'LIKE（两字词）', 'fts+like': 'FTS5 trigram + LIKE（两字词）' }[r.mode]
        block.entries = r.hits.map(h => tag({ path: h.path, locator: `第 ${h.line} 行${h.para ? `（第 ${h.para} 段）` : ''}`, heading: h.heading, quote: h.snippet, mode: r.mode }))
        if (r.excluded) block.reason = block.entries.length ? `按排除规则略去 ${r.excluded} 条` : `按「${termLabel}」检索命中的 ${r.excluded} 条都被排除规则略去`
      } else if (src.type === 'mcp') {
        if (deadline.signal.aborted) throw new DeskError('zzk_timeout', timedOut)
        const client = await zzkFor(src)
        if (!short) { block.status = 'empty'; block.reason = '没有可用的检索词'; continue }
        block.query = short
        const opts = { signal: sig, timeoutMs: prefetchMs }
        const exclude = src.exclude || []
        if (src.mcp_preset === 'generic') {
          // #59 通用 MCP：只调绑定的那一个只读检索工具（GenericMcpClient 里过闸），没有 wiki。
          block.mode = `MCP 工具 ${src.tool_name}`
          const kept = filterExcluded(await client.search(short, { limit: exclude.length ? MATERIAL_PICK.zzk * 2 : MATERIAL_PICK.zzk, ...opts }), exclude)
          block.entries = kept.list.slice(0, MATERIAL_PICK.zzk).map(e => tag({ title: e.title, locator: e.locator, quote: e.quote, mode: e.mode }))
          if (kept.excluded) block.reason = block.entries.length ? `按排除规则略去 ${kept.excluded} 条` : `按「${short}」检索命中的 ${kept.excluded} 条都被排除规则略去`
          if (block.status === 'ok' && !block.entries.length) block.status = 'empty'
          continue
        }
        block.mode = src.mode
        const [main, wiki] = await Promise.allSettled([
          // #26 有排除规则时多取一倍，滤掉被排除的再截到 MATERIAL_PICK.zzk 条（排除的不占名额）。
          client.searchKnowledge(short, { mode: src.mode, limit: exclude.length ? MATERIAL_PICK.zzk * 2 : MATERIAL_PICK.zzk, ...opts }),
          src.wiki && terms.length ? client.wikiSearch(terms.slice(0, 4).join('|'), { limit: MATERIAL_PICK.wiki, ...opts }) : Promise.resolve([]),
        ])
        if (main.status === 'rejected') throw main.reason
        const kept = filterExcluded(main.value, exclude)
        // 没有排除规则时与 #24 完全相同（端点给几条用几条）；有规则时多取的那一倍滤完再截回 MATERIAL_PICK.zzk。
        block.entries = [...(exclude.length ? kept.list.slice(0, MATERIAL_PICK.zzk) : kept.list), ...(wiki.status === 'fulfilled' ? wiki.value : [])].map(e => tag({ title: e.title, locator: e.locator, quote: e.quote, mode: e.mode }))
        const notes = []
        if (kept.excluded) notes.push(block.entries.length ? `按排除规则略去 ${kept.excluded} 条` : `按「${short}」检索命中的 ${kept.excluded} 条都被排除规则略去`)
        if (wiki.status === 'rejected') notes.push(`wiki 检索失败：${humanError(wiki.reason, 'wiki 读取出错（详情见插件日志）', log)}`)
        block.reason = notes.join('；')
      } else if (src.type === 'http-kb') {
        if (deadline.signal.aborted) throw new DeskError('http_timeout', timedOut)
        if (!httpFor) throw new DeskError('unavailable', 'HTTP 知识库没有接入')
        const client = await httpFor(src)
        if (!short) { block.status = 'empty'; block.reason = '没有可用的检索词'; continue }
        block.query = short
        block.mode = src.provider
        const exclude = src.exclude || []
        const pick = Math.min(src.top_k || MATERIAL_PICK.http, MATERIAL_PICK.http)
        const kept = filterExcluded(await client.search(short, { limit: exclude.length ? pick * 2 : pick, signal: sig, timeoutMs: prefetchMs }), exclude)
        block.entries = kept.list.slice(0, pick).map(e => tag({ title: e.title, locator: e.locator, quote: e.quote, mode: e.mode }))
        if (kept.excluded) block.reason = block.entries.length ? `按排除规则略去 ${kept.excluded} 条` : `按「${short}」检索命中的 ${kept.excluded} 条都被排除规则略去`
      }
      if (block.status === 'ok' && !block.entries.length) block.status = 'empty'
    } catch (error) {
      block.status = 'unavailable'
      block.entries = []
      const why = deadline.signal.aborted && !signal?.aborted ? timedOut : humanError(error, `${TYPE_LABEL[src.type] || '数据源'}读取出错（详情见插件日志）`, log)
      block.reason = `${src.name}不可用：${why.slice(0, 240)}`
    }
  }
  return { terms, blocks }
  }
}
