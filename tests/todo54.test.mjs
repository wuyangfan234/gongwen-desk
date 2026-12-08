// #54 删除稿件：doc.delete（任何阶段可删、一次 Git 提交、目录外零改动、失败原样恢复、会话尽力归档、检索不复活）
// + 页面接线（行尾删除按钮不冒泡打开、确认文案按阶段、删当前稿回空态、切回不复活、别的页面删了也回空态）。
// 服务端走 dist（存在时）做 RPC 往返；页面块用 new Function 从 src/client/index.mjs 切真代码跑。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { DraftRepo } from '../src/server/repo.mjs'
import { recordDocSources } from '../src/server/sources.mjs'
import { docIndexFile } from '../src/server/docindex.mjs'
import { deleteConfirmText, deletedText, DELETE_RECOVER } from '../src/client/deletedoc.mjs'
import { ComposerDrafts } from '../src/client/composer.mjs'
import { AttachmentList } from '../src/client/attach.mjs'
import { ChatCache } from '../src/client/chatcache.mjs'
import { archiveFacets, filterArchive, archivedDocs } from '../src/client/archive.mjs'
import { docLabel } from '../src/client/ui/tree.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const clientSrc = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const cssSrc = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')

const BODY = '# 关于第二十一届动漫节的工作汇报\n\n一、总体情况\n\n本届动漫节由东湖大会展中心承办，线下观众超146万人次。\n\n二、主要成效\n\n参展企业2573家，同比增长两成。\n'
const GIT_ID = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.quotepath=false']

