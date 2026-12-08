// 正文配图：图片存进本稿 assets/（asset.add / asset.list / asset.get），助手知道怎么引用（插图规则 + 随消息的路径说明），
// 稿纸上能显示（节点视图换地址，不改 Markdown），人能直接插（按钮 / 粘贴 / 拖放）。
// 服务端走 dist（存在时）走真 DraftRepo；纯模块直接测；页面接线按真源码切片跑。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { isImageFile, isAssetSrc, needsRecode, imageAlt, imageMarkdown, imagesNote, fitImage, AssetUrls, DOC_IMAGE_MAX } from '../src/client/images.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply, chatInstructions, imageRule } = await import(entry)
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const editorSrc = await readFile(new URL('../src/client/editor.mjs', import.meta.url), 'utf8')
const slice = (a, b, s = src) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, `slice markers: ${a} … ${b}`); return s.slice(i, j) }
const flush = () => new Promise(r => setTimeout(r, 0))

// 1×1 PNG / 最小 JPG、GIF、BMP 文件头
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9])
const b64 = buf => buf.toString('base64')

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gdimg-'))
  const rpc = new Map()
  const ctx = { config: {}, log: { warn() {}, info() {} }, extensions: { rpc: { register(n, f) { rpc.set(n, f) } }, tools: { register() {} } } }
  apply(ctx, { root })
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit() {} }, host: { sessions: { create: async () => ({ session: { id: 's' } }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const git = (...a) => execFileSync('git', a, { cwd: root }).toString().trim()
  const mk = async (body = '# 标题\n\n第一段。\n') => (await call('doc.create', { title: '配图稿', preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })).id
  return { root, call, git, mk, done: () => rm(root, { recursive: true, force: true }) }
}
const code = async p => { try { await p; return 'ok' } catch (e) { return e.code || e.message } }

// ---------- 服务端 ----------
test('asset.add: the image lands in this draft\'s assets/ with one commit; list and get read it back byte for byte', async () => {
  const s = await setup()
  try {
    const id = await s.mk()
    const n0 = Number(s.git('rev-list', '--count', 'HEAD'))
    const a = await s.call('asset.add', { id, name: '售罄截图.png', media_base64: b64(PNG) })
    assert.equal(a.path, 'assets/售罄截图.png')
    assert.equal(a.bytes, PNG.length)
    assert.equal(a.reused, false)
    assert.equal(Number(s.git('rev-list', '--count', 'HEAD')), n0 + 1)
    assert.equal(s.git('log', '-1', '--format=%s'), '图片：配图稿 ← 售罄截图.png')
    assert.deepEqual((await s.call('asset.list', { id })).assets, [{ path: 'assets/售罄截图.png', bytes: PNG.length }])
    const g = await s.call('asset.get', { id, path: a.path })
    assert.equal(g.media_type, 'image/png')
    assert.ok(Buffer.from(g.data_base64, 'base64').equals(PNG))
    assert.equal((await s.call('doc.get', { id })).body, '# 标题\n\n第一段。\n', 'the body is not touched')
    assert.equal(s.git('status', '--short'), '')
  } finally { await s.done() }
})

test('asset.add: same name + same bytes is reused (no file, no commit); same name + other bytes gets -2; the extension follows the real format', async () => {
  const s = await setup()
  try {
    const id = await s.mk()
    await s.call('asset.add', { id, name: 'a.png', media_base64: b64(PNG) })
    const head = s.git('rev-parse', 'HEAD')
    const again = await s.call('asset.add', { id, name: 'a.png', media_base64: b64(PNG) })
    assert.deepEqual([again.path, again.reused, again.commit], ['assets/a.png', true, ''])
    assert.equal(s.git('rev-parse', 'HEAD'), head)
    const other = await s.call('asset.add', { id, name: 'a.png', media_base64: b64(Buffer.concat([PNG, Buffer.from([0])])) })
    assert.equal(other.path, 'assets/a-2.png')
    assert.equal((await s.call('asset.add', { id, name: '其实是jpg.png', media_base64: b64(JPG) })).path, 'assets/其实是jpg.jpg', 'a JPG named .png is stored as .jpg (python-docx goes by content)')
    assert.equal((await s.call('asset.add', { id, name: 'x.JPEG', media_base64: b64(JPG) })).path, 'assets/x.jpeg')
    assert.equal((await s.call('asset.add', { id, name: '../../evil.png', media_base64: b64(PNG) })).path, 'assets/evil.png', 'only the last path segment is used')
  } finally { await s.done() }
})

test('asset.add refuses what cannot go into a Word file: not an image, empty, too large, frozen draft', async () => {
  const s = await setup()
  try {
    const id = await s.mk()
    assert.equal(await code(s.call('asset.add', { id, name: 'a.png', media_base64: b64(Buffer.from('<svg/>')) })), 'invalid_input')
    assert.equal(await code(s.call('asset.add', { id, name: 'a.webp', media_base64: b64(Buffer.from('RIFF0000WEBPVP8 ')) })), 'invalid_input')
    assert.equal(await code(s.call('asset.add', { id, name: 'big.png', media_base64: b64(Buffer.concat([PNG, Buffer.alloc(1400001)])) })), 'too_large')
    assert.deepEqual((await s.call('asset.list', { id })).assets, [])
    await s.call('doc.freeze', { id })
    assert.equal(await code(s.call('asset.add', { id, name: 'a.png', media_base64: b64(PNG) })), 'frozen')
  } finally { await s.done() }
})

test('asset.get only reads assets/<image> of this draft: no traversal, no other folders, no other file types', async () => {
  const s = await setup()
  try {
    const id = await s.mk()
    await s.call('asset.add', { id, name: 'a.png', media_base64: b64(PNG) })
    const dir = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
    await writeFile(join(dir, 'assets', 'note.txt'), 'x')
    await mkdir(join(dir, 'assets', 'sub'), { recursive: true })
    await writeFile(join(dir, 'assets', 'sub', 'b.png'), PNG)
    for (const path of ['assets/../draft.md', 'assets/../../x.png', 'draft.md', 'origin/a.png', 'assets/note.txt', 'assets/sub/b.png', '/etc/passwd.png', 'assets\\a.png']) {
      assert.equal(await code(s.call('asset.get', { id, path })), 'invalid_input', path)
    }
    assert.equal(await code(s.call('asset.get', { id, path: 'assets/none.png' })), 'not_found')
    assert.deepEqual((await s.call('asset.list', { id })).assets.map(a => a.path), ['assets/a.png'], 'non-images and sub-folders are not listed')
  } finally { await s.done() }
})

test('chat.prepare tells the assistant how to insert images and which ones this draft has — in both the tool and the no-tools instructions', async () => {
  const s = await setup()
  try {
    const id = await s.mk()
    const none = (await s.call('chat.prepare', { id, agent: 'hermes' })).instructions
    assert.ok(none.includes(`10. ${imageRule([])}`))
    assert.match(none, /本稿现有图片：还没有。/)
    assert.match(none, /不要说写作台插不了图/)
    await s.call('asset.add', { id, name: '售罄.png', media_base64: b64(PNG) })
    await s.call('asset.add', { id, name: '报道.jpg', media_base64: b64(JPG) })
    const some = (await s.call('chat.prepare', { id, agent: 'hermes' })).instructions
    assert.match(some, /本稿现有图片：assets\/售罄\.png、assets\/报道\.jpg。/)
    assert.match(some, /!\[图片说明\]\(assets\/文件名\)/)
    const nt = (await s.call('chat.prepare', { id, agent: 'hermes', no_tools: true })).instructions
    assert.ok(nt.includes(`8. ${imageRule(['assets/售罄.png', 'assets/报道.jpg'])}`))
    assert.ok(nt.indexOf('8. 插图') > 0 && nt.indexOf('8. 插图') < nt.lastIndexOf('【正文】（带段号）'), 'the rule sits with the rules, before the body')
    await s.call('doc.freeze', { id })
    assert.doesNotMatch((await s.call('chat.prepare', { id, agent: 'hermes' })).instructions, /插图：/, 'a frozen draft takes no changes, so no image rule')
  } finally { await s.done() }
})

test('chatInstructions without opts.images is unchanged (no image rule); an image line proposed by the assistant is accepted into the body as written', async () => {
  const meta = { id: 'd', title: 't', stage: 'draft', preset: 'blank' }
  assert.doesNotMatch(chatInstructions(meta, null), /插图：/)
  assert.doesNotMatch(chatInstructions(meta, null, { noTools: { body: 'x' } }), /插图：/)
  const s = await setup()
  try {
    const id = await s.mk('# 标题\n\n第一段。\n\n第二段。\n')
    await s.call('asset.add', { id, name: 'a.png', media_base64: b64(PNG) })
    const g = await s.call('doc.get', { id })
    const r = await s.call('change.adopt', { id, base_hash: g.body_hash, items: [{ para: 1, quote: '第一段。', after: '第一段。\n\n![图1 售罄情况](assets/a.png)', reason: '配图' }] })
    assert.equal(r.ok, true)
    await s.call('change.decide', { id, round: r.round, item_ids: ['c1'], decision: 'accept' })
    assert.equal((await s.call('doc.get', { id })).body, '# 标题\n\n第一段。\n\n![图1 售罄情况](assets/a.png)\n\n第二段。\n')
  } finally { await s.done() }
})

// ---------- 纯模块 ----------
const file = (name, type, size = 10) => ({ name, type, size })
test('images.mjs: what counts as an image, what can be referenced, what needs re-encoding, alt and markdown', () => {
  assert.deepEqual([file('a.png', 'image/png'), file('a.heic', ''), file('无后缀', 'image/webp'), file('a.pdf', 'application/pdf'), file('a.txt', '')].map(isImageFile), [true, true, true, false, false])
  for (const ok of ['assets/a.png', 'assets/图 1.JPG', 'assets/x.jpeg', 'assets/x.gif', 'assets/x.bmp']) assert.equal(isAssetSrc(ok), true, ok)
  for (const bad of ['a.png', 'assets/a.webp', 'assets/sub/a.png', 'assets/../a.png', 'https://x/a.png', '/abs/assets/a.png', 'origin/a.png', '', null]) assert.equal(isAssetSrc(bad), false, String(bad))
  assert.equal(needsRecode(file('a.png', 'image/png', DOC_IMAGE_MAX)), false)
  assert.equal(needsRecode(file('a.png', 'image/png', DOC_IMAGE_MAX + 1)), true)
  assert.equal(needsRecode(file('a.webp', 'image/webp')), true)
  assert.equal(needsRecode(file('image', 'image/png')), true, 'no extension: re-encode rather than guess')
  assert.equal(imageAlt('售罄[截图]\n.png'), '售罄 截图')
  assert.equal(imageAlt('.png'), '图片')
  assert.equal(imageMarkdown('assets/a.png', '图1 [a]'), '![图1  a](assets/a.png)')
})

test('imagesNote: paths the assistant can paste into a change; the original name is mentioned only when it differs', () => {
  assert.equal(imagesNote([]), '')
  assert.equal(imagesNote([{ path: 'assets/a.png', name: 'a.png' }, { path: 'assets/粘贴图片-1.jpg', name: 'IMG_0001.HEIC' }]),
    '图片已存入本稿：assets/a.png、assets/粘贴图片-1.jpg（原名 IMG_0001.HEIC）。要放进正文，在修改里让图片单独占一行，写成 ![图片说明](上面的路径)。')
})

test('fitImage: a fine image goes through untouched; a big or foreign one is shrunk to ≤ 2400 and re-encoded as jpg until it fits', async () => {
  const ok = file('a.png', 'image/png', 1000)
  assert.equal(await fitImage(ok, { decode: () => { throw new Error('not called') } }), ok)
  const sizes = []
  const render = async (bm, w, h) => { sizes.push([w, h]); return { size: sizes.length < 3 ? DOC_IMAGE_MAX + 1 : 500 } }
  const out = await fitImage(file('照片.heic', '', 9e6), { decode: async () => ({ width: 4800, height: 3600 }), render, make: (blob, name) => ({ blob, name }) })
  assert.deepEqual(sizes, [[2400, 1800], [1800, 1350], [1350, 1013]])
  assert.deepEqual([out.name, out.blob.size], ['照片.jpg', 500])
  const small = []
  await fitImage(file('s.webp', 'image/webp', 100), { decode: async () => ({ width: 300, height: 200 }), render: async (bm, w, h) => { small.push([w, h]); return { size: 1 } }, make: (b, n) => n })
  assert.deepEqual(small, [[300, 200]], 'small images are not enlarged')
  await assert.rejects(fitImage(file('坏.webp', 'image/webp'), { decode: async () => { throw new Error('x') }, render }), /浏览器打不开/)
  await assert.rejects(fitImage(file('巨.png', 'image/png', 9e6), { decode: async () => ({ width: 100, height: 100 }), render: async () => ({ size: DOC_IMAGE_MAX + 1 }) }), /仍超过 1\.3MB/)
})

test('AssetUrls: one read per image per draft, a failed read is not cached, a just-uploaded image is used as is, clear revokes everything', async () => {
  const loads = [], made = [], revoked = []
  const urls = { createObjectURL: b => { const u = `blob:${made.length}`; made.push(b); return u }, revokeObjectURL: u => revoked.push(u) }
  let fail = false
  const a = new AssetUrls({ load: async (id, path) => { loads.push(`${id}|${path}`); if (fail) throw new Error('nf'); return { path } }, urls, toBlob: res => res.path })
  assert.equal(await a.get('d1', 'assets/a.png'), 'blob:0')
  assert.equal(await a.get('d1', 'assets/a.png'), 'blob:0')
  assert.equal(await a.get('d2', 'assets/a.png'), 'blob:1', 'another draft with the same file name is another image')
  assert.deepEqual(loads, ['d1|assets/a.png', 'd2|assets/a.png'])
  assert.equal(await a.get('d1', 'https://x/a.png'), '', 'only assets/ paths are resolved')
  assert.equal(await a.get('', 'assets/a.png'), '')
  fail = true
  assert.equal(await a.get('d1', 'assets/late.png'), '')
  fail = false
  assert.equal(await a.get('d1', 'assets/late.png'), 'blob:2', 'the image arrived later: read again')
  assert.equal(a.put('d1', 'assets/new.png', 'BLOB'), 'blob:3')
  assert.equal(await a.get('d1', 'assets/new.png'), 'blob:3')
  assert.equal(loads.length, 4, 'put needs no read')
  a.clear(); await flush()
  assert.deepEqual(revoked.sort(), ['blob:0', 'blob:1', 'blob:2', 'blob:3'])
})

// ---------- 稿纸 ----------
function fakeDoc() {
  const mk = tag => { const cls = new Set(); const attrs = {}; return { tag, dataset: {}, classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) }, kids: [], append(k) { this.kids.push(k) }, removeAttribute(k) { delete this[k]; attrs[k] = undefined }, cls } }
  return { createElement: mk }
}
const viewOf = async () => new Function(`${slice('export function imageView(', 'export async function createPaper(', editorSrc).replace(/export function/g, 'function')}\nreturn { imageView, insertImageAt }`)()

