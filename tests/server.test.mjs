import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'

const contract = JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8'))
// Exercise the shipped bundle when it exists, so a broken build fails the tests.
const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply, chatInstructions, HOST_BOOKKEEPING_TOOLS } = await import(entry)
// Kept in sync with src/server/index.mjs; the bundle exports it too.
const TASK_TTL_MS = (await import(entry)).TASK_TTL_MS ?? 10 * 60 * 1000

/**
 * `callScoped: true` models the real host (measured in #16): inside an RPC, ctx.signal and ctx.lifecycle
 * resolve to that call through the async context, and when the RPC returns the host aborts the call signal
 * and runs the call's disposers. Work started in the RPC inherits that context, timers included.
 */
async function setup({ sessionCreate, signal, callScoped = false, opts = {} } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd-server-'))
  const rpc = new Map(), tools = new Map(), emitted = []
  const created = []
  const disposers = []
  const callLog = []
  const pluginLifecycle = { add(fn) { disposers.push(fn); return () => { const i = disposers.indexOf(fn); if (i >= 0) disposers.splice(i, 1) } } }
  const als = new AsyncLocalStorage()
  const ctx = {
    config: {}, log: { warn() {} },
    get signal() { return als.getStore()?.controller.signal ?? signal },
    get lifecycle() {
      const scope = als.getStore()
      return scope ? { add(fn) { scope.disposers.push(fn); return () => {} } } : pluginLifecycle
    },
    extensions: {
      rpc: { register(name, fn) { rpc.set(name, fn); return () => rpc.delete(name) } },
      tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } },
    },
  }
  apply(ctx, { root, ...opts })
  const run = (sessionId) => ({
    identity: { userId: 1, profile: 'default', ...(sessionId ? { sessionId } : {}) },
    messages: { emit: (type, data, opts) => emitted.push({ type, data, opts }) },
    host: { sessions: { create: async input => { created.push(input); return sessionCreate ? sessionCreate(input) : { session: { id: 'sess-1' } } } } },
  })
  const call = async (name, input, sessionId) => {
    if (!callScoped) return rpc.get(name)(input, run(sessionId))
    const scope = { controller: new AbortController(), disposers: [] }
    try { return await als.run(scope, () => rpc.get(name)(input, run(sessionId))) } finally {
      scope.controller.abort(new Error('This operation was aborted'))
      for (const fn of scope.disposers) { callLog.push(name); await fn() }
    }
  }
  const tool = (name, input, sessionId) => tools.get(name).execute(input, run(sessionId))
  return { root, rpc, tools, emitted, created, disposers, callLog, call, tool, done: () => rm(root, { recursive: true, force: true }) }
}

test('registers exactly the RPCs and tools declared in the contract', async () => {
  const s = await setup()
  try {
    assert.deepEqual([...s.rpc.keys()].sort(), Object.keys(contract.rpc).sort())
    assert.deepEqual([...s.tools.keys()].sort(), Object.keys(contract.tools).sort())
    assert.equal(s.tools.get('get_document').readOnly, true)
    assert.equal(s.tools.get('search_local').readOnly, true)
    assert.equal(s.tools.get('propose_changes').readOnly, false)
    assert.equal(s.tools.get('propose_changes').inputSchema.type, 'object')
  } finally { await s.done() }
})

test('RPC contract validation rejects bad input', async () => {
  const s = await setup()
  try {
    await assert.rejects(s.call('doc.list', {}), /missing limit/)
    await assert.rejects(s.call('doc.create', { title: 'x', preset: 'blank', start_mode: 'nope' }), /not in enum/)
    await assert.rejects(s.call('doc.create', { title: 'x', preset: 'blank', start_mode: 'import' }), /import_markdown/)
    await assert.rejects(s.call('doc.get', { id: '../../etc' }), /invalid_input/)
  } finally { await s.done() }
})