async function setup({ archive } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd-54-'))
  const data = await mkdtemp(join(tmpdir(), 'gd-54d-'))
  const rpc = new Map(), emitted = [], disposers = [], warns = [], archived = []
  const ctx = {
    config: {}, log: { warn: m => warns.push(String(m)), info() {} },
    lifecycle: { add(fn) { disposers.push(fn); return () => {} } },
    extensions: { rpc: { register(n, fn) { rpc.set(n, fn); return () => {} } }, tools: { register() { return () => {} } } },
  }
  apply(ctx, { root, dataDir: data })
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit: (type, d) => emitted.push({ type, data: d }) },
    host: { sessions: { create: async () => ({ session: { id: 'sess-x' } }), get: async () => ({ session: {} }), archive: archive || (async sid => { archived.push(sid); return {} }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const git = (...a) => execFileSync('git', [...GIT_ID, ...a], { cwd: root, encoding: 'utf8' }).trim()
  const dirOf = id => join(root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
  const relOf = id => ['docs', id.slice(0, 4), id.slice(5, 7), id].join('/')
  const done = async () => { for (const fn of disposers.reverse()) await fn(); await rm(root, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) }
  return { root, data, call, git, dirOf, relOf, emitted, warns, archived, done }
}
const newDoc = async (s, title = '动漫节汇报', body = BODY) => (await s.call('doc.create', { title, preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })).id
const ids = async s => (await s.call('doc.list', { limit: 200 })).items.map(d => d.id).sort()
/** 目录下全部文件（含 .DS_Store 这类被忽略的）→ {相对路径: 内容}，逐字节比对用。 */
async function snapshot(dir) {
  const out = {}
  const walk = async d => { for (const e of await readdir(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) await walk(p); else out[relative(dir, p)] = (await readFile(p)).toString('base64') } }
  await walk(dir)
  return out
}
async function indexDocIds(s) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(docIndexFile(s.data, s.root))
  try { return db.prepare('select doc_id from docs').all().map(r => r.doc_id) } finally { db.close() }
}

// ---------- 服务端 ----------

test('#54 doc.delete: draft / frozen / archived all deletable; one commit 「删除稿件：<标题>」 with only deletions under that doc dir; status clean; gone from list and get', async () => {
  const s = await setup()
  try {
    const keep = await newDoc(s, '留着的稿')
    const draft = await newDoc(s, '未定稿一篇')
    const frozen = await newDoc(s, '已定稿一篇'); await s.call('doc.freeze', { id: frozen })
    const archived = await newDoc(s, '已归档一篇'); await s.call('doc.freeze', { id: archived }); await s.call('doc.archive', { id: archived })
    for (const [id, title] of [[draft, '未定稿一篇'], [frozen, '已定稿一篇'], [archived, '已归档一篇']]) {
      const n = Number(s.git('rev-list', '--count', 'HEAD'))
      s.emitted.length = 0
      const out = await s.call('doc.delete', { id })
      assert.equal(out.ok, true)
      assert.equal(out.id, id)
      assert.equal(out.title, title)
      assert.match(out.commit, /^[0-9a-f]{40}$/)
      assert.equal(out.commit, s.git('rev-parse', 'HEAD'))
      assert.equal(Number(s.git('rev-list', '--count', 'HEAD')), n + 1, `${title}: exactly one commit`)
      assert.equal(s.git('log', '-1', '--format=%s'), `删除稿件：${title}`)
      const lines = s.git('show', '--name-status', '--format=', 'HEAD').split('\n')
      assert.ok(lines.length >= 3, 'meta.yaml, draft.md, sources.yaml at least')
      for (const l of lines) {
        const [st, path] = l.split('\t')
        assert.equal(st, 'D', `${title}: only deletions (${l})`)
        assert.ok(path.startsWith(`${s.relOf(id)}/`), `${title}: only inside the doc dir (${l})`)
      }
      assert.equal(s.git('status', '--porcelain'), '', `${title}: git status clean`)
      assert.equal(existsSync(s.dirOf(id)), false, `${title}: directory gone`)
      assert.ok(!(await ids(s)).includes(id), `${title}: not in doc.list`)
      await assert.rejects(s.call('doc.get', { id }), /not_found/)
      assert.deepEqual(s.emitted.map(e => [e.type, e.data.doc_id, e.data.reason, e.data.body_hash]), [['doc.updated', id, 'delete', '']])
    }
    assert.deepEqual(await ids(s), [keep], 'the other doc stays')
    assert.equal((await s.call('doc.list', { stage: 'archived', limit: 200 })).items.length, 0, 'archive page source no longer lists it')
  } finally { await s.done() }
})

test('#54 doc.delete: files outside the doc dir are never touched — presets/, layout.yaml, roles.yaml (uncommitted edits stay uncommitted, bytes unchanged)', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s, '要删的稿')
    const other = await newDoc(s, '旁边的稿')
    await mkdir(join(s.root, 'presets', 'x'), { recursive: true })
    await writeFile(join(s.root, 'presets', 'x', 'preset.yaml'), 'id: x\n')
    await writeFile(join(s.root, 'layout.yaml'), 'a: 1\n')
    await writeFile(join(s.root, 'roles.yaml'), 'roles: {}\n')
    s.git('add', '-A'); s.git('commit', '-q', '-m', 'outside files')
    // 目录外的未提交改动：删除提交绝不能把它们带进去
    await writeFile(join(s.root, 'layout.yaml'), 'a: 2\n')
    await writeFile(join(s.root, 'roles.yaml'), 'roles: { changed: true }\n')
    await writeFile(join(s.root, 'presets', 'x', 'new.yaml'), 'new\n')
    await writeFile(join(s.dirOf(other), 'draft.md'), '旁边稿未保存的改动\n')
    const statusBefore = s.git('status', '--porcelain')
    const outside = { layout: await readFile(join(s.root, 'layout.yaml'), 'utf8'), roles: await readFile(join(s.root, 'roles.yaml'), 'utf8'), preset: await readFile(join(s.root, 'presets', 'x', 'new.yaml'), 'utf8'), other: await readFile(join(s.dirOf(other), 'draft.md'), 'utf8') }
    await s.call('doc.delete', { id })
    const changed = s.git('show', '--name-only', '--format=', 'HEAD').split('\n')
    assert.ok(changed.every(p => p.startsWith(`${s.relOf(id)}/`)), `only the doc dir in the commit: ${changed.join(', ')}`)
    assert.ok(!changed.some(p => /^presets\/|^layout\.yaml$|^roles\.yaml$/.test(p)))
    assert.equal(s.git('status', '--porcelain'), statusBefore, 'outside edits are still exactly as uncommitted as before')
    assert.deepEqual({ layout: await readFile(join(s.root, 'layout.yaml'), 'utf8'), roles: await readFile(join(s.root, 'roles.yaml'), 'utf8'), preset: await readFile(join(s.root, 'presets', 'x', 'new.yaml'), 'utf8'), other: await readFile(join(s.dirOf(other), 'draft.md'), 'utf8') }, outside)
  } finally { await s.done() }
})

test('#54 doc.delete: a missing doc returns not_found 「这篇稿已经不在文稿库里」 and changes nothing (list, HEAD, status)', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s, '在的稿')
    const before = await s.call('doc.list', { limit: 200 })
    const head = s.git('rev-parse', 'HEAD')
    await assert.rejects(s.call('doc.delete', { id: '2026-01-01-不存在的稿' }), /^Error: not_found: 这篇稿已经不在文稿库里$|not_found: 这篇稿已经不在文稿库里/)
    await s.call('doc.delete', { id })
    await assert.rejects(s.call('doc.delete', { id }), /not_found: 这篇稿已经不在文稿库里/, 'deleting twice')
    const head2 = s.git('rev-parse', 'HEAD')
    assert.notEqual(head2, head)
    await assert.rejects(s.call('doc.delete', { id: '2026-01-01-不存在的稿' }), /not_found: 这篇稿已经不在文稿库里/)
    assert.equal(s.git('rev-parse', 'HEAD'), head2, 'HEAD unchanged by not_found')
    assert.equal(s.git('status', '--porcelain'), '')
    assert.deepEqual((await s.call('doc.list', { limit: 200 })).items, [], 'list content as before the failed calls')
    assert.equal(before.items.length, 1)
  } finally { await s.done() }
})

