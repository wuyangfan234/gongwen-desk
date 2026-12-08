// #28 新建稿起草后能定标题：
// 1. doc.rename 只改 meta.yaml 的 title 并提交（ID / 目录不变），导出 Word 文件名、稿库检索随之变化；
// 2. 起草角色（新建 / 起草阶段）的运行指令多第 9 条：首行一级标题「# 标题」、段落之间空一行；核实 / 润色 / 定稿没有；
// 3. 页面标题旁的「改标题」按钮：正文首行有「# 标题」时留空即用它。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { AsyncLocalStorage } from 'node:async_hooks'
import YAML from 'yaml'
import { bodyTitle, renamePrompt, renameTarget, DEFAULT_TITLE } from '../src/client/newdoc.mjs'
import { docIndexFile } from '../src/server/docindex.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply, chatInstructions, DRAFT_FORMAT_RULE } = await import(entry)
const clientSrc = readFileSync(new URL('../src/client/index.mjs', import.meta.url), 'utf8')

// #58 出件解释器自动探测（不再写死 /usr/bin/python3）
const { detectExportPython } = await import('../src/server/export.mjs')
const hasDocx = (await detectExportPython({ fresh: true })).ok

/** 宿主模型：RPC 内 ctx.signal / lifecycle 是调用级的（返回即 abort），出件等后台任务走插件级信号。 */
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gd-28-'))
  const data = await mkdtemp(join(tmpdir(), 'gd-28d-'))
  const rpc = new Map(), tools = new Map(), emitted = []
  const als = new AsyncLocalStorage()
  const ctx = {
    config: {}, log: { warn() {} },
    get signal() { return als.getStore()?.controller.signal },
    get lifecycle() { const sc = als.getStore(); return sc ? { add(fn) { sc.disposers.push(fn) } } : { add() {} } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn) } }, tools: { register(def) { tools.set(def.name, def) } } },
  }
  apply(ctx, { root, dataDir: data })
  const run = { identity: { userId: 1, profile: 'default' }, messages: { emit: (type, data) => emitted.push({ type, data }) }, host: { sessions: { create: async () => ({ session: { id: 'sess-28' } }) } } }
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
  /** 直接读稿库索引库的 docs 表（不经检索：检索前有增量同步，经检索验不出「改名即排队更新」）；touchDoc 不等结果，轮询最多 3 秒。 */
  const indexTitle = async (id, want) => {
    const { DatabaseSync } = await import('node:sqlite')
    let got
    for (let i = 0; i < 150; i++) {
      try { const db = new DatabaseSync(docIndexFile(data, root)); try { got = db.prepare('select title from docs where doc_id = ?').get(id)?.title } finally { db.close() } } catch { got = undefined }
      if (got === want) break
      await new Promise(r => setTimeout(r, 20))
    }
    return got
  }
  return { root, call, wait, git, emitted, indexTitle, done: async () => { await rm(root, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) } }
}

const blank = s => s.call('doc.create', { title: DEFAULT_TITLE, preset: 'blank', start_mode: 'brief', brief: '' })