test('closed loop through RPC and tools: create → get_document → propose_changes → accept → commit', async () => {
  const s = await setup()
  try {
    const body = '# 标题\n\n我们打算明年再办一届。\n'
    const { id, commit } = await s.call('doc.create', { title: '测试稿', preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })
    assert.match(commit, /^[0-9a-f]{40}$/)
    const prep = await s.call('chat.prepare', { id })
    assert.deepEqual([prep.session_id, prep.created], ['sess-1', true])
    assert.match(prep.instructions, new RegExp(`本稿 ID：${id}`))
    assert.equal((await s.call('chat.prepare', { id })).created, false, 'session is reused')
    assert.equal(s.created.length, 1)

    const got = await s.tool('get_document', { doc_id: id }, 'sess-1')
    assert.equal(got.ok, true)
    assert.match(got.content, /\[标题\] # 标题\n\n\[1\] 我们打算明年再办一届。/, 'headings are not numbered')
    assert.equal(got.data.caller.sessionId, 'sess-1')

    const mismatch = await s.tool('get_document', { doc_id: id }, 'other-session')
    assert.deepEqual([mismatch.ok, mismatch.error], [false, 'session_mismatch'])

    const bad = await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: 'x' })
    assert.deepEqual([bad.ok, bad.error], [false, 'invalid_input'])

    const prop = await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, model: 'test-model', items: [{ para: 1, quote: '我们打算', after: '拟于', reason: '去第一人称' }] })
    assert.equal(prop.ok, true, prop.content)
    assert.deepEqual(s.emitted.find(e => e.type === 'changes.added'), { type: 'changes.added', data: { doc_id: id, round: 1, count: 1 }, opts: { audience: 'plugin' } })

    const doc = await s.call('doc.get', { id })
    assert.equal(doc.pending_changes[0].items[0].status, 'pending')
    assert.equal(doc.body, body)
    const dec = await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    assert.ok(dec.body.includes('拟于明年再办一届。'))
    const hist = await s.call('doc.history', { id })
    assert.equal(hist.versions[0].note, '接受修改：测试稿 第 1 轮 c1')

    const stale = await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: [{ para: 2, quote: '明年', after: '后年', reason: 'x' }] })
    assert.deepEqual([stale.ok, stale.error], [false, 'stale_base'])

    await s.call('doc.set_stage', { id, to: 'verify' })
    const fresh = await s.tool('get_document', { doc_id: id })
    const forbidden = await s.tool('propose_changes', { doc_id: id, base_hash: fresh.data.body_hash, items: [{ para: 2, quote: '明年', after: '后年', reason: 'x' }] })
    assert.deepEqual([forbidden.ok, forbidden.error], [false, 'stage_forbidden'])

    const frozen = await s.call('doc.freeze', { id })
    assert.equal(frozen.meta.stage, 'frozen')
    const after = await s.tool('propose_changes', { doc_id: id, base_hash: fresh.data.body_hash, items: [{ para: 2, quote: '明年', after: '后年', reason: 'x' }] })
    assert.equal(after.error, 'stage_forbidden')
    await assert.rejects(s.call('doc.save', { id, body: 'x', base_hash: fresh.data.body_hash }), /frozen/)

    const search = await s.tool('search_local', { query: '明年' })
    assert.equal(search.data.hits[0].doc_id, id)
  } finally { await s.done() }
})

test('tool errors are explicit ToolResults, never fake success', async () => {
  const s = await setup()
  try {
    const r = await s.tool('get_document', { doc_id: '2026-01-01-不存在' })
    assert.deepEqual([r.ok, r.error], [false, 'not_found'])
  } finally { await s.done() }
})

test('markdown import task finishes and creates a draft', async () => {
  const s = await setup()
  try {
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '旧稿.md', data_base64: Buffer.from('# 旧稿\n\n正文。\n').toString('base64') })
    let state
    for (let i = 0; i < 50; i++) { state = await s.call('task.get', { task }); if (state.state !== 'running') break; await new Promise(r => setTimeout(r, 20)) }
    assert.equal(state.state, 'done', state.error)
    const doc = await s.call('doc.get', { id: state.doc_id })
    assert.equal(doc.body, '# 旧稿\n\n正文。\n')
    assert.equal((await s.call('task.get', { task: 'nope' })).state, 'unknown')
  } finally { await s.done() }
})

test('chat.prepare fails loudly when the host returns no session id', async () => {
  const s = await setup({ sessionCreate: () => ({ ok: true }) })
  try {
    const { id } = await s.call('doc.create', { title: '无会话', preset: 'blank', start_mode: 'brief', brief: '写一段' })
    await assert.rejects(s.call('chat.prepare', { id }), /宿主未返回会话 ID/)
    assert.match(chatInstructions({ id: 'x', title: 't', stage: 'draft', brief: '' }), /propose_changes/)
  } finally { await s.done() }
})