test('#54 doc.delete: git commit fails (pre-commit hook) → internal_error 「删除稿件失败（出错原因已记入插件日志）」; directory restored byte-for-byte, HEAD unchanged, git status clean, doc.list identical', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s, '提交会失败的稿')
    await newDoc(s, '另一篇')
    await writeFile(join(s.dirOf(id), '.DS_Store'), Buffer.from([0, 1, 2, 3, 255])) // 被 .gitignore 忽略、未跟踪的文件也要原样回来
    await mkdir(join(s.dirOf(id), 'origin'), { recursive: true })
    await writeFile(join(s.dirOf(id), 'origin', 'a.txt'), '附件\n')
    s.git('add', '-A'); s.git('commit', '-q', '-m', 'attach')
    const snap = await snapshot(s.dirOf(id))
    const head = s.git('rev-parse', 'HEAD')
    const list = await s.call('doc.list', { limit: 200 })
    assert.equal(s.git('status', '--porcelain'), '')
    const hook = join(s.root, '.git', 'hooks', 'pre-commit')
    await writeFile(hook, '#!/bin/sh\necho blocked by hook >&2\nexit 1\n'); await chmod(hook, 0o755)
    s.warns.length = 0
    await assert.rejects(s.call('doc.delete', { id }), err => {
      assert.match(String(err.message), /internal_error: 删除稿件失败（出错原因已记入插件日志）/)
      return true
    })
    assert.ok(s.warns.some(w => w.startsWith('删除稿件失败（出错原因已记入插件日志）：')), 'raw git error went to the plugin log')
    assert.deepEqual(await snapshot(s.dirOf(id)), snap, 'every file back, byte for byte (tracked and ignored)')
    assert.equal(s.git('rev-parse', 'HEAD'), head, 'HEAD unchanged')
    assert.equal(s.git('status', '--porcelain'), '', 'git status clean (index reset, nothing staged)')
    assert.deepEqual(await s.call('doc.list', { limit: 200 }), list, 'doc.list identical to before')
    assert.deepEqual((await readdir(join(s.root, '.git'))).filter(n => n.startsWith('gongwen-delete-')), [], 'no parked copy left in .git')
    // 钩子撤掉后照常能删（失败没留半截状态）
    await rm(hook)
    await s.call('doc.delete', { id })
    assert.equal(existsSync(s.dirOf(id)), false)
    assert.deepEqual((await readdir(join(s.root, '.git'))).filter(n => n.startsWith('gongwen-delete-')), [], 'parked copy removed after success')
  } finally { await s.done() }
})

test('#54 doc.delete: archives every bound host session (session_id, agent_sessions, verify_session_id) once; archive failures only log and never block the delete', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s, '绑过会话的稿')
    const metaFile = join(s.dirOf(id), 'meta.yaml')
    const meta = YAML.parse(await readFile(metaFile, 'utf8'))
    Object.assign(meta, { session_id: 's-ekko', agent: 'ekko', agent_sessions: { ekko: 's-ekko', hermes: 's-hermes' }, verify_session_id: 's-verify' })
    await writeFile(metaFile, YAML.stringify(meta))
    s.git('add', '-A'); s.git('commit', '-q', '-m', 'bind')
    await s.call('doc.delete', { id })
    assert.deepEqual([...s.archived].sort(), ['s-ekko', 's-hermes', 's-verify'])
  } finally { await s.done() }
  const f = await setup({ archive: async sid => { throw Object.assign(new Error(`boom ${sid}`), { status: 500 }) } })
  try {
    const id = await newDoc(f, '归档会失败的稿')
    const metaFile = join(f.dirOf(id), 'meta.yaml')
    const meta = YAML.parse(await readFile(metaFile, 'utf8'))
    meta.session_id = 's-1'
    await writeFile(metaFile, YAML.stringify(meta))
    f.git('add', '-A'); f.git('commit', '-q', '-m', 'bind')
    const out = await f.call('doc.delete', { id })
    assert.equal(out.ok, true, 'delete succeeds although archiving failed')
    assert.equal(existsSync(f.dirOf(id)), false)
    assert.ok(f.warns.some(w => w.includes('s-1') && w.includes('boom')), 'archive failure logged')
  } finally { await f.done() }
})

test('#54 doc.delete: the doc drops out of the index right away, doc.search finds neither its title nor its body, and doc.reindex does not bring it back', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s, '鲲鹏星辰专题汇报', '# 鲲鹏星辰专题汇报\n\n本稿独有的词：琉璃穹顶计划。\n')
    const other = await newDoc(s, '别的稿')
    const hit = async q => (await s.call('doc.search', { q })).hits.some(h => h.doc_id === id)
    assert.equal(await hit('琉璃穹顶计划'), true, 'body found before delete')
    assert.equal(await hit('鲲鹏星辰'), true, 'title found before delete')
    await s.call('doc.delete', { id })
    // 删后立即排队（不靠检索前的增量同步）：直接读索引库，轮询最多 3 秒
    let rows = []
    for (let i = 0; i < 150; i++) { rows = await indexDocIds(s); if (!rows.includes(id)) break; await new Promise(r => setTimeout(r, 20)) }
    assert.ok(!rows.includes(id), 'touchDoc dropped it from the index')
    assert.ok(rows.includes(other))
    assert.equal(await hit('琉璃穹顶计划'), false, 'body not found after delete')
    assert.equal(await hit('鲲鹏星辰'), false, 'title not found after delete')
    await s.call('doc.reindex', null)
    assert.equal(await hit('琉璃穹顶计划'), false, 'reindex does not revive it')
    assert.equal(await hit('鲲鹏星辰'), false)
  } finally { await s.done() }
})

