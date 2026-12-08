import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_TITLE, IMPORT_ACCEPT, IMPORT_MAX_BYTES, blankDocParams, importPlan, isUntitled } from '../src/client/newdoc.mjs'

test('blank doc params: default title, brief start, empty brief, no required fields', () => {
  assert.equal(DEFAULT_TITLE, '未命名稿')
  assert.deepEqual(blankDocParams(), { title: '未命名稿', preset: 'blank', start_mode: 'brief', brief: '' })
})

test('untitled mark only for the default title', () => {
  assert.equal(isUntitled('未命名稿'), true)
  assert.equal(isUntitled(' 未命名稿 '), true)
  assert.equal(isUntitled('关于展会的请示'), false)
  assert.equal(isUntitled(''), false)
})

test('import plan routes text files to doc.create and office files to import_file', () => {
  assert.deepEqual(importPlan({ name: '提纲.md', size: 10 }), { kind: 'text', title: '提纲', name: '提纲.md' })
  assert.deepEqual(importPlan({ name: 'a.TXT', size: 5e6 }), { kind: 'text', title: 'a', name: 'a.TXT' })
  assert.deepEqual(importPlan({ name: '请示.docx', size: 1000 }), { kind: 'office', title: '请示', name: '请示.docx' })
  assert.equal(importPlan({ name: '.md', size: 1 }).title, '未命名稿')
  assert.throws(() => importPlan({ name: 'big.pdf', size: IMPORT_MAX_BYTES + 1 }), /1\.4MB/)
  assert.throws(() => importPlan(undefined), /请选择文档/)
  for (const ext of ['.md', '.txt', '.docx', '.pdf']) assert.ok(IMPORT_ACCEPT.split(',').includes(ext))
})

test('client source: no create form, no required title/brief, no auto-send on create', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  for (const gone of ['toggleForm', 'createDoc', 'gd-form', '请填写标题', '请填写需求', '请按以下需求起草初稿']) assert.ok(!src.includes(gone), `still contains ${gone}`)
  const body = src.slice(src.indexOf('async function createBlank'), src.indexOf('async function importDoc'))
  // #23 新建按左栏「文体」下拉所选（默认空白）；仍是一点即建、不弹表单。
  assert.ok(body.includes("ctx.rpc.call('doc.create', blankDocParams(presetSel.value || 'blank'))"))
  assert.ok(!/\bsend\(|chat\.prepare|sessions\./.test(body), 'blank create must not send or touch the model')
  assert.ok(body.includes('input.focus()'))
  assert.ok(src.includes("'data-act': 'import'"))
  const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  assert.ok(!css.includes('.gd-form'), 'dead create-form styles removed')
  assert.match(css, /\.gd-list \.t\.untitled \{ color: var\(--gd-muted\); \}/)
})

test('server accepts the blank params: empty body, stage new, untitled duplicates get suffixes', async () => {
  const { DraftRepo } = await import('../src/server/repo.mjs')
  const dir = await mkdtemp(join(tmpdir(), 'gd-newdoc-'))
  try {
    const repo = new DraftRepo(dir)
    const a = await repo.create(blankDocParams())
    const b = await repo.create(blankDocParams())
    assert.notEqual(a.id, b.id)
    const doc = await repo.get(a.id)
    assert.equal(doc.body, '')
    assert.equal(doc.meta.stage, 'new')
    assert.equal(doc.meta.title, '未命名稿')
    assert.equal(doc.meta.brief, '')
  } finally { await rm(dir, { recursive: true, force: true }) }
})
