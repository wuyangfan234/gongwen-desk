// #11 chat attachments: host upload, content blocks, doc.attach fallback.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  ATTACH_ACCEPT, ATTACH_MAX_BYTES, FALLBACK_MAX_BYTES, UPLOAD_URL,
  rejectReason, formatSize, uploadHeaders, uploadToHost, buildRunInput, fallbackNote, prepareRunInput, AttachmentList, needsConvert, CONVERT_EXTS,
} from '../src/client/attach.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply, chatInstructions } = await import(entry)
const { ATTACH_CONVERT_EXTS } = await import('../src/server/repo.mjs')

const file = (name, type, size = 3) => new File([new Uint8Array(size)], name, { type })
const store = data => ({ getItem: k => (k in data ? data[k] : null) })

test('attachment picker accepts images and the listed office/text types only, up to 50MB', () => {
  assert.equal(ATTACH_ACCEPT, 'image/*,.docx,.doc,.pdf,.md,.txt,.xlsx,.pptx,.rtf,.odt')
  assert.equal(ATTACH_MAX_BYTES, 52428800)
  assert.equal(rejectReason(file('图.png', 'image/png')), '')
  assert.equal(rejectReason(file('稿.DOCX', '')), '')
  assert.match(rejectReason(file('a.exe', 'application/octet-stream')), /类型不支持/)
  assert.match(rejectReason({ name: 'big.pdf', type: 'application/pdf', size: ATTACH_MAX_BYTES + 1 }), /50MB/)
  assert.equal(rejectReason({ name: 'ok.pdf', type: 'application/pdf', size: ATTACH_MAX_BYTES }), '')
  assert.match(rejectReason(file('e.txt', 'text/plain', 0)), /空文件/)
  assert.equal(formatSize(812), '812 B')
  assert.equal(formatSize(3482), '3.4 KB')
  assert.equal(formatSize(12 * 1024 * 1024), '12.0 MB')
})

test('host upload: one multipart POST to /api/studio/uploads with the host key and profile, returns authorised paths', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return new Response(JSON.stringify({ files: [{ name: '图.png', path: '/host/uploads/aa.png' }, { name: '稿.pdf', path: '/host/uploads/bb.pdf' }] }), { status: 200 })
  }
  const files = [file('图.png', 'image/png'), file('稿.pdf', 'application/pdf')]
  const out = await uploadToHost(files, { fetchImpl, storage: store({ hermes_api_key: 'k1', hermes_active_profile_name: 'p-store' }), profile: 'p-ctx' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, UPLOAD_URL)
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(calls[0].init.headers, { Authorization: 'Bearer k1', 'X-Hermes-Profile': 'p-ctx' })
  const sent = calls[0].init.body.getAll('file')
  assert.deepEqual(sent.map(f => f.name), ['图.png', '稿.pdf'])
  assert.deepEqual(out, [{ name: '图.png', path: '/host/uploads/aa.png' }, { name: '稿.pdf', path: '/host/uploads/bb.pdf' }])
  // No context profile: fall back to the host's active profile in storage; no key → no Authorization.
  assert.deepEqual(uploadHeaders(store({ hermes_active_profile_name: 'p-store' }), ''), { 'X-Hermes-Profile': 'p-store' })
  assert.deepEqual(uploadHeaders({ getItem() { throw new Error('denied') } }, ''), {})
})

test('host upload failures throw so the caller falls back (non-2xx, network error, malformed reply)', async () => {
  const files = [file('a.png', 'image/png')]
  const storage = store({})
  await assert.rejects(uploadToHost(files, { storage, fetchImpl: async () => new Response(JSON.stringify({ error: 'File too large (max 50MB)' }), { status: 413 }) }), /HTTP 413 File too large/)
  await assert.rejects(uploadToHost(files, { storage, fetchImpl: async () => { throw new TypeError('Failed to fetch') } }), /Failed to fetch/)
  await assert.rejects(uploadToHost(files, { storage, fetchImpl: async () => new Response('{"files":[]}', { status: 200 }) }), /返回格式不对/)
  await assert.rejects(uploadToHost(files, { storage, fetchImpl: async () => new Response('{"files":[{"name":"a.png"}]}', { status: 200 }) }), /返回格式不对/)
})