test('#54 late writes: ppt.save that read the doc before a delete and commits after it gets not_found and does not recreate the directory', async () => {
  const s = await setup()
  try {
    const holder = await newDoc(s, '占锁的稿')
    const id = await newDoc(s, '要派生的稿'); await s.call('doc.freeze', { id })
    const prep = await s.call('ppt.prepare', { id })
    const outputs = [JSON.stringify({ pages: [{ title: '总体情况', bullets: ['线下观众超146万人次'], paras: [2] }] })]
    // 慢提交钩子：doc.save 在写锁里提交时挂 1 秒；其间 doc.delete 排进锁，ppt.save 在锁外读完稿后排在 delete 之后
    const hook = join(s.root, '.git', 'hooks', 'pre-commit')
    await writeFile(hook, '#!/bin/sh\nsleep 1\n'); await chmod(hook, 0o755)
    const doc = await s.call('doc.get', { id: holder })
    const save = s.call('doc.save', { id: holder, body: `${BODY}\n补一句。\n`, base_hash: doc.body_hash })
    await new Promise(r => setTimeout(r, 150))
    const del = s.call('doc.delete', { id })
    await new Promise(r => setTimeout(r, 150))
    const ppt = s.call('ppt.save', { id, body_hash: prep.body_hash, outputs })
    await save
    await del
    await assert.rejects(ppt, /not_found/)
    assert.equal(existsSync(s.dirOf(id)), false, 'deleted directory not recreated by the late write')
    assert.equal(s.git('status', '--porcelain'), '')
    assert.equal(s.git('log', '-1', '--format=%s'), '删除稿件：要派生的稿', 'no commit after the delete')
  } finally { await s.done() }
})

test('#54 late writes: recordDocSources on a deleted doc returns not_found before writing sources.yaml (directory not recreated)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-54r-'))
  try {
    const repo = new DraftRepo(root)
    const { id } = await repo.create({ title: '来源稿', start_mode: 'brief', brief: '' })
    const dir = repo.dirOf(id)
    await repo.remove(id)
    await assert.rejects(repo.remove(id), /not_found: 这篇稿已经不在文稿库里|这篇稿已经不在文稿库里/, 'repo.remove itself refuses a missing doc')
    await mkdir(dir, { recursive: true }) // 目录还在（例如空目录残留）也不能写：判据是 meta.yaml
    await assert.rejects(repo.remove(id), /这篇稿已经不在文稿库里/, 'an empty leftover directory is not a doc')
    await assert.rejects(recordDocSources(repo, id, [{ kind: 'local', label: 'x', source: 'a.md', at: '' }]), /找不到稿件/)
    assert.deepEqual(await readdir(dir), [], 'nothing written into the deleted doc dir')
  } finally { await rm(root, { recursive: true, force: true }) }
})

// ---------- 页面：纯模块 ----------

test('#54 confirm text: differs per stage (draft / frozen / archived), always names the title and says recovery is via Git history', () => {
  const t = stage => deleteConfirmText({ title: '会展汇报', stage })
  const all = ['draft', 'frozen', 'archived'].map(t)
  assert.equal(new Set(all).size, 3, 'three different texts')
  for (const x of all) { assert.ok(x.startsWith('删除《会展汇报》？正文、附件与历史轮次会一并删除，并从文稿库移除。')); assert.ok(x.includes(DELETE_RECOVER)) }
  assert.equal(DELETE_RECOVER, '可从 Git 历史找回。')
  assert.match(all[1], /已定稿/)
  assert.match(all[2], /已归档/)
  assert.equal(t('verify'), all[0], 'other open stages read like a draft')
  assert.equal(deletedText({ title: '会展汇报' }), '已删除《会展汇报》')
})

test('#54 ComposerDrafts.forget: drops the stored text / quotes / file names and clears the in-memory attachment list; switching back yields an empty composer', () => {
  const st = { raw: null, load() { return this.raw }, save(v) { this.raw = v } }
  const urls = { createObjectURL: () => 'blob:1', revokeObjectURL() { urls.revoked++ }, revoked: 0 }
  const c = new ComposerDrafts(() => new AttachmentList(urls), st)
  const aList = new AttachmentList(urls); aList.add({ name: 'p.png', type: 'image/png', size: 1 })
  c.switch('', 'A', '', new AttachmentList(urls))
  c.switch('A', 'B', 'A 稿没发的话', aList, [{ para: 1, text: '引' }])
  assert.equal(c.peek('A').text, 'A 稿没发的话')
  c.forget('A')
  assert.equal(c.peek('A'), null)
  assert.ok(!JSON.parse(st.raw).drafts.A, 'gone from storage too')
  assert.equal(aList.length, 0, 'in-memory list cleared')
  assert.equal(urls.revoked, 1, 'object URL revoked')
  const back = c.switch('B', 'A', '', new AttachmentList(urls))
  assert.deepEqual([back.text, back.list.length, back.quotes, back.lost], ['', 0, [], []])
})