test('#28 doc.rename: writes only meta.yaml title, one commit 「改标题：旧 → 新」, id and directory unchanged, page notified', async () => {
  const s = await setup()
  try {
    const { id } = await blank(s)
    const before = await s.call('doc.get', { id })
    const commits = Number(s.git('rev-list', '--count', 'HEAD').trim())
    s.emitted.length = 0
    const out = await s.call('doc.rename', { id, title: '  关于  动漫节联动的汇报 ' })
    assert.equal(out.status, 'renamed')
    assert.match(out.commit, /^[0-9a-f]{40}$/)
    assert.equal(out.meta.title, '关于 动漫节联动的汇报', 'trimmed, inner whitespace collapsed')
    assert.equal(out.meta.id, id, 'id unchanged')
    assert.equal(out.meta.path, before.meta.path, 'directory unchanged')
    assert.equal(Number(s.git('rev-list', '--count', 'HEAD').trim()), commits + 1, 'exactly one commit')
    assert.equal(s.git('log', '-1', '--format=%s').trim(), `改标题：${DEFAULT_TITLE} → 关于 动漫节联动的汇报`)
    assert.deepEqual(s.git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').map(p => p.split('/').pop()), ['meta.yaml'], 'only meta.yaml changed')
    const meta = YAML.parse(await readFile(join(before.meta.path, 'meta.yaml'), 'utf8'))
    assert.equal(meta.title, '关于 动漫节联动的汇报')
    assert.deepEqual(s.emitted.map(e => [e.type, e.data.doc_id, e.data.reason]), [['doc.updated', id, 'rename']])
    const after = await s.call('doc.get', { id })
    assert.equal(after.body_hash, before.body_hash, 'body untouched')
    assert.equal(after.meta.title, '关于 动漫节联动的汇报')
    assert.equal((await s.call('doc.list', { limit: 50 })).items.find(i => i.id === id).title, '关于 动漫节联动的汇报', 'list shows the new title')
    assert.equal((await s.call('doc.history', { id })).versions[0].note, `改标题：${DEFAULT_TITLE} → 关于 动漫节联动的汇报`)
  } finally { await s.done() }
})

test('#28 doc.rename: same title → unchanged, no commit, no event; blank → invalid_input; long title capped at 200', async () => {
  const s = await setup()
  try {
    const { id } = await blank(s)
    const head = s.git('rev-parse', 'HEAD').trim()
    const metaPath = join((await s.call('doc.get', { id })).meta.path, 'meta.yaml')
    const metaBytes = await readFile(metaPath, 'utf8')
    s.emitted.length = 0
    const same = await s.call('doc.rename', { id, title: ` ${DEFAULT_TITLE} ` })
    assert.deepEqual([same.status, same.commit, same.meta.title], ['unchanged', '', DEFAULT_TITLE])
    assert.equal(s.git('rev-parse', 'HEAD').trim(), head, 'no commit')
    assert.equal(await readFile(metaPath, 'utf8'), metaBytes, 'meta.yaml not rewritten (updated_at kept)')
    assert.deepEqual(s.emitted, [], 'no doc.updated')
    await assert.rejects(s.call('doc.rename', { id, title: '   ' }), /invalid_input|标题不能为空/)
    assert.equal(s.git('rev-parse', 'HEAD').trim(), head)
    const long = await s.call('doc.rename', { id, title: '长'.repeat(300) })
    assert.equal(long.meta.title.length, 200)
  } finally { await s.done() }
})

test('#28 doc.rename: frozen / archived drafts can be renamed — only meta.yaml changes; body, changes/, body_hash, gates and directory stay', async () => {
  const s = await setup()
  try {
    const body = '# 定稿\n\n甲。\n\n乙。\n'
    const { id } = await s.call('doc.create', { title: DEFAULT_TITLE, preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })
    await s.call('doc.freeze', { id })
    const dir = (await s.call('doc.get', { id })).meta.path
    const snap = async () => {
      const doc = await s.call('doc.get', { id })
      const meta = YAML.parse(await readFile(join(dir, 'meta.yaml'), 'utf8'))
      const { title, updated_at, ...rest } = meta
      return { body: await readFile(join(dir, 'draft.md'), 'utf8'), body_hash: doc.body_hash, stage: doc.meta.stage, path: doc.meta.path, rest, changes: s.git('ls-files', '-s', '--', join(dir, 'changes')) }
    }
    for (const [stage, next] of [['frozen', '关于动漫节的汇报'], ['archived', '关于动漫节的汇报（归档）']]) {
      if (stage === 'archived') await s.call('doc.archive', { id })
      const before = await snap()
      const head = s.git('rev-parse', 'HEAD').trim()
      const prev = (await s.call('doc.get', { id })).meta.title
      const out = await s.call('doc.rename', { id, title: next })
      assert.deepEqual([out.status, out.meta.title, out.meta.stage, out.meta.id], ['renamed', next, stage, id], stage)
      assert.equal(s.git('rev-list', '--count', `${head}..HEAD`).trim(), '1', `${stage}: exactly one commit`)
      assert.equal(s.git('log', '-1', '--format=%s').trim(), `改标题：${prev} → ${next}`)
      assert.deepEqual(s.git('diff', '--name-only', head, 'HEAD').trim().split('\n').map(p => p.split('/').pop()), ['meta.yaml'], `${stage}: only meta.yaml`)
      assert.deepEqual(await snap(), before, `${stage}: body, body_hash, stage, directory, gates/frozen/archived records and changes/ unchanged`)
      assert.equal(before.body, body)
    }
    // 冻结记录仍对得上（冻结后正文没动，另起新稿照常可用）
    assert.equal((await s.call('doc.fork', { id })).from, id)
  } finally { await s.done() }
})

test('#28 rename keeps earlier exports: out/<旧标题>.docx stays, re-export makes out/<新标题>.docx (frozen draft)', { skip: hasDocx ? false : '本机没有可用于出件的 Python' }, async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: DEFAULT_TITLE, preset: 'blank', start_mode: 'import', import_markdown: '# 关于动漫节的汇报\n\n第一段。\n\n第二段。\n', import_name: 'a.md' })
    await s.call('doc.freeze', { id })
    const dir = (await s.call('doc.get', { id })).meta.path
    const first = await s.wait((await s.call('export.docx', { id })).task)
    assert.equal(first.export.name, `${DEFAULT_TITLE}.docx`)
    const oldBytes = await readFile(join(dir, 'out', `${DEFAULT_TITLE}.docx`))
    await s.call('doc.rename', { id, title: '关于动漫节的汇报' })
    const second = await s.wait((await s.call('export.docx', { id })).task)
    assert.equal(second.state, 'done', second.error)
    assert.equal(second.export.name, '关于动漫节的汇报.docx')
    assert.equal(second.export.verify.fail, 0, JSON.stringify(second.export.verify.failed_items))
    assert.ok(existsSync(join(dir, 'out', '关于动漫节的汇报.docx')), 'new file')
    assert.deepEqual(await readFile(join(dir, 'out', `${DEFAULT_TITLE}.docx`)), oldBytes, 'old export kept byte for byte')
  } finally { await s.done() }
})

