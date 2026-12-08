// #59 P3A 多源自有库后端：本地多格式 FTS、通用 MCP 自动发现与只读拦截、HTTP 知识库（Dify / RAGFlow / FastGPT / 通用 REST）。
// 纯函数直接调；RPC 往返走 dist/server.mjs（存在时），远端一律是假端点（记下每个请求，断言完整副作用）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir, stat, utimes, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { normalizeSources, defaultSources, checkSourceRows, COMMON_DOC_INCLUDES, DEFAULT_INCLUDE, parsePath, getPath, httpKbFields, mcpFields, RECORD_TYPE, RECORD_LABEL, SOURCE_TYPES } from '../src/server/sources-core.mjs'
import { LocalIndex, fileText, TEXT_MAX_CHARS, DOC_FILE_MAX_BYTES, FILE_MAX_BYTES } from '../src/server/fts.mjs'
import { McpReadClient, GenericMcpClient, classifyTool, toolWords, toolParams, guessParams, discoverTools, genericEntries, ZZK_READ_TOOLS } from '../src/server/zzk.mjs'
import { buildRequests, parseResponse, fillTemplate, HttpKbClient, difyBase, ragflowBase, fastgptBase } from '../src/server/http-kb.mjs'
import { rowsForSave, tokenChanges, excludeTarget, rowsFromList, entryLabel, TYPE_LABEL as CLIENT_TYPE_LABEL } from '../src/client/settings-sources.mjs'
import { assertContracts, validateModel } from '../sdk/harness/contracts.mjs'

