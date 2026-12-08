// #26 第 7/8 期：归档、稿库全文检索、设为范文、派生 PPT（逐页稿 + 规则检查 + 交接）、检索召回调优（排除规则）。
// 服务端走 dist（存在时）做 RPC / 工具往返；纯函数（docindex / ppt / sources-core / 页面侧 archive、ppt、settings-sources）直接调。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir, cp, stat, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { DraftRepo } from '../src/server/repo.mjs'
import { DocIndex, docSegments, queryTerms, docIndexFile, DOC_LIKE_MAX } from '../src/server/docindex.mjs'
import { pptSections, chunkSections, outlinePrompt, parseOutline, factCheck, normalizePptRules, pptRuleChecks, outlineMarkdown, PPT_FILES, PPT_LIMITS } from '../src/server/ppt.mjs'
import { normalizeSources, defaultSources, excludeList, excludedBy, excludeRuleFor, DEFAULT_EXCLUDE } from '../src/server/sources-core.mjs'
import { LocalIndex, walkRoot } from '../src/server/fts.mjs'
import { filterExcluded } from '../src/server/sources.mjs'
import { addSamples } from '../src/server/presets.mjs'
import { deskDocs, archivedDocs, archiveFacets, filterArchive, listArchived, searchInput, searchSummary, hitPlace, NO_PROJECT } from '../src/client/archive.mjs'
import { runOutline, pptSummary, factsLine, handoffText } from '../src/client/ppt.mjs'
import { rowsFromList, rowsForSave, addSource, excludeLines, excludeTarget } from '../src/client/settings-sources.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const clientSrc = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')

const BODY = '# 关于第二十一届动漫节的工作汇报\n\n一、总体情况\n\n本届动漫节由东湖大会展中心承办，线下观众超146万人次。\n\n二、主要成效\n\n参展企业2573家，同比增长两成。WCG 赛事吸引509支战队注册。\n\n（一）下一步\n\n继续做好《行政办公手册》修订。\n'

