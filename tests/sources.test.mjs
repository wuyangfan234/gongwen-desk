// #24 第 4 期：知识底座。纯函数（sources-core）、真 node:sqlite FTS5 索引（fts.mjs）、MCP 知识库只读 MCP 客户端（zzk.mjs，假端点）、
// 设置页纯函数（settings-sources.mjs），以及走 dist 的 RPC 往返：source.save → reindex → test → chat.prepare → 本稿 sources.yaml → 写作说明。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir, stat, utimes, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { normalizeSources, defaultSources, checkSourceRows, globToRegExp, extractTerms, snippetAround, mergeRecords, materialText, recordKey, MATERIALS_MAX_CHARS } from '../src/server/sources-core.mjs'
import { splitSegments, LocalIndex, countRoots } from '../src/server/fts.mjs'
import { McpReadClient, ZZK_READ_TOOLS, parseRpcBody, chunkEntries, wikiEntries } from '../src/server/zzk.mjs'
import { buildContextPack, CONTEXT_MAX_CHARS, INSTRUCTIONS_MAX, resolvePresetChain, normalizePreset } from '../src/server/preset-core.mjs'
import { rowsFromList, moveRow, addSource, rowsForSave, tokenChanges, rowsProblems, entryLabel, entryKind } from '../src/client/settings-sources.mjs'
import { assertContracts, validateModel } from '../sdk/harness/contracts.mjs'

const contract = assertContracts(JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8')))
const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const TOKEN = 'test-fixture-token-000'

// ---------- 夹具：一个本地文件夹 ----------
async function fixtureFolder() {
  const dir = await mkdtemp(join(tmpdir(), 'gd-kb-'))
  await mkdir(join(dir, 'sub'), { recursive: true })
  await mkdir(join(dir, '.hidden'), { recursive: true })
  await mkdir(join(dir, 'node_modules'), { recursive: true })
  // a.md：标题行不计段号；「动漫节」三字走 FTS，「观众」两字走 LIKE
  await writeFile(join(dir, 'a.md'), '---\ntitle: x\n---\n# 第二十一届动漫节\n\n线下观众超146万人次，主会场12.4万人次。\n\n## 展商\n\n参展企业2573家。\n')
  await writeFile(join(dir, 'sub', 'b.md'), '电竞赛事观众数据统计\n满意度九成。\n\n其他内容。\n')
  await writeFile(join(dir, '.hidden', 'c.md'), '动漫节 观众 隐藏目录不该被索引\n')
  await writeFile(join(dir, 'node_modules', 'x.md'), '动漫节 观众\n')
  await writeFile(join(dir, 'd.txt'), '动漫节 观众 不在 include 里\n')
  return dir
}

// ---------- 假的 MCP 知识库端点（MCP over HTTP）：记下每次请求，按工具名回结构化结果 ----------
function fakeZzk({ status = 200, down = false, hang = false, hangTools = [], many = 0, failWiki = false } = {}) {
  const calls = []
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push({ url, auth: init.headers.authorization, method: body.method, name: body.params?.name, args: body.params?.arguments })
    if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' }) // 同真 fetch：已中止的信号立即失败
    if (down) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    if (hang || hangTools.includes(body.params?.name)) return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
    if (status !== 200) return new Response('{"error":"unauthorized: invalid token"}', { status })
    if (body.id === undefined) return new Response(null, { status: 202 })
    const reply = result => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }), { status: 200, headers: { 'content-type': 'application/json' } })
    if (body.method === 'initialize') return reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'weknora' } })
    const name = body.params.name
    if (name === 'list_knowledge_bases') return reply({ content: [{ type: 'text', text: '{}' }], structuredContent: { knowledge_bases: [{ id: 'kb-1', name: '行政办公知识库' }], total: 1 } })
    if (name === 'search_knowledge' && many) return reply({ content: [{ type: 'text', text: '' }], structuredContent: { mode: body.params.arguments.mode, results: Array.from({ length: many }, (_, i) => ({ knowledge_title: `长文档${String(i + 1).padStart(2, '0')}-${'题'.repeat(200)}.md`, chunk_index: i, content: `观众数据第${i + 1}条${'字'.repeat(320)}`, score: 1 - i / 100, knowledge_id: `k${i}`, chunk_id: `c${i}` })) } })
    if (name === 'wiki_search' && failWiki) return reply({ content: [{ type: 'text', text: 'wiki index unavailable' }], isError: true })
    if (name === 'search_knowledge') return reply({ content: [{ type: 'text', text: '<search_results/>' }], structuredContent: { mode: body.params.arguments.mode, results: [{ knowledge_title: 'raw/02_历届关键数据汇总.md', chunk_index: 5, content: '第14届总参与人次143.35万，观众数据创历史新高。', score: 0.9, knowledge_id: 'k1', chunk_id: 'c1' }] } })
    if (name === 'wiki_search') return reply({ content: [{ type: 'text', text: '<search_results count="1"><page><link>[[concept/vip-audience|VIP观众]]</link><summary>VIP观众指购买138元VIP票的观众。</summary></page></search_results>' }] })
    return reply({ content: [{ type: 'text', text: 'ok' }] })
  }
  return { fetch, calls }
}

async function setup({ fetch, dataDir = true, extra = {}, log } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd-src-'))
  const data = dataDir ? await mkdtemp(join(tmpdir(), 'gd-data-')) : ''
  const rpc = new Map(), tools = new Map(), emitted = [], disposers = []
  const ctx = {
    config: {}, log: log || { warn() {}, info() {} },
    lifecycle: { add(fn) { disposers.push(fn); return () => {} } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn); return () => {} } }, tools: { register(def) { tools.set(def.name, def); return () => {} } } },
  }
  apply(ctx, { root, ...(dataDir ? { dataDir: data } : {}), ...(fetch ? { fetch } : {}), ...extra })
  let n = 0
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit: (type, d) => emitted.push({ type, data: d }) }, host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), archive: async () => ({ ok: true }), get: async id => ({ session: { id, is_archived: 1 } }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const wait = async task => { for (let i = 0; i < 400; i++) { const t = await call('task.get', { task }); if (t.state !== 'running') return t; await new Promise(r => setTimeout(r, 25)) } throw new Error('task timeout') }
  const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { cwd: root, encoding: 'utf8' }).trim()
  const done = async () => { for (const fn of disposers.reverse()) await fn(); await rm(root, { recursive: true, force: true }); if (data) await rm(data, { recursive: true, force: true }) }
  return { root, data, call, wait, git, emitted, done }
}
/** 目录下（含 .git）所有含 needle 的文件（相对路径）。 */
async function filesContaining(root, needle) {
  const { readdir } = await import('node:fs/promises')
  const out = []
  const walk = async d => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) await walk(p)
      else if (e.isFile() && (await readFile(p)).includes(needle)) out.push(p.slice(root.length + 1))
    }
  }
  await walk(root)
  return out
}
// #57 出厂的本地文件库与 MCP 知识库不启用：这里模拟「用户填好根目录 / 端点并打开启用」。
const rowsWith = (folder, url = 'https://zzk.example/mcp/ep-1') => defaultSources().map(s => (s.id === 'local' ? { ...s, enabled: true, roots: [folder], include: ['**/*.md'] } : s.id === 'zzk' ? { ...s, enabled: true, url } : s))

// =====================================================================
// sources-core
// =====================================================================

test('normalizeSources: missing file → the §7.1 five in order; always/default read as enabled; bad items dropped with a reason; doc always present', () => {
  assert.deepEqual(normalizeSources(undefined).sources.map(s => [s.id, s.type, s.enabled]), [['doc', 'folder-of-doc', true], ['local', 'fts', false], ['zzk', 'mcp', false], ['sample', 'preset-samples', true], ['web', 'host-tool', false]])
  const { sources, problems } = normalizeSources([
    { id: 'web', type: 'host-tool', default: false },
    { id: 'zzk', type: 'mcp', name: 'MCP 知识库', url: 'ftp://x', mode: 'nope' },
    { id: 'Bad Id', type: 'fts' },
    { id: 'zzk', type: 'mcp' },
    { id: 'k2', type: 'fts', roots: '~/a' },
    { id: 'q', type: 'weird' },
  ])
  assert.deepEqual(sources.map(s => s.id), ['doc', 'web', 'zzk', 'k2'], 'doc added first, invalid / duplicate / unknown dropped')
  assert.equal(sources[1].enabled, false)
  assert.deepEqual([sources[2].url, sources[2].mode], ['', 'hybrid'], 'non-http url → unconfigured; bad mode → hybrid')
  assert.deepEqual([sources[3].roots, sources[3].include], [['~/a'], ['**/*.md']])
  for (const p of ['不是 http(s) 地址', '不合法', '重复', '不认识', '缺少「本稿资料」']) assert.ok(problems.some(x => x.includes(p)), p)
  assert.deepEqual(normalizeSources({ a: 1 }).problems, ['sources.yaml 应是一个列表，已按出厂登记读取'])
})