test('#28 doc.rename: the draft index is updated on rename (read directly, before any search) and doc.search shows the new title', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: DEFAULT_TITLE, preset: 'blank', start_mode: 'import', import_markdown: '# 动漫节联动\n\n检票通道二十四条。\n', import_name: 'a.md' })
    assert.equal(await s.indexTitle(id, DEFAULT_TITLE), DEFAULT_TITLE, 'create queues the index update')
    await s.call('doc.rename', { id, title: '改名后先看索引' })
    assert.equal(await s.indexTitle(id, '改名后先看索引'), '改名后先看索引', 'rename queues the index update (no search in between)')
    await s.call('doc.rename', { id, title: '动漫节联动汇报' })
    assert.equal((await s.call('doc.search', { q: '检票通道' })).hits.find(h => h.doc_id === id)?.title, '动漫节联动汇报')
  } finally { await s.done() }
})

test('#28 export file name follows the renamed title', { skip: hasDocx ? false : '本机没有可用于出件的 Python' }, async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: DEFAULT_TITLE, preset: 'blank', start_mode: 'import', import_markdown: '# 关于动漫节的汇报\n\n第一段。\n\n第二段。\n', import_name: 'a.md' })
    const first = await s.wait((await s.call('export.docx', { id })).task)
    assert.equal(first.export.name, `${DEFAULT_TITLE}.docx`)
    await s.call('doc.rename', { id, title: '关于动漫节的汇报' })
    const second = await s.wait((await s.call('export.docx', { id })).task)
    assert.equal(second.state, 'done', second.error)
    assert.equal(second.export.name, '关于动漫节的汇报.docx')
    assert.equal(second.export.file, 'out/关于动漫节的汇报.docx')
    assert.equal(second.export.verify.fail, 0, JSON.stringify(second.export.verify.failed_items))
  } finally { await s.done() }
})