async function setup({ dataDir = true, fetch, apply: applyFn = apply } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd-26-'))
  const data = dataDir ? await mkdtemp(join(tmpdir(), 'gd-26d-')) : ''
  const rpc = new Map(), tools = new Map(), emitted = [], disposers = [], warns = []
  const ctx = {
    config: {}, log: { warn: m => warns.push(m), info() {} },
    lifecycle: { add(fn) { disposers.push(fn); return () => {} } },
    extensions: { rpc: { register(n, fn) { rpc.set(n, fn); return () => {} } }, tools: { register(d) { tools.set(d.name, d); return () => {} } } },
  }
  applyFn(ctx, { root, ...(dataDir ? { dataDir: data } : {}), ...(fetch ? { fetch } : {}) })
  let n = 0
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit: (type, d) => emitted.push({ type, data: d }) }, host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), archive: async () => ({}), get: async () => ({ session: {} }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const tool = (name, input) => tools.get(name).execute(input, run())
  const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { cwd: root, encoding: 'utf8' }).trim()
  const dirOf = id => join(root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
  const done = async () => { for (const fn of disposers.reverse()) await fn(); await rm(root, { recursive: true, force: true }); if (data) await rm(data, { recursive: true, force: true }) }
  return { root, data, call, tool, git, dirOf, emitted, warns, done }
}
const newDoc = async (s, title = '动漫节汇报', body = BODY) => (await s.call('doc.create', { title, preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })).id
const frozenDoc = async (s, title, body) => { const id = await newDoc(s, title, body); await s.call('doc.freeze', { id }); return id }
/** 直接读稿库索引库（不经检索，证明是「保存即更新」而不是检索时补的）。 */
async function indexRows(s, sql, ...args) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(docIndexFile(s.data, s.root))
  try { return db.prepare(sql).all(...args) } finally { db.close() }
}
/** 索引更新在后台排队（touchDoc 不等结果）：轮询到 pred 成立，最多 3 秒；到时仍不成立就把最后一次读到的交给断言。 */
async function indexUntil(s, pred, sql, ...args) {
  let rows = []
  for (let i = 0; i < 150; i++) {
    try { rows = await indexRows(s, sql, ...args) } catch { rows = [] }
    if (pred(rows)) return rows
    await new Promise(r => setTimeout(r, 20))
  }
  return rows
}
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} 超过 ${ms}ms 没返回`)), ms))])

// =====================================================================
// A 归档
// =====================================================================

test('doc.archive: frozen → archived (meta only, project filled, two commits); body and changes/ untouched; not frozen / already archived / tampered body refused', async () => {
  const s = await setup()
  try {
    const draft = await newDoc(s, '未定稿')
    await assert.rejects(s.call('doc.archive', { id: draft }), /not_frozen: 只有已定稿的稿件才能归档/)
    const id = await frozenDoc(s, '定稿一')
    const before = await readFile(join(s.dirOf(id), 'draft.md'), 'utf8')
    const head = s.git('rev-parse', 'HEAD')
    const out = await s.call('doc.archive', { id, project: '  动漫节项目 ' })
    assert.equal(out.meta.stage, 'archived')
    assert.equal(out.meta.project, '动漫节项目')
    assert.ok(out.meta.archived_at && out.meta.archived_commit === out.commit)
    assert.equal(await readFile(join(s.dirOf(id), 'draft.md'), 'utf8'), before)
    const log = s.git('log', '--format=%s', `${head}..HEAD`).split('\n')
    assert.deepEqual(log, ['归档记录：定稿一', '归档：定稿一'])
    const changed = s.git('diff', '--name-only', head, 'HEAD')
    assert.deepEqual(changed.split('\n'), [`docs/${id.slice(0, 4)}/${id.slice(5, 7)}/${id}/meta.yaml`])
    const meta = YAML.parse(await readFile(join(s.dirOf(id), 'meta.yaml'), 'utf8'))
    assert.equal(meta.archived.commit, out.commit)
    assert.ok(s.emitted.some(e => e.type === 'doc.updated' && e.data.reason === 'archive'))
    await assert.rejects(s.call('doc.archive', { id }), /archived: 这篇稿已经归档。归档稿只读，没有解档/)
    // 冻结后有人手改了 draft.md：拒绝归档，不把被改过的正文封存。
    const t = await frozenDoc(s, '被手改')
    await writeFile(join(s.dirOf(t), 'draft.md'), '手改的正文\n')
    await assert.rejects(s.call('doc.archive', { id: t }), /conflict: 定稿正文与冻结时的记录不一致/)
    // 不填项目：保留原值（空）。
    const u = await frozenDoc(s, '不填项目')
    assert.equal((await s.call('doc.archive', { id: u })).meta.project, '')
  } finally { await s.done() }
})

test('R5: frozen AND archived drafts refuse every write to the body and every change proposal (save / propose_changes / decide / rewrite / stage / attach / verify / role override)', async () => {
  const s = await setup()
  try {
    for (const stage of ['frozen', 'archived']) {
      const id = await frozenDoc(s, `只读-${stage}`)
      if (stage === 'archived') await s.call('doc.archive', { id })
      const doc = await s.call('doc.get', { id })
      assert.equal(doc.meta.stage, stage)
      const head = s.git('rev-parse', 'HEAD')
      const body = await readFile(join(s.dirOf(id), 'draft.md'), 'utf8')
      await assert.rejects(s.call('doc.save', { id, body: '改了', base_hash: doc.body_hash }), /frozen: 定稿即冻结，没有解冻/, stage)
      const r = await s.tool('propose_changes', { doc_id: id, base_hash: doc.body_hash, items: [{ para: 2, quote: '本届动漫节', after: '本次动漫节', reason: 'x' }] })
      assert.equal(r.ok, false)
      assert.match(r.content, /^【已定稿，修改未提交】/)
      assert.equal(r.data.next, 'fork')
      const rw = await s.call('change.rewrite_with', { id, para: 2, quote: '本届动漫节由东湖大会展中心承办，线下观众超146万人次。', after: '新版', model: { provider: 'p', model: 'm' } })
      assert.equal(rw.status, 'refused')
      await assert.rejects(s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' }), /frozen/)
      await assert.rejects(s.call('doc.set_stage', { id, to: 'draft' }), /frozen: 阶段不能回退/)
      await assert.rejects(s.call('doc.attach', { id, name: 'a.md', media_base64: Buffer.from('x').toString('base64') }), /frozen/)
      await assert.rejects(s.call('verify.start', { id }), /frozen/)
      await assert.rejects(s.call('role.override', { id, role: 'draft', clear: true }), /frozen/)
      assert.equal(await readFile(join(s.dirOf(id), 'draft.md'), 'utf8'), body, `${stage}: body unchanged`)
      assert.equal(s.git('rev-parse', 'HEAD'), head, `${stage}: no commit`)
      // 唯一的出路：另起新稿（归档稿也行）。
      const fork = await s.call('doc.fork', { id })
      assert.equal((await s.call('doc.get', { id: fork.id })).body, body)
    }
  } finally { await s.done() }
})

test('doc.list: project / frozen_at / archived_at ride along; doc.list {stage: archived} returns only archived drafts (the data source of the archive page)', async () => {
  const s = await setup()
  try {
    const a = await frozenDoc(s, '甲')
    await s.call('doc.archive', { id: a, project: '项目A' })
    await frozenDoc(s, '乙')
    await newDoc(s, '丙')
    const all = await s.call('doc.list', { limit: 50 })
    const row = all.items.find(d => d.id === a)
    assert.equal(row.project, '项目A')
    assert.ok(row.frozen_at && row.archived_at)
    assert.equal(all.items.find(d => d.title === '丙').frozen_at, undefined)
    const arch = await s.call('doc.list', { limit: 50, stage: 'archived' })
    assert.deepEqual(arch.items.map(d => d.title), ['甲'])
  } finally { await s.done() }
})

// =====================================================================
// B 稿库全文检索
// =====================================================================

test('doc.search: paragraph hits with title + para + snippet across ALL stages (frozen and archived included); no hit → empty list, not an error', async () => {
  const s = await setup()
  try {
    const live = await newDoc(s, '起草中', '# 标题\n\n第一段讲会展经济。\n\n第二段说东湖大会展中心的观众。\n')
    const fz = await frozenDoc(s, '已定稿', '# 定稿\n\n定稿里写着东湖大会展中心的场馆面积。\n')
    const ar = await frozenDoc(s, '已归档', '前言。\n\n归档稿提到东湖大会展中心的会议室。\n')
    await s.call('doc.archive', { id: ar })
    const r = await s.call('doc.search', { q: '东湖大会展中心' })
    assert.equal(r.mode, 'fts')
    const by = Object.fromEntries(r.hits.map(h => [h.doc_id, h]))
    assert.deepEqual(Object.keys(by).sort(), [live, fz, ar].sort())
    assert.equal(by[live].para, 2)
    assert.equal(by[live].title, '起草中')
    assert.equal(by[fz].para, 1)
    assert.equal(by[fz].heading, '定稿')
    assert.equal(by[ar].stage, 'archived')
    assert.equal(by[ar].para, 2)
    assert.match(by[ar].snippet, /东湖大会展中心的会议室/)
    assert.equal(r.docs, 3)
    // 归档页：只搜归档稿
    const only = await s.call('doc.search', { q: '东湖大会展中心', stages: ['archived'] })
    assert.deepEqual(only.hits.map(h => h.doc_id), [ar])
    // 两字词走 LIKE（mode 如实标），多个词是 AND
    const like = await s.call('doc.search', { q: '观众' })
    assert.equal(like.mode, 'like')
    assert.deepEqual(like.hits.map(h => h.doc_id), [live])
    const and = await s.call('doc.search', { q: '东湖大会展中心 面积' })
    assert.equal(and.mode, 'fts+like')
    assert.deepEqual(and.hits.map(h => h.doc_id), [fz])
    // 一段超过 800 字被切成几块：两块都含检索词，也只出一条
    const long = await newDoc(s, '长段', `${'子丑寅卯'.repeat(150)}${'辰巳午未'.repeat(100)}子丑寅卯\n`)
    const one = await s.call('doc.search', { q: '子丑寅卯' })
    assert.deepEqual(one.hits.map(h => [h.doc_id, h.para]), [[long, 1]])
    // 没有命中：空列表
    const none = await s.call('doc.search', { q: '完全不存在的词语' })
    assert.deepEqual(none.hits, [])
    assert.equal(none.docs, 0)
  } finally { await s.done() }
})

test('doc index is updated on save / create / accept / freeze / archive / fork (read straight from the index file, no search in between)', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s, '触发', '旧的一段。\n')
    const stageIs = st => rows => rows[0]?.stage === st
    assert.deepEqual((await indexUntil(s, stageIs('draft'), 'select stage from docs where doc_id = ?', id)).map(r => r.stage), ['draft'], 'create')
    const doc = await s.call('doc.get', { id })
    await s.call('doc.save', { id, body: '保存后的新段落含有甲乙丙丁。\n', base_hash: doc.body_hash })
    assert.equal((await indexUntil(s, r => r.length === 1, "select doc_id from segs where text like '%甲乙丙丁%'")).length, 1, 'save')
    // 接受修改：正文变了也要更新
    const d2 = await s.call('doc.get', { id })
    await s.tool('propose_changes', { doc_id: id, base_hash: d2.body_hash, items: [{ para: 1, quote: '甲乙丙丁', after: '戊己庚辛', reason: 'x' }] })
    await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    assert.equal((await indexUntil(s, r => r.length === 1, "select doc_id from segs where text like '%戊己庚辛%'")).length, 1, 'accept')
    assert.equal((await indexUntil(s, r => r.length === 0, "select doc_id from segs where text like '%甲乙丙丁%'")).length, 0, 'old text gone')
    await s.call('doc.freeze', { id })
    assert.equal((await indexUntil(s, stageIs('frozen'), 'select stage from docs where doc_id = ?', id))[0]?.stage, 'frozen', 'freeze')
    await s.call('doc.archive', { id })
    assert.equal((await indexUntil(s, stageIs('archived'), 'select stage from docs where doc_id = ?', id))[0]?.stage, 'archived', 'archive')
    const fork = await s.call('doc.fork', { id, title: '新稿' })
    assert.equal((await indexUntil(s, stageIs('draft'), 'select stage from docs where doc_id = ?', fork.id))[0]?.stage, 'draft', 'fork')
  } finally { await s.done() }
})

test('doc.search syncs first: a draft.md edited outside the plugin, and a deleted draft, are reflected; doc.reindex rebuilds from scratch', async () => {
  const s = await setup()
  try {
    const a = await newDoc(s, '外改', '原来的句子。\n')
    const b = await newDoc(s, '要删', '要删的稿里有壬癸子丑。\n')
    await s.call('doc.search', { q: '原来的' })
    await writeFile(join(s.dirOf(a), 'draft.md'), '外部编辑器写进来的寅卯辰巳。\n')
    await rm(s.dirOf(b), { recursive: true, force: true })
    const r = await s.call('doc.search', { q: '寅卯辰巳' })
    assert.deepEqual(r.hits.map(h => h.doc_id), [a])
    assert.equal(r.indexed.removed, 1)
    assert.deepEqual((await s.call('doc.search', { q: '壬癸子丑' })).hits, [])
    const quiet = await s.call('doc.search', { q: '寅卯辰巳' })
    assert.deepEqual(quiet.indexed, { docs: 1, updated: 0, removed: 0 }, 'unchanged signature → skipped, nothing re-indexed')
    const full = await s.call('doc.reindex', null)
    assert.equal(full.indexed, 1)
    assert.equal(full.skipped, 0)
    assert.equal(full.docs, 1)
  } finally { await s.done() }
})

test('search_local tool goes through the doc index: paragraph numbers, archived drafts found, nothing found says so', async () => {
  const s = await setup()
  try {
    const id = await frozenDoc(s, '归档的', '第一段。\n\n第二段写了午未申酉。\n')
    await s.call('doc.archive', { id })
    const r = await s.tool('search_local', { query: '午未申酉' })
    assert.equal(r.ok, true)
    assert.match(r.content, new RegExp(`《归档的》\\(${id}\\) 第 2 段：…第二段写了午未申酉。…`))
    assert.equal(r.data.hits[0].stage, 'archived')
    const none = await s.tool('search_local', { query: '没有这个词' })
    assert.equal(none.content, '没有找到「没有这个词」。')
  } finally { await s.done() }
})

test('doc index without a plugin data dir lives in memory and still answers; a corrupt index file gives Chinese, raw text only in the log', async () => {
  const mem = await setup({ dataDir: false })
  try {
    await newDoc(mem, '内存', '内存索引里的戌亥。\n')
    assert.equal((await mem.call('doc.search', { q: '内存索引' })).hits.length, 1)
  } finally { await mem.done() }
  const s = await setup()
  try {
    const file = docIndexFile(s.data, s.root)
    // #27 有意改动：库文件写坏（不是 SQLite）时检索前的同步会删掉坏库、从稿件仓库整库重建——检索自愈，不再报错。
    // 「非 DeskError 只给中文、原文进日志」改用打不开的库验证：库路径被一个目录占着（SQLITE_CANTOPEN，不是损坏，不删不重建）。
    await mkdir(file, { recursive: true })
    await newDoc(s, '坏库')
    await assert.rejects(s.call('doc.search', { q: '动漫节' }), err => /检索稿库失败（出错原因已记入插件日志）/.test(err.message) && !/database|SQLITE|unable to open/i.test(err.message))
    assert.ok(s.warns.some(w => /unable to open|database/i.test(w)), 'raw error logged')
    await rm(file, { recursive: true, force: true })
    await writeFile(file, 'this is not a sqlite database at all, just garbage bytes '.repeat(50))
    assert.ok((await s.call('doc.search', { q: '动漫节' })).hits.length >= 1, 'garbage index file: rebuilt from the repo on the next search')
  } finally { await s.done() }
})

test('docindex pure: segments use the desk paragraph numbering; long paragraphs keep their number; query split on any whitespace', () => {
  const segs = docSegments(`# 标\n\n甲。\n\n## 小节\n\n乙${'长'.repeat(1700)}`)
  assert.deepEqual(segs.slice(0, 3).map(x => [x.para, x.heading]), [[0, '标'], [1, '标'], [0, '小节']])
  assert.deepEqual(segs.slice(3).map(x => [x.para, x.heading, x.text.length]), [[2, '小节', 800], [2, '小节', 800], [2, '小节', 101]])
  assert.deepEqual(queryTerms(' 会展\u3000中心  会展 '), ['会展', '中心'])
})