test('paper image view: the Markdown path is swapped for a displayable address; the node itself (what gets saved) is never changed', async () => {
  const { imageView } = await viewOf()
  const asked = []
  const type = {}
  const node = { type, attrs: { src: 'assets/a.png', alt: '图1 售罄' } }
  const v = imageView(async s => { asked.push(s); return s === 'assets/a.png' ? 'blob:a' : '' }, fakeDoc())(node)
  assert.equal(v.dom.className, 'gd-img')
  assert.equal(v.dom.contentEditable, 'false')
  assert.ok(v.dom.cls.has('loading'))
  await flush()
  const img = v.dom.kids[0]
  assert.deepEqual([img.src, img.alt, v.dom.title, v.dom.cls.has('loading'), v.dom.cls.has('missing')], ['blob:a', '图1 售罄', '图1 售罄', false, false])
  assert.deepEqual(node.attrs, { src: 'assets/a.png', alt: '图1 售罄' })
  assert.equal(v.ignoreMutation(), true)
  // 同一个节点属性没变：不重新取图
  assert.equal(v.update({ type, attrs: { src: 'assets/a.png', alt: '图1 售罄' } }), true)
  assert.equal(asked.length, 1)
  // 换了一张不存在的图：画成「图片找不到」，不留旧图
  assert.equal(v.update({ type, attrs: { src: 'assets/none.png', alt: '' } }), true)
  await flush()
  assert.ok(v.dom.cls.has('missing'))
  assert.equal(v.dom.dataset.note, '图片找不到：assets/none.png')
  assert.equal(img.src, undefined)
  assert.equal(v.update({ type: {}, attrs: {} }), false, 'another node type is not ours to update')
})