const waitTask = async (s, task, ms = 5000) => {
  let state
  for (const end = Date.now() + ms; Date.now() < end;) { state = await s.call('task.get', { task }); if (state.state !== 'running') break; await new Promise(r => setTimeout(r, 20)) }
  return state
}

test('change.decide emits reason=reject for rejections and reason=accept for acceptances', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '理由', preset: 'blank', start_mode: 'import', import_markdown: '甲方案。\n\n乙方案。\n', import_name: 'a.md' })
    const got = await s.tool('get_document', { doc_id: id })
    await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: [
      { para: 1, quote: '甲', after: '丙', reason: 'a' }, { para: 2, quote: '乙', after: '丁', reason: 'b' }] })
    s.emitted.length = 0
    await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'reject' })
    await s.call('change.decide', { id, round: 1, item_ids: ['c2'], decision: 'accept' })
    assert.deepEqual(s.emitted.filter(e => e.type === 'doc.updated').map(e => e.data.reason), ['reject', 'accept'])
  } finally { await s.done() }
})

/**
 * #58 .docx 已由内置转换处理（不再调外部命令），慢转换改用 .pdf + 假 anydoc：只放在 convertPath（插件找转换工具用的
 * PATH）里，Python 候选也清空，测试不依赖、也不受本机装了什么影响。
 */
const NO_PY = { env: {}, searchPath: '', common: false }
async function fakeTool(body) {
  const dir = await mkdtemp(join(tmpdir(), 'gd-anydoc-'))
  await writeFile(join(dir, 'anydoc'), `#!/bin/sh\n${body.replaceAll('$DIR', dir)}\n`)
  await chmod(join(dir, 'anydoc'), 0o755)
  return { dir, pidFile: join(dir, 'pid'), opts: { convertPath: dir, pythonProbe: NO_PY }, restore: () => rm(dir, { recursive: true, force: true }) }
}
/** A fake anydoc that records its pid and sleeps, so the test can see whether it is killed. */
const slowAnydoc = () => fakeTool('echo $$ > "$DIR/pid"\nexec sleep 30')
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const waitFile = async file => { for (let i = 0; i < 250 && !existsSync(file); i++) await new Promise(r => setTimeout(r, 20)); return Number((await readFile(file, 'utf8')).trim()) }

test('import task follows the plugin signal: abort kills the converter, writes no draft, reports failed', async () => {
  const fake = await slowAnydoc()
  const root = new AbortController()
  const s = await setup({ signal: root.signal, opts: fake.opts })
  try {
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '原件.pdf', data_base64: Buffer.from('%PDF fake').toString('base64') })
    const pid = await waitFile(fake.pidFile)
    assert.equal(alive(pid), true)
    root.abort()
    const state = await waitTask(s, task)
    assert.deepEqual([state.state, state.error], ['failed', '导入已中止'])
    await new Promise(r => setTimeout(r, 100))
    assert.equal(alive(pid), false, 'converter child must be killed')
    assert.equal((await s.call('doc.list', { limit: 10 })).items.length, 0)
    assert.equal(s.emitted.some(e => e.type === 'task.done'), false, 'no completion event after an abort')
  } finally { await s.done(); await fake.restore() }
})

test('plugin dispose (lifecycle hook registered at apply) aborts running imports and waits for them', async () => {
  const fake = await slowAnydoc()
  const s = await setup({ callScoped: true, opts: fake.opts })
  try {
    const hooks = s.disposers.length
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '原件.pdf', data_base64: Buffer.from('%PDF fake').toString('base64') })
    const pid = await waitFile(fake.pidFile)
    assert.equal(s.disposers.length, hooks, 'imports add no per-task hooks to the plugin lifecycle')
    assert.deepEqual(s.callLog, [], 'nothing hangs off the RPC call scope')
    // Host disposes in reverse registration order; the import hook is the latest plugin-level one.
    const [importHook, ...rest] = [...s.disposers].reverse()
    await importHook()
    const state = (await s.call('task.get', { task }))
    assert.deepEqual([state.state, state.error], ['failed', '导入已中止'], 'dispose resolves only after the job settled')
    await new Promise(r => setTimeout(r, 100))
    assert.equal(alive(pid), false)
    assert.equal(s.emitted.some(e => e.type === 'task.done'), false)
    for (const fn of rest) await fn()
  } finally { await s.done(); await fake.restore() }
})

