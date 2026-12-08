// #26 第 7 期：稿库全文检索（设计文档 §2.1「索引 全文检索」、§11 第 7 期「检索词命中归档稿正文」）。
//
// - 与 #24 的数据源索引（fts.mjs LocalIndex，索引 sources.yaml 登记的外部文件夹）分开：库文件放插件私有目录
//   ctx.paths.dataDir/docindex/<稿件仓库根路径 SHA-256 前 16 位>.sqlite（换了 draftsRoot 就是另一份库，互不串），
//   索引的是稿件仓库 docs/YYYY/MM/<id>/draft.md，全部阶段（含 frozen / archived）。不放进稿件仓库（仓库要能纯文本 diff）。
// - 段落级入库，段号与写作台同一口径（text.mjs paragraphs：[n] 不含标题行，标题段 para=0）；超过 DOC_SEG_MAX 字的段按字切块，块仍记同一段号。
// - 增量：每篇稿的签名 = draft.md 与 meta.yaml 的 (inode, 大小, mtime)（写入都是原子改名，inode 必变）。签名没变跳过，变了删旧段重入，
//   库里有、仓库里已没有的稿删掉。正文保存 / 新建 / 接受修改 / 定稿 / 归档 / 另起新稿后由 index.mjs 调 update(id) 立即更新那一篇；
//   每次检索前再做一次增量 sync（只 stat，不读没变的文件），手改文件、宿主重载后也能搜到最新正文。
// - 分词：FTS5 trigram，三字符以上的词走 MATCH；不足三字符的词 trigram 查不到（MATCH 恒为 0 条），退回 LIKE，结果 mode 如实写 fts / like / fts+like。
// - 多个词是「都要命中」（AND）：一段里每个词都出现才算命中。
import { readdir, readFile, stat, mkdir } from 'node:fs/promises'
import { isCorruptDb, removeDbFiles } from './sqlite-reset.mjs'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import YAML from 'yaml'
import { paragraphs } from './text.mjs'
import { snippetAround } from './sources-core.mjs'
import { ID_RE } from './repo.mjs'

export const DOC_SEG_MAX = 800
export const DOC_SNIPPET_MAX = 160
export const DOC_SEARCH_MAX = 50
/** 全是两字词（LIKE 全表扫）时最多取多少段再去重排；三字以上走 MATCH 时取 2000 段。 */
export const DOC_LIKE_MAX = 4000
const tick = () => new Promise(resolve => setImmediate(resolve))
const ftsQuote = t => `"${String(t).replace(/"/g, '""')}"`
const likeEscape = t => String(t).replace(/[\\%_]/g, m => `\\${m}`)
const str = v => (v === null || v === undefined ? '' : String(v))

/** 稿件仓库根 → 索引库文件（插件私有目录下）。 */
export const docIndexFile = (dataDir, root) => join(dataDir, 'docindex', `${createHash('sha256').update(String(root)).digest('hex').slice(0, 16)}.sqlite`)

/** 检索框里的一串字 → 检索词（按空白切开、去重；全角空格也算）。 */
export const queryTerms = q => [...new Set(String(q ?? '').split(/[\s\u3000]+/).map(t => t.trim()).filter(Boolean))].slice(0, 8)