test('paper image view: a slow read that finishes after the node changed does not paint the old picture over the new one', async () => {
  const { imageView } = await viewOf()
  const gates = {}
  const type = {}
  const v = imageView(s => new Promise(r => { gates[s] = r }), fakeDoc())({ type, attrs: { src: 'assets/slow.png', alt: '' } })
  v.update({ type, attrs: { src: 'assets/fast.png', alt: '' } })
  gates['assets/fast.png']('blob:fast'); await flush()
  gates['assets/slow.png']('blob:slow'); await flush()
  assert.equal(v.dom.kids[0].src, 'blob:fast')
})

test('insertImageAt: after the block the caret is in; at the end when the paper was never touched', async () => {
  const { insertImageAt } = await viewOf()
  const run = touched => {
    const out = {}
    const tr = { insert(pos, node) { out.pos = pos; out.node = node; return this }, scrollIntoView() { return this } }
    const schema = { nodes: { paragraph: { create: (a, kid) => ({ p: kid }) }, image: { create: attrs => ({ img: attrs }) } } }
    insertImageAt({ state: { schema, tr, doc: { content: { size: 99 } }, selection: { $from: { depth: 1, after: d => 40 + d } } }, dispatch: () => { out.sent = true } }, { src: 'assets/a.png', alt: '图' }, touched)
    return out
  }
  assert.deepEqual(run(true), { pos: 41, node: { p: { img: { src: 'assets/a.png', alt: '图', title: '' } } }, sent: true })
  assert.equal(run(false).pos, 99)
})

