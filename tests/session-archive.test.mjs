// #14: the desk's host sessions are archived as soon as they are created, a binding to a session deleted in
// Studio heals itself, and scripts/archive-sessions.mjs archives the existing ones without touching drafts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { DraftRepo } from '../src/server/repo.mjs'
import { archiveBoundSessions } from '../scripts/archive-sessions.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)

const httpError = (status, body = '{"error":"Session not found"}') => Object.assign(new Error(body), { code: 'PLUGIN_API', status })

/**
 * A fake host whose sessions behave like Studio's: create → new row, get → row or 404, archive → flag or 404.
 * `failArchive` makes archive reject with a 500; `failGet` makes get reject with a non-404 status.
 */
function fakeHost({ failArchive = false, failGet = 0 } = {}) {
  const rows = new Map()
  const calls = { create: 0, get: [], archive: [] }
  let n = 0
  const sessions = {
    create: async input => { calls.create++; const id = `sess-${++n}`; rows.set(id, { id, title: input.title, is_archived: 0 }); return { session: { id } } },
    get: async id => {
      calls.get.push(id)
      if (failGet) throw httpError(failGet, 'boom')
      if (!rows.has(id)) throw httpError(404)
      return { session: { ...rows.get(id) } }
    },
    archive: async (id, archived = true) => {
      calls.archive.push([id, archived])
      if (failArchive) throw httpError(500, '{"error":"Failed to archive session"}')
      if (!rows.has(id)) throw httpError(404)
      rows.get(id).is_archived = archived ? 1 : 0
      return { ok: true }
    },
  }
  return { rows, calls, sessions }
}

async function setup(hostOptions) {
  const root = await mkdtemp(join(tmpdir(), 'gd-archive-'))
  const rpc = new Map(), warnings = []
  const ctx = {
    config: {}, log: { warn: m => warnings.push(m), info() {} },
    lifecycle: { add() { return () => {} } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn) } }, tools: { register() {} } },
  }
  apply(ctx, { root })
  const host = fakeHost(hostOptions)
  const call = (name, input) => rpc.get(name)(input, { identity: { userId: 1, profile: 'default' }, messages: { emit() {} }, host: { sessions: host.sessions } })
  const log = () => execFileSync('git', ['log', '--format=%s'], { cwd: root, encoding: 'utf8' }).trim().split('\n')
  const { id } = await call('doc.create', { title: '归档测试', preset: 'blank', start_mode: 'brief', brief: '写一段' })
  return { root, id, host, call, warnings, log, done: () => rm(root, { recursive: true, force: true }) }
}

test('a new draft\'s host session is archived right after it is created, once', async () => {
  const s = await setup()
  try {
    const first = await s.call('chat.prepare', { id: s.id })
    assert.equal(first.created, true)
    assert.equal(first.archived, true)
    assert.equal(first.replaced_session_id, undefined, 'optional field is omitted when nothing was replaced')
    assert.equal(s.host.calls.create, 1)
    assert.deepEqual(s.host.calls.archive, [[first.session_id, true]])
    assert.equal(s.host.rows.get(first.session_id).is_archived, 1)
    assert.match(s.host.rows.get(first.session_id).title, /^公文写作台 · 归档测试/, 'title keeps the recognisable prefix')

    const second = await s.call('chat.prepare', { id: s.id })
    assert.equal(second.session_id, first.session_id)
    assert.equal(second.created, false)
    assert.equal(second.archived, true)
    assert.equal(s.host.calls.create, 1)
    assert.equal(s.host.calls.archive.length, 1, 'an already archived session is not archived again')
  } finally { await s.done() }
})

test('a failed archive never blocks the chat: session returned, archived:false, logged', async () => {
  const s = await setup({ failArchive: true })
  try {
    const out = await s.call('chat.prepare', { id: s.id })
    assert.equal(out.created, true)
    assert.equal(out.archived, false)
    assert.match(out.instructions, new RegExp(`本稿 ID：${s.id}`))
    assert.equal((await s.call('doc.get', { id: s.id })).meta.session_id, out.session_id, 'binding is kept')
    assert.ok(s.warnings.some(w => w.includes(`archive session ${out.session_id}`) && w.includes('Failed to archive session')), s.warnings.join('\n'))
  } finally { await s.done() }
})

test('a binding made before #14 (session still listed) is archived on the next chat.prepare', async () => {
  const s = await setup()
  try {
    s.host.rows.set('legacy', { id: 'legacy', title: '公文写作台 · 归档测试', is_archived: 0 })
    await new DraftRepo(s.root).bindSession(s.id, 'legacy')
    const out = await s.call('chat.prepare', { id: s.id })
    assert.equal(out.session_id, 'legacy')
    assert.equal(out.created, false)
    assert.equal(out.archived, true)
    assert.equal(s.host.calls.create, 0)
    assert.deepEqual(s.host.calls.archive, [['legacy', true]])
  } finally { await s.done() }
})