/** A fake anydoc that takes ~300 ms and writes Markdown, i.e. finishes well after doc.import_file returned. */
const okAnydoc = ({ fail = false } = {}) => fakeTool(fail ? 'echo "bad zip" >&2\nexit 3' : 'sleep 0.3\nprintf "# 转出标题\\n\\n这是 pdf 里的句子。\\n" > "$3"')

test('#16 import outlives its RPC: call signal aborts on return, conversion still finishes and the draft is created', async () => {
  const fake = await okAnydoc()
  const s = await setup({ callScoped: true, opts: fake.opts })
  try {
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '领导改稿.pdf', data_base64: Buffer.from('%PDF fake').toString('base64') })
    assert.equal((await s.call('task.get', { task })).state, 'running', 'the RPC has returned and its call signal is aborted; the job is still running')
    const state = await waitTask(s, task)
    assert.deepEqual([state.state, state.error], ['done', ''], `import must not be aborted by the call scope: ${state.error}`)
    const doc = await s.call('doc.get', { id: state.doc_id })
    assert.match(doc.body, /这是 pdf 里的句子。/)
    assert.equal(doc.meta.stage, 'draft')
    assert.equal(existsSync(join(doc.meta.path, 'origin', '领导改稿.pdf')), true, `original kept in origin/ of ${doc.meta.path}`)
    assert.match(await readFile(join(doc.meta.path, 'draft.md'), 'utf8'), /这是 pdf 里的句子。/)
    assert.equal(s.emitted.filter(e => e.type === 'task.done').length, 1)
  } finally { await s.done(); await fake.restore() }
})

test('#58 .docx import needs no external converter at all (call-scoped signal, empty tool PATH)', async () => {
  const s = await setup({ callScoped: true, opts: { convertPath: '', pythonProbe: NO_PY } })
  try {
    const docx = await readFile(new URL('./fixtures/attach-sample.docx', import.meta.url))
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '领导改稿.docx', data_base64: docx.toString('base64') })
    const state = await waitTask(s, task)
    assert.deepEqual([state.state, state.error], ['done', ''])
    assert.match((await s.call('doc.get', { id: state.doc_id })).body, /请于十二月十日前完成消防通道清理/)
  } finally { await s.done() }
})

test('#16 an unrelated conversion failure is reported as is, never as 导入已中止', async () => {
  const fake = await okAnydoc({ fail: true })
  const s = await setup({ callScoped: true, opts: fake.opts })
  try {
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '坏件.pdf', data_base64: Buffer.from('%PDF broken').toString('base64') })
    const state = await waitTask(s, task)
    assert.equal(state.state, 'failed')
    assert.match(state.error, /PDF 文档转换失败：anydoc：bad zip/)
    assert.doesNotMatch(state.error, /导入已中止/)
    assert.equal((await s.call('doc.list', { limit: 10 })).items.length, 0)
    // 内置格式坏件：中文原因，同样不是「导入已中止」
    const bad = await waitTask(s, (await s.call('doc.import_file', { preset: 'blank', name: '坏件.docx', data_base64: Buffer.from('PK broken').toString('base64') })).task)
    assert.match(bad.error, /^Word 文档转换失败：不是有效的 zip 文档/)
  } finally { await s.done(); await fake.restore() }
})

test('#16 .md import still works under call-scoped signal', async () => {
  const s = await setup({ callScoped: true })
  try {
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '旧稿.md', data_base64: Buffer.from('# 旧稿\n\n正文。\n').toString('base64') })
    const state = await waitTask(s, task)
    assert.equal(state.state, 'done')
    assert.match((await s.call('doc.get', { id: state.doc_id })).body, /正文。/)
  } finally { await s.done() }
})