// ---------- 页面接线 ----------
function page({ stage = 'draft', addImpl, sameDoc = true } = {}) {
  const calls = { rpc: [], notify: [], inserted: [], put: [] }
  const doc = { meta: { id: 'doc-1', stage } }
  const state = { doc, paper: { insertImage: (p, alt) => calls.inserted.push([p, alt]) } }
  const ctx = { rpc: { call: async (name, input) => { calls.rpc.push([name, { ...input, media_base64: input.media_base64 ? '<b64>' : undefined }]); if (name === 'asset.add') { if (!sameDoc) state.doc = { meta: { id: 'doc-2', stage: 'draft' } }; return addImpl ? addImpl(input) : { path: `assets/${input.name}`, bytes: 1, reused: false, commit: 'c' } } } }, ui: { notify: (m, k) => calls.notify.push([m, k]) } }
  const imgBtn = { disabled: false, style: {} }
  const paperHost = { listeners: {}, addEventListener(t, f, cap) { this.listeners[t] = [f, cap] } }
  class Urls { get(id, src) { return `url:${id}:${src}` } put(id, path) { calls.put.push([id, path]) } }
  const names = { state, ctx, imgBtn, paperHost, AssetUrls: Urls, base64Bytes: x => x, isAssetSrc, isImageFile, imageAlt, imagesNote, fitImage: async f => { if (f.bad) throw new Error('这张图片浏览器打不开'); return f }, toBase64: () => 'QQ==', errText: e => e.message, pageDoc: {}, Blob: class {}, createImageBitmap: () => {} }
  const keys = Object.keys(names)
  const fns = new Function(...keys, `${slice('  // ---------- 正文配图 ----------', '  /** 阶段下拉撤掉之后')}\nreturn { paperImages, insertImages, keepImages, onPaperPaste, onPaperDrop }`)(...keys.map(k => names[k]))
  return { ...fns, state, calls, imgBtn, paperHost }
}
const img = (name, extra = {}) => ({ name, type: 'image/png', size: 10, arrayBuffer: async () => new ArrayBuffer(1), ...extra })

