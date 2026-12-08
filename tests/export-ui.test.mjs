// #20「导出 Word」：纯逻辑（export.mjs）单测 + 页面接线的源码断言（index.mjs 依赖 DOM，node 下加载不了）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { exportBlocked, exportTitle, runExport, exportSummary, base64Bytes, saveBlob, DOCX_MIME, EXPORT_MAX_POLLS } from '../src/client/export.mjs'

const doc = (stage, body = '# 标题\n\n正文。\n') => ({ meta: { id: 'x', stage }, body })
const result = (over = {}) => ({
  doc_id: 'x', name: '动漫节汇报.docx', file: 'out/动漫节汇报.docx', path: '/r/docs/out/动漫节汇报.docx', bytes: 40000, sha256: 'a'.repeat(64),
  notes: 'out/写作说明.md', check: 'out/校验.json', preset: '', stage: 'frozen', draft: false, commit: 'c', downloadable: true,
  verify: { ok: true, total: 40, pass: 38, warn: 2, fail: 0, failed_items: [], warn_items: [], chars: { md: 100, docx: 100 } }, warnings: [], ...over,
})

test('export button: disabled without a doc / empty body / while exporting; enabled for frozen AND unfrozen drafts', () => {
  assert.match(exportBlocked(null), /先在左侧打开/)
  assert.match(exportBlocked(doc('frozen', '  \n')), /正文为空/)
  assert.match(exportBlocked(doc('frozen'), { exporting: true }), /正在导出/)
  for (const stage of ['new', 'draft', 'verify', 'polish', 'frozen', 'archived']) assert.equal(exportBlocked(doc(stage)), '', stage)
  assert.match(exportTitle(doc('draft')), /尚未定稿，导出为过程稿/)
  assert.doesNotMatch(exportTitle(doc('frozen')), /过程稿/)
  assert.match(exportTitle(null), /先在左侧打开/)
})

test('runExport: starts export.docx, polls task.get, returns the export result', async () => {
  const calls = []
  let n = 0
  const ctx = { rpc: { call: async (name, input) => {
    calls.push([name, input])
    if (name === 'export.docx') return { task: 't1', stage: 'draft', draft: true }
    n++
    return n < 3 ? { task: 't1', state: 'running', doc_id: 'x', error: '' } : { task: 't1', state: 'done', doc_id: 'x', error: '', kind: 'export', export: result({ draft: true }) }
  } } }
  let started
  const res = await runExport(ctx, 'x', { sleep: async () => {}, onStart: s => { started = s } })
  assert.equal(res.draft, true)
  assert.deepEqual(started, { task: 't1', stage: 'draft', draft: true })
  assert.deepEqual(calls[0], ['export.docx', { id: 'x' }])
  assert.deepEqual(calls.slice(1).map(c => c[0]), ['task.get', 'task.get', 'task.get'])
  assert.deepEqual(calls[1][1], { task: 't1' })
})