test('run input: plain string without attachments, host content blocks with them (image vs file, host path, media_type)', () => {
  const plain = buildRunInput('把第二段改简洁', [])
  assert.equal(typeof plain, 'string')
  assert.equal(plain, '把第二段改简洁')
  const files = [file('图.png', 'image/png'), file('表.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), file('记.md', '')]
  const up = [{ name: '图.png', path: '/u/1.png' }, { name: '表.xlsx', path: '/u/2.xlsx' }, { name: '记.md', path: '/u/3.md' }]
  assert.deepEqual(buildRunInput('看附件', files, up), [
    { type: 'text', text: '看附件' },
    { type: 'image', name: '图.png', path: '/u/1.png', media_type: 'image/png' },
    { type: 'file', name: '表.xlsx', path: '/u/2.xlsx', media_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    { type: 'file', name: '记.md', path: '/u/3.md' },
  ])
  // Attachments only: no empty text block.
  assert.deepEqual(buildRunInput('', [files[0]], [up[0]]), [{ type: 'image', name: '图.png', path: '/u/1.png', media_type: 'image/png' }])
  assert.equal(fallbackNote(['origin/图.png', 'origin/表.xlsx']), '附件已存入稿件目录：origin/图.png、origin/表.xlsx（模型可用工具读取）')
  assert.equal(fallbackNote(['origin/图.png'], '/drafts/docs/2026/12/x'), '附件已存入稿件目录：origin/图.png（模型可用工具读取）\n稿件目录：/drafts/docs/2026/12/x')
})

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gd-attach-'))
  const rpc = new Map()
  const ctx = {
    config: {}, log: { warn() {} }, lifecycle: { add() { return () => {} } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn) } }, tools: { register() {} } },
  }
  apply(ctx, { root })
  const run = { identity: { userId: 1, profile: 'default' }, messages: { emit() {} }, host: { sessions: { create: async () => ({ session: { id: 's' } }) } } }
  const call = (name, input) => rpc.get(name)(input, run)
  return { root, call, done: () => rm(root, { recursive: true, force: true }) }
}

test('doc.attach stores the file in the draft origin/ with one commit and leaves draft.md alone', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '附件稿', preset: 'blank', start_mode: 'import', import_markdown: '# 标题\n\n正文。\n', import_name: 'a.md' })
    const before = await s.call('doc.get', { id })
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    const res = await s.call('doc.attach', { id, name: 'C:\\fake\\现场 照片.PNG', media_base64: bytes.toString('base64') })
    assert.equal(res.path, 'origin/现场-照片.png')
    assert.match(res.commit, /^[0-9a-f]{40}$/)
    const dir = before.meta.path
    assert.deepEqual(await readFile(join(dir, res.path)), bytes)
    const again = await s.call('doc.attach', { id, name: '现场 照片.png', media_base64: bytes.toString('base64') })
    assert.equal(again.path, 'origin/现场-照片-2.png')
    const after = await s.call('doc.get', { id })
    assert.equal(after.body_hash, before.body_hash)
    const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { cwd: s.root, encoding: 'utf8' }).trim()
    assert.equal(git('log', '-1', '--format=%H'), again.commit)
    assert.equal(git('log', '-1', '--format=%s', res.commit), '附件：附件稿 ← 现场-照片.png')
    assert.deepEqual(git('show', '--name-only', '--format=', res.commit).split('\n'), [`docs/${id.slice(0, 4)}/${id.slice(5, 7)}/${id}/origin/现场-照片.png`])
    assert.equal(git('status', '--porcelain'), '')
  } finally { await s.done() }
})

test('doc.attach refuses frozen drafts, oversize and empty files, and unknown drafts', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '冻结附件', preset: 'blank', start_mode: 'import', import_markdown: '正文\n', import_name: 'a.md' })
    const big = Buffer.alloc(FALLBACK_MAX_BYTES + 1).toString('base64')
    assert.ok(big.length <= 1900000)
    await assert.rejects(s.call('doc.attach', { id, name: 'big.pdf', media_base64: big }), /too_large/)
    await assert.rejects(s.call('doc.attach', { id, name: 'x.txt', media_base64: '' }), /media_base64/)
    await assert.rejects(s.call('doc.attach', { id: '2026-01-01-不存在', name: 'x.txt', media_base64: 'YQ==' }), /not_found/)
    await s.call('doc.freeze', { id })
    await assert.rejects(s.call('doc.attach', { id, name: 'x.txt', media_base64: 'YQ==' }), /frozen: 附件未存入。定稿即冻结/)
  } finally { await s.done() }
})