const contract = assertContracts(JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8')))
const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const fx = name => new URL(`./fixtures/${name}`, import.meta.url)
// 假密钥拆成两段写，免得公开检查（scripts/pack-public.mjs）把测试夹具当成真密钥。
const KEY = 'sk-' + 'test-59-SECRET-abcdefghijklmnop'
const MCP_TOKEN = 'mcp-token-59-SECRET-zyxwvut'

async function setup({ fetch, extra = {}, log } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd59-src-'))
  const data = await mkdtemp(join(tmpdir(), 'gd59-data-'))
  const rpc = new Map(), disposers = []
  const ctx = {
    config: {}, log: log || { warn() {}, info() {} },
    lifecycle: { add(fn) { disposers.push(fn); return () => {} } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn); return () => {} } }, tools: { register() { return () => {} } } },
  }
  apply(ctx, { root, dataDir: data, ...(fetch ? { fetch } : {}), ...extra })
  let n = 0
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit() {} }, host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), archive: async () => ({ ok: true }), get: async id => ({ session: { id, is_archived: 1 } }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const wait = async task => { for (let i = 0; i < 400; i++) { const t = await call('task.get', { task }); if (t.state !== 'running') return t; await new Promise(r => setTimeout(r, 25)) } throw new Error('task timeout') }
  const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { cwd: root, encoding: 'utf8' }).trim()
  const done = async () => { for (const fn of disposers.reverse()) await fn(); await rm(root, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
  return { root, data, call, wait, git, done }
}
const base = () => defaultSources().map(s => ({ ...s, enabled: s.type === 'folder-of-doc' || s.type === 'preset-samples' }))
const aborted = () => Object.assign(new Error('aborted'), { name: 'AbortError' })
const hangUntilAbort = signal => new Promise((_, reject) => { if (signal?.aborted) reject(aborted()); signal?.addEventListener('abort', () => reject(aborted())) })

// =====================================================================
// ① 本地文件库：多格式 FTS
// =====================================================================

async function officeFolder() {
  const dir = await mkdtemp(join(tmpdir(), 'gd59-kb-'))
  await mkdir(join(dir, 'sub'), { recursive: true })
  await writeFile(join(dir, 'a.md'), '# 动漫节总结\n\n线下观众超146万人次。\n')
  for (const ext of ['docx', 'xlsx', 'pptx', 'odt', 'rtf']) await copyFile(fx(`todo58-sample.${ext}`), join(dir, 'sub', `样本.${ext}`))
  await writeFile(join(dir, 'c.txt'), '会议纪要：消防演练安排在周五。\n')
  await writeFile(join(dir, 'd.csv'), '项目,数量\n展台搭建,30\n')
  await writeFile(join(dir, 'broken.docx'), 'this is not a zip at all')
  await writeFile(join(dir, 'ignored.bin'), 'binary 消防通道')
  return dir
}

test('#59 fts: .docx/.xlsx/.pptx/.odt/.rtf/.txt/.csv are extracted via extractPlainText and indexed (trigram MATCH + LIKE); a broken file is skipped and named; .md keeps headings', async () => {
  const dir = await officeFolder()
  const data = await mkdtemp(join(tmpdir(), 'gd59-idx-'))
  const idx = new LocalIndex(join(data, 'local.sqlite'))
  try {
    const include = COMMON_DOC_INCLUDES.filter(g => !/\.(pdf|doc)$/.test(g))
    const r = await idx.reindex({ roots: [dir], include })
    assert.equal(r.total, 9, 'a.md + 5 office samples + c.txt + d.csv + broken.docx (ignored.bin not included)')
    assert.equal(r.indexed, 8)
    assert.equal(r.failed, 1)
    assert.equal(r.failures.length, 1)
    assert.match(r.failures[0], /^broken\.docx：/)
    assert.match(r.failures[0], /^broken\.docx：Word 文档转换失败/, 'reason starts with the Chinese converter message (#58; an installed anydoc may append its own note)')
    // 三字以上走 FTS5 trigram：「消防通道」在 docx / odt / rtf 里
    const fire = await idx.search(['消防通道'], { limit: 10 })
    assert.equal(fire.mode, 'fts')
    assert.deepEqual([...new Set(fire.hits.map(h => h.rel))].sort(), ['sub/样本.docx', 'sub/样本.odt', 'sub/样本.rtf'])
    // 两字词走 LIKE：「观众」在 pptx 与 md
    const aud = await idx.search(['观众'], { limit: 10 })
    assert.equal(aud.mode, 'like')
    assert.deepEqual([...new Set(aud.hits.map(h => h.rel))].sort(), ['a.md', 'sub/样本.pptx'])
    // xlsx 表格与 csv
    assert.ok((await idx.search(['展位'], { limit: 10 })).hits.some(h => h.rel === 'sub/样本.xlsx'))
    assert.ok((await idx.search(['展台搭建'], { limit: 10 })).hits.some(h => h.rel === 'd.csv'))
    assert.ok((await idx.search(['消防演练'], { limit: 10 })).hits.some(h => h.rel === 'c.txt'))
    // .md 原样切段：标题结构仍在（与 #24 一致）
    const md = (await idx.search(['线下观众'])).hits.find(h => h.rel === 'a.md')
    assert.deepEqual([md.heading, md.line, md.para], ['动漫节总结', 3, 1])
  } finally { idx.close(); await rm(dir, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

test('#59 fts incremental: unchanged office files are skipped; a touched .docx is re-extracted; a failing file is retried (still failed) and never blocks the rest', async () => {
  const dir = await officeFolder()
  const data = await mkdtemp(join(tmpdir(), 'gd59-idx-'))
  const calls = []
  const { extractPlainText } = await import('../src/server/convert.mjs')
  const idx = new LocalIndex(join(data, 'local.sqlite'), { extract: async (buf, name, o) => { calls.push(name); return extractPlainText(buf, name, o) } })
  try {
    const include = ['**/*.docx', '**/*.md']
    const first = await idx.reindex({ roots: [dir], include })
    assert.deepEqual([first.indexed, first.failed], [2, 1])
    assert.deepEqual(calls.sort(), ['broken.docx', '样本.docx'], '.md never goes through extractPlainText')
    calls.length = 0
    const second = await idx.reindex({ roots: [dir], include })
    assert.deepEqual([second.indexed, second.skipped, second.failed], [0, 2, 1])
    assert.deepEqual(calls, ['broken.docx'], 'only the file that failed last time is retried')
    calls.length = 0
    const later = new Date(Date.now() + 5000)
    await utimes(join(dir, 'sub', '样本.docx'), later, later)
    const third = await idx.reindex({ roots: [dir], include })
    assert.deepEqual([third.indexed, third.skipped, third.failed], [1, 1, 1])
    assert.deepEqual(calls.sort(), ['broken.docx', '样本.docx'])
  } finally { idx.close(); await rm(dir, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

test('#59 fts backward compatible: include omitted / old **/*.md only indexes Markdown (office files ignored); normalizeSources keeps the old default', async () => {
  const dir = await officeFolder()
  const data = await mkdtemp(join(tmpdir(), 'gd59-idx-'))
  const idx = new LocalIndex(join(data, 'local.sqlite'))
  try {
    assert.deepEqual(DEFAULT_INCLUDE, ['**/*.md'])
    const r = await idx.reindex({ roots: [dir] })
    assert.deepEqual([r.total, r.indexed, r.failed, r.failures], [1, 1, 0, []])
    assert.deepEqual(normalizeSources([{ id: 'doc', type: 'folder-of-doc' }, { id: 'local', type: 'fts', roots: [dir] }]).sources[1].include, ['**/*.md'])
    assert.deepEqual(normalizeSources([{ id: 'doc', type: 'folder-of-doc' }, { id: 'local', type: 'fts', roots: [dir], include: COMMON_DOC_INCLUDES }]).sources[1].include, COMMON_DOC_INCLUDES, 'all 11 common globs fit LIMITS.include')
  } finally { idx.close(); await rm(dir, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

test('#59 fts: .pdf / .doc go through the same extractor (tool chain); an AbortSignal during extraction stops the rebuild at once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd59-kb-'))
  const data = await mkdtemp(join(tmpdir(), 'gd59-idx-'))
  await copyFile(fx('todo58-sample.pdf'), join(dir, 'a.pdf'))
  await copyFile(fx('todo58-sample.doc'), join(dir, 'b.doc'))
  const seen = []
  const idx = new LocalIndex(join(data, 'local.sqlite'), { extract: async (buf, name) => { seen.push(name); if (name === 'b.doc') throw new Error('本机没有可转 .doc 的工具'); return '年度预算执行情况说明\n' } })
  try {
    const r = await idx.reindex({ roots: [dir], include: COMMON_DOC_INCLUDES })
    assert.deepEqual(seen.sort(), ['a.pdf', 'b.doc'])
    assert.deepEqual([r.indexed, r.failed], [1, 1])
    assert.match(r.failures[0], /^b\.doc：本机没有可转 \.doc 的工具/)
    assert.ok((await idx.search(['预算执行'])).hits.some(h => h.rel === 'a.pdf'))
    // 中止：抽取挂住时一 abort 立即结束，报「已中止」
    const ac = new AbortController()
    const slow = new LocalIndex(join(data, 'slow.sqlite'), { extract: (buf, name, o) => hangUntilAbort(o.signal) })
    setTimeout(() => ac.abort(), 50)
    const t0 = Date.now()
    await assert.rejects(slow.reindex({ roots: [dir], include: ['**/*.pdf'] }, { signal: ac.signal }), /重建索引已中止/)
    assert.ok(Date.now() - t0 < 2000)
    slow.close()
  } finally { idx.close(); await rm(dir, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
})

test('#59 fts limits: extracted text over TEXT_MAX_CHARS is truncated; office originals use DOC_FILE_MAX_BYTES, .md keeps the 4 MB cap', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd59-kb-'))
  try {
    await writeFile(join(dir, 'big.docx'), 'x')
    const got = await fileText(join(dir, 'big.docx'), 'big.docx', { extract: async () => '字'.repeat(TEXT_MAX_CHARS + 10) })
    assert.deepEqual([got.text.length, got.truncated], [TEXT_MAX_CHARS, true])
    assert.ok(DOC_FILE_MAX_BYTES > FILE_MAX_BYTES)
    await writeFile(join(dir, 'a.md'), '# 标题\n\n正文')
    let called = false
    assert.equal((await fileText(join(dir, 'a.md'), 'a.md', { extract: async () => { called = true; return '' } })).text, '# 标题\n\n正文')
    assert.equal(called, false)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('#59 fts via RPC: source.save with office includes → source.reindex reports failures (contract-validated) → source.test hits a .docx', async () => {
  const dir = await officeFolder()
  const s = await setup()
  try {
    const rows = base().map(r => (r.id === 'local' ? { ...r, enabled: true, roots: [dir], include: COMMON_DOC_INCLUDES.filter(g => !/\.(pdf|doc)$/.test(g)) } : r))
    await s.call('source.save', { sources: rows })
    const t = await s.wait((await s.call('source.reindex', { id: 'local' })).task)
    assert.equal(t.state, 'done')
    validateModel(contract, 'reindexResult', t.reindex)
    assert.equal(t.reindex.failed, 1)
    assert.match(t.reindex.failures[0], /^broken\.docx：/)
    const test1 = await s.call('source.test', { id: 'local', q: '消防通道' })
    assert.equal(test1.ok, true)
    assert.ok(test1.hits.some(h => h.path.endsWith('样本.docx')))
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

// =====================================================================
// ② 通用 MCP：探测、只读判定、绑定执行
// =====================================================================

test('#59 classifyTool: write / delete / exec / chat names are blocked; read-style names or readOnlyHint pass; unknown names are blocked', () => {
  const ok = n => classifyTool(typeof n === 'string' ? { name: n } : n).readonly
  for (const n of ['search_docs', 'searchKnowledge', 'query_index', 'retrieve', 'list_collections', 'get_document', 'read_page', 'grep_chunks', 'kb.search', 'recall_memory']) assert.equal(ok(n), true, n)
  for (const n of ['delete_document', 'add_document', 'update_document', 'upsertVectors', 'write_file', 'exec_command', 'run_query', 'executeSql', 'ask', 'chat_with_kb', 'upload_file', 'drop_table', 'search_and_delete', 'create_index', 'send_email']) assert.equal(ok(n), false, n)
  assert.equal(ok('foo'), false, 'no read word and no annotation → blocked')
  assert.equal(ok({ name: 'foo', annotations: { readOnlyHint: true } }), true, 'readOnlyHint lets an oddly named tool in')
  assert.equal(ok({ name: 'search', annotations: { readOnlyHint: false } }), false)
  assert.equal(ok({ name: 'search', annotations: { destructiveHint: true } }), false)
  assert.equal(ok({ name: 'remove_all', annotations: { readOnlyHint: true } }), false, 'a write word wins over a (lying) readOnlyHint')
  assert.deepEqual(toolWords('getDocumentText'), ['get', 'document', 'text'])
  assert.match(classifyTool({ name: 'delete_doc' }).reason, /delete/)
  // WeKnora 的 8 个只读工具在 weknora 接法下照旧走白名单（不受通用判定影响）
  assert.equal(ZZK_READ_TOOLS.length, 8)
})

test('#59 toolParams / guessParams: query and limit keys guessed from inputSchema', () => {
  const p = toolParams({ inputSchema: { type: 'object', properties: { collection: { type: 'string' }, question: { type: 'string', description: '问题' }, top_k: { type: 'integer' } }, required: ['question'] } })
  assert.deepEqual(p.map(x => [x.name, x.type, x.required]), [['collection', 'string', false], ['question', 'string', true], ['top_k', 'integer', false]])
  assert.deepEqual(guessParams(p), { query_param: 'question', limit_param: 'top_k' })
  assert.deepEqual(guessParams([]), { query_param: '', limit_param: '' })
})

/** 假的通用 MCP 端点：tools/list 回一组工具，tools/call 回结构化结果。记下每个请求。 */
function fakeGeneric({ tools, result, auth = '' } = {}) {
  const calls = []
  const list = tools || [
    { name: 'search_docs', description: '检索文档', inputSchema: { type: 'object', properties: { query: { type: 'string' }, top_k: { type: 'integer' }, collection: { type: 'string' } }, required: ['query'] } },
    { name: 'delete_doc', description: '删除文档', inputSchema: { type: 'object', properties: { id: { type: 'string' } } } },
    { name: 'write_file', inputSchema: { type: 'object', properties: { path: { type: 'string' } } } },
    { name: 'exec_command', inputSchema: { type: 'object', properties: { cmd: { type: 'string' } } } },
    { name: 'list_collections', inputSchema: { type: 'object', properties: {} } },
    { name: 'foo', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } },
  ]
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push({ url, auth: init.headers.authorization, method: body.method, name: body.params?.name, args: body.params?.arguments })
    if (init.signal?.aborted) throw aborted()
    if (auth && init.headers.authorization !== `Bearer ${auth}`) return new Response('{}', { status: 401 })
    if (body.id === undefined) return new Response(null, { status: 202 })
    const reply = r => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: r }), { status: 200, headers: { 'content-type': 'application/json' } })
    if (body.method === 'initialize') return reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'generic' } })
    if (body.method === 'tools/list') return reply({ tools: list })
    if (body.method === 'tools/call') return reply(result || { content: [{ type: 'text', text: 'x' }], structuredContent: { results: [{ title: '制度汇编/差旅管理办法.md', content: '国内差旅住宿标准为每晚不超过 500 元。', score: 0.88 }, { title: '会议纪要.md', content: '差旅报销需在 30 日内完成。', score: 0.5 }] } })
    return reply({})
  }
  return { fetch, calls }
}

test('#59 source.mcp_discover: initialize + tools/list only (never tools/call); write / delete / exec tools are flagged; suggestion picks search_docs; token stays out of the output', async () => {
  const g = fakeGeneric({ auth: MCP_TOKEN })
  const s = await setup({ fetch: g.fetch })
  try {
    const out = await s.call('source.mcp_discover', { url: 'http://127.0.0.1:9000/mcp', token: MCP_TOKEN })
    validateModel(contract, 'sourceMcpDiscoverOutput', out)
    assert.equal(out.ok, true)
    assert.deepEqual(g.calls.map(c => c.method), ['initialize', 'notifications/initialized', 'tools/list'], 'no tools/call during discovery')
    assert.ok(g.calls.every(c => c.auth === `Bearer ${MCP_TOKEN}`))
    const by = Object.fromEntries(out.tools.map(t => [t.name, t]))
    assert.deepEqual(['search_docs', 'list_collections'].map(n => by[n].readonly), [true, true])
    for (const n of ['delete_doc', 'write_file', 'exec_command', 'foo']) { assert.equal(by[n].readonly, false, n); assert.match(by[n].reason, /拦截/) }
    assert.deepEqual(out.suggested, { tool_name: 'search_docs', query_param: 'query', limit_param: 'top_k' })
    assert.equal(out.preset_hint, 'generic')
    assert.match(out.message, /6 个工具，其中 2 个可作只读检索绑定、4 个已拦截/)
    assert.ok(!JSON.stringify(out).includes(MCP_TOKEN))
    // 已登记的数据源：用保存的令牌探测
    const rows = [...base(), { id: 'gen', type: 'mcp', name: '通用库', enabled: false, url: 'http://127.0.0.1:9000/mcp', mode: 'hybrid', wiki: false, mcp_preset: 'generic' }]
    await s.call('source.save', { sources: rows, tokens: [{ id: 'gen', token: MCP_TOKEN }] })
    g.calls.length = 0
    assert.equal((await s.call('source.mcp_discover', { id: 'gen' })).ok, true)
    assert.ok(g.calls.every(c => c.auth === `Bearer ${MCP_TOKEN}` && c.method !== 'tools/call'))
    // 失败如实报（中文）
    const bad = await s.call('source.mcp_discover', { url: 'http://127.0.0.1:9000/mcp', token: 'wrong' })
    assert.equal(bad.ok, false)
    assert.match(bad.message, /鉴权失败（HTTP 401）/)
    assert.equal((await s.call('source.mcp_discover', { url: 'ftp://x' })).ok, false)
    await assert.rejects(s.call('source.mcp_discover', { id: 'local' }), /不是 MCP 数据源/)
  } finally { await s.done() }
})

test('#59 generic MCP retrieval: chat.prepare calls only the bound tool with {extra_args, query_param, limit_param}; hits become standard materialEntry (type zzk, mode mcp) and are recorded', async () => {
  const g = fakeGeneric()
  const s = await setup({ fetch: g.fetch })
  try {
    const rows = [...base(), { id: 'gen', type: 'mcp', name: '通用库', enabled: true, url: 'http://192.168.1.20:8000/mcp', mode: 'hybrid', wiki: false, mcp_preset: 'generic', tool_name: 'search_docs', query_param: 'query', limit_param: 'top_k', extra_args: { collection: 'policy' }, exclude: [] }]
    await s.call('source.save', { sources: rows })
    const saved = YAML.parse(await readFile(join(s.root, 'sources.yaml'), 'utf8')).find(x => x.id === 'gen')
    assert.deepEqual([saved.mcp_preset, saved.tool_name, saved.query_param, saved.limit_param, saved.extra_args], ['generic', 'search_docs', 'query', 'top_k', { collection: 'policy' }])
    const list = (await s.call('source.list', null)).sources.find(x => x.id === 'gen')
    assert.deepEqual([list.mcp_preset, list.tool_name, list.token_set], ['generic', 'search_docs', false])
    const { id } = await s.call('doc.create', { title: '差旅标准说明', preset: 'blank', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id, query: '差旅住宿标准' })
    const block = prep.context_items.find(i => i.id === 'materials:gen')
    assert.equal(block.status, 'ok')
    assert.deepEqual(block.entries.map(e => [e.type, e.title, e.mode, e.locator]), [['zzk', '制度汇编/差旅管理办法.md', 'mcp', '第 1 条'], ['zzk', '会议纪要.md', 'mcp', '第 2 条']])
    for (const e of block.entries) validateModel(contract, 'materialEntry', e)
    const toolCalls = g.calls.filter(c => c.method === 'tools/call')
    assert.equal(toolCalls.length, 1)
    assert.equal(toolCalls[0].name, 'search_docs')
    assert.deepEqual(Object.keys(toolCalls[0].args).sort(), ['collection', 'query', 'top_k'])
    assert.equal(toolCalls[0].args.collection, 'policy')
    assert.equal(toolCalls[0].args.top_k, 6)
    assert.match(toolCalls[0].args.query, /差旅住宿标准/)
    assert.deepEqual(g.calls.map(c => c.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call'], 'binding verified by tools/list before the first call')
    assert.ok(g.calls.every(c => c.auth === undefined), 'a generic endpoint may run without a token')
    const docDir = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
    const recs = YAML.parse(await readFile(join(docDir, 'sources.yaml'), 'utf8'))
    assert.deepEqual(recs.map(r => [r.type, r.source_id]), [['zzk', 'gen'], ['zzk', 'gen']])
    const t = await s.call('source.test', { id: 'gen', q: '差旅' })
    assert.equal(t.ok, true)
    assert.match(t.message, /绑定的只读检索工具 search_docs/)
  } finally { await s.done() }
})

test('#59 generic MCP guard: a bound write tool is refused before any request; an unknown-name tool is refused after tools/list (no tools/call); a tool missing from tools/list is refused', async () => {
  for (const [tool, expectMethods, why] of [
    ['delete_doc', [], /delete/],
    ['foo', ['initialize', 'notifications/initialized', 'tools/list'], /无法确认是只读检索工具/],
    ['search_missing', ['initialize', 'notifications/initialized', 'tools/list'], /tools\/list 里找不到/],
  ]) {
    const g = fakeGeneric()
    const s = await setup({ fetch: g.fetch })
    try {
      const rows = [...base(), { id: 'gen', type: 'mcp', name: '通用库', enabled: true, url: 'http://localhost:8000/mcp', mode: 'hybrid', wiki: false, mcp_preset: 'generic', tool_name: tool, query_param: 'q' }]
      await s.call('source.save', { sources: rows })
      const { id } = await s.call('doc.create', { title: '测试', preset: 'blank', start_mode: 'brief', brief: '' })
      const prep = await s.call('chat.prepare', { id, query: '差旅标准' })
      const block = prep.context_items.find(i => i.id === 'materials:gen')
      assert.equal(block.status, 'unavailable', tool)
      assert.match(block.note, why, tool)
      assert.deepEqual(g.calls.map(c => c.method), expectMethods, `${tool}: full side effects`)
      assert.ok(!g.calls.some(c => c.method === 'tools/call'), `${tool}: no tools/call ever`)
      const t = await s.call('source.test', { id: 'gen', q: '差旅' })
      assert.equal(t.ok, false)
      assert.match(t.message, why)
      assert.ok(!g.calls.some(c => c.method === 'tools/call'))
    } finally { await s.done() }
  }
})

test('#59 GenericMcpClient refuses any name other than the bound one before the network; unbound refuses everything', async () => {
  const g = fakeGeneric()
  const c = new GenericMcpClient({ url: 'http://x/mcp', token: '', fetch: g.fetch, toolName: 'search_docs' })
  await assert.rejects(c.callTool('delete_doc', {}), /不是这个数据源绑定的检索工具/)
  await assert.rejects(c.callTool('search_knowledge', {}), /不是这个数据源绑定的检索工具/)
  const unbound = new GenericMcpClient({ url: 'http://x/mcp', token: '', fetch: g.fetch })
  await assert.rejects(unbound.search('差旅'), /还没有绑定检索工具/)
  assert.deepEqual(g.calls, [], 'nothing reached the endpoint')
  // weknora 接法照旧：白名单外拒绝
  const w = new McpReadClient({ url: 'http://x/mcp', token: 't', fetch: g.fetch })
  await assert.rejects(w.callTool('search_docs', {}), /不在只读白名单内/)
  assert.deepEqual(g.calls, [])
})

test('#59 MCP error text echoing the token (JSON-RPC error and tool isError) is redacted to ***', async () => {
  for (const mode of ['rpc', 'tool']) {
    const fetch = async (url, init) => {
      const body = JSON.parse(init.body)
      if (body.id === undefined) return new Response(null, { status: 202 })
      const reply = o => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, ...o }), { headers: { 'content-type': 'application/json' } })
      if (body.method === 'initialize') return reply({ result: {} })
      if (body.method === 'tools/list') return reply({ result: { tools: [{ name: 'search_docs' }] } })
      return mode === 'rpc' ? reply({ error: { code: -32000, message: `bad token ${MCP_TOKEN}` } }) : reply({ result: { isError: true, content: [{ type: 'text', text: `denied for ${MCP_TOKEN}` }] } })
    }
    const c = new GenericMcpClient({ url: 'http://x/mcp', token: MCP_TOKEN, fetch, toolName: 'search_docs' })
    const err = await c.search('差旅').then(() => null, e => e)
    assert.ok(err, mode)
    assert.ok(!err.message.includes(MCP_TOKEN) && err.message.includes('***'), `${mode}: ${err.message}`)
    const w = new McpReadClient({ url: 'http://x/mcp', token: MCP_TOKEN, fetch })
    const err2 = await w.searchKnowledge('差旅').then(() => null, e => e)
    assert.ok(!err2.message.includes(MCP_TOKEN), `weknora ${mode}`)
  }
})

test('#59 genericEntries: structuredContent list, JSON in text, <chunk> text and plain text all become entries', () => {
  assert.deepEqual(genericEntries({ structuredContent: { data: { hits: [{ name: 'A', text: '甲乙丙', similarity: 0.7, page: 3 }] } } }, '甲', 't').map(e => [e.title, e.locator, e.quote, e.score, e.mode]), [['A', '第 3 页', '甲乙丙', 0.7, 'mcp']])
  assert.deepEqual(genericEntries({ content: [{ type: 'text', text: JSON.stringify([{ title: 'B', content: '内容', chunk_index: 1 }]) }] }, '内容').map(e => [e.title, e.locator]), [['B', '第 2 块']])
  assert.deepEqual(genericEntries({ content: [{ type: 'text', text: '<chunk knowledge_title="C.md" chunk_index="0"><content>正文</content></chunk>' }] }, '正文').map(e => [e.title, e.locator]), [['C.md', '第 1 块']])
  assert.deepEqual(genericEntries({ content: [{ type: 'text', text: '第一段结果' }, { type: 'text', text: '第二段结果' }] }, '结果', 'kb_search').map(e => [e.title, e.locator]), [['kb_search结果', '第 1 条'], ['kb_search结果', '第 2 条']])
  assert.deepEqual(genericEntries({ structuredContent: { results: [{ title: 'no content' }] } }, 'x'), [])
})

test('#59 MCP backward compatible: old sources.yaml (id zzk, no mcp_preset) reads as weknora; saving from an old page (no mcp_preset) keeps the generic binding in the file', async () => {
  const old = normalizeSources([{ id: 'doc', type: 'folder-of-doc' }, { id: 'zzk', type: 'mcp', url: 'https://x/mcp', mode: 'keyword', include: ['**/*.md'] }])
  assert.deepEqual(old.problems, [])
  assert.equal(old.sources[1].mcp_preset, 'weknora')
  assert.equal(old.sources[1].tool_name, undefined)
  assert.deepEqual(mcpFields({ mcp_preset: 'bogus' }, []).mcp_preset, 'weknora')
  const s = await setup()
  try {
    const gen = { id: 'gen', type: 'mcp', name: '通用库', enabled: false, url: 'http://localhost:1/mcp', mode: 'hybrid', wiki: false, mcp_preset: 'generic', tool_name: 'search_docs', query_param: 'q' }
    await s.call('source.save', { sources: [...base(), gen] })
    const { mcp_preset: _a, tool_name: _b, query_param: _c, ...oldPage } = gen
    await s.call('source.save', { sources: [...base(), { ...oldPage, name: '改名' }] })
    const file = YAML.parse(await readFile(join(s.root, 'sources.yaml'), 'utf8')).find(x => x.id === 'gen')
    assert.deepEqual([file.name, file.mcp_preset, file.tool_name, file.query_param], ['改名', 'generic', 'search_docs', 'q'])
    // 显式改回 weknora：generic 专用键去掉
    await s.call('source.save', { sources: [...base(), { ...oldPage, mcp_preset: 'weknora' }] })
    const back = YAML.parse(await readFile(join(s.root, 'sources.yaml'), 'utf8')).find(x => x.id === 'gen')
    assert.deepEqual(['mcp_preset', 'tool_name', 'query_param'].filter(k => k in back), [])
    // 启用 generic 却没绑定工具：保存被拒
    await assert.rejects(s.call('source.save', { sources: [...base(), { ...gen, enabled: true, tool_name: '' }] }), /启用前要先绑定一个只读检索工具/)
  } finally { await s.done() }
})

// =====================================================================
// ③ HTTP 知识库
// =====================================================================

test('#59 http-kb buildRequests: Dify / RAGFlow / FastGPT templates and custom REST (key only in headers, never in URL)', () => {
  assert.equal(difyBase('https://api.dify.ai'), 'https://api.dify.ai/v1')
  assert.equal(difyBase('https://api.dify.ai/v1/'), 'https://api.dify.ai/v1')
  assert.equal(ragflowBase('http://127.0.0.1:9380/api/v1'), 'http://127.0.0.1:9380')
  assert.equal(fastgptBase('https://api.fastgpt.in/api'), 'https://api.fastgpt.in')
  const dify = buildRequests({ provider: 'dify', url: 'https://api.dify.ai/v1', dataset_ids: ['ds1', 'ds 2'] }, '差旅', 6, KEY)
  assert.deepEqual(dify.map(r => [r.method, r.url, r.headers.authorization, r.body]), [['POST', 'https://api.dify.ai/v1/datasets/ds1/retrieve', `Bearer ${KEY}`, { query: '差旅' }], ['POST', 'https://api.dify.ai/v1/datasets/ds%202/retrieve', `Bearer ${KEY}`, { query: '差旅' }]])
  const rag = buildRequests({ provider: 'ragflow', url: 'http://192.168.1.5:9380', dataset_ids: ['a', 'b'] }, '差旅', 4, KEY)
  assert.deepEqual(rag.map(r => [r.url, r.body]), [['http://192.168.1.5:9380/api/v1/retrieval', { question: '差旅', dataset_ids: ['a', 'b'], page: 1, page_size: 4 }]])
  const fg = buildRequests({ provider: 'fastgpt', url: 'http://localhost:3000', dataset_ids: ['d1'] }, '差旅', 6, KEY)
  assert.deepEqual(fg.map(r => [r.url, r.body.datasetId, r.body.text]), [['http://localhost:3000/api/core/dataset/searchTest', 'd1', '差旅']])
  const custom = buildRequests({ provider: 'custom', url: 'http://10.0.0.2/kb/search?q={{query}}&key={{api_key}}', method: 'POST', headers: { 'X-API-Key': '{{api_key}}', 'X-Tenant': 'gov' }, body_template: '{"q": "{{query}}", "k": "{{top_k}}", "ids": "{{dataset_ids}}", "note": "检索：{{query}}"}', dataset_ids: ['x'] }, '他说"差旅"\\', 5, KEY)
  assert.equal(custom.length, 1)
  assert.equal(custom[0].url, 'http://10.0.0.2/kb/search?q=%E4%BB%96%E8%AF%B4%22%E5%B7%AE%E6%97%85%22%5C&key={{api_key}}', 'query encoded; api_key never substituted into the URL')
  assert.equal(custom[0].headers['x-api-key'], KEY)
  assert.equal(custom[0].headers.authorization, undefined, 'a header already carries {{api_key}} → no default Bearer')
  assert.equal(custom[0].headers['x-tenant'], 'gov')
  assert.deepEqual(custom[0].body, { q: '他说"差旅"\\', k: 5, ids: ['x'], note: '检索：他说"差旅"\\' })
  const get = buildRequests({ provider: 'custom', url: 'http://h/s', method: 'GET', headers: {} }, 'x', 3, KEY)
  assert.deepEqual([get[0].method, get[0].body, get[0].headers.authorization], ['GET', undefined, `Bearer ${KEY}`])
})

test('#59 http-kb parseResponse for all four providers; business errors and a wrong result_path are Chinese', () => {
  const dify = parseResponse({ provider: 'dify' }, { records: [{ segment: { content: '住宿标准 500 元', position: 2, document: { name: '差旅办法.docx' } }, score: 0.9 }] }, '住宿')
  assert.deepEqual(dify.map(e => [e.title, e.locator, e.quote, e.score, e.mode]), [['差旅办法.docx', '第 2 段', '住宿标准 500 元', 0.9, 'dify']])
  const rag = parseResponse({ provider: 'ragflow' }, { code: 0, data: { chunks: [{ content: '报销时限 30 日', document_keyword: '财务制度.pdf', similarity: 0.7 }] } }, '报销')
  assert.deepEqual(rag.map(e => [e.title, e.locator, e.score, e.mode]), [['财务制度.pdf', '第 1 条', 0.7, 'ragflow']])
  assert.throws(() => parseResponse({ provider: 'ragflow' }, { code: 102, message: 'dataset not found' }, 'x'), /RAGFlow 返回错误（code 102）/)
  const fg = parseResponse({ provider: 'fastgpt' }, { code: 200, data: { list: [{ q: '问：会议室怎么订', a: '答：OA 预约', sourceName: '行政手册', score: [{ type: 'embedding', value: 0.66 }], chunkIndex: 4 }] } }, '会议室')
  assert.deepEqual(fg.map(e => [e.title, e.locator, e.score]), [['行政手册', '第 5 块', 0.66]])
  assert.match(fg[0].quote, /问：会议室怎么订 答：OA 预约/)
  assert.throws(() => parseResponse({ provider: 'fastgpt' }, { code: 500, statusText: 'unAuthDataset' }, 'x'), /FastGPT 返回错误（code 500）：unAuthDataset/)
  const custom = parseResponse({ provider: 'custom', result_path: 'data.items', title_field: 'meta.name', content_field: 'chunk.text', score_field: 'rank' }, { data: { items: [{ meta: { name: '通知' }, chunk: { text: '放假安排' }, rank: 3 }, { meta: { name: '空' } }] } }, '放假')
  assert.deepEqual(custom.map(e => [e.title, e.quote, e.score, e.mode]), [['通知', '放假安排', 3, 'custom']])
  assert.throws(() => parseResponse({ provider: 'custom', result_path: 'data.nope' }, { data: {} }, 'x'), /按结果路径「data\.nope」没有取到列表/)
  assert.throws(() => parseResponse({ provider: 'dify' }, { answer: 'x' }, 'x'), /没有 records 列表/)
})

test('#59 safe JSON path: __proto__ / constructor rejected; only own properties are read', () => {
  assert.deepEqual(parsePath('data.records[0].text'), ['data', 'records', '0', 'text'])
  assert.deepEqual(parsePath(''), [])
  for (const bad of ['__proto__', 'a.constructor', 'a..b', 'a.prototype.x', 'a b']) assert.equal(parsePath(bad), null, bad)
  assert.equal(getPath({}, 'toString'), undefined, 'inherited properties are not read')
  assert.equal(getPath({ a: [{ b: 1 }] }, 'a[0].b'), 1)
  assert.equal(getPath({ a: 1 }, '__proto__'), undefined)
  assert.throws(() => fillTemplate('{bad', {}), SyntaxError)
})

test('#59 http-kb fields: plaintext secrets in headers are dropped with a problem; private-network http URLs are allowed; bad provider/top_k fall back', () => {
  const problems = []
  const f = httpKbFields({ provider: 'custom', url: 'http://192.168.3.10:8080/search', top_k: 99, headers: { Authorization: 'Bearer abc123', 'X-API-Key': '{{api_key}}', 'X-Ok': 'yes', 'Bad Name': 'x' }, body_template: 'not json', result_path: '__proto__' }, problems, '库')
  assert.equal(f.url, 'http://192.168.3.10:8080/search')
  assert.deepEqual(f.headers, { 'X-API-Key': '{{api_key}}', 'X-Ok': 'yes' })
  assert.equal(f.top_k, 6)
  assert.equal(f.result_path, '')
  assert.ok(problems.some(p => p.includes('写了明文密钥')))
  assert.ok(problems.some(p => p.includes('Body 模板不是合法 JSON')))
  assert.ok(problems.some(p => p.includes('top_k')))
  assert.ok(!JSON.stringify(f).includes('abc123'))
  assert.equal(httpKbFields({ url: 'ftp://x' }, [], 'x').url, '')
  assert.equal(httpKbFields({ provider: 'nope' }, [], 'x').provider, 'custom')
  assert.deepEqual(httpKbFields({ provider: 'dify', dataset_id: 'one' }, [], 'x').dataset_ids, ['one'], 'singular dataset_id is accepted')
  const rows = [...defaultSources(), { id: 'kb', type: 'http-kb', name: 'Dify', enabled: true, provider: 'dify', url: 'https://api.dify.ai/v1' }]
  assert.ok(checkSourceRows(rows).some(p => p.includes('知识库 ID')))
  assert.ok(checkSourceRows([...defaultSources(), { id: 'kb', type: 'http-kb', name: 'X', enabled: true, provider: 'custom', url: '' }]).some(p => p.includes('服务地址')))
  assert.deepEqual(checkSourceRows([...defaultSources(), { id: 'kb', type: 'http-kb', name: 'X', enabled: false, provider: 'custom', url: '' }]), [])
  assert.ok(SOURCE_TYPES.includes('http-kb'))
  assert.equal(RECORD_TYPE['http-kb'], 'http')
  assert.equal(RECORD_LABEL.http, 'HTTP 知识库')
})

/** 假 HTTP 知识库：按 URL 路由到四种服务；记下每个请求（含 redirect 选项与鉴权头）。 */
function fakeHttp({ status = 200, hang = false, echoKey = false, redirect = false, notJson = false, bizEcho = false } = {}) {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, method: init.method, auth: init.headers.authorization, headers: init.headers, redirect: init.redirect, body: init.body ? JSON.parse(init.body) : undefined })
    if (init.signal?.aborted) throw aborted()
    if (hang) return hangUntilAbort(init.signal)
    if (redirect) return new Response(null, { status: 302, headers: { location: 'https://evil.example/' } })
    if (status !== 200) return new Response(JSON.stringify({ message: echoKey ? `invalid api key ${init.headers.authorization}` : 'unauthorized' }), { status })
    if (notJson) return new Response('<html>login</html>', { status: 200 })
    const json = o => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.includes('/datasets/')) return json({ query: { content: 'x' }, records: [{ segment: { content: `差旅住宿标准（${url.includes('ds2') ? '二' : '一'}）每晚 500 元`, position: 1, document: { name: url.includes('ds2') ? 'Dify-乙.md' : 'Dify-甲.md' } }, score: url.includes('ds2') ? 0.95 : 0.6 }] })
    if (bizEcho && url.endsWith('/api/v1/retrieval')) return json({ code: 109, message: `Authentication error: API key is invalid (${init.headers.authorization})` })
    if (url.endsWith('/api/v1/retrieval')) return json({ code: 0, data: { chunks: [{ content: '差旅报销时限 30 日', document_keyword: 'RAGFlow-制度.pdf', similarity: 0.8 }], total: 1 } })
    if (url.endsWith('/api/core/dataset/searchTest')) return json({ code: 200, data: { list: [{ q: '差旅标准怎么定', a: '按职级', sourceName: 'FastGPT-问答', score: [{ type: 'embedding', value: 0.7 }] }] } })
    if (url.includes('/rest/search')) return json({ hits: { list: [{ doc: 'REST-通知', body: '差旅审批流程', s: 2 }] } })
    return new Response('{}', { status: 404 })
  }
  return { fetch, calls }
}
const httpRows = () => [
  ...base(),
  { id: 'dify', type: 'http-kb', name: 'Dify 库', enabled: true, provider: 'dify', url: 'https://dify.example', dataset_ids: ['ds1', 'ds2'], top_k: 3 },
  { id: 'rag', type: 'http-kb', name: 'RAGFlow 库', enabled: true, provider: 'ragflow', url: 'http://127.0.0.1:9380', dataset_ids: ['r1'] },
  { id: 'fg', type: 'http-kb', name: 'FastGPT 库', enabled: true, provider: 'fastgpt', url: 'http://localhost:3000/api', dataset_ids: ['f1'] },
  { id: 'rest', type: 'http-kb', name: '自建库', enabled: true, provider: 'custom', url: 'http://192.168.0.8/rest/search', method: 'POST', headers: { 'X-API-Key': '{{api_key}}' }, body_template: '{"keyword": "{{query}}", "size": "{{top_k}}"}', result_path: 'hits.list', title_field: 'doc', content_field: 'body', score_field: 's' },
]
const httpTokens = () => ['dify', 'rag', 'fg', 'rest'].map(id => ({ id, token: `${KEY}-${id}` }))

test('#59 http-kb end to end (mock Dify / RAGFlow / FastGPT / REST): save keys → list shows only token_set → test → chat.prepare four blocks (type http) → recorded; keys only in headers, 0600 file, nowhere in repo / git / RPC output / log', async () => {
  const h = fakeHttp()
  const warned = []
  const s = await setup({ fetch: h.fetch, log: { warn: m => warned.push(String(m)), info() {} } })
  try {
    const saved = await s.call('source.save', { sources: httpRows(), tokens: httpTokens() })
    const views = Object.fromEntries(saved.sources.map(x => [x.id, x]))
    for (const id of ['dify', 'rag', 'fg', 'rest']) { assert.equal(views[id].token_set, true); validateModel(contract, 'sourceView', views[id]) }
    assert.deepEqual(views.rest.headers, { 'X-API-Key': '{{api_key}}' })
    assert.equal(views.dify.body_template, undefined, 'custom-only fields are not shown for templates')
    const secretFile = join(s.data, 'source-secrets.json')
    assert.equal((await stat(secretFile)).mode & 0o777, 0o600)
    // 测试
    const t = await s.call('source.test', { id: 'dify', q: '差旅' })
    assert.equal(t.ok, true)
    assert.match(t.message, /已连通 Dify：「差旅」命中 2 条/)
    assert.deepEqual(t.hits.map(x => [x.type, x.title, x.mode]), [['http', 'Dify-乙.md', 'dify'], ['http', 'Dify-甲.md', 'dify']], 'two datasets merged, highest score first')
    for (const id of ['rag', 'fg', 'rest']) assert.equal((await s.call('source.test', { id, q: '差旅' })).ok, true, id)
    // 起草
    const { id } = await s.call('doc.create', { title: '差旅管理说明', preset: 'blank', start_mode: 'brief', brief: '' })
    h.calls.length = 0
    const prep = await s.call('chat.prepare', { id, query: '差旅标准' })
    const blocks = Object.fromEntries(prep.context_items.filter(i => i.kind === 'materials').map(i => [i.id, i]))
    assert.deepEqual(['materials:dify', 'materials:rag', 'materials:fg', 'materials:rest'].map(k => blocks[k].status), ['ok', 'ok', 'ok', 'ok'])
    assert.deepEqual(blocks['materials:rest'].entries.map(e => [e.type, e.title, e.quote, e.mode]), [['http', 'REST-通知', '差旅审批流程', 'custom']])
    assert.ok(prep.instructions.includes('〔HTTP 知识库·RAGFlow-制度.pdf · 第 1 条〕'))
    assert.ok(h.calls.every(c => c.redirect === 'manual'), 'redirects are never followed')
    const authOf = c => c.auth || c.headers['x-api-key']
    assert.deepEqual(h.calls.map(c => [new URL(c.url).pathname, authOf(c)]).sort(), [
      ['/api/core/dataset/searchTest', `Bearer ${KEY}-fg`], ['/api/v1/retrieval', `Bearer ${KEY}-rag`],
      ['/rest/search', `${KEY}-rest`], ['/v1/datasets/ds1/retrieve', `Bearer ${KEY}-dify`], ['/v1/datasets/ds2/retrieve', `Bearer ${KEY}-dify`],
    ].sort())
    const restBody = h.calls.find(c => c.url.includes('/rest/')).body
    assert.deepEqual(Object.keys(restBody), ['keyword', 'size'])
    assert.match(restBody.keyword, /差旅标准/)
    assert.equal(restBody.size, 6, '"{{top_k}}" becomes a number')
    assert.equal(h.calls.find(c => c.url.includes('/datasets/ds1')).body.query, h.calls.find(c => c.url.includes('/retrieval')).body.question)
    const docDir = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
    const recs = YAML.parse(await readFile(join(docDir, 'sources.yaml'), 'utf8'))
    for (const r of recs) validateModel(contract, 'sourceRecord', r)
    assert.deepEqual([...new Set(recs.map(r => r.type))], ['http'])
    // 密钥只在私有文件里
    const leaks = []
    const out = JSON.stringify([saved, await s.call('source.list', null), t, prep])
    if (out.includes(KEY)) leaks.push('rpc output')
    if (s.git('log', '-p', '--all').includes(KEY)) leaks.push('git history')
    let hitFiles = ''
    try { hitFiles = execFileSync('grep', ['-rl', KEY, s.root], { encoding: 'utf8' }) } catch (e) { if (e.status !== 1) throw e } // grep 无命中退出码 1
    if (hitFiles.trim()) leaks.push(`repo files: ${hitFiles.trim()}`)
    if (warned.join('\n').includes(KEY)) leaks.push('log')
    assert.deepEqual(leaks, [])
    assert.ok((await readFile(secretFile, 'utf8')).includes(`${KEY}-dify`))
  } finally { await s.done() }
})

test('#59 http-kb failures are Chinese and isolated: 401 (server echoing the key is redacted), non-JSON, 302 not followed, missing key / dataset; other sources still work', async () => {
  for (const [opts, re] of [[{ status: 401, echoKey: true }, /Dify 鉴权失败（HTTP 401）：API Key 无效/], [{ notJson: true }, /返回的不是 JSON/], [{ redirect: true }, /返回跳转（HTTP 302），为防止密钥被带到别的主机不跟随跳转/], [{ status: 404 }, /地址不对或知识库不存在（HTTP 404）/]]) {
    const h = fakeHttp(opts)
    const s = await setup({ fetch: h.fetch })
    try {
      await s.call('source.save', { sources: httpRows().filter(r => r.id !== 'rag' && r.id !== 'fg' && r.id !== 'rest'), tokens: [{ id: 'dify', token: KEY }] })
      const t = await s.call('source.test', { id: 'dify', q: '差旅' })
      assert.equal(t.ok, false)
      assert.match(t.message, re)
      assert.ok(!t.message.includes(KEY), 'key redacted from the server message')
      if (opts.redirect) assert.equal(h.calls.filter(c => c.url.includes('evil')).length, 0)
    } finally { await s.done() }
  }
  // 业务错误（HTTP 200 + code≠0）的原文里带了 Key：报中文，Key 换成 ***
  {
    const hb = fakeHttp({ bizEcho: true })
    const sb = await setup({ fetch: hb.fetch })
    try {
      await sb.call('source.save', { sources: [...base(), httpRows().find(r => r.id === 'rag')], tokens: [{ id: 'rag', token: KEY }] })
      const t = await sb.call('source.test', { id: 'rag', q: '差旅' })
      assert.equal(t.ok, false)
      assert.match(t.message, /RAGFlow 返回错误（code 109）：Authentication error/)
      assert.ok(t.message.includes('Bearer ***') && !t.message.includes(KEY), t.message)
    } finally { await sb.done() }
  }
  // 缺 Key / 缺知识库 ID：不发请求，资料块不可用，本稿资料照常
  const h = fakeHttp()
  const s = await setup({ fetch: h.fetch })
  try {
    await s.call('source.save', { sources: [...base(), { id: 'dify', type: 'http-kb', name: 'Dify 库', enabled: true, provider: 'dify', url: 'https://dify.example', dataset_ids: ['ds1'] }] })
    const { id } = await s.call('doc.create', { title: '差旅', preset: 'blank', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id, query: '差旅' })
    const block = prep.context_items.find(i => i.id === 'materials:dify')
    assert.equal(block.status, 'unavailable')
    assert.match(block.note, /没有配置 Dify API Key/)
    assert.equal(prep.context_items.find(i => i.id === 'materials:doc').status, 'empty')
    assert.deepEqual(h.calls, [])
    await assert.rejects(s.call('source.save', { sources: [...base()], tokens: [{ id: 'local', token: 'x' }] }), /令牌只能配给 MCP 数据源或 HTTP 知识库/)
  } finally { await s.done() }
})

test('#59 25 s total deadline (injected 400 ms): a hanging HTTP KB and a hanging generic MCP share one deadline; later sources send nothing; the local folder still answers', async () => {
  const dir = await officeFolder()
  const h = fakeHttp({ hang: true })
  const g = fakeGeneric()
  const fetch = (url, init) => (url.includes('/mcp') ? hangUntilAbort(init.signal).catch(e => { g.calls.push({ url, method: JSON.parse(init.body).method }); throw e }) : h.fetch(url, init))
  const s = await setup({ fetch, extra: { materialsDeadlineMs: 400 } })
  try {
    const rows = [...base().map(r => (r.id === 'local' ? { ...r, enabled: true, roots: [dir], include: ['**/*.md'] } : r)),
      { id: 'dify', type: 'http-kb', name: 'Dify 库', enabled: true, provider: 'dify', url: 'https://dify.example', dataset_ids: ['ds1'] },
      { id: 'gen', type: 'mcp', name: '通用库', enabled: true, url: 'http://localhost:9/mcp', mode: 'hybrid', wiki: false, mcp_preset: 'generic', tool_name: 'search_docs' },
      { id: 'rag', type: 'http-kb', name: 'RAGFlow 库', enabled: true, provider: 'ragflow', url: 'http://127.0.0.1:9380', dataset_ids: ['r1'] }]
    await s.call('source.save', { sources: rows, tokens: [{ id: 'dify', token: KEY }, { id: 'rag', token: KEY }] })
    assert.equal((await s.wait((await s.call('source.reindex', { id: 'local' })).task)).state, 'done')
    const { id } = await s.call('doc.create', { title: '动漫节观众', preset: 'blank', start_mode: 'brief', brief: '' })
    h.calls.length = 0
    const t0 = Date.now()
    const prep = await s.call('chat.prepare', { id, query: '线下观众' })
    assert.ok(Date.now() - t0 < 3000, 'one shared deadline, not 20 s per source')
    const st = Object.fromEntries(prep.context_items.filter(i => i.kind === 'materials').map(i => [i.id, i]))
    assert.equal(st['materials:local'].status, 'ok', 'local folder unaffected')
    for (const k of ['materials:dify', 'materials:gen', 'materials:rag']) { assert.equal(st[k].status, 'unavailable', k); assert.match(st[k].note, /检索超时（资料检索总时限 0 秒已用完）/, k) }
    assert.deepEqual(h.calls.filter(c => c.url.includes('9380')), [], 'after the deadline RAGFlow gets no request at all')
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

test('#59 HttpKbClient: per-request timeout and external abort are Chinese; the key never sits on the instance', async () => {
  const h = fakeHttp({ hang: true })
  const c = new HttpKbClient({ src: { provider: 'custom', url: 'http://h/rest/search', method: 'GET' }, apiKey: KEY, fetch: h.fetch, timeoutMs: 80 })
  await assert.rejects(c.search('x'), /通用 REST 0 秒内没有响应，已放弃/)
  const ac = new AbortController()
  setTimeout(() => ac.abort(), 20)
  const c2 = new HttpKbClient({ src: { provider: 'custom', url: 'http://h/rest/search', method: 'GET' }, apiKey: KEY, fetch: h.fetch, timeoutMs: 5000 })
  await assert.rejects(c2.search('x', { signal: ac.signal }), /请求已中止/)
  assert.ok(!JSON.stringify(c2).includes(KEY))
  assert.ok(!Object.values(c2).some(v => typeof v === 'string' && v.includes(KEY)))
})

// =====================================================================
// ④ 契约、页面最小兼容
// =====================================================================

test('#59 contract: sourceRow accepts http-kb / generic mcp fields and still rejects token-like fields; record enums include http; source.mcp_discover is declared', () => {
  const row = { id: 'kb', type: 'http-kb', name: 'Dify', enabled: true, provider: 'dify', url: 'https://x', dataset_ids: ['a'], top_k: 6, headers: { 'X-Tenant': 'gov' }, exclude: [] }
  assert.deepEqual(validateModel(contract, 'sourceRow', row), row)
  validateModel(contract, 'sourceRow', { id: 'g', type: 'mcp', name: 'G', enabled: true, url: 'http://x', mcp_preset: 'generic', tool_name: 'search', query_param: 'q', limit_param: '', extra_args: { a: 1 } })
  for (const bad of ['token', 'api_key', 'apiKey', 'secret']) assert.throws(() => validateModel(contract, 'sourceRow', { ...row, [bad]: 'x' }), /unknown property/, bad)
  assert.throws(() => validateModel(contract, 'sourceRow', { ...row, provider: 'openai' }), /not in enum/)
  assert.ok(contract.models.materialEntry.properties.type.enum.includes('http'))
  assert.ok(contract.models.sourceRecord.properties.source.enum.includes('http'))
  assert.ok(contract.models.reindexResult.properties.failures)
  assert.deepEqual([contract.rpc['source.mcp_discover'].input, contract.rpc['source.mcp_discover'].output], ['sourceMcpDiscoverInput', 'sourceMcpDiscoverOutput'])
  // 所有内联的 sourceRow / materialEntry 副本与正本一致（除描述）
  const strip = o => JSON.stringify(o, (k, v) => (k === 'description' ? undefined : v))
  assert.equal(strip(contract.models.sourceSaveInput.properties.sources.items), strip(contract.models.sourceRow))
  assert.equal(strip(contract.models.sourceTestOutput.properties.hits.items), strip(contract.models.materialEntry))
})

test('#59 settings page minimal compatibility: http-kb and generic mcp rows round-trip unchanged through rowsForSave; API Key goes through tokenChanges; labels exist', () => {
  const list = [
    { id: 'doc', type: 'folder-of-doc', name: '本稿资料', enabled: true },
    { id: 'kb', type: 'http-kb', name: '自建库', enabled: true, provider: 'custom', url: 'http://h/s', dataset_ids: ['a'], top_k: 4, method: 'POST', headers: { 'X-API-Key': '{{api_key}}' }, body_template: '{"q":"{{query}}"}', result_path: 'data', title_field: 't', content_field: 'c', score_field: 's', exclude: [], token_set: true },
    { id: 'gen', type: 'mcp', name: '通用库', enabled: true, url: 'http://m', mode: 'hybrid', wiki: false, exclude: [], token_set: false, mcp_preset: 'generic', tool_name: 'search_docs', query_param: 'q', limit_param: 'k', extra_args: { c: 1 } },
    { id: 'zzk', type: 'mcp', name: '知识库', enabled: true, url: 'http://z', mode: 'hybrid', wiki: true, exclude: [], token_set: true, mcp_preset: 'weknora' },
  ]
  const rows = rowsFromList(list)
  rows[1].token = '  new-key  '
  const saved = rowsForSave(rows)
  const kb = saved.find(r => r.id === 'kb')
  assert.deepEqual(kb, { id: 'kb', type: 'http-kb', name: '自建库', enabled: true, provider: 'custom', url: 'http://h/s', dataset_ids: ['a'], top_k: 4, method: 'POST', headers: { 'X-API-Key': '{{api_key}}' }, body_template: '{"q":"{{query}}"}', result_path: 'data', title_field: 't', content_field: 'c', score_field: 's', exclude: [] })
  assert.deepEqual(saved.find(r => r.id === 'gen'), { id: 'gen', type: 'mcp', name: '通用库', enabled: true, url: 'http://m', mode: 'hybrid', wiki: false, mcp_preset: 'generic', tool_name: 'search_docs', query_param: 'q', limit_param: 'k', extra_args: { c: 1 }, exclude: [] })
  assert.equal(saved.find(r => r.id === 'zzk').mcp_preset, undefined, 'weknora rows save exactly as before #59')
  for (const r of saved) validateModel(contract, 'sourceRow', r)
  assert.deepEqual(tokenChanges(rows).tokens, [{ id: 'kb', token: 'new-key' }])
  assert.equal(excludeTarget({ type: 'http', title: '制度.md', mode: 'dify' }), '制度.md')
  assert.equal(entryLabel({ type: 'http', title: '制度.md', locator: '第 1 条' }), '〔HTTP 知识库·制度.md · 第 1 条〕')
  assert.equal(CLIENT_TYPE_LABEL['http-kb'], 'HTTP 知识库')
})

test('#59 discoverTools on the WeKnora tool set hints the weknora preset; tools/list pagination is followed', async () => {
  let page = 0
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (body.id === undefined) return new Response(null, { status: 202 })
    const reply = r => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: r }), { headers: { 'content-type': 'application/json' } })
    if (body.method === 'initialize') return reply({})
    page++
    return reply(page === 1 ? { tools: ZZK_READ_TOOLS.slice(0, 4).map(name => ({ name })), nextCursor: 'p2' } : { tools: ZZK_READ_TOOLS.slice(4).map(name => ({ name })) })
  }
  const got = await discoverTools(new McpReadClient({ url: 'http://x', token: 't', fetch }))
  assert.equal(got.tools.length, 8)
  assert.equal(got.preset_hint, 'weknora')
  assert.equal(page, 2)
})
