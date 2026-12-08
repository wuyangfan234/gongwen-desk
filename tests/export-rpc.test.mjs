// #20 出件 RPC：export.docx（后台任务）、export.notes、export.download，走真 DraftRepo 与真 Python 脚本（#58 起解释器自动探测）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, copyFile, mkdir, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const ROOT = new URL('../', import.meta.url).pathname
const SAMPLE_PNG = join(ROOT, 'scripts', 'export', 'sample', 'assets', 'chart.png')

// #58 出件解释器自动探测：本机有任一可用 Python（≥3.9 且装有 python-docx、PyYAML）就跑真出件
const { detectExportPython } = await import('../src/server/export.mjs')
const hasDocx = (await detectExportPython({ fresh: true })).ok
const skip = hasDocx ? false : '本机没有装好 python-docx 与 PyYAML 的 Python，跳过出件用例'

/** Host model with call-scoped signal/lifecycle (#16): the call signal aborts the moment the RPC returns. */
async function setup({ python } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd-export-'))
  const rpc = new Map(), emitted = [], disposers = []
  const als = new AsyncLocalStorage()
  const ctx = {
    config: {}, log: { warn() {} },
    get signal() { return als.getStore()?.controller.signal },
    get lifecycle() { const sc = als.getStore(); return sc ? { add(fn) { sc.disposers.push(fn) } } : { add(fn) { disposers.push(fn) } } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn) } }, tools: { register() {} } },
  }
  apply(ctx, python ? { root, python } : { root })
  const run = { identity: { userId: 1 }, messages: { emit: (type, data) => emitted.push({ type, data }) }, host: { sessions: {} } }
  const call = async (name, input) => {
    const scope = { controller: new AbortController(), disposers: [] }
    try { return await als.run(scope, () => rpc.get(name)(input, run)) } finally {
      scope.controller.abort(new Error('This operation was aborted'))
      for (const fn of scope.disposers) await fn()
    }
  }
  const wait = async task => {
    let st
    for (const end = Date.now() + 30000; Date.now() < end;) { st = await call('task.get', { task }); if (st.state !== 'running') break; await new Promise(r => setTimeout(r, 50)) }
    return st
  }
  const git = (...args) => execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd: root, encoding: 'utf8' })
  return { root, call, wait, git, emitted, disposers, done: () => rm(root, { recursive: true, force: true }) }
}

const BODY = '# 关于2026年动漫节联动合作的汇报\n\n## 一、基本情况\n\n2026年12月2日，展会共接待观众12.5万人次，同比增长18%。\n\n![观展人次](assets/chart.png)\n\n## 二、下一步打算\n\n做好总结。\n'

async function frozenDoc(s, body = BODY) {
  const { id } = await s.call('doc.create', { title: '动漫节汇报', preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })
  const doc = await s.call('doc.get', { id })
  await copyFile(SAMPLE_PNG, join(doc.meta.path, 'assets', 'chart.png'))
  s.git('add', '-A'); s.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'test: 图片')
  await s.call('doc.freeze', { id })
  return s.call('doc.get', { id })
}