test('shipped client bundle carries the composer attachment entry, the host upload call and the doc.attach fallback', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  assert.match(src, /'data-act': 'attach'/)
  assert.match(src, /accept: ATTACH_ACCEPT/)
  assert.match(src, /live\.run\(runInput,/)
  assert.match(src, /'doc\.attach'/)
  const dist = new URL('../dist/client.mjs', import.meta.url)
  if (!existsSync(dist)) return
  const bundle = await readFile(dist, 'utf8')
  for (const needle of ['/api/studio/uploads', 'doc.attach', 'image/*', '"pptx"', 'gd-chip', 'X-Hermes-Profile', 'hermes_api_key']) assert.ok(bundle.includes(needle), `dist/client.mjs lacks ${needle}`)
})

test('run instructions let the model read the files the user attached, and nothing else (host passes files by path)', () => {
  const text = chatInstructions({ id: '2026-12-02-x', title: 'x', stage: 'draft', brief: '' })
  const rule = text.split('\n').find(l => l.startsWith('8. '))
  assert.ok(rule, 'rule 8 missing')
  assert.match(rule, /read_file/)
  assert.match(rule, /附件已存入稿件目录/)
  assert.match(rule, /第 7 条的唯一例外/)
  assert.match(rule, /除此之外不读任何文件/)
  assert.match(rule, /不要再调用 view_image 或任何图片读取工具/)
  assert.match(rule, /读 \.md 那个/)
  // Rule 7 still bans the host bookkeeping tools.
  assert.match(text, /不要调用 list_session_tasks、update_session_tasks、update_plan/)
})

const commits = (root) => Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim())

for (const [label, fetchImpl] of [
  ['413', async () => new Response(JSON.stringify({ error: 'File too large (max 50MB)' }), { status: 413 })],
  ['network error', async () => { throw new TypeError('Failed to fetch') }],
]) {
  test(`send with attachment when host upload fails (${label}): goes through doc.attach, draft gets exactly one more commit, text carries the note`, async () => {
    const s = await setup()
    try {
      const { id } = await s.call('doc.create', { title: '回退稿', preset: 'blank', start_mode: 'import', import_markdown: '正文\n', import_name: 'a.md' })
      const dir = (await s.call('doc.get', { id })).meta.path
      const before = commits(s.root)
      const attachCalls = []
      const f = new File([new TextEncoder().encode('纪要内容')], '会议 纪要.txt', { type: 'text/plain' })
      const out = await prepareRunInput('请看附件', [f], {
        upload: list => uploadToHost(list, { fetchImpl, storage: store({}) }),
        attach: async file => { attachCalls.push(file.name); return s.call('doc.attach', { id, name: file.name, media_base64: Buffer.from(await file.arrayBuffer()).toString('base64') }) },
        dir,
      })
      assert.deepEqual(attachCalls, ['会议 纪要.txt'])
      assert.equal(commits(s.root), before + 1)
      assert.ok(out.fallbackError, 'fallbackError must carry the upload failure')
      assert.equal(typeof out.input, 'string')
      assert.equal(out.input, `附件已存入稿件目录：origin/会议-纪要.txt（模型可用工具读取）\n稿件目录：${dir}\n请看附件`)
      assert.equal(await readFile(join(dir, 'origin/会议-纪要.txt'), 'utf8'), '纪要内容')
    } finally { await s.done() }
  })
}

test('host upload OK: no doc.attach call, input is the content-block array; over-1.4MB fallback refuses before storing anything', async () => {
  let attached = 0
  const ok = await prepareRunInput('看图', [file('a.png', 'image/png')], { upload: async () => [{ name: 'a.png', path: '/u/a.png' }], attach: async () => { attached++ } })
  assert.equal(attached, 0)
  assert.equal(ok.fallbackError, null)
  assert.deepEqual(ok.input, [{ type: 'text', text: '看图' }, { type: 'image', name: 'a.png', path: '/u/a.png', media_type: 'image/png' }])
  const big = { name: '大表.xlsx', type: '', size: FALLBACK_MAX_BYTES + 1 }
  await assert.rejects(prepareRunInput('x', [file('小.txt', 'text/plain'), big], { upload: async () => { throw new Error('宿主上传失败：HTTP 500') }, attach: async () => { attached++; return { path: 'origin/x' } } }),
    /宿主上传失败：HTTP 500；「大表.xlsx」超过 1.4MB，也无法存入稿件目录。附件仍在输入区/)
  assert.equal(attached, 0, 'nothing is half-stored when one file cannot fall back')
})

