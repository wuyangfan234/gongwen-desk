// #24 本地文件库全文索引（设计文档 §7.1 type: fts、§7.2「检索工具，命中带出处」）。
//
// - 用 node:sqlite 内置模块（不加 npm 依赖），库文件放插件私有目录 ctx.paths.dataDir/index/<数据源 ID>.sqlite，
//   不放稿件仓库（稿件仓库要能纯文本 diff）。
// - #59 多格式：include 命中的 .md / .markdown 按 UTF-8 原文切段（与 #24 逐字相同，标题结构保留）；其余格式（.docx .xlsx .pptx .odt .rtf
//   .txt .csv，以及本机有工具时的 .pdf .doc）交给 convert.mjs 的 extractPlainText 抽纯文本再切段。单个文件抽取失败（损坏、加密、缺工具）
//   只记进 failed / failures 跳过，不中断整次重建；中止（AbortSignal）立即停。
// - 切段：按空行分块；标题行单独成块、不计段号（与写作台段号口径一致）；超过 SEG_MAX 字的块按行再切。每段记文件、起始行号、段号、所在标题。
// - 分词：FTS5 trigram。三个字符以上的词走 MATCH（bm25 排序）；不足三个字符的词 trigram 查不到（MATCH 返回 0 条），改走 LIKE 全表扫，
//   结果里 mode 如实写 like / fts / fts+like。不假装支持任意长度的中文分词。
// - 插件后端跑在宿主主线程、DatabaseSync 是同步的：重建索引逐个文件让出事件循环（setImmediate），不一次性阻塞宿主。

import { readdir, readFile, stat, mkdir } from 'node:fs/promises'
import { isCorruptDb, removeDbFiles } from './sqlite-reset.mjs'
import { join, relative, sep, dirname } from 'node:path'
import { homedir } from 'node:os'
import { globToRegExp, snippetAround, SNIPPET_MAX, excludedBy, DEFAULT_INCLUDE } from './sources-core.mjs'
import { DeskError } from './repo.mjs'
import { extractPlainText } from './convert.mjs'

export const SEG_MAX = 800
/** 单个文件超过这个字节数不建索引（记进跳过数，原因写明）。 */
export const FILE_MAX_BYTES = 4 * 1024 * 1024
/** #59 办公文档（docx / xlsx / pptx / pdf …）原件的大小上限：压缩格式原件小、抽出的文字多，单独放宽。 */
export const DOC_FILE_MAX_BYTES = 20 * 1024 * 1024
/** #59 一个文件抽出的纯文本最多入库多少字（超出截断，防一个大表格把索引撑爆）。 */
export const TEXT_MAX_CHARS = 2000000
/** #59 按 UTF-8 原文切段的扩展名（老仓库的 **\/*.md 走这条，结果与 #24 相同）；其余格式走 extractPlainText。 */
const RAW_TEXT_EXT = /\.(md|markdown)$/i
/** #59 失败明细最多记几条（reindexResult.failures）。 */
export const FAILURES_MAX = 20
/** 遍历时跳过的目录：隐藏目录（.git、.venv、.obsidian…）与 node_modules。 */
export const SKIP_DIR = name => name.startsWith('.') || name === 'node_modules'
const tick = () => new Promise(resolve => setImmediate(resolve))

export function expandHome(p) {
  const raw = String(p || '').trim()
  return raw === '~' ? homedir() : raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : raw
}
export function tildify(p) {
  const home = homedir()
  return p === home ? '~' : p.startsWith(home + sep) ? `~/${p.slice(home.length + 1)}` : p
}