// =====================================================================
// C 设为范文
// =====================================================================

test('sample.from_doc: a frozen or archived draft lands in presets/<id>/samples/<title>.md, measured stats recomputed, one commit; draft only read; repeat → already, no commit; drafts refused', async () => {
  const s = await setup()
  try {
    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报' })
    const keep = await s.call('sample.from_doc', { id: await frozenDoc(s, '已有范文', '# 旧\n\n一、旧范文\n\n这是早就在的范文。\n'), preset: 'huibao' })
    assert.equal(keep.added.length, 1)
    const id = await frozenDoc(s, '动漫节汇报')
    await s.call('doc.archive', { id })
    const before = await readFile(join(s.dirOf(id), 'draft.md'), 'utf8')
    const head = s.git('rev-parse', 'HEAD')
    const r = await s.call('sample.from_doc', { id, preset: 'huibao' })
    assert.deepEqual(r.added.map(a => a.path), ['samples/动漫节汇报.md'])
    assert.equal(r.preset_name, '汇报')
    assert.match(r.message, /已设为「汇报」的范文/)
    assert.equal(await readFile(join(s.root, 'presets/huibao/samples/动漫节汇报.md'), 'utf8'), before, 'sample = the frozen body')
    assert.equal(await readFile(join(s.dirOf(id), 'draft.md'), 'utf8'), before, 'R1: draft only read')
    const preset = YAML.parse(await readFile(join(s.root, 'presets/huibao/preset.yaml'), 'utf8'))
    assert.deepEqual(preset.samples, ['samples/已有范文.md', 'samples/动漫节汇报.md'], 'existing sample kept')
    assert.equal(preset.style.measured.outline.l1[1], 2, 'measured recomputed over both (max 「一、」 lines = 2)')
    assert.deepEqual(s.git('log', '--format=%s', `${head}..HEAD`).split('\n'), [`设为范文（${id}）：汇报（huibao）← 动漫节汇报.md`])
    const head2 = s.git('rev-parse', 'HEAD')
    const again = await s.call('sample.from_doc', { id, preset: 'huibao' })
    assert.deepEqual(again.added, [])
    assert.deepEqual(again.already, ['samples/动漫节汇报.md'])
    assert.match(again.message, /已经在「汇报」的范文里/)
    assert.equal(again.commit, '')
    assert.equal(s.git('rev-parse', 'HEAD'), head2, 'no commit on repeat')
    const draft = await newDoc(s, '没定稿')
    await assert.rejects(s.call('sample.from_doc', { id: draft, preset: 'huibao' }), /not_frozen/)
    await assert.rejects(s.call('sample.from_doc', { id, preset: 'nope' }), /not_found: 找不到文体预设「nope」/)
  } finally { await s.done() }
})

test('addSamples dedupe: two concurrent 「设为范文」 of the same body add it once (the check runs inside the write lock)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-26s-'))
  try {
    const repo = new DraftRepo(root)
    await repo.ensure()
    const { savePreset } = await import('../src/server/presets.mjs')
    await savePreset(repo, { id: 'x', create: true, name: 'X' })
    const file = { name: '同一篇.md', buffer: Buffer.from('# 同一篇\n\n内容。\n') }
    const [a, b] = await Promise.all([addSamples(repo, 'x', [file], { dedupe: true }), addSamples(repo, 'x', [file], { dedupe: true })])
    assert.equal(a.added.length + b.added.length, 1)
    assert.equal(a.duplicates.length + b.duplicates.length, 1)
    const preset = YAML.parse(await readFile(join(root, 'presets/x/preset.yaml'), 'utf8'))
    assert.deepEqual(preset.samples, ['samples/同一篇.md'])
    // 不开 dedupe（设置页上传范文）照旧：同名加 -2
    const c = await addSamples(repo, 'x', [file])
    assert.deepEqual(c.added.map(x => x.path), ['samples/同一篇-2.md'])
  } finally { await rm(root, { recursive: true, force: true }) }
})

// =====================================================================
// D 派生 PPT
// =====================================================================

const MODEL_OUT = '```json\n' + JSON.stringify({ pages: [
  { title: '总体情况', bullets: ['东湖大会展中心承办', '线下观众超146万人次', '线下观众达到200万人次'], notes: '本届动漫节由东湖大会展中心承办。观众同比增长三成。', paras: [2, 99] },
  { title: '上海国际会展中心参与', bullets: ['x'], paras: [4] },
  { title: '主要成效', bullets: ['参展企业2573家', 'WCG 赛事吸引509支战队', 'XYZ 联盟新增'], notes: '', paras: [4] },
] }) + '\n```'

test('ppt pure: sections by 「一、」/# headings with [n] text; chunks ≤ limit; prompt forbids new facts and asks for JSON; parseOutline tolerates fences / bare arrays and rejects junk', () => {
  const secs = pptSections(BODY, '标题')
  assert.deepEqual(secs.map(x => [x.title, x.paras]), [['一、总体情况', [1, 2]], ['二、主要成效', [3, 4, 5, 6]]])
  assert.match(secs[0].text, /^\[1\] 一、总体情况\n\n\[2\] 本届动漫节/)
  assert.deepEqual(pptSections('开头一段。\n\n# 甲\n\n乙。\n', '稿').map(x => x.title), ['稿（开篇）', '甲'])
  assert.deepEqual(chunkSections([{ text: 'a'.repeat(6) }, { text: 'b'.repeat(6) }, { text: 'c'.repeat(3) }], 10).map(c => c.length), [1, 2])
  const p = outlinePrompt({ title: 'T', sections: secs, rules: [{ text: '每页不超过 4 条' }], part: 2, parts: 3 })
  assert.match(p, /不许新增任何数字、日期、人名、单位名、项目名或结论/)
  assert.match(p, /这是第 2 次/)
  assert.match(p, /每页不超过 4 条/)
  assert.match(p, /只输出 JSON/)
  assert.equal(parseOutline(MODEL_OUT).length, 3)
  assert.deepEqual(parseOutline('前言[{"title":"甲","bullets":"一条","paras":[1,"x",0]}]后记'), [{ title: '甲', bullets: ['一条'], notes: '', paras: [1] }])
  assert.throws(() => parseOutline('没有 JSON'), /没有 JSON 逐页稿/)
  assert.throws(() => parseOutline('{"pages": [1, 2'), /不是合法 JSON/)
  assert.throws(() => parseOutline('{"slides": []}'), /没有 pages 列表/)
})

test('ppt factCheck: numbers and names must trace back to the frozen body — bullet dropped, notes sentence dropped, title → whole page dropped; paras clipped to real ones; facts carry their paragraph', () => {
  const { pages, removed } = factCheck(parseOutline(MODEL_OUT), BODY)
  assert.deepEqual(pages.map(p => [p.no, p.title, p.bullets]), [[1, '总体情况', ['东湖大会展中心承办', '线下观众超146万人次']], [2, '主要成效', ['参展企业2573家', 'WCG 赛事吸引509支战队']]])
  assert.equal(pages[0].notes, '本届动漫节由东湖大会展中心承办。')
  assert.deepEqual(pages[0].paras, [2])
  assert.deepEqual(removed.map(r => [r.page, r.field, r.reason]), [
    [1, 'bullet', '数字「200万人次」正文里没有'],
    [1, 'notes', '数字「三成」正文里没有'],
    [2, 'title', '专名「上海国际会展中心」正文里没有，整页删去'],
    [3, 'bullet', '专名「XYZ」正文里没有'],
  ])
  assert.ok(pages[0].facts.some(f => f.kind === 'number' && f.text === '146万人次' && f.para === 2))
  assert.ok(pages[1].facts.some(f => f.kind === 'name' && f.text === 'WCG' && f.para === 4))
  // 书名号里的名称要原样在正文里；削字后剩「会展中心」这种泛称不算对上
  assert.equal(factCheck([{ title: '修订《行政办公手册》', bullets: [], notes: '', paras: [] }], BODY).pages.length, 1)
  assert.equal(factCheck([{ title: '修订《会展手册》', bullets: [], notes: '', paras: [] }], BODY).pages.length, 0)
  assert.equal(factCheck([{ title: '由东湖大会展中心牵头', bullets: [], notes: '', paras: [] }], BODY).pages.length, 1)
  // 口径库里的说法也算专名
  assert.equal(factCheck([{ title: '大会展中心', bullets: ['我司承办'], notes: '', paras: [] }], BODY, { lexicon: [{ name: '东湖大会展中心', aliases: ['大会展中心'] }] }).removed[0].reason, '专名「我司」正文里没有')
})

