// #27 终局验收里当场修掉的两处（不改其他行为）：
// 1. 从「归档」页对归档稿「另起新稿」后左栏切回「文稿」（真机：新稿已在中栏打开，左栏却停在归档页、看不到新稿）。
// 2. 「引用内容」的口径库占位块不再写过期的「第 6 期接入」（第 6 期已交付，口径库只用于自动校验、未接入起草）。
// 3. 索引库文件损坏时「重建索引」真能重建（真机：提示「点『重建索引』」，点了却报「重建索引失败」，只能手动删文件再重载）。
// 4. 双击「归档」只弹一次输入框（真机：弹两次，第二次被服务端以「已经归档」拒绝）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildContextPack } from '../src/server/preset-core.mjs'
import { LocalIndex } from '../src/server/fts.mjs'
import { DocIndex } from '../src/server/docindex.mjs'
import { DraftRepo } from '../src/server/repo.mjs'
import { isCorruptDb, removeDbFiles } from '../src/server/sqlite-reset.mjs'

const GARBAGE = Buffer.from('this is not a sqlite database'.repeat(50))

const clientSrc = readFileSync(new URL('../src/client/index.mjs', import.meta.url), 'utf8')

test('#27 fork from the archive page switches the left column back to the 文稿 tree before reloading the list', () => {
  const fork = clientSrc.slice(clientSrc.indexOf('  async function fork() {'), clientSrc.indexOf('  // ---------- #20 导出 Word ----------'))
  assert.ok(fork.length > 100, 'fork() slice found')
  const sw = fork.indexOf("if (state.leftView === 'archive') await setLeftView('docs')")
  assert.ok(sw > 0, 'fork switches the left view to docs when it was on the archive page')
  const call = fork.indexOf("ctx.rpc.call('doc.fork'")
  const open = fork.indexOf('await openDoc(res.id)')
  assert.ok(call > 0 && sw > call && open > sw, 'switch happens after doc.fork succeeded and before opening the new draft')
})

test('#27 context pack lexicon placeholder states the current status, not a stale phase number', () => {
  const pack = buildContextPack({ base: '角色指令', preset: null, doc: { title: 't', brief: '' } })
  const lex = pack.items.find(i => i.kind === 'lexicon')
  assert.ok(lex, 'lexicon placeholder present')
  assert.equal(lex.source, '口径库（未接入起草）')
  assert.equal(lex.note, '口径库还没有接入起草上下文包（目前只用于自动校验的专名口径），本块为空')
  assert.doesNotMatch(`${lex.source}${lex.note}`, /第 6 期/)
})