test('finished import tasks expire from task.get after TASK_TTL_MS', async () => {
  const s = await setup()
  const realNow = Date.now
  try {
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '旧稿.md', data_base64: Buffer.from('正文。\n').toString('base64') })
    assert.equal((await waitTask(s, task)).state, 'done')
    const t0 = realNow()
    Date.now = () => t0 + TASK_TTL_MS - 1000
    assert.equal((await s.call('task.get', { task })).state, 'done', 'still queryable inside the TTL')
    Date.now = () => t0 + TASK_TTL_MS + 60000
    assert.equal((await s.call('task.get', { task })).state, 'unknown', 'expired and removed')
  } finally { Date.now = realNow; await s.done() }
})

test('chat instructions state that headings are not counted as paragraphs', () => {
  const text = chatInstructions({ id: 'x', title: 't', stage: 'draft', brief: '' })
  assert.match(text, /标题行标为 \[标题\]、不计段号/)
  assert.match(text, /标题不算一段/)
})

test('shipped client bundle has no debug globals', async () => {
  for (const file of ['../dist/client.mjs', '../src/client/index.mjs']) {
    const code = await readFile(new URL(file, import.meta.url), 'utf8')
    assert.equal(/__gd[A-Z]/.test(code), false, `${file} still exposes a window.__gd* debug global`)
  }
})

test('frozen refusal names 另起新稿 as the way on and never steers toward unfreezing (#5 issue 2)', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '冻结拒绝', preset: 'blank', start_mode: 'import', import_markdown: '甲。\n', import_name: 'a.md' })
    const got = await s.tool('get_document', { doc_id: id })
    await s.call('doc.freeze', { id })
    const r = await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: [{ para: 1, quote: '甲', after: '乙', reason: 'x' }] })
    assert.deepEqual([r.ok, r.error, r.data.stage, r.data.next], [false, 'stage_forbidden', 'frozen', 'fork'])
    assert.match(r.content, /另起新稿/)
    assert.match(r.content, /没有解冻/)
    assert.doesNotMatch(r.content.replace(/没有解冻|不要建议解冻/g, ''), /解冻/, 'the only mention of unfreezing is a denial')
    // Every other refusal on a frozen draft points the same way.
    await assert.rejects(s.call('doc.save', { id, body: 'x', base_hash: got.data.body_hash }), /另起新稿/)
    await assert.rejects(s.call('doc.set_stage', { id, to: 'draft' }), /另起新稿/)
    await assert.rejects(s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'reject' }), /另起新稿/)
    await assert.rejects(s.call('doc.freeze', { id }), /另起新稿/)
    // The verify gate is a different refusal with its own way on.
    const { id: v } = await s.call('doc.create', { title: '核实稿', preset: 'blank', start_mode: 'import', import_markdown: '丙。\n', import_name: 'b.md' })
    await s.call('doc.set_stage', { id: v, to: 'verify' })
    const vg = await s.tool('get_document', { doc_id: v })
    const vr = await s.tool('propose_changes', { doc_id: v, base_hash: vg.data.body_hash, items: [{ para: 1, quote: '丙', after: '丁', reason: 'x' }] })
    assert.deepEqual([vr.error, vr.data.stage, vr.data.next], ['stage_forbidden', 'verify', undefined])
    assert.match(vr.content, /切回「起草」或「润色」/)
  } finally { await s.done() }
})