test('ppt rules: ppt_rules texts are read as checks (pages / bullets / title / bullet length / notes), unknown ones are 「需人工对照」, two built-ins always run', () => {
  const rules = normalizePptRules(['全稿不超过 1 页', { text: '每页不超过 1 条要点' }, '标题不超过 4 字', '每条要点不超过 5 字', '每页都要有讲稿备注', '配色要稳重', { text: '自定义', max_bullets: 9 }, 42, ''])
  assert.deepEqual(rules.map(r => Object.keys(r).filter(k => k !== 'text')), [['max_pages'], ['max_bullets'], ['max_title_chars'], ['max_bullet_chars'], ['notes_required'], [], ['max_bullets']])
  const { pages } = factCheck(parseOutline(MODEL_OUT), BODY)
  const checks = pptRuleChecks(pages, rules)
  assert.deepEqual(checks.map(c => [c.source, c.status]), [['preset', 'fail'], ['preset', 'fail'], ['preset', 'pass'], ['preset', 'fail'], ['preset', 'fail'], ['preset', 'manual'], ['preset', 'pass'], ['builtin', 'pass'], ['builtin', 'pass']])
  assert.equal(checks[0].detail, '共 2 页（上限 1）')
  assert.match(checks[1].detail, /第 1 页 2 条要点（上限 1）；第 2 页 2 条要点（上限 1）/)
  assert.match(checks[3].detail, /第 1 页第 1 条 9 字（上限 5）/)
  assert.equal(checks[4].detail, '第 2 页没有讲稿备注')
  assert.match(checks[5].detail, /需人工对照|认不出/)
  const md = outlineMarkdown({ doc: { id: 'd', title: 'T', frozen_commit: 'abcdef123' }, pages, checks })
  assert.match(md, /^# T\n/)
  assert.match(md, /---\n\n## 第 1 页 · 总体情况\n\n- 东湖大会展中心承办\n- 线下观众超146万人次\n\n讲稿：本届动漫节由东湖大会展中心承办。\n\n出处：正文第 2 段/)
  assert.match(md, /未通过：每页不超过 1 条要点/)
  assert.match(md, /需人工对照：配色要稳重/)
})

test('ppt.prepare → ppt.save: frozen only; writes out/pages.yaml + out/逐页稿.md, commits ONLY out/; body untouched; facts checked; preset ppt_rules (inherited) checked; stale hash and bad output refused; ppt.download returns the files', async () => {
  const s = await setup()
  try {
    const draft = await newDoc(s, '没定稿')
    await assert.rejects(s.call('ppt.prepare', { id: draft }), /not_frozen: 逐页稿只从定稿派生/)
    const tampered = await frozenDoc(s, '被手改的定稿')
    await writeFile(join(s.dirOf(tampered), 'draft.md'), '冻结后被人手改的正文 999 万人次。\n')
    await assert.rejects(s.call('ppt.prepare', { id: tampered }), /conflict: 定稿正文与冻结时的记录不一致，已拒绝派生/)
    await s.call('preset.save', { id: 'base', create: true, name: '底' })
    await s.call('preset.save', { id: 'kid', create: true, name: '子', extends: 'base' })
    const baseFile = join(s.root, 'presets/base/preset.yaml')
    await writeFile(baseFile, (await readFile(baseFile, 'utf8')).replace('ppt_rules: []', 'ppt_rules:\n  - 每页不超过 1 条要点\n  - 配色要稳重'))
    const { id } = await s.call('doc.create', { title: '动漫节汇报', preset: 'kid', start_mode: 'import', import_markdown: BODY, import_name: 'a.md' })
    await s.call('doc.freeze', { id })
    const prep = await s.call('ppt.prepare', { id })
    assert.equal(prep.chunks.length, 1)
    assert.deepEqual(prep.chunks[0].sections, ['一、总体情况', '二、主要成效'])
    assert.match(prep.chunks[0].prompt, /\[4\] 参展企业2573家/)
    assert.equal(prep.role.role, 'outline')
    assert.deepEqual(prep.rules, ['每页不超过 1 条要点', '配色要稳重'])
    assert.equal(prep.rules_from, 'base')
    const body = await readFile(join(s.dirOf(id), 'draft.md'), 'utf8')
    await assert.rejects(s.call('ppt.save', { id, body_hash: 'x'.repeat(64), outputs: [MODEL_OUT] }), /stale_base/)
    await assert.rejects(s.call('ppt.save', { id, body_hash: prep.body_hash, outputs: ['我不会写 JSON'] }), /bad_output: 模型输出里没有 JSON 逐页稿/)
    await assert.rejects(s.call('ppt.save', { id, body_hash: prep.body_hash, outputs: [JSON.stringify({ pages: [{ title: '虚构 2099 年', bullets: [] }] })] }), /bad_output: 每一页都含正文里没有的事实/)
    const head = s.git('rev-parse', 'HEAD')
    const res = await s.call('ppt.save', { id, body_hash: prep.body_hash, outputs: [MODEL_OUT], model: { provider: 'p', model: 'm1' } })
    assert.equal(res.pages.length, 2)
    assert.equal(res.removed.length, 4)
    assert.deepEqual(res.checks.map(c => c.status), ['fail', 'manual', 'pass', 'pass'])
    assert.equal(res.rules_from, 'base')
    assert.deepEqual(s.git('diff', '--name-only', head, 'HEAD').split('\n').sort(), [`docs/${id.slice(0, 4)}/${id.slice(5, 7)}/${id}/${PPT_FILES.yaml}`, `docs/${id.slice(0, 4)}/${id.slice(5, 7)}/${id}/${PPT_FILES.md}`].sort())
    assert.equal(await readFile(join(s.dirOf(id), 'draft.md'), 'utf8'), body, 'R1: body untouched')
    const y = YAML.parse(await readFile(res.paths.yaml, 'utf8'))
    assert.equal(y.body_hash, prep.body_hash)
    assert.deepEqual(y.model, { provider: 'p', model: 'm1' })
    assert.equal(y.pages[1].facts.find(f => f.text === '2573家').para, 4)
    assert.equal(y.removed.length, 4)
    const md = await readFile(res.paths.md, 'utf8')
    assert.match(md, /## 第 2 页 · 主要成效/)
    assert.ok(!md.includes('200万') && !md.includes('上海国际'), 'removed facts are not in the handoff file')
    const dl = await s.call('ppt.download', { id })
    assert.equal(dl.name, '逐页稿.md')
    assert.equal(Buffer.from(dl.data_base64, 'base64').toString('utf8'), md)
    assert.equal((await s.call('ppt.download', { id, which: 'yaml' })).name, 'pages.yaml')
    // 同一份再派生：内容相同不新增提交以外的东西（生成时间变了照样提交，只动 out/）
    const again = await s.call('ppt.save', { id, body_hash: prep.body_hash, outputs: [MODEL_OUT] })
    assert.ok(s.git('show', '--name-only', '--format=', 'HEAD').split('\n').every(p => p.includes('/out/')), again.commit)
    // 归档稿同样可以派生
    await s.call('doc.archive', { id })
    assert.equal((await s.call('ppt.prepare', { id })).body_hash, prep.body_hash)
    await assert.rejects(s.call('ppt.download', { id: draft }), /not_found: out\/逐页稿.md 不存在/)
  } finally { await s.done() }
})

// =====================================================================
// E 检索召回调优：排除规则
// =====================================================================

test('exclude rules: missing key → suggested defaults (log.md, sync conflicts, _staging, 副本*, xlsx fragments); an explicit [] is respected; matcher works on paths and bare names', () => {
  const { sources } = normalizeSources([{ id: 'doc', type: 'folder-of-doc' }, { id: 'local', type: 'fts', roots: ['/x'] }, { id: 'zzk', type: 'mcp' }, { id: 'l2', type: 'fts', roots: ['/y'], exclude: [] }, { id: 'l3', type: 'fts', roots: ['/z'], exclude: 'a/**' }])
  assert.deepEqual(sources.find(s => s.id === 'local').exclude, DEFAULT_EXCLUDE.fts)
  assert.deepEqual(sources.find(s => s.id === 'zzk').exclude, DEFAULT_EXCLUDE.mcp)
  assert.deepEqual(sources.find(s => s.id === 'l2').exclude, [])
  assert.deepEqual(sources.find(s => s.id === 'l3').exclude, ['a/**'])
  assert.deepEqual(defaultSources().find(s => s.id === 'local').exclude, DEFAULT_EXCLUDE.fts)
  assert.deepEqual(excludeList([' a ', 'a', '', 'b']), ['a', 'b'])
  const fts = DEFAULT_EXCLUDE.fts
  assert.equal(excludedBy('log.md', fts), '**/log.md')
  assert.equal(excludedBy('sub/log.md', fts), '**/log.md')
  assert.equal(excludedBy('log.sync-conflict-20260716-024256-DIFMNLI.md', fts), '**/log.sync-conflict-*')
  assert.equal(excludedBy('raw/_staging/3-月/reports/x.md', fts), '**/_staging/**')
  assert.equal(excludedBy('reports/副本会展汇报.md', fts), '**/副本*')
  assert.equal(excludedBy('concepts/风险管控汇报.md', fts), '')
  assert.equal(excludedBy('catalog.md', fts), '', 'log.md does not match a longer name')
  assert.equal(excludedBy('raw/_staging/2026-年/5-月/plans/20260508-自办展SOP计划-xlsx.md', DEFAULT_EXCLUDE.mcp), '**/*-xlsx.md')
  assert.equal(excludedBy('raw/_staging/2026-年/5-月/misc/撰写方向确认稿.md', DEFAULT_EXCLUDE.mcp), '')
  assert.equal(excludedBy('deep/dir/notes.md', ['notes.md']), 'notes.md', 'a rule without / matches the file name at any depth')
  assert.equal(excludeRuleFor('a/b*c?.md'), 'a/b?c?.md')
  assert.deepEqual(filterExcluded([{ title: 'raw/x-xlsx.md' }, { title: 'raw/y.md' }], DEFAULT_EXCLUDE.mcp), { list: [{ title: 'raw/y.md' }], excluded: 1 })
})

test('exclude rules in the local index: excluded files are not walked, not indexed (reindex removes them) and dropped at search time without taking a slot', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd-26kb-'))
  const data = await mkdtemp(join(tmpdir(), 'gd-26ix-'))
  try {
    await mkdir(join(dir, 'raw/_staging'), { recursive: true })
    await writeFile(join(dir, 'log.md'), '动漫节观众 运行日志一\n\n动漫节观众 运行日志二\n')
    await writeFile(join(dir, 'raw/_staging/x-xlsx.md'), '动漫节观众 Unnamed: 0 | Unnamed: 1\n')
    await writeFile(join(dir, '汇报.md'), '动漫节观众超过一百万。\n')
    const seen = []
    await walkRoot(dir, ['**/*.md'], { exclude: DEFAULT_EXCLUDE.fts, onFile: (abs, rel) => { seen.push(rel) } })
    assert.deepEqual(seen, ['汇报.md'])
    const idx = new LocalIndex(join(data, 'i.sqlite'))
    await idx.reindex({ roots: [dir], include: ['**/*.md'] })
    const before = await idx.search(['动漫节观众'], { limit: 6 })
    assert.equal(before.hits.length, 4)
    const after = await idx.search(['动漫节观众'], { limit: 1, exclude: DEFAULT_EXCLUDE.fts })
    assert.deepEqual(after.hits.map(h => h.rel), ['汇报.md'], 'excluded hits do not use up the limit')
    assert.equal(after.excluded, 3)
    const re = await idx.reindex({ roots: [dir], include: ['**/*.md'], exclude: DEFAULT_EXCLUDE.fts })
    assert.equal(re.removed, 2)
    assert.equal(re.files, 1)
    idx.close()
  } finally { await rm(dir, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

test('source.exclude: 「不再从这个文件取」 adds a rule relative to the root, commits sources.yaml; already excluded → no change; source.save keeps an explicit [] and it survives reload; source.test reports the count', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd-26kb-'))
  const s = await setup()
  try {
    await mkdir(join(dir, 'concepts'), { recursive: true })
    await writeFile(join(dir, 'log.md'), '观众数据 日志\n')
    await writeFile(join(dir, 'concepts/风险.md'), '观众数据 风险\n')
    await writeFile(join(dir, 'concepts/汇报.md'), '观众数据 汇报\n')
    const rows = defaultSources().map(r => (r.id === 'local' ? { ...r, roots: [dir], exclude: [] } : r))
    await s.call('source.save', { sources: rows })
    assert.deepEqual((await s.call('source.list', null)).sources.find(x => x.id === 'local').exclude, [], 'explicit [] kept (not replaced by defaults)')
    const yml = YAML.parse((await readFile(join(s.root, 'sources.yaml'), 'utf8')))
    assert.deepEqual(yml.find(x => x.id === 'local').exclude, [])
    const run = async () => { const t = (await s.call('source.reindex', { id: 'local' })).task; for (let i = 0; i < 200; i++) { const st = await s.call('task.get', { task: t }); if (st.state !== 'running') return st; await new Promise(r => setTimeout(r, 20)) } }
    await run()
    const t1 = await s.call('source.test', { id: 'local', q: '观众数据' })
    assert.equal(t1.hits.length, 3)
    const hit = t1.hits.find(h => h.path.endsWith('concepts/风险.md'))
    const head = s.git('rev-parse', 'HEAD')
    const ex = await s.call('source.exclude', { id: 'local', path: hit.path })
    assert.equal(ex.added, true)
    assert.equal(ex.rule, 'concepts/风险.md')
    assert.deepEqual(ex.sources.find(x => x.id === 'local').exclude, ['concepts/风险.md'])
    assert.deepEqual(s.git('log', '--format=%s', `${head}..HEAD`).split('\n'), ['更新数据源配置'])
    const t2 = await s.call('source.test', { id: 'local', q: '观众数据' })
    assert.equal(t2.hits.length, 2)
    assert.ok(!t2.hits.some(h => h.path.endsWith('风险.md')))
    assert.match(t2.message, /按排除规则略去 1 条/)
    const head2 = s.git('rev-parse', 'HEAD')
    const same = await s.call('source.exclude', { id: 'local', path: hit.path })
    assert.equal(same.added, false)
    assert.equal(s.git('rev-parse', 'HEAD'), head2, 'already excluded → no commit')
    await assert.rejects(s.call('source.exclude', { id: 'doc', path: 'x' }), /invalid_input: 「本稿资料」不是本地文件库、MCP 知识库或 HTTP 知识库/) // #59 文案加了 HTTP 知识库
    await assert.rejects(s.call('source.exclude', { id: 'nope', path: 'x' }), /not_found/)
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})


/** 最小的 MCP 知识库假端点：search_knowledge 回两条 xlsx 碎片 + 一条正常文档，记下每次检索的参数。 */
function fakeZzk() {
  const calls = []
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (body.id === undefined) return new Response(null, { status: 202 })
    const reply = result => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }), { status: 200, headers: { 'content-type': 'application/json' } })
    if (body.method === 'initialize') return reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'weknora' } })
    calls.push({ name: body.params.name, args: body.params.arguments })
    if (body.params.name === 'search_knowledge') return reply({ content: [{ type: 'text', text: '' }], structuredContent: { mode: 'hybrid', results: [
      { knowledge_title: 'raw/_staging/5-月/plans/自办展SOP计划-xlsx.md', chunk_index: 12, content: 'Unnamed: 0 | Unnamed: 1 | 动漫节观众', score: 0.9 },
      { knowledge_title: 'raw/_staging/5-月/plans/票务-xlsx.md', chunk_index: 3, content: 'Unnamed: 2 | 动漫节观众', score: 0.8 },
      { knowledge_title: 'raw/02_历届关键数据汇总.md', chunk_index: 5, content: '动漫节观众数据创历史新高。', score: 0.7 },
    ] } })
    return reply({ content: [{ type: 'text', text: '<search_results count="0"></search_results>' }] })
  }
  return { fetch, calls }
}