test('插图: each picked image is stored in this draft and inserted with its file name as the description; a bad one is reported and the rest go on', async () => {
  const m = page()
  await m.insertImages([img('售罄截图.png'), img('坏.webp', { bad: true }), { name: 'a.pdf', type: 'application/pdf' }, img('报道.jpg')])
  assert.deepEqual(m.calls.rpc.map(([n, i]) => [n, i.id, i.name]), [['asset.add', 'doc-1', '售罄截图.png'], ['asset.add', 'doc-1', '报道.jpg']])
  assert.deepEqual(m.calls.inserted, [['assets/售罄截图.png', '售罄截图'], ['assets/报道.jpg', '报道']])
  assert.deepEqual(m.calls.put, [['doc-1', 'assets/售罄截图.png'], ['doc-1', 'assets/报道.jpg']], 'shown from the copy in hand, no read-back')
  assert.deepEqual(m.calls.notify, [['图片没有插入：这张图片浏览器打不开', 'error'], ['已插入 2 张图片，保存后生效', 'success']])
  assert.equal(m.imgBtn.disabled, false)
})

test('插图: a frozen draft takes none; a draft switched mid-upload gets nothing inserted on the wrong paper', async () => {
  const f = page({ stage: 'frozen' })
  await f.insertImages([img('a.png')])
  assert.deepEqual(f.calls.rpc, [])
  assert.match(f.calls.notify[0][0], /已定稿，不能再插图/)
  const sw = page({ sameDoc: false })
  await sw.insertImages([img('a.png'), img('b.png')])
  assert.deepEqual(sw.calls.inserted, [])
  assert.equal(sw.calls.rpc.length, 1, 'stops after the switch')
  assert.match(sw.calls.notify[0][0], /稿件已切换，没有插入/)
})