/** Markdown → 段：[{line（1 起）, para（正文段号，标题为 0）, heading（所在的最近一级标题）, text}]。 */
export function splitSegments(md) {
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  if (lines[0]?.trim() === '---') { const end = lines.indexOf('---', 1); if (end > 0) i = end + 1 } // 跳过 YAML 头
  const out = []
  let para = 0
  let heading = ''
  const flush = (start, buf) => {
    if (!buf.length) return
    const isHead = buf.length === 1 && /^#{1,6}\s/.test(buf[0])
    if (isHead) { heading = buf[0].replace(/^#+\s*/, '').trim().slice(0, 120); out.push({ line: start, para: 0, heading, text: buf[0].trim() }); return }
    para++
    let chunk = []
    let chunkStart = start
    let len = 0
    const push = () => { if (chunk.length) out.push({ line: chunkStart, para, heading, text: chunk.join('\n') }); chunk = []; len = 0 }
    buf.forEach((ln, k) => {
      if (ln.length > SEG_MAX) {
        push()
        for (let p = 0; p < ln.length; p += SEG_MAX) out.push({ line: start + k, para, heading, text: ln.slice(p, p + SEG_MAX) })
        chunkStart = start + k + 1
        return
      }
      if (len + ln.length > SEG_MAX) { push(); chunkStart = start + k }
      chunk.push(ln)
      len += ln.length + 1
    })
    push()
  }
  let buf = []
  let start = 0
  for (; i < lines.length; i++) {
    const ln = lines[i]
    if (!ln.trim()) { flush(start, buf); buf = []; continue }
    if (/^#{1,6}\s/.test(ln)) { flush(start, buf); buf = []; flush(i + 1, [ln]); continue }
    if (!buf.length) start = i + 1
    buf.push(ln)
  }
  flush(start, buf)
  return out
}

/**
 * 遍历一个根目录下 include 命中的文件（不跟随软链接、跳过隐藏目录）。根目录不存在返回 {exists:false}，不抛错。
 * onFile(abs, rel) 返回 false 可提前停止（只数个数时用）。
 */
export async function walkRoot(root, include, { signal, onFile, exclude = [] } = {}) {
  const abs = expandHome(root)
  try { if (!(await stat(abs)).isDirectory()) return { root, abs, exists: false, reason: '不是文件夹' } } catch { return { root, abs, exists: false, reason: '文件夹不存在' } }
  const res = (include?.length ? include : DEFAULT_INCLUDE).map(globToRegExp)
  let count = 0
  const walk = async dir => {
    if (signal?.aborted) return
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (signal?.aborted) return
      const p = join(dir, e.name)
      if (e.isDirectory()) { if (!SKIP_DIR(e.name)) await walk(p); continue }
      if (!e.isFile()) continue
      const rel = relative(abs, p).split(sep).join('/')
      if (!res.some(re => re.test(rel))) continue
      // #26 命中排除规则的文件不建索引（重建时库里已有的会按「这次没遍历到」删掉）。
      if (exclude.length && excludedBy(rel, exclude)) continue
      count++
      if (onFile && (await onFile(p, rel)) === false) return
    }
  }
  await walk(abs)
  return { root, abs, exists: true, count }
}

/** 设置页：每个根目录能索引到多少个文件（不建库）。 */
export async function countRoots(roots, include, opts = {}) { // opts.exclude：#26 排除规则（数出的是排除后的文件数）
  const out = []
  for (const root of roots) {
    const r = await walkRoot(root, include, opts)
    out.push({ root, exists: r.exists, count: r.count || 0, ...(r.reason ? { reason: `${r.reason}：${root}` } : {}) })
  }
  return out
}

const ftsQuote = t => `"${String(t).replace(/"/g, '""')}"`
const likeEscape = t => String(t).replace(/[\\%_]/g, m => `\\${m}`)

/**
 * #59 一个文件 → 入库文字。.md / .markdown 原样（UTF-8）；其余用 extract（缺省 convert.mjs 的 extractPlainText）。
 * 返回 {text, truncated}；抽取失败抛原错误（调用方记 failed），中止抛 AbortError。
 */
export async function fileText(abs, rel, { signal, extract = extractPlainText } = {}) {
  if (RAW_TEXT_EXT.test(rel)) return { text: await readFile(abs, 'utf8'), truncated: false }
  const buffer = await readFile(abs)
  const text = String(await extract(buffer, rel.split('/').pop(), { signal }) ?? '')
  return text.length > TEXT_MAX_CHARS ? { text: text.slice(0, TEXT_MAX_CHARS), truncated: true } : { text, truncated: false }
}
const isAbort = (error, signal) => error?.name === 'AbortError' || Boolean(signal?.aborted)

export class LocalIndex {
  /** opts.extract：单测注入的抽取函数（缺省 extractPlainText）。 */
  constructor(file, { extract } = {}) { this.file = file; this.db = null; this.busy = false; this.extract = extract || extractPlainText }

  async open() {
    if (this.db) return this.db
    await mkdir(dirname(this.file), { recursive: true })
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(this.file)
    try {
      db.exec(`pragma journal_mode = wal;
      create table if not exists meta(k text primary key, v text);
      create table if not exists files(path text primary key, root text not null, mtime real not null, size integer not null, segs integer not null);
      create virtual table if not exists segs using fts5(text, path unindexed, line unindexed, para unindexed, heading unindexed, tokenize = 'trigram');`)
    } catch (error) { try { db.close() } catch { /* ignore */ } throw error }
    this.db = db
    return db
  }

  close() { try { this.db?.close() } catch { /* already closed */ } this.db = null }

  async status() {
    const db = await this.open()
    const get = k => db.prepare('select v from meta where k = ?').get(k)?.v || ''
    return {
      files: db.prepare('select count(*) as n from files').get().n,
      segs: db.prepare('select coalesce(sum(segs), 0) as n from files').get().n,
      built_at: get('built_at'), roots: get('roots') ? JSON.parse(get('roots')) : [],
    }
  }

  /**
   * 增量重建：文件 mtime 与大小都没变的跳过；变了的删旧段再入；这次没遍历到的（删了、移出根目录、不再命中 include）从库里删掉。
   * 根目录不存在不抛错，记进 missing（「文件夹不存在：…」），其余根照常建。onProgress({done, total, file}) 每个文件报一次。
   */
  async reindex({ roots = [], include = DEFAULT_INCLUDE, exclude = [] } = {}, { signal, onProgress } = {}) {
    if (this.busy) throw new DeskError('busy', '这个数据源正在重建索引，等它结束再试')
    this.busy = true
    try {
      try { return await this.rebuild({ roots, include, exclude }, { signal, onProgress }) } catch (error) {
        // #27 库文件坏了（不是 SQLite / 页损坏）：索引是派生缓存，删掉坏库从头建一次；其余错误原样抛。
        if (!isCorruptDb(error)) throw error
        this.close()
        await removeDbFiles(this.file)
        return await this.rebuild({ roots, include, exclude }, { signal, onProgress })
      }
    } finally { this.busy = false }
  }

  async rebuild({ roots, include, exclude }, { signal, onProgress } = {}) {
    const t0 = Date.now()
    {
      const db = await this.open()
      const files = []
      const missing = []
      for (const root of roots) {
        const r = await walkRoot(root, include, { signal, exclude, onFile: (abs, rel) => { files.push({ abs, rel, root }) } })
        if (!r.exists) missing.push(`${r.reason}：${root}`)
      }
      if (signal?.aborted) throw new DeskError('aborted', '重建索引已中止')
      const known = new Map(db.prepare('select path, mtime, size from files').all().map(r => [r.path, r]))
      const seen = new Set()
      const delSegs = db.prepare('delete from segs where path = ?')
      const delFile = db.prepare('delete from files where path = ?')
      const insSeg = db.prepare('insert into segs(text, path, line, para, heading) values (?, ?, ?, ?, ?)')
      const upFile = db.prepare('insert or replace into files(path, root, mtime, size, segs) values (?, ?, ?, ?, ?)')
      let indexed = 0, skipped = 0, tooLarge = 0, failed = 0, done = 0
      const failures = []
      const fail = (f, why) => { failed++; if (failures.length < FAILURES_MAX) failures.push(`${f.rel}：${String(why || '读不出').replace(/\s+/g, ' ').slice(0, 200)}`) }
      for (const f of files) {
        if (signal?.aborted) throw new DeskError('aborted', '重建索引已中止')
        seen.add(f.abs)
        done++
        let st
        try { st = await stat(f.abs) } catch { fail(f, '读不出文件信息'); continue }
        const old = known.get(f.abs)
        if (old && old.mtime === st.mtimeMs && old.size === st.size) { skipped++; if (done % 200 === 0) { onProgress?.({ done, total: files.length, file: f.rel }); await tick() } continue }
        if (st.size > (RAW_TEXT_EXT.test(f.rel) ? FILE_MAX_BYTES : DOC_FILE_MAX_BYTES)) { tooLarge++; if (old) { delSegs.run(f.abs); delFile.run(f.abs) } continue }
        let text
        try { ({ text } = await fileText(f.abs, f.rel, { signal, extract: this.extract })) } catch (error) {
          if (isAbort(error, signal)) throw new DeskError('aborted', '重建索引已中止')
          // 单个文件抽取失败：跳过它（库里若有旧段照旧留着，下次改好了再入），不拖累其余文件。
          fail(f, error?.message)
          onProgress?.({ done, total: files.length, file: f.rel })
          await tick()
          continue
        }
        const segs = splitSegments(text)
        db.exec('begin')
        try {
          delSegs.run(f.abs)
          for (const s of segs) insSeg.run(s.text, f.abs, s.line, s.para, s.heading)
          upFile.run(f.abs, f.root, st.mtimeMs, st.size, segs.length)
          db.exec('commit')
        } catch (error) { db.exec('rollback'); throw error }
        indexed++
        onProgress?.({ done, total: files.length, file: f.rel })
        await tick()
      }
      let removed = 0
      for (const path of known.keys()) if (!seen.has(path)) { delSegs.run(path); delFile.run(path); removed++ }
      const builtAt = new Date().toISOString()
      db.prepare('insert or replace into meta(k, v) values (?, ?)').run('built_at', builtAt)
      db.prepare('insert or replace into meta(k, v) values (?, ?)').run('roots', JSON.stringify(roots))
      const st = await this.status()
      return { total: files.length, indexed, skipped, removed, too_large: tooLarge, failed, failures, missing, files: st.files, segs: st.segs, built_at: builtAt, ms: Date.now() - t0 }
    }
  }

  /**
   * 查询：terms 是检索词列表（一个词也行）。三字符以上的词合成一条 MATCH（"a" OR "b"），不足三字符的逐个 LIKE。
   * 一段命中的不同词越多越靠前，同数按 bm25。返回 { mode, terms, hits:[{path（~/…）, rel, line, para, heading, snippet, score, matched}] }。
   */
  async search(terms, { limit = 6, exclude = [] } = {}) {
    const db = await this.open()
    const list = [...new Set((Array.isArray(terms) ? terms : [terms]).map(t => String(t).trim()).filter(Boolean))]
    const long = list.filter(t => [...t].length >= 3)
    const short = list.filter(t => [...t].length < 3)
    const rows = new Map()
    const take = (r, bm) => {
      const cur = rows.get(r.id) || { ...r, bm: 0 }
      if (bm !== undefined) cur.bm = Math.min(cur.bm, bm)
      rows.set(r.id, cur)
    }
    if (long.length) for (const r of db.prepare('select rowid as id, path, line, para, heading, text, bm25(segs) as r from segs where segs match ? order by r limit 300').all(long.map(ftsQuote).join(' OR '))) take(r, r.r)
    for (const t of short) for (const r of db.prepare("select rowid as id, path, line, para, heading, text from segs where text like ? escape '\\' limit 150").all(`%${likeEscape(t)}%`)) take(r)
    const rootOf = db.prepare('select root from files where path = ?')
    // #26 排除规则在检索时也过一遍（不必先重建索引就生效）：按相对根目录的路径匹配，被排除的不占名额，条数记进 excluded。
    let excluded = 0
    const hits = [...rows.values()].map(r => {
      const low = r.text.toLowerCase()
      const matched = list.filter(t => low.includes(t.toLowerCase()))
      const root = rootOf.get(r.path)?.root || ''
      const rel = root ? relative(expandHome(root), r.path).split(sep).join('/') : r.path
      return { ...r, matched, rel }
    }).filter(r => r.matched.length)
      .filter(r => { if (exclude.length && excludedBy(r.rel, exclude)) { excluded++; return false } return true })
      .sort((a, b) => b.matched.length - a.matched.length || a.bm - b.bm || a.path.localeCompare(b.path) || a.line - b.line)
      .slice(0, limit)
      .map(r => ({ path: tildify(r.path), rel: r.rel, line: Number(r.line), para: Number(r.para), heading: String(r.heading || ''), snippet: snippetAround(r.text, r.matched, SNIPPET_MAX), score: r.matched.length, matched: r.matched }))
    return { mode: long.length && short.length ? 'fts+like' : long.length ? 'fts' : 'like', terms: list, hits, excluded }
  }
}