test('drafting run (chat.prepare): default exclude rules keep log.md and xlsx fragments out of the 资料 blocks and out of the doc sources.yaml; zzk is asked for twice the pick so the slots are not wasted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd-26kb-'))
  const z = fakeZzk()
  const s = await setup({ fetch: z.fetch })
  try {
    await writeFile(join(dir, 'log.md'), '动漫节观众 运行日志：补了概念页。\n')
    await writeFile(join(dir, 'log.sync-conflict-20260716-024256-DIFMNLI.md'), '动漫节观众 冲突副本里的运行日志。\n')
    await writeFile(join(dir, '汇报.md'), '动漫节观众超过一百万人次。\n')
    // 先不排除地建好索引（日志也进了库），再换成不写 exclude 键的登记（升级前的 sources.yaml 就是这样）→ 建议值在检索时生效，不必重建
    await s.call('source.list', null)
    const reg = exclude => [{ id: 'doc', type: 'folder-of-doc' }, { id: 'local', type: 'fts', name: '本地', roots: [dir], ...(exclude ? { exclude } : {}) }, { id: 'zzk', type: 'mcp', name: 'MCP 知识库', url: 'https://zzk.example/mcp/1', wiki: false }]
    await writeFile(join(s.root, 'sources.yaml'), YAML.stringify(reg([])))
    await s.call('source.save', { sources: (await s.call('source.list', null)).sources.map(({ roots_status, index, token_set, ...r }) => r), tokens: [{ id: 'zzk', token: 'tok-123456' }] })
    const t = (await s.call('source.reindex', { id: 'local' })).task
    for (let i = 0; i < 200 && (await s.call('task.get', { task: t })).state === 'running'; i++) await new Promise(r => setTimeout(r, 20))
    assert.equal((await s.call('task.get', { task: t })).reindex.files, 3, 'log files indexed while there were no rules')
    const yml = YAML.parse(await readFile(join(s.root, 'sources.yaml'), 'utf8'))
    await writeFile(join(s.root, 'sources.yaml'), YAML.stringify(yml.map(x => { if (x.id === 'local') { const { exclude, ...rest } = x; return rest } return x })))
    assert.deepEqual((await s.call('source.list', null)).sources.find(x => x.id === 'local').exclude, DEFAULT_EXCLUDE.fts, 'no key → suggested rules')
    const { id } = await s.call('doc.create', { title: '观众', preset: 'blank', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id, query: '动漫节观众' })
    const local = prep.context_items.find(i => i.id === 'materials:local')
    assert.deepEqual(local.entries.map(e => e.path.split('/').pop()), ['汇报.md'])
    assert.match(local.text, /按排除规则略去 2 条/)
    const zzk = prep.context_items.find(i => i.id === 'materials:zzk')
    assert.deepEqual(zzk.entries.map(e => e.title), ['raw/02_历届关键数据汇总.md'])
    assert.match(zzk.text, /按排除规则略去 2 条/)
    assert.equal(z.calls.find(c => c.name === 'search_knowledge').args.limit, 12, 'twice MATERIAL_PICK.zzk when rules exist')
    const recs = YAML.parse(await readFile(join(s.dirOf(id), 'sources.yaml'), 'utf8'))
    assert.ok(!recs.some(r => /log|xlsx/.test(`${r.path || ''}${r.title || ''}`)), 'excluded files never recorded as sources')
    assert.ok(!prep.instructions.includes('运行日志') && !prep.instructions.includes('Unnamed'))
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

// =====================================================================
// 页面侧纯函数与接线
// =====================================================================

test('archive page pure: tree hides archived; archive list newest-archived first; facets only real values; filters by preset / month / project (incl. 未填项目); search scope by view', () => {
  const docs = [
    { id: '2026-11-02-a', title: 'A', stage: 'archived', preset: 'huibao', project: '甲', archived_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    { id: '2026-12-01-b', title: 'B', stage: 'archived', preset: 'blank', project: '', archived_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' },
    { id: '2026-12-01-c', title: 'C', stage: 'frozen', preset: 'blank', project: '', updated_at: '2026-12-03T00:00:00Z' },
    { id: '2026-12-01-d', title: 'D', stage: 'draft', preset: 'blank', project: '', updated_at: '2026-12-03T00:00:00Z' },
  ]
  assert.deepEqual(deskDocs(docs).map(d => d.id.slice(-1)), ['c', 'd'])
  assert.deepEqual(archivedDocs(docs).map(d => d.id.slice(-1)), ['b', 'a'])
  const f = archiveFacets(docs, { huibao: '汇报' })
  assert.deepEqual(f.presets.map(p => [p.value, p.label, p.n]).sort(), [['blank', 'blank', 1], ['huibao', '汇报', 1]])
  assert.deepEqual(f.months.map(m => m.value), ['2026-12', '2026-11'])
  assert.deepEqual(f.projects.map(p => [p.value, p.label]), [['甲', '甲'], ['', '未填项目']])
  assert.deepEqual(filterArchive(docs, { preset: 'huibao' }).map(d => d.id.slice(-1)), ['a'])
  assert.deepEqual(filterArchive(docs, { month: '2026-12' }).map(d => d.id.slice(-1)), ['b'])
  assert.deepEqual(filterArchive(docs, { project: NO_PROJECT }).map(d => d.id.slice(-1)), ['b'])
  assert.deepEqual(filterArchive(docs, { project: '甲' }).map(d => d.id.slice(-1)), ['a'])
  assert.equal(searchInput('   ', 'docs'), null)
  assert.deepEqual(searchInput(' 会展 ', 'docs'), { q: '会展', limit: 30 })
  assert.deepEqual(searchInput('会展', 'archive'), { q: '会展', limit: 30, stages: ['archived'] })
  assert.equal(searchSummary({ mode: 'like', hits: [], docs: 0 }, '会展'), '没有找到「会展」（LIKE（两字词））')
  assert.equal(searchSummary({ mode: 'fts', hits: [{}, {}], docs: 1 }, '大会展'), '「大会展」命中 2 段，1 篇稿（FTS5 trigram）')
  assert.equal(hitPlace({ para: 3, heading: '一、总体' }), '第 3 段 · 一、总体')
  assert.equal(hitPlace({ para: 0, heading: '一、总体' }), '标题')
})

test('page ppt pure: runOutline calls the model once per chunk in order, drops an effort the model rejects, fails whole with the chunk number; summary and handoff wording', async () => {
  const seen = []
  const respond = async input => { seen.push(input); return { output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `块${seen.length}` }] }] } }
  assert.deepEqual(await runOutline({ respond, modelId: 'p/m', chunks: [{ prompt: 'A' }, { prompt: 'B' }] }), ['块1', '块2'])
  assert.deepEqual(seen.map(x => [x.model, x.input]), [['p/m', 'A'], ['p/m', 'B']])
  let n = 0
  const picky = async input => { n++; if (input.reasoning) throw new Error('400 reasoning_effort is not supported'); return { output_text: 'ok' } }
  assert.deepEqual(await runOutline({ respond: picky, modelId: 'x', chunks: [{ prompt: 'A' }], effort: 'high' }), ['ok'])
  assert.equal(n, 2)
  await assert.rejects(runOutline({ respond: async () => ({ output: [] }), modelId: 'x', chunks: [{ prompt: 'A' }, { prompt: 'B' }] }), /第 1\/2 块：模型没有返回正文/)
  const sum = pptSummary({ pages: [1, 2], removed: [{}], checks: [{ status: 'pass' }, { status: 'fail' }, { status: 'manual' }], rules_from: '' })
  assert.equal(sum.head, '逐页稿 2 页')
  assert.match(sum.facts, /删去 1 处/)
  assert.match(sum.rules, /1 条符合，1 条不符合，1 条需人工对照（本文体没写 ppt_rules/)
  assert.equal(sum.level, 'warn')
  assert.equal(factsLine({ facts: [{ text: '146万人次', para: 2 }, { text: '标', para: 0 }] }), '146万人次（第 2 段）、标（标题）')
  assert.match(handoffText({ md: '/a/out/逐页稿.md' }), /PPT Master.*不要新增事实.*\/a\/out\/逐页稿\.md/)
})