test('doc.fork starts a new draft on a frozen one and leaves the frozen draft untouched (R5, design §9.2)', async () => {
  const s = await setup()
  try {
    const body = '# 通知\n\n第一段。\n\n第二段。\n'
    const { id } = await s.call('doc.create', { title: '底稿', preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })
    await s.call('chat.prepare', { id })
    const got = await s.tool('get_document', { doc_id: id }, 'sess-1')
    await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: [{ para: 1, quote: '第一段', after: '首段', reason: 'x' }, { para: 2, quote: '第二段', after: '次段', reason: 'y' }] }, 'sess-1')
    await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    await assert.rejects(s.call('doc.fork', { id }), /not_frozen/, 'an unfrozen draft is edited in place')
    const frozen = await s.call('doc.freeze', { id })
    const srcDir = frozen.meta.path
    const srcMetaBefore = await readFile(join(srcDir, 'meta.yaml'), 'utf8')
    const srcHistBefore = (await s.call('doc.history', { id })).versions.length

    s.emitted.length = 0
    const out = await s.call('doc.fork', { id, title: '底稿修订' })
    assert.notEqual(out.id, id)
    assert.equal(out.from, id)
    assert.equal(out.from_commit, frozen.meta.frozen_commit)
    assert.match(out.commit, /^[0-9a-f]{40}$/)
    assert.deepEqual(s.emitted.map(e => [e.type, e.data.doc_id, e.data.reason]), [['doc.updated', out.id, 'fork']])

    const doc = await s.call('doc.get', { id: out.id })
    const src = await s.call('doc.get', { id })
    assert.equal(doc.body, src.body, 'new draft starts from the frozen body verbatim')
    assert.equal(doc.body, '# 通知\n\n首段。\n\n第二段。\n')
    assert.deepEqual([doc.meta.title, doc.meta.stage, doc.meta.start_mode, doc.meta.session_id, doc.meta.frozen_commit], ['底稿修订', 'draft', 'fork', '', ''])
    assert.deepEqual([doc.meta.forked_from, doc.meta.forked_from_commit], [id, frozen.meta.frozen_commit])
    assert.deepEqual(doc.pending_changes, [], 'no change rounds carried over')
    assert.equal((await s.call('change.list', { id: out.id })).rounds.length, 0)
    assert.match((await s.call('doc.history', { id: out.id })).versions[0].note, new RegExp(`^另起新稿：底稿修订（底稿 ${id} @ ${frozen.meta.frozen_commit.slice(0, 7)}）$`))

    // The frozen source is read only: same meta.yaml, no new commits, still frozen.
    assert.equal(await readFile(join(srcDir, 'meta.yaml'), 'utf8'), srcMetaBefore)
    assert.equal((await s.call('doc.history', { id })).versions.length, srcHistBefore)
    assert.equal(src.meta.stage, 'frozen')

    // The new draft is a normal draft: its own conversation, proposals and accepts work.
    const prep = await s.call('chat.prepare', { id: out.id })
    assert.equal(prep.created, true)
    const g2 = await s.tool('get_document', { doc_id: out.id }, prep.session_id)
    const p2 = await s.tool('propose_changes', { doc_id: out.id, base_hash: g2.data.body_hash, items: [{ para: 2, quote: '第二段', after: '次段', reason: 'y' }] }, prep.session_id)
    assert.equal(p2.ok, true, p2.content)

    // Default title, and a second fork the same day gets its own id.
    const again = await s.call('doc.fork', { id })
    assert.equal((await s.call('doc.get', { id: again.id })).meta.title, '底稿（新稿）')
    const third = await s.call('doc.fork', { id, title: '底稿修订' })
    assert.equal(third.id, `${out.id}-2`)

    // A frozen body that no longer matches its recorded hash is refused instead of copied.
    await writeFile(join(srcDir, 'draft.md'), 'tampered\n')
    await assert.rejects(s.call('doc.fork', { id }), /conflict/)
  } finally { await s.done() }
})

test('chat instructions keep the assistant on the desk tools and off host task bookkeeping (#5 issue 3)', () => {
  assert.deepEqual(HOST_BOOKKEEPING_TOOLS, ['list_session_tasks', 'update_session_tasks', 'update_plan'])
  const text = chatInstructions({ id: 'x', title: 't', stage: 'draft', brief: '' })
  // #42 工具名改成「功能 + 片段 + 原名与编码名」：宿主把 `_` 编码成 `_u`，指令不再写死 gongwen-desk 的原名
  assert.match(text, /只用写作台的三个工具：读稿工具（名字含 `document`，如 `get_document` 或 `get_udocument`）、提修改工具（名字含 `changes`[^）]*）、查已有稿件的检索工具（名字含 `local`[^）]*）/)
  for (const name of HOST_BOOKKEEPING_TOOLS) assert.ok(text.includes(name), `instructions name ${name}`)
  assert.match(text, /不要调用 list_session_tasks、update_session_tasks、update_plan 等工具/)
  assert.match(text, /不要为本稿建任务、记目标或写计划/)
  assert.doesNotMatch(text, /已定稿冻结/, 'the frozen note only appears on frozen drafts')
  const frozen = chatInstructions({ id: 'x', title: 't', stage: 'frozen', brief: '' })
  assert.match(frozen, /本稿已定稿冻结/)
  assert.match(frozen, /另起新稿/)
  assert.match(frozen, /不要提「解冻」/)
})