test('paperImages: the paper resolves only assets/ paths, against the draft it was built for; the button follows frozen', () => {
  const m = page()
  const x = m.paperImages({ meta: { id: 'doc-9' } }, false)
  assert.equal(x.resolveImage('assets/a.png'), 'url:doc-9:assets/a.png')
  assert.equal(x.resolveImage('https://x/a.png'), '')
  assert.deepEqual([m.imgBtn.disabled, m.imgBtn.style.display], [false, ''])
  m.paperImages({ meta: { id: 'doc-9' } }, true)
  assert.deepEqual([m.imgBtn.disabled, m.imgBtn.style.display], [true, 'none'])
})

test('chat attachments: images sent with a message are also kept in the draft and the assistant is told their paths; failures never block the send', async () => {
  const m = page({ addImpl: input => { if (input.name === 'x.png') throw new Error('too_large'); return { path: `assets/${input.name}` } } })
  const note = await m.keepImages([img('a.png'), { name: '材料.docx', type: '' }, img('x.png'), img('b.jpg')], { id: 'doc-7' })
  assert.equal(note, imagesNote([{ path: 'assets/a.png', name: 'a.png' }, { path: 'assets/b.jpg', name: 'b.jpg' }]))
  assert.deepEqual(m.calls.rpc.map(([, i]) => i.id), ['doc-7', 'doc-7', 'doc-7'], 'kept in the draft the send started from')
  assert.equal(await m.keepImages([{ name: '材料.docx', type: '' }], { id: 'doc-7' }), '')
  assert.equal(await page({ stage: 'archived' }).keepImages([img('a.png')], { id: 'doc-7' }), '')
  const at = slice('  async function attachmentInput(', '  // #29 一轮发送')
  assert.match(at, /const kept = await state\.keepImages\?\.\(files, target\)\n    if \(kept\) text = \[kept, text\]\.filter\(Boolean\)\.join\('\\n'\)\n    const out = await prepareRunInput\(text, files, \{/)
})

test('paste / drop on the paper: images are taken over (stored + inserted); anything else is left to the editor', async () => {
  const m = page()
  assert.deepEqual(Object.keys(m.paperHost.listeners).sort(), ['drop', 'paste'])
  assert.equal(m.paperHost.listeners.paste[1], true, 'capture: before the editor sees it')
  const ev = files => { const e = { stopped: 0, clipboardData: { files }, dataTransfer: { files }, preventDefault() { e.stopped++ }, stopPropagation() { e.stopped++ } }; return e }
  const text = ev([]); m.onPaperPaste(text); assert.equal(text.stopped, 0)
  const p = ev([img('粘贴.png')]); m.onPaperPaste(p); await flush(); await flush()
  const d = ev([img('拖入.png')]); m.onPaperDrop(d); await flush(); await flush()
  assert.deepEqual([p.stopped, d.stopped], [2, 2])
  assert.deepEqual(m.calls.inserted.map(i => i[0]), ['assets/粘贴.png', 'assets/拖入.png'])
})

test('wiring: toolbar button + hidden input, paper options hook, hooks point at the real functions, blob URLs released on dispose', () => {
  assert.match(src, /const imgBtn = iconBtn\('image', '插图', \{ 'data-act': 'insert-image'/)
  assert.match(src, /onchange: e => \{ insertImages\(e\.target\.files\); e\.target\.value = '' \}/)
  assert.match(src, /\.\.\.\(state\.paperExtra\?\.\(d, frozen\) \|\| \{\}\) \}\)/)
  assert.match(src, /paperExtra: \(d, frozen\) => paperImages\(d, frozen\), keepImages: \(files, target\) => keepImages\(files, target\)/)
  assert.match(src, /state\.status\?\.dispose\(\)[^\n]*\n    assetUrls\.clear\(\)/)
  assert.match(editorSrc, /crepe\.editor\.use\(\$view\(imageSchema\.node, \(\) => imageView\(resolveImage, host\.ownerDocument\)\)\)\n  await crepe\.create\(\)/)
})