// ---------- 页面接线（切真代码） ----------

const block = (from, to) => { const a = clientSrc.indexOf(from); const b = clientSrc.indexOf(to, a); assert.ok(a > 0 && b > a, `block not found: ${from}`); return clientSrc.slice(a, b) }
const deleteBlock = block('  const docRow = d =>', '  const persistTree = ')
const archiveBlock = block('  function renderArchive() {', '  async function runSearch() {')

/** 最小假元素：记属性、事件、子元素；h 与真页面同口径（跳过 null 子节点）。 */
function el(tag = 'div', attrs = {}, kids = []) {
  const e = { tag, attrs: { ...attrs }, kids: kids.filter(k => k !== null && k !== undefined && k !== false), style: { display: attrs.style === 'display:none' ? 'none' : '' }, textContent: attrs.text || '', title: attrs.title || '', className: attrs.class || '', disabled: Boolean(attrs.disabled), value: '' }
  for (const [k, v] of Object.entries(attrs)) if (k.startsWith('on')) e[k] = v
  e.replaceChildren = (...k) => { e.kids = k.filter(x => x !== null && x !== undefined && x !== false) }
  e.append = (...k) => { e.kids.push(...k) }
  return e
}
const fakeH = (tag, attrs = {}, ...kids) => el(tag, attrs, kids.flat())
const find = (node, pred, out = []) => { if (node && typeof node === 'object') { if (pred(node)) out.push(node); for (const k of node.kids || []) find(k, pred, out) } return out }
/** 按真实 DOM 的冒泡次序派发：先目标、再逐级祖先；stopPropagation 后祖先收不到。button 上 keydown 未被 preventDefault 时，Enter / 空格再派发一次 click（浏览器的激活行为）。 */
function dispatch(path, type, init = {}) {
  const e = { type, key: init.key, stopped: false, prevented: false, stopPropagation() { this.stopped = true }, preventDefault() { this.prevented = true } }
  for (const node of path) { node[`on${type}`]?.(e); if (e.stopped) break }
  if (type === 'keydown' && path[0].tag === 'button' && !e.prevented && (init.key === 'Enter' || init.key === ' ')) dispatch(path, 'click')
  return e
}

function page({ rpc, confirm = true, docs } = {}) {
  const calls = { opened: [], rpc: [], notify: [], confirm: [], loadList: 0, renderList: 0, closeLive: 0, closedParked: [], closeRewrite: 0, setRunning: [], runSearch: 0, loadVerify: 0, loadContext: 0, destroyed: 0, detached: 0, verifyLiveClosed: 0 }
  const urls = { createObjectURL: () => 'blob:x', revokeObjectURL() {} }
  const store = { raw: null, load() { return this.raw }, save(v) { this.raw = v } }
  const state = {
    docs: docs || [{ id: '2026-12-01-A', title: '甲稿', stage: 'draft', updated_at: '' }, { id: '2026-12-01-B', title: '乙稿', stage: 'frozen', updated_at: '' }],
    id: '2026-12-01-A', doc: { meta: { id: '2026-12-01-A', title: '甲稿', stage: 'draft' } }, paper: { destroy() { calls.destroyed++ } }, dirty: true,
    openSeq: 4, chatSeq: 7, chatDoc: '2026-12-01-A', chatAgent: 'ekko', chatReady: true, bubble: {}, pending: {},
    status: { take() { calls.statusTaken = true } }, anno: { detach() { calls.detached++ } }, paperFor: '2026-12-01-A',
    attachments: new AttachmentList(urls), quotes: [{ para: 1, text: '引用' }], frozenDropped: { id: '2026-12-01-A', names: ['x'] },
    composers: new ComposerDrafts(() => new AttachmentList(urls), store), chats: new ChatCache(), verify: {}, verifyView: { seg: 'ledger' },
    pptBusy: false, ppt: { id: '2026-12-01-A' }, exported: { doc_id: '2026-12-01-A' }, sampleFor: '2026-12-01-A', ctxOff: new Set(['x']),
  }
  state.attachments.add({ name: 'a.docx', type: '', size: 1 })
  const input = { value: '甲稿没发的话', disabled: false }
  state.composers.record('2026-12-01-A', input.value, state.attachments, state.quotes)
  const els = Object.fromEntries(['paperHost', 'titleEl', 'renameBtn', 'stageTag', 'stageSel', 'forkBtn', 'archiveBtn', 'sampleBtn', 'pptBtn', 'gatesEl', 'saveBtn', 'histBtn', 'freezeBtn', 'statusEl', 'exportEl', 'sampleEl', 'historyEl', 'pptEl', 'attachBtn', 'composerHint', 'chatEl'].map(n => [n, el('div')]))
  for (const n of ['renameBtn', 'stageSel', 'forkBtn', 'archiveBtn', 'gatesEl', 'exportEl', 'pptEl']) els[n].style.display = ''
  els.titleEl.textContent = '甲稿'; els.attachBtn.style.display = 'none'
  const env = {
    state, input, ...els, h: fakeH, ic: n => el('svg', { 'data-icon': n }), docLabel, isUntitled: () => false, STAGE_LABEL: { draft: '起草', frozen: '已定稿', archived: '已归档' }, fmtTime: () => '',
    openDoc: id => { calls.opened.push(id) }, deleteConfirmText, deletedText, AttachmentList, errText: e => String(e?.message || e),
    ctx: { ui: { confirm: async t => { calls.confirm.push(t); return confirm }, notify: (m, l) => calls.notify.push([m, l]) }, rpc: { call: async (n, i) => { calls.rpc.push([n, i]); return rpc ? rpc(n, i) : { ok: true, id: i.id, title: '甲稿', commit: 'c' } } } },
    loadList: async () => { calls.loadList++ }, runSearch: () => { calls.runSearch++ }, renderList: () => { calls.renderList++ },
    closeParked: p => { calls.closedParked.push(p.docId); p.live?.close() }, closeRewrite: () => { calls.closeRewrite++; state.rewrite = null }, closeLive: () => { calls.closeLive++; state.live = null },
    renderExportBtn: () => {}, composerHintText: f => (f ? '定稿' : '可发'), renderQuotes: () => {}, renderChips: () => {}, renderLost: () => {}, setRunning: on => calls.setRunning.push(on),
    renderChanges: () => {}, renderNoTools: () => {}, loadVerify: () => { calls.loadVerify++ }, loadContext: () => { calls.loadContext++ }, greet: t => el('div', { class: 'gd-empty gd-greet', text: t }),
  }
  const fns = new Function('env', `with (env) {\n${deleteBlock}\nreturn { docRow, delBtn, deleteDoc, forgetDoc, resetToEmpty } }`)(env)
  const renderArchive = new Function('env', `with (env) {\n${archiveBlock}\nreturn renderArchive }`)({
    ...env, delBtn: fns.delBtn, countEl: el('span'), listEl: env.listEl = el('ul'), archiveFacets, filterArchive, archivedDocs, fillSel: () => {}, archPreset: { value: '' }, archMonth: { value: '' }, archProject: { value: '' },
  })
  return { state, input, els, env, calls, ...fns, renderArchive }
}