test('checkSourceRows: id, duplicates, singleton types, roots, url, doc not removable', () => {
  assert.deepEqual(checkSourceRows(rowsWith('/tmp/x')), [])
  const bad = checkSourceRows([{ id: 'local', type: 'fts', name: 'L', enabled: true, roots: [] }, { id: 'local', type: 'mcp', name: 'Z', enabled: true, url: 'x' }, { id: 's1', type: 'preset-samples', name: 'a', enabled: true }, { id: 's2', type: 'preset-samples', name: 'b', enabled: true }])
  for (const p of ['至少要填一个根目录', '重复', 'http:// 或 https://', '只能登记一个', '「本稿资料」不能删除']) assert.ok(bad.some(x => x.includes(p)), p)
})

test('globToRegExp: ** spans directories (incl. none), * stays in one, ? one char', () => {
  const re = globToRegExp('**/*.md')
  for (const ok of ['a.md', 'x/y/a.md', 'A.MD']) assert.ok(re.test(ok), ok)
  for (const no of ['a.txt', 'a.md.bak']) assert.ok(!re.test(no), no)
  assert.ok(!globToRegExp('*.md').test('x/a.md'))
  assert.ok(globToRegExp('raw/?.md').test('raw/a.md'))
})

test('extractTerms: short runs kept whole (2-char words included), long runs become 3-char windows, stop words dropped', () => {
  assert.deepEqual(extractTerms('观众'), ['观众'])
  // 「请起草一份动漫节观众数据的汇报」：虚词与「起草 / 一份 / 汇报」切掉；「动漫节观众数据」7 字 → 三字窗口
  const t = extractTerms('请起草一份动漫节观众数据的汇报')
  assert.deepEqual(t, ['动漫节', '漫节观', '节观众', '观众数', '众数据'])
  assert.deepEqual(extractTerms('G20 观众'), ['G20', '观众'])
  assert.equal(extractTerms('的了和与').length, 0)
})

test('snippetAround: centred on the first hit, ≤ max, image markup removed', () => {
  const s = snippetAround(`${'甲'.repeat(500)}观众数据${'乙'.repeat(500)}`, ['观众'], 100)
  assert.ok(s.length <= 100 && s.includes('观众'), s)
  assert.equal(snippetAround('![图](a.png)正文 ![[b.png]]内容', []), '正文 内容')
})

test('mergeRecords: dedupe by type + path/title + locator; ids continue; existing hand-written rows kept; fields for notes.py', () => {
  const existing = [{ id: 's1', source: 'local', ref: '手写', path: '~/a.md', locator: '第 3 行' }]
  const incoming = [
    { type: 'local', path: '~/a.md', locator: '第 3 行', quote: '重复', mode: 'fts' },
    { type: 'local', path: '~/a.md', locator: '第 9 行', quote: '新', mode: 'like', source_id: 'local' },
    { type: 'zzk', title: '历届数据', locator: '第 6 块', quote: '143.35万', mode: 'hybrid' },
    { type: 'zzk', title: '历届数据', locator: '第 6 块', quote: '同一来源再次命中', mode: 'hybrid' },
  ]
  const { list, added } = mergeRecords(existing, incoming, '2026-12-02T00:00:00.000Z')
  assert.deepEqual(added.map(r => [r.id, r.type, r.source, r.ref]), [['s2', 'local', 'local', '~/a.md · 第 9 行'], ['s3', 'zzk', 'zzk', '历届数据 · 第 6 块']])
  assert.equal(list.length, 3)
  assert.equal(list[0].ref, '手写', 'existing row untouched')
  for (const r of added) {
    assert.deepEqual(Object.keys(validateModel(contract, 'sourceRecord', r)).sort(), Object.keys(r).sort())
    assert.equal(r.fetched_at, '2026-12-02T00:00:00.000Z')
    assert.equal(r.layer, 'fact')
  }
  assert.equal(recordKey({ type: 'zzk', title: 't', locator: 'l' }), recordKey({ type: 'zzk', title: 't', locator: 'l', quote: 'other' }))
  assert.equal(mergeRecords(list, incoming, 'x').added.length, 0, 'second time: nothing new')
})

test('materialText: unavailable says so (never "no hits"); empty says no hits; ok lists each entry with its citation', () => {
  const down = materialText({ name: 'MCP 知识库', status: 'unavailable', reason: 'MCP 知识库不可用：连不上 MCP 知识库（连接被拒绝，ECONNREFUSED）', entries: [] })
  assert.match(down, /^【资料·MCP 知识库】MCP 知识库不可用：连不上 MCP 知识库/)
  assert.match(down, /这不等于「没有相关资料」/)
  assert.doesNotMatch(down, /没有命中/)
  assert.match(materialText({ name: '本地', status: 'empty', query: '观众', mode: 'like', entries: [] }), /按「观众」检索（like），没有命中/)
  const ok = materialText({ name: '本地文件库', status: 'ok', query: '观众', mode: 'LIKE', entries: [{ type: 'local', path: '~/kb/a.md', locator: '第 6 行（第 1 段）', heading: '第二十一届动漫节', quote: '线下观众超146万人次', mode: 'like' }] })
  assert.match(ok, /1\. 〔本地·~\/kb\/a\.md · 第 6 行（第 1 段）〕（第二十一届动漫节）线下观众超146万人次/)
  assert.match(materialText({ name: 'MCP 知识库', status: 'ok', query: 'q', entries: [{ type: 'zzk', title: 'VIP观众', locator: 'wiki:concept/vip', quote: 'x', mode: 'wiki' }] }), /〔知识库·wiki·VIP观众 · wiki:concept\/vip〕/)
})

// =====================================================================
// fts.mjs：真 node:sqlite + FTS5 trigram
// =====================================================================

test('splitSegments: front matter skipped; headings own segment with para 0; body paragraphs numbered with start line and nearest heading; long lines split', () => {
  const segs = splitSegments('---\na: 1\n---\n# 标题\n\n第一段\n续行\n\n## 小节\n\n第二段\n')
  assert.deepEqual(segs.map(s => [s.line, s.para, s.heading, s.text]), [[4, 0, '标题', '# 标题'], [6, 1, '标题', '第一段\n续行'], [9, 0, '小节', '## 小节'], [11, 2, '小节', '第二段']])
  const long = splitSegments(`${'字'.repeat(2000)}\n`)
  assert.equal(long.length, 3)
  assert.ok(long.every(s => s.line === 1 && s.para === 1 && s.text.length <= 800))
})