test('attachment list revokes every object URL it created (remove, clear), and creates none for non-images', () => {
  const live = new Set()
  let n = 0
  const urls = { createObjectURL: () => { const u = `blob:test/${++n}`; live.add(u); return u }, revokeObjectURL: u => { assert.ok(live.delete(u), `revoked unknown or twice: ${u}`) } }
  const list = new AttachmentList(urls)
  list.add(file('a.png', 'image/png'))
  list.add(file('b.txt', 'text/plain'))
  list.add(file('c.jpg', 'image/jpeg'))
  assert.equal(n, 2, 'only images get a thumbnail URL')
  assert.equal(list.items[1].url, '')
  list.remove(0)
  assert.deepEqual([...live], ['blob:test/2'])
  assert.deepEqual(list.files.map(f => f.name), ['b.txt', 'c.jpg'])
  list.clear()
  assert.equal(live.size, 0, 'no URL left alive after clear')
  assert.equal(list.length, 0)
  list.clear()
})

test('page wires the list cleanup: remove, send success, frozen draft and unmount all release thumbnails', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  assert.match(src, /function removeAttachment\(i\) \{\n {4}state\.attachments\.remove\(i\)/)
  // #29：清的是发送锁定的那份列表（默认当前稿）
  assert.match(src, /function clearAttachments\(list = state\.attachments\) \{\n {4}list\.clear\(\)/)
  assert.match(src, /if \(files\.length\) clearAttachments\(atts\)/)
  // #29：定稿移出附件时先记下文件名再清（输入区明示，见 tests/composer.test.mjs）
  assert.match(src, /if \(frozen && state\.attachments\.length\) \{\n[^\n]*frozenDropped[^\n]*\n {6}clearAttachments\(\)/)
  assert.match(src, /removeEventListener\('keydown', onKey\)\n {4}clearAttachments\(\)/)
  assert.doesNotMatch(src, /URL\.(create|revoke)ObjectURL/, 'object URLs are only handled by AttachmentList')
})

// ---- #11 round 3: office documents are converted to Markdown (the model cannot read_file a .docx) ----
const SAMPLE_DOCX = new URL('./fixtures/attach-sample.docx', import.meta.url)
const SAMPLE_LINE = '请于十二月十日前完成消防通道清理，逾期由项目组书面说明。'
// #58 .docx 由内置转换处理（convert.mjs），不再要求本机装 anydoc，这几条用例不再按 anydoc 跳过。
const viaRpc = (s, id, calls) => async f => {
  calls.push(f.name)
  return s.call('doc.attach', { id, name: f.name, media_base64: Buffer.from(await f.arrayBuffer()).toString('base64') })
}

test('office types: client and server agree on which files are converted; images, .txt and .md are not', () => {
  assert.deepEqual(CONVERT_EXTS, ATTACH_CONVERT_EXTS)
  for (const n of ['a.docx', 'b.DOC', 'c.pdf', 'd.xlsx', 'e.pptx', 'f.rtf', 'g.odt']) assert.ok(needsConvert({ name: n, type: '' }), n)
  for (const f of [file('a.txt', 'text/plain'), file('b.md', ''), file('c.png', 'image/png')]) assert.equal(needsConvert(f), false, f.name)
})

test('.docx attachment goes through the conversion branch: origin/ gets the original and the .md in one commit, the model gets a string with the .md path', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '转换稿', preset: 'blank', start_mode: 'import', import_markdown: '正文\n', import_name: 'a.md' })
    const dir = (await s.call('doc.get', { id })).meta.path
    const before = commits(s.root)
    const uploads = [], attaches = []
    const docx = new File([await readFile(SAMPLE_DOCX)], '领导改稿.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
    const out = await prepareRunInput('请逐字抄出附件第二句', [docx], { upload: async l => { uploads.push(l); return [] }, attach: viaRpc(s, id, attaches), dir })
    assert.equal(uploads.length, 0, 'office files never go up as a bare host file block')
    assert.deepEqual(attaches, ['领导改稿.docx'])
    assert.equal(commits(s.root), before + 1, 'original and .md land in one commit')
    const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { cwd: s.root, encoding: 'utf8' }).trim()
    const rel = `docs/${id.slice(0, 4)}/${id.slice(5, 7)}/${id}/origin`
    assert.deepEqual(git('show', '--name-only', '--format=', 'HEAD').split('\n').sort(), [`${rel}/领导改稿.docx`, `${rel}/领导改稿.docx.md`])
    assert.deepEqual(await readFile(join(dir, 'origin/领导改稿.docx')), await readFile(SAMPLE_DOCX))
    assert.match(await readFile(join(dir, 'origin/领导改稿.docx.md'), 'utf8'), new RegExp(SAMPLE_LINE))
    assert.equal(typeof out.input, 'string')
    assert.equal(out.input, `附件已存入稿件目录：origin/领导改稿.docx.md（由 领导改稿.docx 转换）\nMarkdown 路径：${dir}/origin/领导改稿.docx.md\n请逐字抄出附件第二句`)
    assert.deepEqual(out.notices, [])
  } finally { await s.done() }
})