test('#54 page: every left-tree row and every archive row ends with a delete button (keyboard reachable: a real <button>, no tabindex=-1)', () => {
  const m = page()
  for (const d of m.state.docs) {
    const li = m.docRow(d)
    const btns = find(li, n => n.attrs?.['data-act'] === 'doc-delete')
    assert.equal(btns.length, 1, `${d.title}: one delete button`)
    assert.equal(li.kids.at(-1), btns[0], 'it is the last thing in the row')
    assert.equal(btns[0].tag, 'button')
    assert.equal(btns[0].attrs.type, 'button')
    assert.notEqual(btns[0].attrs.tabindex, '-1')
    assert.equal(btns[0].attrs['aria-label'], `删除《${d.title}》`)
  }
  m.state.archived = [{ id: '2026-11-01-C', title: '丙稿', stage: 'archived', preset: 'blank', project: '', updated_at: '', archived_at: '' }, { id: '2026-11-02-D', title: '丁稿', stage: 'archived', preset: 'blank', project: 'P', updated_at: '', archived_at: '' }]
  m.state.presetNames = { blank: '空白' }
  m.renderArchive()
  const rows = m.env.listEl.kids
  assert.equal(rows.length, 2)
  for (const li of rows) assert.equal(find(li, n => n.attrs?.['data-act'] === 'doc-delete').length, 1, 'archive row has a delete button')
})

test('#54 page: clicking the delete button, or pressing Enter / Space on it, does not also open the doc (click and keydown both stop propagation)', async () => {
  for (const [kind, ev] of [['click', ['click']], ['Enter', ['keydown', { key: 'Enter' }]], ['Space', ['keydown', { key: ' ' }]]]) {
    const m = page({ confirm: false })
    const d = m.state.docs[1]
    const li = m.docRow(d)
    const btn = find(li, n => n.attrs?.['data-act'] === 'doc-delete')[0]
    dispatch([btn, li], ...ev)
    await new Promise(r => setImmediate(r))
    assert.deepEqual(m.calls.opened, [], `${kind}: openDoc not called`)
    assert.equal(m.calls.confirm.length, 1, `${kind}: the delete flow started (confirm asked)`)
  }
  // 对照：在行上按 Enter 仍是打开
  const m = page()
  const li = m.docRow(m.state.docs[1])
  dispatch([li], 'keydown', { key: 'Enter' })
  assert.deepEqual(m.calls.opened, ['2026-12-01-B'])
  // 归档行同样
  const a = page({ confirm: false })
  a.state.archived = [{ id: '2026-11-01-C', title: '丙稿', stage: 'archived', preset: 'blank', project: '', updated_at: '' }]
  a.state.presetNames = { blank: '空白' }
  a.renderArchive()
  const ali = a.env.listEl.kids[0]
  const abtn = find(ali, n => n.attrs?.['data-act'] === 'doc-delete')[0]
  dispatch([abtn, ali], 'keydown', { key: 'Enter' })
  dispatch([abtn, ali], 'click')
  await new Promise(r => setImmediate(r))
  assert.deepEqual(a.calls.opened, [], 'archive row: not opened')
  assert.equal(a.calls.confirm.length, 2)
})