test('runExport: failure, lost task and timeout surface as errors with the server wording', async () => {
  const mk = state => ({ rpc: { call: async name => (name === 'export.docx' ? { task: 't', stage: 'frozen', draft: false } : { task: 't', state, doc_id: 'x', error: state === 'failed' ? 'export_failed: 图片路径不允许用 ../ 跳出稿件目录' : '' }) } })
  await assert.rejects(runExport(mk('failed'), 'x', { sleep: async () => {} }), /不允许用 \.\.\//)
  await assert.rejects(runExport(mk('unknown'), 'x', { sleep: async () => {} }), /任务丢失/)
  let polls = 0
  const slow = { rpc: { call: async name => { if (name === 'task.get') polls++; return name === 'export.docx' ? { task: 't', stage: 'frozen', draft: false } : { task: 't', state: 'running', doc_id: 'x', error: '' } } } }
  await assert.rejects(runExport(slow, 'x', { sleep: async () => {} }), /超时/)
  assert.equal(polls, EXPORT_MAX_POLLS)
  assert.equal(await runExport(slow, 'x', { sleep: async () => {}, isDisposed: () => true }), null, 'stops quietly after unmount')
})

test('exportSummary: path, PASS/WARN/FAIL, notes path, draft note, oversize hint', () => {
  const ok = exportSummary(result())
  assert.equal(ok.head, '已导出到 out/动漫节汇报.docx')
  assert.equal(ok.lines[0], 'XML 校验 PASS 38 / WARN 2 / FAIL 0')
  assert.equal(ok.lines[1], '写作说明：out/写作说明.md')
  assert.equal(ok.level, 'success')
  const draft = exportSummary(result({ draft: true, downloadable: false, verify: { ...result().verify, fail: 1, pass: 37 } }))
  assert.match(draft.head, /过程稿，尚未定稿/)
  assert.equal(draft.level, 'error')
  assert.ok(draft.lines.some(l => l.includes('/r/docs/out/动漫节汇报.docx')), 'oversize result points to the folder')
})

test('download: base64 decodes to the exact bytes; saveBlob clicks an <a download> with the docx MIME', () => {
  const bytes = Buffer.from([0x50, 0x4b, 3, 4, 0, 255, 128])
  assert.deepEqual(Buffer.from(base64Bytes(bytes.toString('base64'), b => Buffer.from(b, 'base64').toString('latin1'))), bytes)
  const made = []
  let clicked = null
  const fakeDoc = { body: { append: el => made.push(el) }, createElement: tag => ({ tag, style: {}, click() { clicked = this }, remove() {} }) }
  const URLImpl = { createObjectURL: blob => { made.push(blob); return 'blob:1' }, revokeObjectURL() {} }
  class BlobImpl { constructor(parts, opts) { this.parts = parts; this.type = opts.type } }
  assert.equal(saveBlob(fakeDoc, '动漫节汇报.docx', bytes, { URLImpl, BlobImpl }), '动漫节汇报.docx')
  assert.equal(clicked.download, '动漫节汇报.docx')
  assert.equal(clicked.href, 'blob:1')
  assert.equal(made[0].type, DOCX_MIME)
})

test('page wiring: 导出 Word button sits in the toolbar next to 定稿/另起新稿 and is refreshed from renderHeader', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  // #26 定稿之后多了「归档 / 设为范文 / 派生 PPT」三个按钮，夹在定稿与另起新稿之间（导出 Word 位置不变）。
  // #39 齿轮「设置」接在最右（另起新稿之后），其余顺序不变。
  assert.match(src, /h\('div', \{ class: 'gd-tools' \}, panelBtn, exportSlot, freezeBtn, archiveBtn, sampleBtn, pptBtn, forkBtn, settingsBtn\)/)
  assert.match(src, /'data-act': 'export'/)
  // Not frozen-only: the button is never hidden by stage, only disabled through exportBlocked.
  assert.doesNotMatch(src, /exportBtn\.style\.display/)
  assert.doesNotMatch(src, /exportSlot\.style\.display/)
  const header = src.slice(src.indexOf('  function renderHeader()'), src.indexOf('  async function renderPaper()'))
  assert.match(header, /renderExportBtn\(\)/, 'stage changes (freeze/fork) refresh the button')
  const fn = src.slice(src.indexOf('  async function exportDoc()'), src.indexOf('  function renderExport('))
  assert.match(fn, /if \(state\.dirty\) await save\(\)/, 'unsaved edits are saved before export')
  assert.match(fn, /runExport\(ctx, id/)
  assert.match(fn, /export\.download/)
  assert.match(fn, /saveBlob\(/)
  assert.match(fn, /if \(state\.id === id\)/, 'a result never lands on another open draft')
  assert.match(fn, /finally \{ state\.exporting = false; renderExportBtn\(\) \}/)
  assert.doesNotMatch(fn, /ctx\.ui\.confirm/, 'no blocking confirm for 过程稿; only a notice')
  const icons = await readFile(new URL('../src/client/ui/icons.mjs', import.meta.url), 'utf8')
  assert.match(icons, /^ {2}download: S\(/m)
})