test('settings 数据源 pure: exclude rows round-trip; new sources get the suggestion; cleared list saved as []; old rows without the field send nothing; hit → exclude target', () => {
  const rows = rowsFromList([{ id: 'local', type: 'fts', name: 'L', enabled: true, roots: ['/x'], include: ['**/*.md'], exclude: ['**/log.md'] }, { id: 'zzk', type: 'mcp', name: 'Z', enabled: true, url: '', mode: 'hybrid', wiki: true }])
  rows[0].exclude.push('x')
  const saved = rowsForSave(rows)
  assert.deepEqual(saved[0].exclude, ['**/log.md', 'x'])
  assert.equal('exclude' in saved[1], false, 'no field → server keeps the file value')
  rows[0].exclude = excludeLines('\n  \n')
  assert.deepEqual(rowsForSave(rows)[0].exclude, [])
  assert.deepEqual(excludeLines('a\n a \nb\n'), ['a', 'b'])
  const added = addSource(rows, 'fts')
  assert.deepEqual(added.at(-1).exclude, DEFAULT_EXCLUDE.fts)
  assert.deepEqual(addSource(rows, 'mcp').at(-1).exclude, DEFAULT_EXCLUDE.mcp)
  assert.equal(excludeTarget({ type: 'local', path: '~/kb/log.md' }), '~/kb/log.md')
  assert.equal(excludeTarget({ type: 'zzk', title: 'raw/_staging/a-xlsx.md' }), 'raw/_staging/a-xlsx.md')
  assert.equal(excludeTarget({ type: 'zzk', mode: 'wiki', title: 'VIP观众' }), '')
})