test('session deleted in Studio: doc.get clears the dead binding, chat.prepare rebuilds an archived one', async () => {
  const s = await setup()
  try {
    await new DraftRepo(s.root).bindSession(s.id, 'c2b0f653-dead')
    const doc = await s.call('doc.get', { id: s.id })
    assert.equal(doc.meta.session_id, '', 'the page gets no dead id, so it never reads a missing history')
    assert.match(await readFile(join(doc.meta.path, 'meta.yaml'), 'utf8'), /session_id: ""/)
    assert.equal(s.log()[0], '解绑失效会话：归档测试（c2b0f653-dead）')
    const out = await s.call('chat.prepare', { id: s.id })
    assert.equal(out.created, true)
    assert.equal(out.archived, true)
    assert.notEqual(out.session_id, 'c2b0f653-dead')
  } finally { await s.done() }
})

test('a page still holding the dead id: chat.prepare itself replaces it and says so', async () => {
  const s = await setup()
  try {
    await new DraftRepo(s.root).bindSession(s.id, 'gone-1')
    const out = await s.call('chat.prepare', { id: s.id })
    assert.equal(out.replaced_session_id, 'gone-1')
    assert.equal(out.created, true, 'created:true makes the page switch to the new id')
    assert.equal(out.archived, true)
    assert.equal((await s.call('doc.get', { id: s.id })).meta.session_id, out.session_id)
    // #21: the first chat.prepare also creates roles.yaml (one 「初始化角色配置」 commit); not a session commit.
    assert.deepEqual(s.log().filter(m => m !== '初始化角色配置').slice(0, 2), ['绑定会话：归档测试（hermes）', '解绑失效会话：归档测试（gone-1）'], '#55 every new binding names its agent (the built-in Ekko\'s bare form is gone)')
  } finally { await s.done() }
})

test('a probe that fails for another reason (not 404) leaves the binding alone', async () => {
  const s = await setup({ failGet: 503 })
  try {
    await new DraftRepo(s.root).bindSession(s.id, 'maybe-alive')
    assert.equal((await s.call('doc.get', { id: s.id })).meta.session_id, 'maybe-alive')
    const out = await s.call('chat.prepare', { id: s.id })
    assert.equal(out.session_id, 'maybe-alive')
    assert.equal(out.created, false)
    assert.equal(out.archived, false)
    assert.equal(s.host.calls.create, 0)
    assert.ok(s.warnings.some(w => w.includes('session probe maybe-alive failed')))
  } finally { await s.done() }
})

test('archive-sessions script: counts archived / skipped (gone) / failed and changes no draft file', async () => {
  const s = await setup()
  try {
    const repo = new DraftRepo(s.root)
    const second = await repo.create({ title: '第二篇', start_mode: 'brief', brief: '' })
    const third = await repo.create({ title: '第三篇', start_mode: 'brief', brief: '' })
    await repo.create({ title: '没对话', start_mode: 'brief', brief: '' })
    await repo.bindSession(s.id, 'alive-1')
    await repo.bindSession(second.id, 'gone-2')
    await repo.bindSession(third.id, 'broken-3')
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: s.root, encoding: 'utf8' })
    const status = { 'alive-1': 200, 'gone-2': 404, 'broken-3': 500 }
    const paths = []
    const lines = []
    const out = await archiveBoundSessions(repo, async path => {
      paths.push(path)
      return { status: status[decodeURIComponent(path.split('/')[4])], text: '' }
    }, { log: l => lines.push(l) })
    assert.deepEqual(out, { bound: 3, archived: 1, skipped: 1, failed: 1 })
    assert.deepEqual(paths.sort(), ['/api/studio/sessions/alive-1/archive', '/api/studio/sessions/broken-3/archive', '/api/studio/sessions/gone-2/archive'])
    assert.ok(lines.some(l => l.includes('gone-2') && l.includes('会话已不存在')))
    assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: s.root, encoding: 'utf8' }), head, 'no commit')
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: s.root, encoding: 'utf8' }), '', 'no file changed')

    const dry = await archiveBoundSessions(repo, async () => { throw new Error('dry run must not call the host') }, { dryRun: true, log() {} })
    assert.deepEqual(dry, { bound: 3, archived: 0, skipped: 0, failed: 0 })
  } finally { await s.done() }
})