test('#27 isCorruptDb: only SQLITE_NOTADB / SQLITE_CORRUPT count; other sqlite or fs errors are not swallowed', async () => {
  assert.equal(isCorruptDb(Object.assign(new Error('file is not a database'), { code: 'ERR_SQLITE_ERROR', errcode: 26 })), true)
  assert.equal(isCorruptDb(Object.assign(new Error('database disk image is malformed'), { errcode: 11 })), true)
  assert.equal(isCorruptDb(Object.assign(new Error('x'), { errcode: 26 })), true, 'errcode alone is enough')
  assert.equal(isCorruptDb(new Error('file is not a database')), true, 'the sqlite message alone is enough (no errcode)')
  assert.equal(isCorruptDb(Object.assign(new Error('database or disk is full'), { errcode: 13 })), false)
  assert.equal(isCorruptDb(Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })), false)
  const dir = await mkdtemp(join(tmpdir(), 'gd-27r-'))
  try {
    for (const f of ['a.sqlite', 'a.sqlite-wal', 'a.sqlite-shm', 'b.sqlite']) await writeFile(join(dir, f), 'x')
    await removeDbFiles(join(dir, 'a.sqlite'))
    assert.deepEqual(['a.sqlite', 'a.sqlite-wal', 'a.sqlite-shm', 'b.sqlite'].map(f => existsSync(join(dir, f))), [false, false, false, true], 'only that db and its wal/shm')
    await removeDbFiles(':memory:')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('#27 LocalIndex: a corrupt index file makes search fail loudly, and 「重建索引」 (reindex) recovers by rebuilding from the source files', async () => {
  const src = await mkdtemp(join(tmpdir(), 'gd-27s-'))
  const data = await mkdtemp(join(tmpdir(), 'gd-27d-'))
  const file = join(data, 'index', 'local.sqlite')
  await writeFile(join(src, '场馆手册.md'), '# 场馆手册\n\n会展中心共有展馆6个，检票通道24条。\n')
  await mkdir(join(data, 'index'), { recursive: true })
  await writeFile(file, GARBAGE)
  const idx = new LocalIndex(file)
  try {
    await assert.rejects(idx.search(['检票通道']), e => isCorruptDb(e), 'a corrupt index is an error, never an empty result')
    const r = await idx.reindex({ roots: [src] })
    assert.deepEqual([r.total, r.indexed, r.files], [1, 1, 1])
    assert.equal(idx.busy, false)
    assert.deepEqual((await idx.search(['检票通道'])).hits.map(h => h.rel), ['场馆手册.md'])
    assert.notEqual(readFileSync(file).subarray(0, 15).toString(), GARBAGE.subarray(0, 15).toString(), 'file replaced by a real sqlite db')
  } finally { idx.close(); await rm(src, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

test('#27 LocalIndex: reindex does not delete the index on errors that are not corruption', async () => {
  const data = await mkdtemp(join(tmpdir(), 'gd-27e-'))
  const file = join(data, 'local.sqlite')
  const idx = new LocalIndex(file)
  try {
    await idx.reindex({ roots: [] })
    idx.rebuild = async () => { throw Object.assign(new Error('database or disk is full'), { errcode: 13 }) }
    await assert.rejects(idx.reindex({ roots: [] }), /disk is full/)
    assert.ok(existsSync(file), 'kept')
    assert.equal(idx.busy, false)
  } finally { idx.close(); await rm(data, { recursive: true, force: true }) }
})

test('#27 DocIndex: a corrupt doc index self-heals on the next sync (search path) and on full reindex', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-27g-'))
  const data = await mkdtemp(join(tmpdir(), 'gd-27h-'))
  const file = join(data, 'docindex', 'x.sqlite')
  try {
    const repo = new DraftRepo(root)
    await repo.ensure()
    const { id } = await repo.create({ title: '消防检查报告', preset: 'blank', start_mode: 'import', import_markdown: '# 消防检查报告\n\n十二月共组织消防安全检查4次。\n', import_name: 'x.md' })
    await mkdir(join(data, 'docindex'), { recursive: true })
    await writeFile(file, GARBAGE)
    const idx = new DocIndex(file)
    const r = await idx.sync(repo)
    assert.deepEqual([r.total, r.indexed, r.docs], [1, 1, 1], 'incremental sync rebuilt the whole index from the repo')
    assert.deepEqual((await idx.search('消防安全检查')).hits.map(h => h.doc_id), [id])
    idx.close()
    await writeFile(file, GARBAGE)
    const idx2 = new DocIndex(file)
    const full = await idx2.sync(repo, { full: true })
    assert.deepEqual([full.indexed, full.docs], [1, 1])
    idx2.close()
  } finally { await rm(root, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

test('#27 archiveDoc locks before the host prompt: a double click opens one prompt and archives once', async () => {
  const body = clientSrc.slice(clientSrc.indexOf('  async function archiveDoc() {'), clientSrc.indexOf('  function openSamplePick() {'))
  const lock = body.indexOf('state.archiving = true')
  const prompt = body.indexOf('ctx.ui.prompt?.(')
  assert.ok(lock > 0 && prompt > lock, 'lock is taken before the prompt opens')
  assert.match(body, /finally \{ state\.archiving = false; archiveBtn\.disabled = false \}/, 'released on every exit (cancel, error, success)')
  const calls = { prompt: 0, archive: 0 }
  const state = { doc: { meta: { id: 'd', title: 't', stage: 'frozen', project: '' } } }
  const archiveBtn = { disabled: false }
  const ctx = { ui: { prompt: () => { calls.prompt++; return new Promise(r => setTimeout(() => r('项目'), 20)) }, notify: () => {} }, rpc: { call: async name => { if (name === 'doc.archive') calls.archive++ } } }
  const fn = new Function('state', 'archiveBtn', 'ctx', 'loadList', 'setLeftView', 'openDoc', 'saveError', `${body.trim()}\nreturn archiveDoc`)(state, archiveBtn, ctx, async () => {}, async () => {}, async () => {}, e => String(e))
  await Promise.all([fn(), fn()])
  assert.deepEqual(calls, { prompt: 1, archive: 1 })
  assert.equal(state.archiving, false)
  ctx.ui.prompt = async () => { calls.prompt++; return null }
  await fn()
  assert.equal(state.archiving, false, 'cancel releases the lock')
  assert.equal(archiveBtn.disabled, false)
})

test('#27 settings 「模型分工」 hint states which one-shot roles are wired (extract, outline) and which are not (convert, utility)', () => {
  const src = readFileSync(new URL('../src/client/settings-roles.mjs', import.meta.url), 'utf8')
  assert.match(src, /「提取预设」（文体预设的「提取」）与「PPT 逐页稿」（派生 PPT）已在用；「格式转换」「标题摘要」目前只保存配置，还没有调用点。/)
  assert.doesNotMatch(src, /第 3\/4 期接入调用/)
  const server = readFileSync(new URL('../src/server/index.mjs', import.meta.url), 'utf8')
  assert.match(server, /resolveRole\('extract'/, 'extract role is used by preset.extract')
  assert.match(server, /roleOf\(repo, raw, 'outline'\)/, 'outline role is used by ppt.prepare')
})

test('#27 preset.yaml header comment lists what the plugin reads today (gates, ppt_rules) instead of a stale phase plan', () => {
  const src = readFileSync(new URL('../src/server/presets.mjs', import.meta.url), 'utf8')
  assert.match(src, /# 插件读取：skeleton、rules、style\.measured、title_patterns、samples、extends、roles、gates（闸门）、ppt_rules（派生 PPT 检查）；skills、sources、output 只登记、暂不读取。/)
  assert.doesNotMatch(src, /第 4\/6\/8 期接入/)
})