test('page wiring (#26): archive button only for frozen; 设为范文 / 派生 PPT for frozen and archived; tree vs archive vs search routed in renderList; search hits open and locate the paragraph; ppt model goes through models.respond and back to ppt.save', () => {
  const header = clientSrc.slice(clientSrc.indexOf('  function renderHeader()'), clientSrc.indexOf('  async function renderPaper()'))
  assert.match(header, /archiveBtn\.style\.display = m\.stage === 'frozen' \? '' : 'none'/)
  assert.match(header, /sampleBtn\.style\.display = frozen \? '' : 'none'/)
  assert.match(header, /pptBtn\.style\.display = frozen \? '' : 'none'/)
  const list = clientSrc.slice(clientSrc.indexOf('  function renderList() {'), clientSrc.indexOf('  const docRow ='))
  assert.match(list, /if \(state\.search\) \{ renderSearch\(\); return \}/)
  assert.match(list, /if \(state\.leftView === 'archive'\) \{ renderArchive\(\); return \}/)
  assert.match(list, /const docs = deskDocs\(state\.docs\)/)
  assert.match(list, /groupDocs\(docs\)/)
  const hit = clientSrc.slice(clientSrc.indexOf('  async function openHit(hit) {'), clientSrc.indexOf('  async function archiveDoc() {'))
  assert.match(hit, /await openDoc\(hit\.doc_id\)/)
  assert.match(hit, /locatePara\(\{ para: hit\.para/)
  const ppt = clientSrc.slice(clientSrc.indexOf('  async function derivePpt() {'), clientSrc.indexOf('  async function pptDownload('))
  assert.match(ppt, /ctx\.rpc\.call\('ppt\.prepare'/)
  assert.match(ppt, /ctx\.host\.models\.respond\(input\)/)
  assert.match(ppt, /ctx\.rpc\.call\('ppt\.save', \{ id, body_hash: prep\.body_hash, outputs, model: ref \}\)/)
  assert.doesNotMatch(ppt, /doc\.save/, 'R1: deriving never saves the body')
  const arch = clientSrc.slice(clientSrc.indexOf('  async function archiveDoc() {'), clientSrc.indexOf('  function openSamplePick() {'))
  assert.match(arch, /ctx\.rpc\.call\('doc\.archive'/)
  assert.match(arch, /setLeftView\('archive'\)/, 'after archiving the left column shows the archive page (the draft left the 文稿 tree)')
  // 真机实测：ProseMirror 首个子节点是虚拟光标装饰；按段号定位时不能算作一块（否则命中第 2 段框住第 1 段）
  const blocks = clientSrc.slice(clientSrc.indexOf('  const paperBlocks = '), clientSrc.indexOf('  function locatePara(at) {'))
  assert.match(blocks, /\.filter\(el => !el\.matches\('\.prosemirror-virtual-cursor/)
  assert.doesNotMatch(clientSrc, /doc\.unarchive|unfreeze/, 'no way back from archive (R5)')
})


// =====================================================================
// #26 审查退回轮：归档页数据源、索引不阻塞保存、排除规则锁内改、逐页稿超页、C5 等价、LIKE 全词
// =====================================================================

test('archive page data source: listArchived asks doc.list for stage=archived and follows next to the end; stops at the page cap and says truncated', async () => {
  const calls = []
  const pages = [[{ id: 'a' }, { id: 'b' }], [{ id: 'c' }], [{ id: 'd' }]]
  const call = async (name, input) => { calls.push([name, input]); const i = input.cursor ? Number(input.cursor) : 0; return { items: pages[i], ...(i + 1 < pages.length ? { next: String(i + 1) } : {}) } }
  const r = await listArchived(call, { pageSize: 2 })
  assert.deepEqual(r.items.map(d => d.id), ['a', 'b', 'c', 'd'])
  assert.equal(r.truncated, false)
  assert.deepEqual(calls, [['doc.list', { stage: 'archived', limit: 2 }], ['doc.list', { stage: 'archived', limit: 2, cursor: '1' }], ['doc.list', { stage: 'archived', limit: 2, cursor: '2' }]])
  calls.length = 0
  const capped = await listArchived(call, { pageSize: 2, maxPages: 2 })
  assert.deepEqual(capped.items.map(d => d.id), ['a', 'b', 'c'])
  assert.equal(capped.truncated, true)
  assert.equal(calls.length, 2)
  const dflt = []
  await listArchived(async (n, i) => { dflt.push(i); return { items: [] } })
  assert.deepEqual(dflt, [{ stage: 'archived', limit: 200 }], 'default page = 200 (doc.list maximum)')
})

test('201+ drafts: the oldest archived draft falls out of doc.list {limit:200} but the archive page source (stage=archived, cursor to the end) still lists it', async () => {
  const s = await setup()
  try {
    const oldest = await frozenDoc(s, '最老的归档稿')
    await s.call('doc.archive', { id: oldest, project: '老项目' })
    const meta0 = YAML.parse(await readFile(join(s.dirOf(oldest), 'meta.yaml'), 'utf8'))
    const at = (min) => new Date(Date.UTC(2026, 10, 1, 0, min)).toISOString()
    await writeFile(join(s.dirOf(oldest), 'meta.yaml'), YAML.stringify({ ...meta0, updated_at: at(0), archived: { ...meta0.archived, at: at(0) } }))
    // 再造 201 篇归档稿（全都比最老那篇新）和 5 篇草稿（最新）：只用 doc.list 的前 200 篇，最老那篇必然被挤掉。
    for (let i = 1; i <= 201; i++) {
      const id = `2026-11-01-arch-${String(i).padStart(3, '0')}`
      await cp(s.dirOf(oldest), s.dirOf(id), { recursive: true })
      await writeFile(join(s.dirOf(id), 'meta.yaml'), YAML.stringify({ ...meta0, title: `归档${i}`, project: '', updated_at: at(i), archived: { ...meta0.archived, at: at(i) } }))
    }
    for (let i = 0; i < 5; i++) await newDoc(s, `草稿${i}`)
    const firstPage = await s.call('doc.list', { limit: 200 })
    assert.ok(firstPage.next, 'more than 200 drafts in total')
    assert.ok(!firstPage.items.some(d => d.id === oldest), 'the old page source (top 200 by updated_at) loses the oldest archived draft')
    const r = await listArchived((name, input) => s.call(name, input))
    assert.equal(r.truncated, false)
    assert.equal(r.items.length, 202, 'all archived drafts, across two pages')
    assert.ok(r.items.every(d => d.stage === 'archived'))
    const row = r.items.find(d => d.id === oldest)
    assert.ok(row, 'the oldest archived draft is still on the archive page')
    assert.deepEqual(filterArchive(r.items, { project: '老项目' }).map(d => d.id), [oldest], 'and the project filter finds it')
    assert.equal(archiveFacets(r.items).months.reduce((n, m) => n + m.n, 0), 202, 'month facet counts every archived draft')
    assert.equal(archiveFacets(r.items).months.find(m => m.value === '2026-11').n, 201)
  } finally { await s.done() }
})

test('page wiring (#26 review): entering the archive view (and after archiving) loads stage=archived via listArchived into state.archived; the archive list and its three filters read state.archived, not the top-200 state.docs', () => {
  const view = clientSrc.slice(clientSrc.indexOf('  async function setLeftView(v) {'), clientSrc.indexOf('  const fillSel = '))
  assert.match(view, /if \(arch\) await loadArchived\(\)/, 'switching to 归档 fetches the archived list')
  const load = clientSrc.slice(clientSrc.indexOf('  async function loadArchived() {'), clientSrc.indexOf('  async function setLeftView(v) {'))
  assert.match(load, /await listArchived\(\(name, input\) => ctx\.rpc\.call\(name, input\)\)/)
  assert.match(load, /state\.archived = r\.items/)
  const lst = clientSrc.slice(clientSrc.indexOf('  async function loadList() {'), clientSrc.indexOf('  function renderList() {'))
  assert.match(lst, /if \(state\.leftView === 'archive'\) await loadArchived\(\)/, 'doc.updated → loadList refreshes the archive source too')
  const arch = clientSrc.slice(clientSrc.indexOf('  function renderArchive() {'), clientSrc.indexOf('  async function runSearch() {'))
  assert.match(arch, /const arch = state\.archived/)
  assert.match(arch, /archiveFacets\(arch,/)
  assert.match(arch, /filterArchive\(arch,/)
  assert.match(arch, /archivedDocs\(arch\)/)
  assert.doesNotMatch(arch, /state\.docs/, 'nothing on the archive page comes from the top-200 docs list')
  const doArch = clientSrc.slice(clientSrc.indexOf('  async function archiveDoc() {'), clientSrc.indexOf('  function openSamplePick() {'))
  assert.match(doArch, /await setLeftView\('archive'\)/)
  // 真机发现：宿主补发的一串 doc.updated 每条都全量刷列表（归档视图再取归档稿），210 条消息引出 558 次 doc.list：合并成一次
  const msgs = clientSrc.slice(clientSrc.indexOf('  const loadListSoon = '), clientSrc.indexOf("  on('review.updated'"))
  assert.match(msgs, /setTimeout\(\(\) => \{ state\.listTimer = 0; loadList\(\) \}, 250\)/)
  assert.match(msgs, /on\('doc\.updated', data => \{ if \(data\?\.doc_id !== state\.id\) loadListSoon\(\) \}\)/)
  assert.match(msgs, /else loadListSoon\(\) \}\)/)
  assert.doesNotMatch(msgs, /[^.]loadList\(\) \}\)$/m)
})

test('a running doc.reindex does not hold up doc.save / doc.freeze / doc.archive: the index update is queued, not awaited (slow stub on DocIndex.sync)', async () => {
  const { apply: srcApply } = await import('../src/server/index.mjs')
  const { DocIndex: SrcDocIndex } = await import('../src/server/docindex.mjs')
  const orig = SrcDocIndex.prototype.sync
  let release
  const gate = new Promise(r => { release = r })
  let fullStarted = false
  SrcDocIndex.prototype.sync = function (repo, opts = {}) {
    if (!opts.full) return orig.call(this, repo, opts)
    fullStarted = true
    // 占住索引队列，直到测试放行（模拟大仓库上两分多钟的重建）
    return this.serial(() => gate).then(() => orig.call(this, repo, opts))
  }
  const s = await setup({ apply: srcApply })
  try {
    const id = await newDoc(s, '重建中保存', '原来的一段。\n')
    let reDone = false
    const re = s.call('doc.reindex', null).then(r => { reDone = true; return r })
    await new Promise(r => setTimeout(r, 30))
    assert.ok(fullStarted)
    const doc = await s.call('doc.get', { id })
    const saved = await withTimeout(s.call('doc.save', { id, body: '重建期间保存的子丑寅卯。\n', base_hash: doc.body_hash }), 3000, 'doc.save')
    assert.equal(saved.status, 'saved')
    await withTimeout(s.call('doc.freeze', { id }), 3000, 'doc.freeze')
    await withTimeout(s.call('doc.archive', { id }), 3000, 'doc.archive')
    assert.equal(reDone, false, 'the reindex is still running — the writes did not wait for it')
    release()
    await re
    const hits = (await s.call('doc.search', { q: '子丑寅卯' })).hits
    assert.deepEqual(hits.map(h => [h.doc_id, h.stage]), [[id, 'archived']], 'the index catches up afterwards')
  } finally { release(); SrcDocIndex.prototype.sync = orig; await s.done() }
})

test('source.exclude reads and writes inside the write lock: a concurrent 设置页 save is not overwritten; only that one source gets an exclude key (others untouched); no sources.yaml yet → only that source carries exclude', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd-26kx-'))
  const s = await setup()
  try {
    await writeFile(join(dir, 'a.md'), '甲\n')
    // 文件里本地库与 MCP 知识库都没写 exclude（旧文件 / 升级来的）
    const rows = defaultSources().map(({ exclude, ...r }) => (r.id === 'local' ? { ...r, roots: [dir] } : r))
    await s.call('source.save', { sources: rows })
    const before = YAML.parse(await readFile(join(s.root, 'sources.yaml'), 'utf8'))
    assert.ok(before.every(x => !('exclude' in x)))
    const renamed = rows.map(r => (r.id === 'local' ? { ...r, name: '改过名的知识库' } : r))
    const [ex] = await Promise.all([
      s.call('source.exclude', { id: 'local', path: join(dir, 'a.md') }),
      s.call('source.save', { sources: renamed }),
    ])
    assert.equal(ex.added, true)
    const after = YAML.parse(await readFile(join(s.root, 'sources.yaml'), 'utf8'))
    const local = after.find(x => x.id === 'local')
    assert.equal(local.name, '改过名的知识库', 'the concurrent save survived')
    assert.deepEqual(local.exclude, [...DEFAULT_EXCLUDE.fts, 'a.md'], 'defaults spelled out + the new rule, on this source only')
    assert.ok(after.filter(x => x.id !== 'local').every(x => !('exclude' in x)), 'other sources keep no exclude key (still on the suggestion)')
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
  const fresh = await setup()
  try {
    const ex = await fresh.call('source.exclude', { id: 'zzk', pattern: '**/某目录/**' })
    assert.equal(ex.added, true)
    const yml = YAML.parse(await readFile(join(fresh.root, 'sources.yaml'), 'utf8'))
    assert.deepEqual(yml.find(x => x.id === 'zzk').exclude, [...DEFAULT_EXCLUDE.mcp, '**/某目录/**'])
    assert.ok(yml.filter(x => x.id !== 'zzk').every(x => !('exclude' in x)))
  } finally { await fresh.done() }
})

test('C5 proof: a repeat 「设为范文」 leaves the preset untouched — same commit, same tree, preset.yaml and samples byte-identical and not rewritten (mtime)', async () => {
  const s = await setup()
  try {
    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报' })
    const id = await frozenDoc(s, '范文一')
    await s.call('sample.from_doc', { id, preset: 'huibao' })
    const dir = join(s.root, 'presets/huibao')
    const snap = async () => {
      const out = {}
      for (const f of ['preset.yaml', ...(await readdir(join(dir, 'samples'))).map(n => `samples/${n}`)]) { const p = join(dir, f); out[f] = { bytes: (await readFile(p)).toString('base64'), mtime: (await stat(p)).mtimeMs } }
      return out
    }
    const head = s.git('rev-parse', 'HEAD')
    const tree = s.git('rev-parse', 'HEAD:presets/huibao')
    const before = await snap()
    await new Promise(r => setTimeout(r, 30))
    const again = await s.call('sample.from_doc', { id, preset: 'huibao' })
    assert.deepEqual(again.added, [])
    assert.equal(again.commit, '')
    assert.equal(s.git('rev-parse', 'HEAD'), head)
    assert.equal(s.git('rev-parse', 'HEAD:presets/huibao'), tree)
    assert.deepEqual(await snap(), before, 'preset.yaml and samples: same bytes, not rewritten')
  } finally { await s.done() }
})

test('ppt factCheck: more than 40 pages from the model → only the first 40 are kept and the rest is recorded (field overflow, first in removed), the summary says so', async () => {
  const body = '# 题\n\n一、甲\n\n这里是正文。\n'
  const raw = Array.from({ length: PPT_LIMITS.pages + 3 }, (_, i) => ({ title: `第${'一二三四五六七八九十'[i % 10]}部分`, bullets: ['这里是正文'], notes: '', paras: [1] }))
  raw[PPT_LIMITS.pages].title = '多出来的一页'
  const r = factCheck(raw, body)
  assert.equal(r.pages.length, PPT_LIMITS.pages)
  assert.equal(r.removed[0].field, 'overflow')
  assert.equal(r.removed[0].page, PPT_LIMITS.pages + 1)
  assert.equal(r.removed[0].reason, '只处理前 40 页，其余 3 页未生成')
  assert.match(r.removed[0].text, /^第 41–43 页：多出来的一页、/)
  assert.equal(factCheck(raw.slice(0, PPT_LIMITS.pages), body).removed.length, 0, 'exactly 40 → nothing recorded')
  const sum = pptSummary({ pages: r.pages, removed: r.removed, checks: [], rules_from: '' })
  assert.equal(sum.head, '逐页稿 40 页（只处理前 40 页，其余 3 页未生成）')
  assert.equal(sum.facts, '每页的数字与专名都能在定稿里找到', 'the overflow note is not counted as an invented fact')
})

test('doc.search with only two-character words: every short word is in the SQL (AND), so a common first word filling the LIKE cap cannot push out the real hit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-26l-'))
  const idx = new DocIndex(':memory:')
  try {
    const repo = new DraftRepo(root)
    await repo.ensure()
    const body = `${Array.from({ length: DOC_LIKE_MAX + 50 }, (_, i) => `会展第${i}段。`).join('\n\n')}\n\n会展 场馆 都在这一段。\n`
    const { id } = await repo.create({ title: '长稿', preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'x.md' })
    await idx.update(repo, id)
    const r = await idx.search('会展 场馆')
    assert.equal(r.mode, 'like')
    assert.deepEqual(r.hits.map(h => h.para), [DOC_LIKE_MAX + 51])
  } finally { idx.close?.(); await rm(root, { recursive: true, force: true }) }
})