test('#28 drafting role instructions require a first-line # title and a blank line between paragraphs; other roles do not', () => {
  for (const stage of ['new', 'draft']) {
    const text = chatInstructions({ id: 'x', title: 't', stage, brief: '' }, { label: '起草', permission: 'propose' })
    const rule9 = text.split('\n').find(l => l.startsWith('9. '))
    assert.ok(rule9, `${stage}: rule 9 present`)
    assert.equal(rule9, `9. ${DRAFT_FORMAT_RULE}`)
    assert.match(rule9, /正文第一行写成一级标题「# 标题」/)
    assert.match(rule9, /全文只有这一行用一个 #/)
    assert.match(rule9, /段落之间空一行/)
    assert.match(rule9, /两个换行/)
    assert.match(rule9, /## 一、/, 'section headings map to ## so the export keeps one title')
  }
  for (const stage of ['verify', 'polish', 'frozen', 'archived']) {
    const text = chatInstructions({ id: 'x', title: 't', stage, brief: '' })
    assert.ok(!text.includes(DRAFT_FORMAT_RULE), `${stage}: no drafting format rule`)
    assert.doesNotMatch(text, /^9\. /m, `${stage}: no rule 9`)
  }
})

test('#28 chat.prepare on a new blank draft carries the drafting format rule to the host run', async () => {
  const s = await setup()
  try {
    const { id } = await blank(s)
    const prep = await s.call('chat.prepare', { id })
    assert.ok(prep.instructions.includes(`9. ${DRAFT_FORMAT_RULE}`))
  } finally { await s.done() }
})

test('#28 bodyTitle: only a level-1 heading on the first non-empty line counts', () => {
  assert.equal(bodyTitle('# 关于动漫节的汇报\n\n正文。'), '关于动漫节的汇报')
  assert.equal(bodyTitle('\n\n#   关于  汇报  #\n'), '关于 汇报', 'closing #s and extra spaces dropped')
  assert.equal(bodyTitle('## 一、基本情况\n'), '', '## is a section heading, not the title')
  assert.equal(bodyTitle('正文第一段。\n\n# 迟到的标题'), '', 'title must be the first non-empty line, like the export')
  assert.equal(bodyTitle('#没有空格'), '')
  assert.equal(bodyTitle(''), '')
  assert.equal(bodyTitle(`# ${'长'.repeat(250)}`).length, 200)
})

test('#28 renamePrompt / renameTarget: blank input uses the body title when it differs, otherwise means no change', () => {
  const p = renamePrompt(DEFAULT_TITLE, '# 关于动漫节的汇报\n\n正文。')
  assert.equal(p.fallback, '关于动漫节的汇报')
  assert.match(p.message, /现为「未命名稿」/)
  assert.match(p.message, /留空则用正文标题「关于动漫节的汇报」/)
  assert.match(p.message, /导出 Word 的文件名随标题变/)
  const same = renamePrompt('关于动漫节的汇报', '# 关于动漫节的汇报\n')
  assert.equal(same.fallback, '', 'body title equals the current title: nothing to suggest')
  assert.match(same.message, /留空则不改/)
  assert.equal(renamePrompt('x', '正文。').fallback, '')
  assert.equal(renameTarget(null, '建议'), '', 'cancel never renames')
  assert.equal(renameTarget(undefined, '建议'), '')
  assert.equal(renameTarget('', '建议'), '建议')
  assert.equal(renameTarget('   ', '建议'), '建议')
  assert.equal(renameTarget(' 新  标题 ', '建议'), '新 标题', 'typed text wins')
  assert.equal(renameTarget('', ''), '')
})

test('#28 page: 改标题 button sits next to the title, shown on frozen/archived drafts too, calls doc.rename and refreshes', () => {
  assert.match(clientSrc, /h\('div', \{ class: 'gd-doc-id' \}, titleEl, renameBtn, stageTag/)
  assert.match(clientSrc, /const renameBtn = iconBtn\('pen', '改标题', \{[^}]*'data-act': 'rename'/)
  const header = clientSrc.slice(clientSrc.indexOf('  function renderHeader() {'), clientSrc.indexOf('  async function renderPaper() {'))
  assert.match(header, /renameBtn\.style\.display = ''\n/, 'shown on every stage, frozen / archived included')
  assert.doesNotMatch(header, /renameBtn\.style\.display = frozen/)
  assert.match(header, /titleEl\.title = m\.title/, 'full title on hover (the toolbar truncates it)')
  const fn = clientSrc.slice(clientSrc.indexOf('  async function renameDoc() {'), clientSrc.indexOf('  async function fork() {'))
  assert.ok(fn.length > 100, 'renameDoc slice found')
  assert.match(fn, /renamePrompt\(m\.title, state\.paper && state\.dirty \? state\.paper\.getMarkdown\(\) : state\.doc\.body\)/, 'suggests from the latest (unsaved) body')
  assert.match(fn, /renameTarget\(await ctx\.ui\.prompt\?\.\(message\), fallback\)/)
  assert.match(fn, /if \(!title \|\| state\.id !== m\.id\) return/, 'cancel / blank without suggestion / switched draft → no RPC')
  const saveAt = fn.indexOf('if (state.dirty) await save()')
  const callAt = fn.indexOf("ctx.rpc.call('doc.rename', { id: m.id, title })")
  assert.ok(saveAt > 0 && callAt > saveAt, 'unsaved body is saved first, then renamed')
  assert.ok(fn.indexOf('await loadList()') > callAt, 'list (and header label) refreshed after the rename')
  assert.ok(fn.indexOf('if (searchBox.value.trim()) runSearch()') > fn.indexOf('await loadList()'), 'search results re-run so they show the new title')
  assert.match(fn, /finally \{ state\.renaming = false; renderHeader\(\) \}/)
  assert.match(fn, /for \(const ref of chatEl\.querySelectorAll\('\.gd-greet \.gd-ref'\)\) \{ ref\.title = res\.meta\.title; const n = ref\.querySelector\('\.gd-ref-n'\); if \(n\) n\.textContent = res\.meta\.title \}/, 'chat greeting card shows the new title')
})