test('export.docx on a frozen draft: background task, out/ only, XML verify all PASS, download round-trips, deterministic', { skip }, async () => {
  const s = await setup()
  try {
    const before = await frozenDoc(s)
    const id = before.meta.id
    const metaBefore = await readFile(join(before.meta.path, 'meta.yaml'), 'utf8')
    const start = await s.call('export.docx', { id })
    assert.equal(start.draft, false)
    assert.equal(start.stage, 'frozen')
    assert.equal((await s.call('task.get', { task: start.task })).state, 'running', 'RPC returned (call signal aborted) while the job keeps running')
    const st = await s.wait(start.task)
    assert.equal(st.state, 'done', st.error)
    assert.equal(st.kind, 'export')
    const ex = st.export
    assert.equal(ex.file, 'out/动漫节汇报.docx')
    assert.equal(ex.draft, false)
    assert.equal(ex.verify.fail, 0, JSON.stringify(ex.verify.failed_items))
    assert.ok(ex.verify.pass > 10, `pass=${ex.verify.pass}`)
    assert.equal(ex.verify.ok, true)
    assert.ok(ex.verify.chars && ex.verify.chars.md === ex.verify.chars.docx, JSON.stringify(ex.verify.chars))
    assert.ok(ex.commit, 'first export commits')
    for (const f of [ex.file, ex.notes, ex.check]) assert.ok(existsSync(join(before.meta.path, f)), f)
    // Commit holds out/ only; draft.md and meta.yaml are untouched; stage stays frozen.
    const files = s.git('show', '--name-only', '--format=', ex.commit).trim().split('\n')
    assert.ok(files.length >= 3 && files.every(f => f.startsWith(`docs/${id.slice(0, 4)}/${id.slice(5, 7)}/${id}/out/`)), files.join(','))
    assert.match(s.git('log', '-1', '--format=%s').trim(), /^出件：动漫节汇报 → out\/动漫节汇报\.docx$/)
    const after = await s.call('doc.get', { id })
    assert.equal(after.body, before.body)
    assert.equal(after.meta.stage, 'frozen')
    assert.equal(await readFile(join(before.meta.path, 'meta.yaml'), 'utf8'), metaBefore)
    assert.match(await readFile(join(before.meta.path, ex.notes), 'utf8'), /^# 写作说明/)
    // task.done carries kind=export
    const done = s.emitted.filter(e => e.type === 'task.done')
    assert.deepEqual(done.map(e => [e.data.kind, e.data.state, e.data.doc_id]), [['export', 'done', id]])
    // Download returns the same bytes.
    const dl = await s.call('export.download', { id, name: ex.name })
    const buf = Buffer.from(dl.data_base64, 'base64')
    assert.equal(buf.length, ex.bytes)
    assert.equal(createHash('sha256').update(buf).digest('hex'), ex.sha256)
    // Same draft + same layout → identical bytes, nothing new to commit.
    const again = await s.wait((await s.call('export.docx', { id })).task)
    assert.equal(again.export.sha256, ex.sha256)
    assert.equal(again.export.commit, '')
  } finally { await s.done() }
})

test('export.docx on an unfrozen draft is allowed and marked 过程稿', { skip }, async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '过程稿', preset: 'blank', start_mode: 'import', import_markdown: '# 标题\n\n正文第一段。\n', import_name: 'a.md' })
    const start = await s.call('export.docx', { id })
    assert.equal(start.draft, true)
    const st = await s.wait(start.task)
    assert.equal(st.state, 'done', st.error)
    assert.equal(st.export.draft, true)
    assert.match(s.git('log', '-1', '--format=%s').trim(), /（过程稿）$/)
    assert.equal((await s.call('doc.get', { id })).meta.stage, 'draft')
  } finally { await s.done() }
})

test('export.docx refuses images outside the draft directory (absolute path, ../)', { skip }, async () => {
  const s = await setup()
  try {
    const outside = join(s.root, 'secret.png')
    await copyFile(SAMPLE_PNG, outside)
    for (const [ref, msg] of [[outside, /不允许写绝对路径/], ['../../../../secret.png', /不允许用 \.\.\//]]) {
      const { id } = await s.call('doc.create', { title: `越界${ref.length}`, preset: 'blank', start_mode: 'import', import_markdown: `# 标题\n\n正文。\n\n![x](${ref})\n`, import_name: 'a.md' })
      const st = await s.wait((await s.call('export.docx', { id })).task)
      assert.equal(st.state, 'failed', ref)
      assert.match(st.error, msg)
      assert.doesNotMatch(st.error, /Traceback/)
      assert.doesNotMatch(st.error, /出件失败：|【字体告警】/, 'script prefix and font warnings are not part of the failure reason')
      const doc = await s.call('doc.get', { id })
      assert.equal(existsSync(join(doc.meta.path, 'out', '越界' + ref.length + '.docx')), false)
    }
  } finally { await s.done() }
})

test('export.docx: empty body and unknown preset fail with plain messages', { skip }, async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '空稿', preset: 'blank', start_mode: 'brief', brief: 'x' })
    const st = await s.wait((await s.call('export.docx', { id })).task)
    assert.equal(st.state, 'failed')
    assert.match(st.error, /正文为空/)
    const { id: id2 } = await s.call('doc.create', { title: '有正文', preset: 'blank', start_mode: 'import', import_markdown: '# 标题\n\n正文。\n', import_name: 'a.md' })
    const st2 = await s.wait((await s.call('export.docx', { id: id2, preset: 'nope' })).task)
    assert.equal(st2.state, 'failed')
    assert.match(st2.error, /版式里没有文体「nope」/)
    const st3 = await s.wait((await s.call('export.docx', { id: id2, preset: 'hetong' })).task)
    assert.equal(st3.state, 'done', st3.error)
    assert.equal(st3.export.preset, 'hetong')
  } finally { await s.done() }
})