test('LocalIndex: builds a real FTS5 trigram index; 3+ chars hit via MATCH with path + line; 2-char words fall back to LIKE (raw MATCH gives 0); hidden dirs, node_modules and non-include files skipped', async () => {
  const dir = await fixtureFolder()
  const data = await mkdtemp(join(tmpdir(), 'gd-idx-'))
  const idx = new LocalIndex(join(data, 'index', 'local.sqlite'))
  try {
    const r = await idx.reindex({ roots: [dir], include: ['**/*.md'] })
    assert.deepEqual([r.total, r.indexed, r.skipped, r.removed, r.missing], [2, 2, 0, 0, []], 'a.md + sub/b.md only')
    assert.ok(existsSync(join(data, 'index', 'local.sqlite')), 'index lives in the data dir')
    const three = await idx.search(['动漫节'])
    assert.equal(three.mode, 'fts')
    assert.deepEqual(three.hits.map(h => [h.rel, h.line, h.para]), [['a.md', 4, 0]])
    const two = await idx.search(['观众'])
    assert.equal(two.mode, 'like')
    assert.deepEqual(two.hits.map(h => [h.rel, h.line, h.para, h.heading]).sort(), [['a.md', 6, 1, '第二十一届动漫节'], ['sub/b.md', 1, 1, '']])
    assert.ok(two.hits.every(h => h.snippet.includes('观众') && h.path.endsWith(h.rel)))
    // 为什么要退回 LIKE：trigram 对不足 3 个字符的 MATCH 一条都不给
    assert.equal(idx.db.prepare('select count(*) as n from segs where segs match ?').get('"观众"').n, 0)
    const mixed = await idx.search(['动漫节', '观众'])
    assert.equal(mixed.mode, 'fts+like')
    assert.deepEqual([...new Set(mixed.hits.flatMap(h => h.matched))].sort(), ['动漫节', '观众'].sort(), 'both paths contribute hits')
  } finally { idx.close(); await rm(dir, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

test('LocalIndex: incremental — unchanged files skipped, a modified file re-indexed, a deleted file removed; missing root reported in Chinese, never thrown', async () => {
  const dir = await fixtureFolder()
  const data = await mkdtemp(join(tmpdir(), 'gd-idx-'))
  const idx = new LocalIndex(join(data, 'local.sqlite'))
  try {
    await idx.reindex({ roots: [dir] })
    const again = await idx.reindex({ roots: [dir] })
    assert.deepEqual([again.indexed, again.skipped, again.removed], [0, 2, 0])
    await writeFile(join(dir, 'a.md'), '# 新标题\n\n改过的段落提到会展中心。\n')
    const later = new Date(Date.now() + 5000)
    await utimes(join(dir, 'a.md'), later, later)
    await unlink(join(dir, 'sub', 'b.md'))
    const third = await idx.reindex({ roots: [dir, join(dir, '不存在的目录')] })
    assert.deepEqual([third.indexed, third.skipped, third.removed, third.files], [1, 0, 1, 1])
    assert.deepEqual(third.missing, [`文件夹不存在：${join(dir, '不存在的目录')}`])
    assert.equal((await idx.search(['动漫节'])).hits.length, 0, 'old text gone')
    assert.equal((await idx.search(['会展中心'])).hits.length, 1)
    assert.deepEqual(await countRoots([dir, '~/__gd_no_such__'], ['**/*.md']), [{ root: dir, exists: true, count: 1 }, { root: '~/__gd_no_such__', exists: false, count: 0, reason: '文件夹不存在：~/__gd_no_such__' }])
  } finally { idx.close(); await rm(dir, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

// =====================================================================
// zzk.mjs：只读白名单、协议、错误文案
// =====================================================================

test('zzk whitelist: exactly the 8 read-only tools; ingest / chat tools are refused before any request is sent', async () => {
  assert.deepEqual([...ZZK_READ_TOOLS].sort(), ['grep_chunks', 'list_documents', 'list_knowledge_bases', 'read_document', 'search_knowledge', 'wiki_index', 'wiki_read_page', 'wiki_search'])
  assert.ok(Object.isFrozen(ZZK_READ_TOOLS))
  const z = fakeZzk()
  const c = new McpReadClient({ url: 'https://zzk.example/mcp/ep', token: TOKEN, fetch: z.fetch })
  for (const bad of ['add_document', 'update_document', 'delete_document', 'ask', 'ADD_DOCUMENT', '']) {
    await assert.rejects(c.callTool(bad, { knowledge_id: 'x' }), e => e.code === 'forbidden_tool' && /不在只读白名单内/.test(e.message), bad)
  }
  assert.equal(z.calls.length, 0, 'not even initialize was sent')
  for (const name of ZZK_READ_TOOLS) await c.callTool(name, {})
  assert.deepEqual(z.calls.filter(x => x.method === 'tools/call').map(x => x.name), [...ZZK_READ_TOOLS])
  assert.equal(z.calls.filter(x => x.method === 'initialize').length, 1, 'one handshake per client')
  assert.ok(z.calls.every(x => x.auth === `Bearer ${TOKEN}`), 'token only in the Authorization header')
})

test('zzk wrappers: search_knowledge modes, result → entries (title + 第 n 块), wiki → slug entries, SSE bodies parsed', async () => {
  const z = fakeZzk()
  const c = new McpReadClient({ url: 'https://zzk.example/mcp/ep', token: TOKEN, fetch: z.fetch })
  assert.deepEqual(await c.listKnowledgeBases(), [{ id: 'kb-1', name: '行政办公知识库' }])
  for (const mode of ['hybrid', 'semantic', 'keyword']) {
    const hits = await c.searchKnowledge('观众 数据', { mode })
    assert.deepEqual(hits.map(e => [e.title, e.locator, e.mode]), [['raw/02_历届关键数据汇总.md', '第 6 块', mode]])
  }
  await assert.rejects(c.searchKnowledge('x', { mode: 'magic' }), /hybrid \/ semantic \/ keyword/)
  assert.deepEqual((await c.wikiSearch('观众')).map(e => [e.title, e.locator, e.mode]), [['VIP观众', 'wiki:concept/vip-audience', 'wiki']])
  const sse = 'event: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"ok":1}}\n\n'
  assert.deepEqual(parseRpcBody(sse, 'text/event-stream', 7), { jsonrpc: '2.0', id: 7, result: { ok: 1 } })
  // 没有 structuredContent 时解析文本里的 <chunk>
  const text = { content: [{ type: 'text', text: '<chunk rank="1" chunk_index="2" knowledge_title="甲.md" score="0.5"><match_snippet>…</match_snippet><content>观众&lt;万&gt;</content></chunk>' }] }
  assert.deepEqual(chunkEntries(text, '观众', 'hybrid').map(e => [e.title, e.locator, e.quote]), [['甲.md', '第 3 块', '观众<万>']])
  assert.deepEqual(wikiEntries({ content: [{ text: '' }] }, 'x'), [])
})

test('zzk errors are readable Chinese and never carry the token: 401, network down, timeout', async () => {
  const cases = [
    [fakeZzk({ status: 401 }), /MCP 知识库鉴权失败（HTTP 401）/],
    [fakeZzk({ status: 404 }), /端点不存在/],
    [fakeZzk({ down: true }), /连不上 MCP 知识库（连接被拒绝，ECONNREFUSED）/],
  ]
  for (const [z, re] of cases) {
    const c = new McpReadClient({ url: 'https://zzk.example/mcp/ep', token: TOKEN, fetch: z.fetch })
    const err = await c.listKnowledgeBases().then(() => null, e => e)
    assert.match(err.message, re)
    assert.ok(!err.message.includes(TOKEN) && !JSON.stringify(err).includes(TOKEN))
    assert.ok(!/fetch failed|unauthorized/i.test(err.message), 'no raw English error')
  }
  const slow = new McpReadClient({ url: 'https://zzk.example/mcp/ep', token: TOKEN, fetch: fakeZzk({ hang: true }).fetch, timeoutMs: 50 })
  await assert.rejects(slow.listKnowledgeBases(), /MCP 知识库 0 秒内没有响应，已放弃/)
  assert.ok(!JSON.stringify(slow).includes(TOKEN), 'the token is not an own property of the client')
  assert.equal(new McpReadClient({ url: 'u', token: 't', timeoutMs: 999999 }).timeoutMs, 100000, 'single call capped at 100 s (§5.5)')
})

// =====================================================================
// 上下文包：资料块
// =====================================================================

const mat = (id, name, sourceType, entries, extra = {}) => ({ id: `materials:${id}`, name, sourceId: id, sourceType, status: entries.length ? 'ok' : 'empty', reason: '', query: '观众', mode: 'x', entries, ...extra })
const ent = (type, i, n = 200) => ({ type, ...(type === 'zzk' ? { title: `文档${i}` } : { path: `~/kb/${i}.md` }), locator: `第 ${i} 行`, quote: `观众${'字'.repeat(n)}`, mode: 'fts', source_id: type })

test('buildContextPack + materials: one block per source in priority order between lexicon and tools; unavailable source still shown and enabled; entries carry provenance', () => {
  const materials = [mat('doc', '本稿资料', 'folder-of-doc', []), mat('local', '本地文件库', 'fts', [ent('local', 1, 20)]), mat('zzk', 'MCP 知识库', 'mcp', [], { status: 'unavailable', reason: 'MCP 知识库不可用：连不上 MCP 知识库' })]
  const pack = buildContextPack({ base: 'BASE', materials })
  assert.deepEqual(pack.items.map(i => i.id), ['role', 'lexicon', 'materials:doc', 'materials:local', 'materials:zzk', 'tools'])
  const zzk = pack.items.find(i => i.id === 'materials:zzk')
  assert.deepEqual([zzk.enabled, zzk.status, zzk.label], [true, 'unavailable', '资料'])
  assert.match(zzk.note, /^不可用：MCP 知识库不可用/)
  assert.ok(pack.instructions.includes('【资料·MCP 知识库】MCP 知识库不可用'), 'the model is told the source is down')
  assert.ok(pack.instructions.includes('〔本地·~/kb/1.md · 第 1 行〕'))
  assert.equal(pack.items.find(i => i.id === 'materials:local').entries.length, 1)
  assert.ok(pack.instructions.indexOf('【资料·本地文件库】') < pack.instructions.indexOf('【可用检索工具】'))
  const off = buildContextPack({ base: 'BASE', materials, off: ['materials:local'] })
  assert.ok(!off.instructions.includes('【资料·本地文件库】'), 'a materials block can be unticked for one run')
})

test('buildContextPack + materials: over MATERIALS_MAX_CHARS the lowest-priority entries go first, with a note; the 14000 / 20000 caps still hold', () => {
  const many = n => Array.from({ length: n }, (_, i) => i + 1)
  const materials = () => [mat('local', '本地', 'fts', many(8).map(i => ent('local', i, 290))), mat('zzk', 'MCP 知识库', 'mcp', many(12).map(i => ent('zzk', i, 290)))]
  const pack = buildContextPack({ base: 'BASE', materials: materials() })
  const live = pack.items.filter(i => i.kind === 'materials' && i.enabled)
  assert.ok(live.reduce((n, i) => n + i.text.length, 0) <= MATERIALS_MAX_CHARS)
  const local = pack.items.find(i => i.id === 'materials:local')
  const zzk = pack.items.find(i => i.id === 'materials:zzk')
  assert.equal(local.entries.length, 8, 'higher priority source kept whole')
  assert.ok(zzk.entries.length < 12 && zzk.entries.length > 0, String(zzk.entries.length))
  assert.match(zzk.note, new RegExp(`已截去末尾 ${12 - zzk.entries.length} 条`))
  assert.ok(pack.instructions.includes(zzk.text), 'panel and run share the trimmed text')
  // 与超长范文 / 角色指令一起仍守住两道上限
  const big = buildContextPack({ base: 'B'.repeat(15000), materials: materials() })
  assert.ok(big.instructions.length <= INSTRUCTIONS_MAX)
  assert.ok(big.items.filter(i => i.enabled && i.kind !== 'role').reduce((n, i) => n + i.text.length, 0) <= CONTEXT_MAX_CHARS)
  assert.ok(big.items.filter(i => i.kind === 'materials').some(i => /超出资料或上下文上限/.test(i.note || '')))
})

// =====================================================================
// 设置页纯函数
// =====================================================================

test('settings-sources: move / add / save rows never carry a token; token changes separate; labels distinguish 本地 / MCP 知识库 / wiki / 本稿', () => {
  let rows = rowsFromList([{ id: 'doc', type: 'folder-of-doc', name: '本稿资料', enabled: true }, { id: 'zzk', type: 'mcp', name: 'MCP 知识库', enabled: true, url: 'https://a/mcp/1', mode: 'hybrid', wiki: true, token_set: true }])
  rows = moveRow(rows, 1, -1)
  assert.deepEqual(rows.map(r => r.id), ['zzk', 'doc'])
  assert.equal(moveRow(rows, 0, -1), rows, 'out of range: unchanged')
  rows = addSource(addSource(rows, 'fts'), 'fts')
  assert.deepEqual(rows.slice(2).map(r => [r.id, r.type]), [['local-2', 'fts'], ['local-3', 'fts']])
  assert.ok(rowsProblems(rows).some(p => p.includes('至少要填一个根目录')))
  rows[0].token = '  new-secret  '
  rows[2].roots = ['~/x', ' ']
  const saved = rowsForSave(rows)
  assert.ok(!JSON.stringify(saved).includes('secret'), 'no token in the sources payload')
  for (const r of saved) validateModel(contract, 'sourceRow', r)
  assert.deepEqual(saved[2].roots, ['~/x'])
  assert.deepEqual(tokenChanges(rows), { tokens: [{ id: 'zzk', token: 'new-secret' }], clear_tokens: [] })
  rows[0].token = ''; rows[0].clearToken = true
  assert.deepEqual(tokenChanges(rows), { tokens: [], clear_tokens: ['zzk'] })
  assert.deepEqual([{ type: 'local', mode: 'fts' }, { type: 'zzk', mode: 'hybrid' }, { type: 'zzk', mode: 'wiki' }, { type: 'doc', mode: 'grep' }].map(entryKind), ['local', 'zzk', 'wiki', 'doc'])
  assert.equal(entryLabel({ type: 'zzk', mode: 'wiki', title: 'VIP观众', locator: 'wiki:concept/vip' }), '〔知识库·wiki·VIP观众 · wiki:concept/vip〕')
  assert.equal(entryLabel({ type: 'local', path: '~/a.md', locator: '第 2 行' }), '〔本地·~/a.md · 第 2 行〕')
})

// =====================================================================
// RPC 往返（dist）
// =====================================================================

test('source.list / source.save: no file → defaults (nothing written); save writes sources.yaml + commit, keeps unknown keys; token only in the 0600 data-dir file, never in the repo, git history or any RPC output', async () => {
  const z = fakeZzk()
  const s = await setup({ fetch: z.fetch })
  try {
    const first = await s.call('source.list', null)
    assert.equal(first.exists, false)
    assert.deepEqual(first.sources.map(x => x.id), ['doc', 'local', 'zzk', 'sample', 'web'])
    assert.equal(first.sources.find(x => x.id === 'zzk').token_set, false)
    assert.ok(!existsSync(join(s.root, 'sources.yaml')), 'reading never writes')
    await writeFile(join(s.root, 'sources.yaml'), YAML.stringify([{ id: 'zzk', type: 'mcp', name: 'MCP 知识库', url: '', note: '手写的备注' }]))
    const out = await s.call('source.save', { sources: rowsWith('/tmp/kb'), tokens: [{ id: 'zzk', token: TOKEN }] })
    assert.ok(out.commit)
    assert.equal(s.git('log', '-1', '--format=%s'), '更新数据源配置')
    const file = YAML.parse(await readFile(join(s.root, 'sources.yaml'), 'utf8'))
    assert.deepEqual(file.map(x => x.id), ['doc', 'local', 'zzk', 'sample', 'web'])
    assert.equal(file.find(x => x.id === 'zzk').note, '手写的备注', 'unknown key kept')
    assert.equal(out.sources.find(x => x.id === 'zzk').token_set, true)
    const secretFile = join(s.data, 'source-secrets.json')
    assert.equal((await stat(secretFile)).mode & 0o777, 0o600)
    assert.equal(JSON.parse(await readFile(secretFile, 'utf8')).zzk, TOKEN)
    assert.ok(!JSON.stringify(out).includes(TOKEN) && !JSON.stringify(await s.call('source.list', null)).includes(TOKEN), 'never sent back')
    assert.ok(!s.git('log', '-p', '--all').includes(TOKEN), 'not in any commit')
    assert.deepEqual(await filesContaining(s.root, TOKEN), [], 'no file in the drafts repo (incl. .git) holds the token')
  } finally { await s.done() }
})

test('source.save: tokens only for MCP sources; clear_tokens removes it; removing a source drops its token; bad rows rejected whole', async () => {
  const s = await setup()
  try {
    await assert.rejects(s.call('source.save', { sources: rowsWith('/tmp/kb'), tokens: [{ id: 'local', token: 'x' }] }), /令牌只能配给 MCP 数据源/)
    await s.call('source.save', { sources: rowsWith('/tmp/kb'), tokens: [{ id: 'zzk', token: TOKEN }] })
    const cleared = await s.call('source.save', { sources: rowsWith('/tmp/kb'), clear_tokens: ['zzk'] })
    assert.equal(cleared.sources.find(x => x.id === 'zzk').token_set, false)
    await s.call('source.save', { sources: rowsWith('/tmp/kb'), tokens: [{ id: 'zzk', token: TOKEN }] })
    await s.call('source.save', { sources: rowsWith('/tmp/kb').filter(x => x.id !== 'zzk') })
    assert.deepEqual(JSON.parse(await readFile(join(s.data, 'source-secrets.json'), 'utf8')), {}, 'token of a removed source is pruned')
    await assert.rejects(s.call('source.save', { sources: rowsWith('/tmp/kb').filter(x => x.id !== 'doc') }), /「本稿资料」不能删除/)
    await assert.rejects(s.call('source.save', { sources: [{ id: 'doc', type: 'folder-of-doc', name: 'd', enabled: true, token: 'x' }] }), /unknown property token/, 'contract: no token field on a row')
  } finally { await s.done() }
})

test('source.reindex (background, kind=reindex) → source.test local: real hits with path + line; 2-char word via LIKE; not indexed / missing folder reported, not green', async () => {
  const dir = await fixtureFolder()
  const s = await setup()
  try {
    await s.call('source.save', { sources: rowsWith(dir) })
    const before = await s.call('source.test', { id: 'local', q: '观众' })
    assert.deepEqual([before.ok, before.message], [false, '还没有建索引：先点「重建索引」'])
    const { task } = await s.call('source.reindex', { id: 'local' })
    const t = await s.wait(task)
    assert.equal(t.state, 'done', t.error)
    assert.equal(t.kind, 'reindex')
    assert.deepEqual([t.reindex.total, t.reindex.indexed, t.reindex.files], [2, 2, 2])
    assert.ok(s.emitted.some(e => e.type === 'task.done' && e.data.kind === 'reindex'))
    const two = await s.call('source.test', { id: 'local', q: '观众' })
    assert.equal(two.ok, true)
    assert.equal(two.mode, 'like')
    assert.equal(two.hits.length, 2)
    assert.deepEqual(two.hits.map(h => [h.type, h.path.replace(/^.*gd-kb-[^/]+\//, ''), h.locator]).sort(), [['local', 'a.md', '第 6 行（第 1 段）'], ['local', 'sub/b.md', '第 1 行（第 1 段）']])
    const three = await s.call('source.test', { id: 'local', q: '动漫节' })
    assert.equal(three.mode, 'fts')
    assert.match(three.message, /FTS5 trigram 命中 1 条/)
    const list = await s.call('source.list', null)
    const local = list.sources.find(x => x.id === 'local')
    assert.deepEqual([local.index.files, local.roots_status[0].count, local.roots_status[0].exists], [2, 2, true])
    await assert.rejects(s.call('source.reindex', { id: 'zzk' }), /不是本地文件库/)
    await s.call('source.save', { sources: rowsWith(join(dir, 'nope')) })
    const gone = (await s.call('source.list', null)).sources.find(x => x.id === 'local').roots_status[0]
    assert.deepEqual([gone.exists, gone.reason], [false, `文件夹不存在：${join(dir, 'nope')}`])
    const t2 = await s.wait((await s.call('source.reindex', { id: 'local' })).task)
    assert.deepEqual([t2.state, t2.reindex.missing, t2.reindex.removed], ['done', [`文件夹不存在：${join(dir, 'nope')}`], 2])
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

test('source.test zzk: real list_knowledge_bases + search_knowledge → 库名 + 耗时 + 命中; no token / 401 / down → ok:false in Chinese, token never echoed', async () => {
  const z = fakeZzk()
  const s = await setup({ fetch: z.fetch })
  try {
    await s.call('source.save', { sources: rowsWith('/tmp/kb') })
    const noTok = await s.call('source.test', { id: 'zzk' })
    assert.deepEqual([noTok.ok, noTok.message], [false, '没有配置令牌（设置页「数据源」）'])
    await s.call('source.save', { sources: rowsWith('/tmp/kb'), tokens: [{ id: 'zzk', token: TOKEN }] })
    const ok = await s.call('source.test', { id: 'zzk', q: '观众' })
    assert.equal(ok.ok, true)
    assert.deepEqual(ok.kbs, [{ id: 'kb-1', name: '行政办公知识库' }])
    assert.match(ok.message, /已连通：1 个知识库（行政办公知识库），list_knowledge_bases 用时 \d+ 毫秒/)
    assert.deepEqual(ok.hits.map(h => [h.type, h.title, h.locator]), [['zzk', 'raw/02_历届关键数据汇总.md', '第 6 块']])
    assert.deepEqual(z.calls.filter(c => c.method === 'tools/call').map(c => c.name), ['list_knowledge_bases', 'search_knowledge'])
    assert.ok(z.calls.every(c => c.url === 'https://zzk.example/mcp/ep-1'))
    for (const [label, fetch, re] of [['401', fakeZzk({ status: 401 }).fetch, /鉴权失败/], ['down', fakeZzk({ down: true }).fetch, /连不上 MCP 知识库/]]) {
      const s2 = await setup({ fetch })
      try {
        await s2.call('source.save', { sources: rowsWith('/tmp/kb'), tokens: [{ id: 'zzk', token: TOKEN }] })
        const bad = await s2.call('source.test', { id: 'zzk' })
        assert.equal(bad.ok, false, label)
        assert.match(bad.message, re)
        assert.ok(!JSON.stringify(bad).includes(TOKEN))
      } finally { await s2.done() }
    }
  } finally { await s.done() }
})

test('chat.prepare (draft): local index AND MCP 知识库 both land in the 资料 blocks with provenance; used entries recorded in the doc sources.yaml (deduped, one commit); export.notes lists them', async () => {
  const dir = await fixtureFolder()
  const z = fakeZzk()
  const s = await setup({ fetch: z.fetch })
  try {
    await s.call('source.save', { sources: rowsWith(dir), tokens: [{ id: 'zzk', token: TOKEN }] })
    assert.equal((await s.wait((await s.call('source.reindex', { id: 'local' })).task)).state, 'done')
    const { id } = await s.call('doc.create', { title: '动漫节观众数据汇报', preset: 'blank', start_mode: 'brief', brief: '' })
    const head = s.git('rev-parse', 'HEAD')
    const srcCommits = () => String(s.git('log', '--format=%s', `${head}..HEAD`).split('\n').filter(x => x.startsWith('来源清单')).length)
    const prep = await s.call('chat.prepare', { id, query: '起草一段观众数据' })
    const mats = prep.context_items.filter(i => i.kind === 'materials')
    assert.deepEqual(mats.map(i => [i.id, i.status]), [['materials:doc', 'empty'], ['materials:local', 'ok'], ['materials:zzk', 'ok']])
    assert.match(prep.instructions, /〔本地·[^〕]*gd-kb-[^〕]*\.md · 第 \d+ 行[^〕]*〕/, 'local hit with file + line')
    assert.ok(mats.find(i => i.id === 'materials:local').entries.some(e => e.path.endsWith('sub/b.md') && e.locator === '第 1 行（第 1 段）'), '「观众数据」trigram windows hit b.md line 1')
    assert.ok(prep.instructions.includes('〔知识库·raw/02_历届关键数据汇总.md · 第 6 块〕'), 'zzk hit with document + chunk')
    assert.ok(prep.instructions.includes('〔知识库·wiki·VIP观众 · wiki:concept/vip-audience〕'), 'wiki hit labelled apart')
    const searched = z.calls.find(c => c.name === 'search_knowledge')
    assert.match(searched.args.query, /观众数据/)
    assert.equal(searched.args.mode, 'hybrid')
    // 来源清单
    assert.equal(prep.sources_recorded.added, mats.reduce((n, i) => n + (i.entries?.length || 0), 0))
    assert.equal(s.git('log', '-1', '--format=%s'), `来源清单：动漫节观众数据汇报 +${prep.sources_recorded.added} 条`)
    assert.equal(srcCommits(), '1')
    const docDir = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
    const recs = YAML.parse(await readFile(join(docDir, 'sources.yaml'), 'utf8'))
    for (const r of recs) validateModel(contract, 'sourceRecord', r)
    assert.deepEqual([...new Set(recs.map(r => r.type))].sort(), ['local', 'zzk'])
    assert.ok(recs.every(r => r.locator && r.fetched_at && r.ref && (r.path || r.title)))
    assert.ok(!(await readFile(join(docDir, 'sources.yaml'), 'utf8')).includes(TOKEN))
    // 同一请求再跑：不重复记、不新提交
    const again = await s.call('chat.prepare', { id, query: '起草一段观众数据' })
    assert.equal(again.sources_recorded, undefined)
    assert.equal(YAML.parse(await readFile(join(docDir, 'sources.yaml'), 'utf8')).length, recs.length)
    assert.equal(srcCommits(), '1')
    // context.preview 同一检索，但不写
    await s.call('context.preview', { id, query: '会展中心 参展企业' })
    assert.equal(srcCommits(), '1', 'preview never records')
    // 备用模型重试只更新 by：不检索、不写
    const n = z.calls.length
    const retry = await s.call('chat.prepare', { id, query: '另一个问题 展商', skip_materials: true })
    assert.equal(z.calls.length, n, 'no MCP 知识库 call on the retry')
    assert.deepEqual(retry.context_items.filter(i => i.kind === 'materials').map(i => [i.id, i.placeholder]), [['materials', true]])
    // 写作说明读到这份清单
    if ((await (await import('../src/server/export.mjs')).detectExportPython({ fresh: true })).ok) {
      const notes = await s.call('export.notes', { id })
      assert.match(notes.markdown, new RegExp(`共 ${recs.length} 条：原话 ${recs.length} 条`))
      assert.ok(notes.markdown.includes('| 知识库 |') && notes.markdown.includes('| 本地资料 |'))
      assert.ok(notes.markdown.includes('raw/02_历届关键数据汇总.md · 第 6 块'))
    }
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

test('chat.prepare: a 资料 block unticked for this run (context_off) is neither in the instructions nor recorded; the next full run records it', async () => {
  const dir = await fixtureFolder()
  const s = await setup({ fetch: fakeZzk().fetch })
  try {
    await s.call('source.save', { sources: rowsWith(dir), tokens: [{ id: 'zzk', token: TOKEN }] })
    await s.wait((await s.call('source.reindex', { id: 'local' })).task)
    const { id } = await s.call('doc.create', { title: '观众数据', preset: 'blank', start_mode: 'brief', brief: '' })
    const file = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'sources.yaml')
    const off = await s.call('chat.prepare', { id, query: '动漫节观众', context_off: ['materials:zzk'] })
    assert.ok(!off.instructions.includes('【资料·MCP 知识库】'))
    assert.deepEqual([...new Set(YAML.parse(await readFile(file, 'utf8')).map(r => r.type))], ['local'], 'only what went into the run is recorded')
    const full = await s.call('chat.prepare', { id, query: '动漫节观众' })
    assert.ok(full.sources_recorded.added >= 2)
    assert.deepEqual([...new Set(YAML.parse(await readFile(file, 'utf8')).map(r => r.type))].sort(), ['local', 'zzk'])
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

test('chat.prepare: MCP 知识库 down → its block says 不可用 (not "no hits"), local still used and recorded; no data dir → local 不可用 too', async () => {
  const dir = await fixtureFolder()
  const s = await setup({ fetch: fakeZzk({ down: true }).fetch })
  try {
    await s.call('source.save', { sources: rowsWith(dir), tokens: [{ id: 'zzk', token: TOKEN }] })
    await s.wait((await s.call('source.reindex', { id: 'local' })).task)
    const { id } = await s.call('doc.create', { title: '观众数据', preset: 'blank', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id, query: '动漫节观众' })
    const zzk = prep.context_items.find(i => i.id === 'materials:zzk')
    assert.deepEqual([zzk.status, zzk.enabled], ['unavailable', true])
    assert.match(zzk.note, /不可用：MCP 知识库不可用：连不上 MCP 知识库/)
    assert.ok(prep.instructions.includes('【资料·MCP 知识库】MCP 知识库不可用'))
    assert.ok(!JSON.stringify(prep).includes(TOKEN))
    const recs = YAML.parse(await readFile(join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'sources.yaml'), 'utf8'))
    assert.ok(recs.length > 0 && recs.every(r => r.type === 'local'))
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
  const bare = await setup({ dataDir: false })
  try {
    const { id } = await bare.call('doc.create', { title: '观众', preset: 'blank', start_mode: 'brief', brief: '' })
    // #57 出厂登记里本地文件库与 MCP 知识库都不启用：资料块里根本不出现（不检索、不报不可用）
    const fresh = await bare.call('chat.prepare', { id })
    assert.deepEqual(fresh.context_items.filter(i => i.kind === 'materials').map(i => i.id), ['materials:doc'])
    // 用户启用后：没有私有数据目录 → 本地不可用；端点没填 → MCP 知识库不可用
    await bare.call('source.save', { sources: rowsWith('/tmp/__gd_no_kb__', '') })
    const prep = await bare.call('chat.prepare', { id })
    assert.match(prep.context_items.find(i => i.id === 'materials:local').note, /没有私有数据目录/)
    assert.match(prep.context_items.find(i => i.id === 'materials:zzk').note, /没有填端点地址/)
  } finally { await bare.done() }
})

test('本稿资料: origin/ text files searched line by line (path + 第 n 行), listed as the 资料目录; R2 — the verify stage retrieves nothing and writes nothing', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '附件稿', preset: 'blank', start_mode: 'brief', brief: '' })
    await s.call('doc.attach', { id, name: '历届数据.md', media_base64: Buffer.from('第一行\n第二行：观众146万人次\n').toString('base64') })
    const prep = await s.call('chat.prepare', { id, query: '观众' })
    const doc = prep.context_items.find(i => i.id === 'materials:doc')
    assert.equal(doc.status, 'ok')
    assert.deepEqual(doc.entries.map(e => [e.type, e.path, e.locator]), [['doc', 'origin/历届数据.md', '第 2 行']])
    assert.match(doc.text, /本稿资料目录：origin\/\.gitkeep|本稿资料目录：origin\/历届数据\.md/)
    // 核实阶段：不检索资料、不写来源清单、不改正文
    await s.call('doc.set_stage', { id, to: 'verify' })
    const dir = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
    const before = [await readFile(join(dir, 'sources.yaml'), 'utf8'), await readFile(join(dir, 'draft.md'), 'utf8'), s.git('rev-parse', 'HEAD')]
    const v = await s.call('chat.prepare', { id, query: '观众' })
    const ph = v.context_items.filter(i => i.kind === 'materials')
    assert.deepEqual(ph.map(i => [i.id, i.placeholder]), [['materials', true]])
    assert.match(ph[0].note, /当前阶段（verify）不自动检索资料/)
    assert.deepEqual([await readFile(join(dir, 'sources.yaml'), 'utf8'), await readFile(join(dir, 'draft.md'), 'utf8'), s.git('rev-parse', 'HEAD')], before)
  } finally { await s.done() }
})

test('contract: the contextItem shape is identical in contextItem, chatPrepareOutput and contextPreviewOutput (with #24 status / entries)', () => {
  const m = contract.models
  const strip = o => ({ ...o, description: '' })
  assert.deepEqual(strip(m.chatPrepareOutput.properties.context_items.items), strip(m.contextItem))
  assert.deepEqual(strip(m.contextPreviewOutput.properties.items.items), strip(m.contextItem))
  assert.ok(m.contextItem.properties.entries && m.contextItem.properties.status)
  assert.deepEqual(Object.keys(contract.rpc).filter(k => k.startsWith('source.')).sort(), ['source.browse_dirs', 'source.exclude', 'source.list', 'source.mcp_discover', 'source.reindex', 'source.save', 'source.test']) // #26 加了 source.exclude；#59 加了 source.mcp_discover；#65 加了 source.browse_dirs
})


// =====================================================================
// #24 审查退回轮：截断不记、坏清单不覆盖、总时限与客户端缓存、预览 query 与防抖、错误中文化、截断顺序 ①b、wiki 失败注明
// =====================================================================

test('chat.prepare: entries cut by MATERIALS_MAX_CHARS (lowest-priority source, last entries first) are NOT recorded; sources_recorded.added = entries actually in the run', async () => {
  const z = fakeZzk({ many: 14 })
  const s = await setup({ fetch: z.fetch })
  try {
    // #26：这条测的是截断；排除规则写成 [] 走「没有排除规则」的路径（与 #24 相同：端点给几条用几条）。
    await s.call('source.save', { sources: rowsWith('/tmp/__gd_no_kb__').map(r => (r.id === 'zzk' ? { ...r, exclude: [] } : r)), tokens: [{ id: 'zzk', token: TOKEN }] })
    const { id } = await s.call('doc.create', { title: '观众数据', preset: 'blank', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id, query: '动漫节观众数据' })
    const zzk = prep.context_items.find(i => i.id === 'materials:zzk')
    const kept = zzk.entries.map(e => `${e.title}|${e.locator}`)
    // 假端点返回 14 条正文块 + 1 条 wiki；wiki 排在最后，最先被去掉，然后是正文块的末尾几条
    const returned = [...Array.from({ length: 14 }, (_, i) => `长文档${String(i + 1).padStart(2, '0')}-${'题'.repeat(200)}.md|第 ${i + 1} 块`), 'VIP观众|wiki:concept/vip-audience']
    assert.ok(kept.length < returned.length && kept.length > 0, `kept ${kept.length}`)
    assert.match(zzk.note, new RegExp(`已截去末尾 ${returned.length - kept.length} 条`))
    assert.deepEqual(kept, returned.slice(0, kept.length), 'the kept ones are the first, in order')
    const dropped = returned.slice(kept.length)
    assert.ok(dropped.includes('VIP观众|wiki:concept/vip-audience'))
    const recs = YAML.parse(await readFile(join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'sources.yaml'), 'utf8'))
    const recorded = recs.map(r => `${r.title || r.path}|${r.locator}`)
    for (const d of dropped) assert.ok(!recorded.includes(d), `cut entry recorded: ${d.slice(0, 20)}…${d.slice(-14)}`)
    const inRun = prep.context_items.filter(i => i.kind === 'materials' && i.enabled).reduce((n, i) => n + (i.entries?.length || 0), 0)
    assert.equal(prep.sources_recorded.added, inRun)
    assert.equal(recs.length, inRun)
    for (const k of kept) assert.ok(prep.instructions.includes(k.split('|')[0]), 'every recorded entry is in the instructions')
  } finally { await s.done() }
})

test('chat.prepare: the doc sources.yaml is not a list (hand-edited map) or not valid YAML → nothing written, nothing committed, problem reported', async () => {
  const dir = await fixtureFolder()
  const s = await setup({ fetch: fakeZzk().fetch })
  try {
    await s.call('source.save', { sources: rowsWith(dir), tokens: [{ id: 'zzk', token: TOKEN }] })
    await s.wait((await s.call('source.reindex', { id: 'local' })).task)
    const { id } = await s.call('doc.create', { title: '观众数据', preset: 'blank', start_mode: 'brief', brief: '' })
    await s.call('chat.prepare', { id, query: '动漫节观众' }) // 绑定会话 + 首次记录
    const file = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'sources.yaml')
    for (const bad of ['# 我的手写说明\nnote: 这里改成了映射\nitems: [a, b]\n', 'a: [1, 2\n  - broken: : :\n']) {
      await writeFile(file, bad)
      const head = s.git('rev-parse', 'HEAD')
      const prep = await s.call('chat.prepare', { id, query: '参展企业 会展中心 动漫节观众' })
      assert.deepEqual(prep.sources_recorded, { added: 0, commit: '', problem: '本稿 sources.yaml 无法解析，本次未记录来源' })
      assert.equal(await readFile(file, 'utf8'), bad, 'file bytes unchanged')
      assert.equal(s.git('rev-parse', 'HEAD'), head, 'no new commit')
    }
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

test('materials deadline: two MCP 知识库 sources that never answer cost one shared deadline, not 20 s each; both blocks say 检索超时', async () => {
  const z = fakeZzk({ hangTools: ['search_knowledge', 'wiki_search'] })
  const s = await setup({ fetch: z.fetch, extra: { materialsDeadlineMs: 400 } })
  try {
    const rows = [...rowsWith('/tmp/__gd_no_kb__'), { id: 'zzk-2', type: 'mcp', name: 'MCP 知识库二', enabled: true, url: 'https://zzk.example/mcp/ep-2', mode: 'keyword', wiki: false }]
    await s.call('source.save', { sources: rows, tokens: [{ id: 'zzk', token: TOKEN }, { id: 'zzk-2', token: TOKEN }] })
    const { id } = await s.call('doc.create', { title: '观众', preset: 'blank', start_mode: 'brief', brief: '' })
    const t0 = Date.now()
    const prep = await s.call('chat.prepare', { id, query: '观众数据' })
    const ms = Date.now() - t0
    assert.ok(ms < 3000, `chat.prepare took ${ms} ms`)
    for (const sid of ['materials:zzk', 'materials:zzk-2']) {
      const it = prep.context_items.find(i => i.id === sid)
      assert.equal(it.status, 'unavailable')
      assert.match(it.note, /检索超时（资料检索总时限 0 秒已用完）/)
    }
    assert.deepEqual(z.calls.filter(c => c.url.endsWith('ep-2')).map(c => c.method), [], 'after the deadline the second source sends nothing at all (not even initialize)')
  } finally { await s.done() }
})

test('prefetch timeout: one hanging search_knowledge gives up after PREFETCH_TIMEOUT_MS (20 s by default; injected 100 ms here) and says so in Chinese', async () => {
  const { PREFETCH_TIMEOUT_MS: P, ZZK_TIMEOUT_MS: Z } = await import('../src/server/zzk.mjs')
  const { MATERIALS_DEADLINE_MS: D } = await import('../src/server/sources.mjs')
  assert.deepEqual([P, Z, D], [20000, 100000, 25000])
  const s = await setup({ fetch: fakeZzk({ hangTools: ['search_knowledge'] }).fetch, extra: { prefetchMs: 100, materialsDeadlineMs: 5000 } })
  try {
    await s.call('source.save', { sources: rowsWith('/tmp/__gd_no_kb__'), tokens: [{ id: 'zzk', token: TOKEN }] })
    const { id } = await s.call('doc.create', { title: '观众', preset: 'blank', start_mode: 'brief', brief: '' })
    const t0 = Date.now()
    const prep = await s.call('chat.prepare', { id, query: '观众数据' })
    assert.ok(Date.now() - t0 < 2500)
    assert.match(prep.context_items.find(i => i.id === 'materials:zzk').note, /MCP 知识库不可用：MCP 知识库 0 秒内没有响应，已放弃/)
  } finally { await s.done() }
})

test('MCP 知识库 client is cached per source: one initialize across runs; source.save drops the cache', async () => {
  const z = fakeZzk()
  const s = await setup({ fetch: z.fetch })
  try {
    await s.call('source.save', { sources: rowsWith('/tmp/__gd_no_kb__'), tokens: [{ id: 'zzk', token: TOKEN }] })
    const { id } = await s.call('doc.create', { title: '观众', preset: 'blank', start_mode: 'brief', brief: '' })
    await s.call('chat.prepare', { id, query: '观众' })
    await s.call('context.preview', { id, query: '观众' })
    await s.call('source.test', { id: 'zzk' })
    assert.equal(z.calls.filter(c => c.method === 'initialize').length, 1)
    await s.call('source.save', { sources: rowsWith('/tmp/__gd_no_kb__') })
    await s.call('context.preview', { id, query: '观众' })
    assert.equal(z.calls.filter(c => c.method === 'initialize').length, 2)
  } finally { await s.done() }
})

test('wiki_search fails while search_knowledge works → block stays ok and its note says wiki 检索失败', async () => {
  const s = await setup({ fetch: fakeZzk({ failWiki: true }).fetch })
  try {
    await s.call('source.save', { sources: rowsWith('/tmp/__gd_no_kb__'), tokens: [{ id: 'zzk', token: TOKEN }] })
    const { id } = await s.call('doc.create', { title: '观众', preset: 'blank', start_mode: 'brief', brief: '' })
    const it = (await s.call('chat.prepare', { id, query: '观众数据' })).context_items.find(i => i.id === 'materials:zzk')
    assert.equal(it.status, 'ok')
    assert.match(it.note, /wiki 检索失败：MCP 知识库工具 wiki_search 报错：wiki index unavailable/)
    assert.ok(it.entries.every(e => e.mode !== 'wiki'))
  } finally { await s.done() }
})

test('non-DeskError failures (corrupt SQLite index) reach the user only as Chinese; the raw text goes to the plugin log', async () => {
  const dir = await fixtureFolder()
  const warned = []
  const s = await setup({ log: { warn: m => warned.push(String(m)), info() {} } })
  try {
    // 先放坏库再保存：source.save / source.list 会打开索引库
    await mkdir(join(s.data, 'index'), { recursive: true })
    await writeFile(join(s.data, 'index', 'local.sqlite'), 'this is not a sqlite database at all, just text padding '.repeat(200))
    const saved = await s.call('source.save', { sources: rowsWith(dir) })
    assert.equal(saved.sources.find(x => x.id === 'local').index.error, '索引库读取出错（可能已损坏，点「重建索引」；详情见插件日志）', 'source.save / source.list do not crash on a corrupt index')
    const t = await s.call('source.test', { id: 'local', q: '观众' })
    assert.equal(t.ok, false)
    assert.equal(t.message, '本地索引读取出错（索引库可能已损坏，点「重建索引」；详情见插件日志）')
    const { id } = await s.call('doc.create', { title: '观众', preset: 'blank', start_mode: 'brief', brief: '' })
    const note = (await s.call('chat.prepare', { id, query: '动漫节' })).context_items.find(i => i.id === 'materials:local').note
    assert.match(note, /本地文件库不可用：本地文件库读取出错（详情见插件日志）/)
    for (const m of [t.message, note]) assert.doesNotMatch(m, /[A-Za-z]{4,}/, m)
    assert.ok(warned.length >= 2 && warned.some(w => /database|SQLITE|file/i.test(w)), 'raw error is logged')
    // #27 有意改动：坏库时「重建索引」不再失败——索引是派生缓存，删掉坏库从头建（原来这里断言 failed，真机里提示与结果矛盾）
    const task = await s.wait((await s.call('source.reindex', { id: 'local' })).task)
    assert.deepEqual([task.state, task.error], ['done', ''])
    const after = await s.call('source.test', { id: 'local', q: '观众' })
    assert.equal(after.ok, true, after.message)
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

test('truncation order ①b: after samples are dropped and it is still over, 资料 entries go before any 「建议」 rule', () => {
  const rules = Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, text: `建议规则${i}：${'文'.repeat(140)}`, level: 'should' }))
  const r = resolvePresetChain('p', new Map([['p', normalizePreset({ name: 'P', rules, samples: ['samples/a.md'], sample_policy: { pick: 1, excerpt_chars: 4000 } }, 'p').value]]))
  const texts = new Map([['p/samples/a.md', `# 甲\n\n${'正文。'.repeat(3000)}\n`]])
  const materials = [mat('local', '本地', 'fts', Array.from({ length: 6 }, (_, i) => ent('local', i + 1, 290))), mat('zzk', 'MCP 知识库', 'mcp', Array.from({ length: 9 }, (_, i) => ent('zzk', i + 1, 290)))]
  const pack = buildContextPack({ base: 'BASE', preset: r, sampleTexts: texts, doc: { title: 'x' }, materials })
  const rulesIt = pack.items.find(i => i.id === 'rules')
  const sample = pack.items.find(i => i.kind === 'sample')
  assert.equal(sample.enabled, false, 'the sample went first')
  assert.ok(!/「建议」规则/.test(rulesIt.note || ''), `rules cut: ${rulesIt.note}`)
  assert.equal((rulesIt.text.match(/\[建议\]/g) || []).length, 60, 'all 60 「建议」 rules kept')
  const zzk = pack.items.find(i => i.id === 'materials:zzk')
  assert.match(zzk.note, /超出资料或上下文上限，已截去末尾 \d+ 条/)
  const blocks = pack.items.filter(i => i.enabled && i.kind !== 'role').reduce((n, i) => n + i.text.length, 0)
  assert.ok(blocks <= CONTEXT_MAX_CHARS, String(blocks))
  // 对照：同样的包在 ⓪ 之后、①b 之前的资料字数大于最终字数 —— ①b 确实去了资料条目
  const matAfter = pack.items.filter(i => i.kind === 'materials' && i.enabled).reduce((n, i) => n + i.text.length, 0)
  assert.ok(matAfter < MATERIALS_MAX_CHARS - 290, String(matAfter))
})

test('parseRpcBody picks the SSE message whose id matches (not just the last one)', () => {
  const sse = 'event: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"which":"three"}}\n\nevent: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"which":"seven"}}\n\n'
  assert.deepEqual(parseRpcBody(sse, 'text/event-stream', 3).result, { which: 'three' })
  assert.deepEqual(parseRpcBody(sse, 'text/event-stream', 7).result, { which: 'seven' })
  assert.equal(parseRpcBody('not json', 'application/json', 1), null)
})

test('LIKE (2-char words) escapes % and _: a literal 「0%」/「a_」 is found even behind 200 rows the unescaped wildcard would match', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd-like-'))
  const data = await mkdtemp(join(tmpdir(), 'gd-idx-'))
  const idx = new LocalIndex(join(data, 'local.sqlite'))
  try {
    const filler = Array.from({ length: 200 }, (_, i) => `第${i}段 ab 数值100`).join('\n\n')
    await writeFile(join(dir, 'x.md'), `${filler}\n\n全年增长50%\n\n字段名 a_b 在这里\n`)
    await idx.reindex({ roots: [dir] })
    const pct = await idx.search(['0%'], { limit: 5 })
    assert.equal(pct.mode, 'like')
    assert.deepEqual(pct.hits.map(h => h.snippet), ['全年增长50%'])
    assert.deepEqual((await idx.search(['a_'], { limit: 5 })).hits.map(h => h.snippet), ['字段名 a_b 在这里'])
  } finally { idx.close(); await rm(dir, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

// ---------- 页面：「引用内容」预览带 query、勾选防抖 ----------
const clientSrc = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const ctxBlock = clientSrc.slice(clientSrc.indexOf('  /** 拼「引用内容」'), clientSrc.indexOf('  function renderContext('))
test('page/#24: context.preview carries the composer text as query; ticking boxes is debounced into one preview', async () => {
  const { CONTEXT_DEBOUNCE_MS } = { CONTEXT_DEBOUNCE_MS: Number(clientSrc.match(/export const CONTEXT_DEBOUNCE_MS = (\d+)/)[1]) }
  assert.ok(CONTEXT_DEBOUNCE_MS >= 200)
  const calls = []
  const state = { id: 'doc-1', ctxOff: new Set(), ctxToken: 0, disposed: false }
  const ctx = { rpc: { call: async (name, inp) => { calls.push([name, inp]); return { items: [], chars: 0, preset: null } } } }
  const input = { value: '  起草一段观众数据  ' }
  const fns = new Function('ctx', 'state', 'input', 'contextSide', 'h', 'errText', 'renderContext', 'CONTEXT_DEBOUNCE_MS', `${ctxBlock}\nreturn { loadContext, toggleContext }`)(
    ctx, state, input, { replaceChildren() {} }, () => ({}), String, () => {}, CONTEXT_DEBOUNCE_MS)
  await fns.loadContext()
  assert.deepEqual(calls, [['context.preview', { id: 'doc-1', query: '起草一段观众数据' }]])
  calls.length = 0
  fns.toggleContext('rules', false); fns.toggleContext('materials:zzk', false); fns.toggleContext('rules', true)
  assert.equal(calls.length, 0, 'nothing sent while ticking')
  await new Promise(r => setTimeout(r, CONTEXT_DEBOUNCE_MS + 150))
  assert.deepEqual(calls, [['context.preview', { id: 'doc-1', off: ['materials:zzk'], query: '起草一段观众数据' }]])
  input.value = ''
  calls.length = 0
  await fns.loadContext()
  assert.deepEqual(calls, [['context.preview', { id: 'doc-1', off: ['materials:zzk'] }]], 'empty composer → no query field')
})