// The host shows a tool's text in the user's tool card and gives the model that text only (no error/data).
// Words meant for the model must never be in it; the model must be able to tell refusals apart from the text alone.
const MODEL_DIRECTED = /原样|转告|不要建议|绕过|请把这句|get_document|body_hash|调用|助手应|模型/

test('propose_changes refusals are user-facing text that opens with a marker the run instructions key on (#8 issues 1-2)', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '拒绝文案', preset: 'blank', start_mode: 'import', import_markdown: '甲段。\n\n乙段。\n', import_name: 'a.md' })
    const got = await s.tool('get_document', { doc_id: id })
    const item = { para: 1, quote: '甲段', after: '甲', reason: 'x' }
    const anchor = await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: [{ para: 1, quote: '不存在的话', after: 'y', reason: 'x' }] })
    const stale = await s.tool('propose_changes', { doc_id: id, base_hash: 'f'.repeat(64), items: [item] })
    await s.call('doc.set_stage', { id, to: 'verify' })
    const verify = await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: [item] })
    await s.call('doc.set_stage', { id, to: 'draft' })
    await s.call('doc.freeze', { id })
    const frozen = await s.tool('propose_changes', { doc_id: id, base_hash: got.data.body_hash, items: [item] })
    const cases = { anchor_not_found: anchor, stale_base: stale, verify, frozen }
    const marks = {}
    for (const [name, r] of Object.entries(cases)) {
      assert.equal(r.ok, false, name)
      const m = r.content.match(/^【[^】]+修改未提交】/)
      assert.ok(m, `${name}: content must open with a 【…修改未提交】 marker, got: ${r.content}`)
      marks[name] = m[0]
      assert.doesNotMatch(r.content, MODEL_DIRECTED, `${name}: content is shown to the user and must not carry instructions for the model`)
    }
    assert.equal(new Set(Object.values(marks)).size, 4, 'each refusal has its own marker')
    assert.match(frozen.content, /另起新稿/)
    assert.match(verify.content, /切回「起草」或「润色」/)
    assert.equal((await s.call('change.list', { id })).rounds.length, 0, 'no round was written by any refusal')

    // The model only has the text: rule 4 must name every marker and not lean on error codes it never sees.
    for (const stage of ['draft', 'frozen']) {
      const text = chatInstructions({ id, title: 't', stage, brief: '' })
      for (const [name, mark] of Object.entries(marks)) assert.ok(text.includes(mark), `${stage} instructions recognise ${name} by ${mark}`)
      assert.doesNotMatch(text, /返回 ?(stage_forbidden|stale_base)/, 'instructions must not depend on error codes the host drops')
      const rule4 = text.split('\n').find(l => l.startsWith('4. '))
      assert.match(rule4, new RegExp(`${marks.frozen}[^；]*另起新稿`), 'the frozen marker leads to 另起新稿')
      assert.match(rule4, /不要整段复述/, 'the model is told not to paste the tool text back to the user')
    }
  } finally { await s.done() }
})

test('doc.fork does not carry the source brief; the new draft says where it came from instead (#8 issue 3)', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '有需求的底稿', preset: 'blank', start_mode: 'brief', brief: '写一份关于动漫节的汇报' })
    const got = await s.call('doc.get', { id })
    await s.call('doc.save', { id, body: '汇报正文。\n', base_hash: got.body_hash })
    await s.call('doc.freeze', { id })
    const out = await s.call('doc.fork', { id, title: '有需求的底稿修订' })
    const doc = await s.call('doc.get', { id: out.id })
    const src = await s.call('doc.get', { id })
    assert.equal(src.meta.brief, '写一份关于动漫节的汇报', 'the source keeps its brief')
    assert.equal(doc.meta.brief, '', 'the fork starts without the old 起稿要求')
    assert.equal(doc.meta.forked_from, id)
    const text = (await s.call('chat.prepare', { id: out.id })).instructions
    assert.doesNotMatch(text, /起稿要求/)
    assert.ok(text.includes(`本稿是以定稿 ${id} 为底另起的新稿`))
    assert.doesNotMatch(chatInstructions({ id: 'x', title: 't', stage: 'draft', brief: '', forked_from: '' }), /另起的新稿/, 'only forks carry the line')
  } finally { await s.done() }
})