test('export.download: only out/*.docx names, too_large above 1.3MB with the folder path', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '下载', preset: 'blank', start_mode: 'import', import_markdown: '正文。\n', import_name: 'a.md' })
    for (const name of ['../meta.yaml', 'a/b.docx', '..\\x.docx', 'draft.md', '../../x.docx']) {
      await assert.rejects(s.call('export.download', { id, name }), /invalid_input|not_found|invalid length/, name)
    }
    await assert.rejects(s.call('export.download', { id, name: '没有.docx' }), /not_found/)
    const doc = await s.call('doc.get', { id })
    await mkdir(join(doc.meta.path, 'out'), { recursive: true })
    await writeFile(join(doc.meta.path, 'out', '大文件.docx'), Buffer.alloc(1300001))
    await assert.rejects(s.call('export.download', { id, name: '大文件.docx' }), err => /too_large/.test(err.message) && err.message.includes(join(doc.meta.path, 'out', '大文件.docx')))
    await writeFile(join(doc.meta.path, 'out', '刚好.docx'), Buffer.alloc(1300000, 1))
    assert.equal((await s.call('export.download', { id, name: '刚好.docx' })).bytes, 1300000)
  } finally { await s.done() }
})

test('export.notes writes out/写作说明.md for a frozen draft and commits only out/', { skip }, async () => {
  const s = await setup()
  try {
    const doc = await frozenDoc(s, '# 标题\n\n正文。\n')
    const out = await s.call('export.notes', { id: doc.meta.id })
    assert.equal(out.path, 'out/写作说明.md')
    assert.match(out.markdown, /^# 写作说明\n\n稿件：动漫节汇报/)
    assert.ok(out.commit)
    const files = s.git('show', '--name-only', '--format=', out.commit).trim().split('\n')
    assert.deepEqual(files.map(f => f.split('/').slice(-2).join('/')), ['out/写作说明.md'])
    assert.equal((await s.call('export.notes', { id: doc.meta.id })).commit, '', 'unchanged notes are not committed again')
  } finally { await s.done() }
})

test('plugin dispose aborts a running export: the job hangs off the plugin signal, not the call', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd-slowpy-'))
  const pidFile = join(dir, 'pid')
  const python = join(dir, 'python3')
  await writeFile(python, `#!/bin/sh\necho $$ > "${pidFile}"\nexec sleep 30\n`)
  await chmod(python, 0o755)
  const s = await setup({ python })
  const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
  try {
    const { id } = await s.call('doc.create', { title: '慢', preset: 'blank', start_mode: 'import', import_markdown: '# 标题\n\n正文。\n', import_name: 'a.md' })
    const { task } = await s.call('export.docx', { id })
    for (let i = 0; i < 250 && !existsSync(pidFile); i++) await new Promise(r => setTimeout(r, 20))
    const pid = Number((await readFile(pidFile, 'utf8')).trim())
    await new Promise(r => setTimeout(r, 100))
    assert.equal((await s.call('task.get', { task })).state, 'running', 'still running after several RPC calls returned')
    assert.equal(alive(pid), true)
    const [hook] = [...s.disposers].reverse()
    await hook()
    const st = await s.call('task.get', { task })
    assert.deepEqual([st.state, st.error], ['failed', '出件已中止'])
    await new Promise(r => setTimeout(r, 100))
    assert.equal(alive(pid), false, 'python child killed')
    assert.equal(s.emitted.some(e => e.type === 'task.done'), false)
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})