test('conversion failure: original still archived and committed, the user and the model are told plainly the file cannot be read for now', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '坏件稿', preset: 'blank', start_mode: 'import', import_markdown: '正文\n', import_name: 'a.md' })
    const dir = (await s.call('doc.get', { id })).meta.path
    const before = commits(s.root)
    const broken = new File([new TextEncoder().encode('这不是一个 zip')], '坏件.docx', { type: '' })
    const out = await prepareRunInput('看附件', [broken], { upload: async () => [], attach: viaRpc(s, id, []), dir })
    assert.equal(commits(s.root), before + 1)
    assert.equal(await readFile(join(dir, 'origin/坏件.docx'), 'utf8'), '这不是一个 zip')
    assert.equal(existsSync(join(dir, 'origin/坏件.docx.md')), false)
    assert.equal(out.notices.length, 1)
    assert.match(out.notices[0], /^「坏件\.docx」这个文件我暂时读不了，已存进稿件目录 origin\/坏件\.docx（转换失败：/)
    assert.equal(typeof out.input, 'string')
    assert.ok(out.input.startsWith(out.notices[0]) && out.input.endsWith('\n看附件'))
    // Server side alone: empty conversion output also counts as a failure, original kept.
    const res = await s.call('doc.attach', { id, name: '空.pdf', media_base64: Buffer.from('%PDF-1.4').toString('base64') })
    assert.equal(res.path, 'origin/空.pdf')
    assert.equal(res.markdown, undefined)
    assert.ok(res.convert_error)
  } finally { await s.done() }
})

test('images, .txt and .md still go up to the host unconverted; png + docx sends a content-block array whose text carries the .md path', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '混合稿', preset: 'blank', start_mode: 'import', import_markdown: '正文\n', import_name: 'a.md' })
    const dir = (await s.call('doc.get', { id })).meta.path
    const plainFiles = [file('图.png', 'image/png'), file('记.txt', 'text/plain'), file('纲.md', '')]
    const uploads = [], attaches = []
    const upload = async l => { uploads.push(l.map(f => f.name)); return l.map((f, i) => ({ name: f.name, path: `/u/${i}-${f.name}` })) }
    const plainOut = await prepareRunInput('看', plainFiles, { upload, attach: viaRpc(s, id, attaches), dir })
    assert.deepEqual(uploads, [['图.png', '记.txt', '纲.md']])
    assert.deepEqual(attaches, [], 'no conversion for images/.txt/.md')
    assert.deepEqual(plainOut.input.map(b => b.type), ['text', 'image', 'file', 'file'])
    uploads.length = 0
    const docx = new File([await readFile(SAMPLE_DOCX)], '参考.docx', { type: '' })
    const mixed = await prepareRunInput('对照', [file('图.png', 'image/png'), docx], { upload, attach: viaRpc(s, id, attaches), dir })
    assert.deepEqual(uploads, [['图.png']])
    assert.deepEqual(attaches, ['参考.docx'])
    assert.deepEqual(mixed.input, [
      { type: 'text', text: `附件已存入稿件目录：origin/参考.docx.md（由 参考.docx 转换）\nMarkdown 路径：${dir}/origin/参考.docx.md\n对照` },
      { type: 'image', name: '图.png', path: '/u/0-图.png', media_type: 'image/png' },
    ])
  } finally { await s.done() }
})

test('office documents over 1.4MB cannot be converted: sent as a host file block with a notice, never silently', async () => {
  const big = { name: '年报.pdf', type: 'application/pdf', size: FALLBACK_MAX_BYTES + 1 }
  let attached = 0
  const out = await prepareRunInput('看年报', [big], { upload: async () => [{ name: '年报.pdf', path: '/u/nb.pdf' }], attach: async () => { attached++ } })
  assert.equal(attached, 0)
  assert.deepEqual(out.notices, ['「年报.pdf」超过 1.4MB，暂时转不了 Markdown，已按原件发给模型，模型可能读不了'])
  assert.deepEqual(out.input, [{ type: 'text', text: '看年报' }, { type: 'file', name: '年报.pdf', path: '/u/nb.pdf', media_type: 'application/pdf' }])
})