test('#54 page: CSS keeps the button focusable — opacity (not display:none), visible on hover / :focus-within / :focus-visible', () => {
  const rules = cssSrc.replace(/\/\*[^]*?\*\//g, '').split('}').filter(r => r.includes('gd-row-del'))
  assert.ok(rules.some(r => /\.gd-list \.gd-row-del \{[^]*opacity: 0/.test(r)), 'hidden by opacity')
  assert.ok(rules.some(r => /li\.gd-doc:focus-within > \.gd-row-del/.test(r) && /opacity: 1/.test(r)), 'shown when the row has focus inside')
  assert.ok(rules.some(r => /li\.gd-doc:hover > \.gd-row-del/.test(r) && /opacity: 1/.test(r)))
  assert.ok(!rules.some(r => /display: *none|visibility: *hidden/.test(r)), 'never display:none / visibility:hidden (Tab must reach it)')
})

test('#54 page: confirm text follows the row stage; cancelling sends nothing', async () => {
  const m = page({ confirm: false })
  for (const stage of ['draft', 'frozen', 'archived']) await m.deleteDoc({ id: `2026-12-01-${stage}`, title: '稿', stage })
  assert.deepEqual(m.calls.confirm, ['draft', 'frozen', 'archived'].map(stage => deleteConfirmText({ title: '稿', stage })))
  assert.deepEqual(m.calls.rpc, [], 'cancel → no doc.delete')
  assert.equal(m.state.id, '2026-12-01-A')
})

test('#54 page: deleting the open doc → paper, title, toolbar, chat back to the empty state, no highlight, running work cut off, composer forgotten; reopening the id revives nothing', async () => {
  const m = page()
  const A = '2026-12-01-A'
  const parkedLive = { closed: 0, close() { this.closed++ } }
  m.state.chats.park({ docId: A, agent: 'hermes', sid: 's-h', nodes: [], running: true, live: parkedLive })
  m.state.verifyRun = { id: A, running: true }
  m.state.verifyLive = { close() { m.calls.verifyLiveClosed++ } }
  m.state.verifyTimer = setTimeout(() => { throw new Error('verify timer must be cleared') }, 50)
  const ac = new AbortController()
  m.state.pptRun = { id: A, ac }
  m.state.rewrite = { id: A }
  const oldList = m.state.attachments
  await m.deleteDoc(m.state.docs[0])
  assert.deepEqual(m.calls.rpc, [['doc.delete', { id: A }]])
  // 当前稿与界面
  assert.equal(m.state.id, '')
  assert.equal(m.state.doc, null)
  assert.equal(m.state.paper, null); assert.equal(m.calls.destroyed, 1); assert.equal(m.calls.detached, 1)
  assert.equal(m.state.dirty, false, 'no save of the deleted doc')
  assert.equal(m.state.openSeq, 5, 'a pending openDoc of the deleted doc is discarded')
  assert.equal(m.state.chatSeq, 8)
  assert.equal(m.state.chatDoc, '')
  assert.equal(m.calls.closeLive, 1, 'current chat subscription closed')
  assert.deepEqual(m.calls.setRunning, [false])
  assert.equal(m.els.paperHost.kids[0].className, 'gd-paper-empty')
  assert.equal(m.els.titleEl.textContent, '未打开文稿')
  for (const n of ['renameBtn', 'stageSel', 'forkBtn', 'archiveBtn', 'gatesEl', 'exportEl', 'pptEl']) assert.equal(m.els[n].style.display, 'none', `${n} hidden`)
  assert.equal(m.els.saveBtn.disabled, true); assert.equal(m.els.histBtn.disabled, true); assert.equal(m.els.freezeBtn.disabled, true)
  assert.match(m.els.chatEl.kids[0].className, /gd-greet/)
  assert.equal(m.els.chatEl.kids.length, 1)
  assert.equal(m.input.disabled, true); assert.equal(m.input.value, '')
  assert.deepEqual(m.state.quotes, []); assert.equal(m.state.frozenDropped, null)
  assert.notEqual(m.state.attachments, oldList); assert.equal(oldList.length, 0, 'old attachments cleared')
  assert.ok(m.calls.renderList >= 1, 'left tree redrawn without highlight')
  assert.equal(m.docRow(m.state.docs[0]).className, 'gd-doc', 'no active row')
  // 在跑的东西
  assert.deepEqual(m.calls.closedParked, [A]); assert.equal(parkedLive.closed, 1)
  assert.equal(m.state.verifyRun, null); assert.equal(m.calls.verifyLiveClosed, 1); assert.equal(m.state.verifyLive, null)
  assert.equal(ac.signal.aborted, true, 'derive-PPT cut off')
  assert.equal(m.calls.closeRewrite, 1)
  await new Promise(r => setTimeout(r, 80)) // verify timer would throw if still armed
  // 提示与列表
  assert.deepEqual(m.calls.notify, [['已删除《甲稿》', 'success']])
  assert.equal(m.calls.loadList, 1)
  // 切回同一 id：openDoc 的 swapComposer('', id) 与 openChat 的 chats.take 都拿不到旧东西
  const back = m.state.composers.switch('', A, '', new AttachmentList())
  assert.deepEqual([back.text, back.list.length, back.quotes], ['', 0, []])
  assert.equal(m.state.composers.peek(A), null)
  assert.equal(m.state.chats.take(A, 'hermes', 's-h').hit, null)
})

test('#54 page: deleting another doc leaves the open one alone; only that doc is forgotten', async () => {
  const m = page()
  const B = '2026-12-01-B'
  m.state.composers.record(B, '乙稿草稿', new AttachmentList())
  m.state.chats.park({ docId: B, agent: 'ekko', sid: 's', nodes: [], running: false, live: null })
  m.state.verifyRun = { id: '2026-12-01-A', running: true }
  await m.deleteDoc(m.state.docs[1])
  assert.equal(m.state.id, '2026-12-01-A')
  assert.equal(m.calls.destroyed, 0); assert.equal(m.calls.closeLive, 0)
  assert.equal(m.input.value, '甲稿没发的话'); assert.equal(m.input.disabled, false)
  assert.equal(m.state.composers.peek('2026-12-01-A').text, '甲稿没发的话')
  assert.equal(m.state.composers.peek(B), null)
  assert.equal(m.state.chats.size, 0)
  assert.deepEqual(m.state.verifyRun, { id: '2026-12-01-A', running: true }, 'other doc\'s verify run untouched')
  assert.equal(m.calls.loadList, 1)
})

test('#54 page: a failed delete changes nothing on the page and does not refresh the list', async () => {
  const m = page({ rpc: async () => { throw new Error('internal_error: 删除稿件失败（出错原因已记入插件日志）') } })
  m.state.chats.park({ docId: '2026-12-01-A', agent: 'x', sid: 's', nodes: [], running: false, live: null })
  await m.deleteDoc(m.state.docs[0])
  assert.equal(m.state.id, '2026-12-01-A')
  assert.equal(m.calls.destroyed, 0)
  assert.equal(m.state.composers.peek('2026-12-01-A').text, '甲稿没发的话')
  assert.equal(m.state.chats.size, 1)
  assert.equal(m.calls.loadList, 0, 'list not refreshed')
  assert.equal(m.calls.notify.length, 1); assert.equal(m.calls.notify[0][1], 'error'); assert.match(m.calls.notify[0][0], /^删除失败：.*删除稿件失败/)
  assert.equal(m.state.deleting, false, 'can try again')
})

test('#54 page: a second click while a delete is in flight is ignored; an active search is re-run after delete', async () => {
  let release
  const m = page({ rpc: () => new Promise(r => { release = () => r({ ok: true, id: '2026-12-01-B', title: '乙稿', commit: 'c' }) }) })
  m.state.search = { q: 'x' }
  const p1 = m.deleteDoc(m.state.docs[1])
  await new Promise(r => setImmediate(r))
  await m.deleteDoc(m.state.docs[1])
  assert.equal(m.calls.confirm.length, 1)
  release(); await p1
  assert.equal(m.calls.rpc.length, 1)
  assert.equal(m.calls.runSearch, 1)
})

test('#54 page: a doc.updated reason=delete from another page forgets the doc and resets when it is the open one; the existing list refresh listener stays as is', () => {
  const reg = block("  // #54 别的页面（或本页）删了某篇", "  on('review.updated'")
  const handlers = []
  const seen = { forget: [], reset: 0, soon: 0 }
  const state = { id: 'A' }
  new Function('on', 'state', 'forgetDoc', 'resetToEmpty', 'loadListSoon', reg)((t, fn) => handlers.push([t, fn]), state, id => seen.forget.push(id), () => { seen.reset++; state.id = '' }, () => { seen.soon++ })
  assert.deepEqual(handlers.map(h => h[0]), ['doc.updated', 'doc.updated'], 'delete listener registered before the list one')
  const fire = d => handlers.forEach(([, fn]) => fn(d))
  fire({ doc_id: 'B', reason: 'delete', body_hash: '' })
  assert.deepEqual([seen.forget, seen.reset, seen.soon], [['B'], 0, 1])
  fire({ doc_id: 'A', reason: 'delete', body_hash: '' })
  assert.deepEqual([seen.forget, seen.reset, seen.soon], [['B', 'A'], 1, 2], 'open doc deleted elsewhere → empty state, list refreshed')
  fire({ doc_id: 'C', reason: 'save', body_hash: 'h' })
  assert.deepEqual([seen.forget.length, seen.reset], [2, 1], 'other reasons do not forget anything')
})