/** 正文 → 入库段：[{para, heading, text}]；标题段 para=0、heading 为标题文字；正文段 heading 为所在最近一级标题。 */
export function docSegments(body) {
  const out = []
  let heading = ''
  for (const p of paragraphs(String(body ?? ''))) {
    if (p.heading) { heading = p.text.replace(/^#+\s*/, '').trim().slice(0, 120); out.push({ para: 0, heading, text: p.text.trim() }); continue }
    for (let i = 0; i < p.text.length; i += DOC_SEG_MAX) out.push({ para: p.n, heading, text: p.text.slice(i, i + DOC_SEG_MAX) })
  }
  return out
}

async function sigOf(dir) {
  const a = await stat(join(dir, 'draft.md'))
  const b = await stat(join(dir, 'meta.yaml'))
  return `${a.ino}:${a.size}:${a.mtimeMs}|${b.ino}:${b.size}:${b.mtimeMs}`
}
async function safeDir(dir) {
  try { return (await readdir(dir, { withFileTypes: true })).filter(d => d.isDirectory()).map(d => d.name).filter(n => !n.startsWith('.')) } catch { return [] }
}

export class DocIndex {
  /** file 为 ':memory:' 时库只在内存里（插件没有私有目录时的退路：仍能搜，宿主重载后重建）。 */
  constructor(file) { this.file = file; this.db = null; this.queue = Promise.resolve() }

  /** 写库操作串行（sync 跨多个 await，两个 sync 交错会重复入段）。 */
  serial(fn) { const next = this.queue.then(fn, fn); this.queue = next.catch(() => {}); return next }

  async open() {
    if (this.db) return this.db
    if (this.file !== ':memory:') await mkdir(dirname(this.file), { recursive: true })
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(this.file)
    try {
      db.exec(`pragma journal_mode = ${this.file === ':memory:' ? 'memory' : 'wal'};
      create table if not exists meta(k text primary key, v text);
      create table if not exists docs(doc_id text primary key, title text not null, stage text not null, preset text not null, project text not null, sig text not null, segs integer not null);
      create virtual table if not exists segs using fts5(text, doc_id unindexed, para unindexed, heading unindexed, tokenize = 'trigram');`)
    } catch (error) { try { db.close() } catch { /* ignore */ } throw error }
    this.db = db
    return db
  }

  close() { try { this.db?.close() } catch { /* already closed */ } this.db = null }

  async status() {
    const db = await this.open()
    return { docs: db.prepare('select count(*) as n from docs').get().n, segs: db.prepare('select coalesce(sum(segs), 0) as n from docs').get().n, built_at: db.prepare("select v from meta where k = 'synced_at'").get()?.v || '' }
  }

  /** 一篇稿入库（调用方持有 serial）：读 meta + 正文，删旧段写新段。 */
  async put(db, repo, id, sig) {
    const dir = repo.dirOf(id)
    const meta = YAML.parse(await readFile(join(dir, 'meta.yaml'), 'utf8')) || {}
    const body = await readFile(join(dir, 'draft.md'), 'utf8')
    const segs = docSegments(body)
    db.exec('begin')
    try {
      db.prepare('delete from segs where doc_id = ?').run(id)
      const ins = db.prepare('insert into segs(text, doc_id, para, heading) values (?, ?, ?, ?)')
      for (const s of segs) ins.run(s.text, id, s.para, s.heading)
      db.prepare('insert or replace into docs(doc_id, title, stage, preset, project, sig, segs) values (?, ?, ?, ?, ?, ?, ?)')
        .run(id, str(meta.title).slice(0, 200), str(meta.stage) || 'draft', str(meta.preset) || 'blank', str(meta.project).slice(0, 200), sig, segs.length)
      db.exec('commit')
    } catch (error) { db.exec('rollback'); throw error }
  }

  drop(db, id) { db.prepare('delete from segs where doc_id = ?').run(id); db.prepare('delete from docs where doc_id = ?').run(id) }

  /**
   * 增量同步整个稿件仓库：签名没变的跳过；变了的重入；库里有、仓库里没有的删掉。full=true 时清库重建（「重建索引」）。
   * 返回 {total, indexed, skipped, removed, failed, docs, segs, ms}。
   */
  sync(repo, { signal, full = false } = {}) {
    return this.serial(async () => {
      try { return await this.syncNow(repo, { signal, full }) } catch (error) {
        // #27 库文件坏了：稿库索引完全由稿件仓库派生，删掉坏库、整库重建一次（检索前的同步也走这里，检索因此自愈）。
        if (!isCorruptDb(error)) throw error
        this.close()
        await removeDbFiles(this.file)
        return await this.syncNow(repo, { signal, full: true })
      }
    })
  }

  /** sync 的本体（调用方持有 serial）。 */
  async syncNow(repo, { signal, full = false } = {}) {
    {
      const t0 = Date.now()
      const db = await this.open()
      if (full) db.exec('delete from segs; delete from docs;')
      const known = new Map(db.prepare('select doc_id, sig from docs').all().map(r => [r.doc_id, r.sig]))
      const seen = new Set()
      let total = 0, indexed = 0, skipped = 0, failed = 0
      const docs = join(repo.root, 'docs')
      for (const y of await safeDir(docs)) for (const m of await safeDir(join(docs, y))) for (const id of await safeDir(join(docs, y, m))) {
        if (signal?.aborted) throw Object.assign(new Error('稿库索引已中止'), { aborted: true })
        if (!ID_RE.test(id)) continue
        total++
        let sig
        try { sig = await sigOf(join(docs, y, m, id)) } catch { failed++; continue }
        seen.add(id)
        if (known.get(id) === sig) { skipped++; continue }
        try { await this.put(db, repo, id, sig); indexed++ } catch { failed++; seen.delete(id); continue }
        await tick()
      }
      let removed = 0
      for (const id of known.keys()) if (!seen.has(id)) { this.drop(db, id); removed++ }
      db.prepare('insert or replace into meta(k, v) values (?, ?)').run('synced_at', new Date().toISOString())
      const st = await this.status()
      return { total, indexed, skipped, removed, failed, docs: st.docs, segs: st.segs, ms: Date.now() - t0 }
    }
  }

  /** 只更新一篇（保存、新建、定稿、归档、另起新稿之后立即调）。稿已不在则从库里删掉。返回 'indexed' | 'removed'。 */
  update(repo, id) {
    return this.serial(async () => {
      const db = await this.open()
      let sig
      try { sig = await sigOf(repo.dirOf(id)) } catch { this.drop(db, id); return 'removed' }
      await this.put(db, repo, id, sig)
      return 'indexed'
    })
  }

  /**
   * 检索：query 按空白切成词，一段里每个词都出现才算命中（AND）。三字符以上的词走 FTS5 MATCH（bm25 排序），
   * 全是两字词时退回 LIKE 全表扫。同一段被切成多块时只留一条。stages 给出时只要这些阶段的稿。
   * 返回 {mode, terms, hits:[{doc_id, title, stage, preset, project, para, heading, snippet}], docs（命中的稿数）}；无命中 hits 为空数组。
   */
  async search(query, { limit = 20, stages = null } = {}) {
    const terms = queryTerms(query)
    const db = await this.open()
    if (!terms.length) return { mode: 'none', terms, hits: [], docs: 0 }
    const long = terms.filter(t => [...t].length >= 3)
    const short = terms.filter(t => [...t].length < 3)
    let rows
    if (long.length) rows = db.prepare('select rowid as id, doc_id, para, heading, text, bm25(segs) as r from segs where segs match ? order by r limit 2000').all(long.map(ftsQuote).join(' AND '))
    // 全是两字词：每个词各一条 LIKE 在 SQL 里一起 AND（不是只按第一个词取再在内存里筛——第一个词若是常见词，
    // 前 DOC_LIKE_MAX 行可能全不含后面的词，真命中被上限挤掉）。上限仍是 DOC_LIKE_MAX 段（同时含全部短词的段）。
    else rows = db.prepare(`select rowid as id, doc_id, para, heading, text, 0 as r from segs where ${short.map(() => "text like ? escape '\\'").join(' and ')} limit ${DOC_LIKE_MAX}`).all(...short.map(t => `%${likeEscape(t)}%`))
    const lows = terms.map(t => t.toLowerCase())
    const docRow = db.prepare('select title, stage, preset, project from docs where doc_id = ?')
    const seen = new Set()
    const hits = []
    for (const r of rows) {
      const low = String(r.text).toLowerCase()
      if (!lows.every(t => low.includes(t))) continue
      const key = `${r.doc_id}\u0000${r.para}${Number(r.para) === 0 ? `\u0000${r.id}` : ''}`
      if (seen.has(key)) continue
      const d = docRow.get(r.doc_id)
      if (!d) continue
      if (stages?.length && !stages.includes(d.stage)) continue
      seen.add(key)
      hits.push({ doc_id: String(r.doc_id), title: d.title, stage: d.stage, preset: d.preset, project: d.project, para: Number(r.para), heading: String(r.heading || ''), snippet: snippetAround(r.text, terms, DOC_SNIPPET_MAX), r: r.r })
    }
    const out = hits.slice(0, Math.max(1, Math.min(DOC_SEARCH_MAX, limit))).map(({ r, ...h }) => h)
    return { mode: long.length && short.length ? 'fts+like' : long.length ? 'fts' : 'like', terms, hits: out, docs: new Set(hits.map(h => h.doc_id)).size }
  }
}
