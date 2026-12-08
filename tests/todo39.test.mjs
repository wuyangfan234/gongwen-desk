// #39 插件内直达设置 + 图片直接粘贴（Ctrl/⌘+V）。
// 纯函数 attach.mjs pastedFiles 直接测；页面接线（pasteFiles / addAttachments、设置抽屉 openSettings / closeSettings）
// 从 src/client/index.mjs 源码按注释标记切出来，用 new Function 注入假的按钮 / 容器 / ctx 跑（客户端入口 import 了 css，node 加载不了）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pastedFiles, rejectReason, AttachmentList } from '../src/client/attach.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const a = src.indexOf(from)
  const b = src.indexOf(to, a + 1)
  assert.ok(a >= 0 && b > a, `slice markers present: ${from} … ${to}`)
  return src.slice(a, b)
}

// 2026-12-03 06:07:08 UTC = 北京时间 14:07:08
const NOW = new Date(Date.UTC(2026, 11, 3, 6, 7, 8))
const png = (name = 'image.png', size = 8) => new File([new Uint8Array(size)], name, { type: 'image/png' })
/** 最小 DataTransfer：items 按 kind 分；types 与 getData 来自 text 表。 */
const clip = ({ files = [], text = {}, filesOnly = false } = {}) => ({
  types: [...Object.keys(text), ...(files.length ? ['Files'] : [])],
  getData: t => text[t] ?? '',
  items: filesOnly ? [] : [...Object.keys(text).map(t => ({ kind: 'string', type: t, getAsFile: () => null })), ...files.map(f => ({ kind: 'file', type: f.type, getAsFile: () => f }))],
  files,
})

// ---------- 纯函数 pastedFiles ----------
test('paste/#39: a screenshot (bare image.png) is taken and renamed 粘贴图片-<北京时间>.png, bytes and type kept', async () => {
  const shot = png('image.png', 12)
  const [f] = pastedFiles(clip({ files: [shot] }), NOW)
  assert.equal(f.name, '粘贴图片-20261203-140708.png')
  assert.equal(f.type, 'image/png')
  assert.equal(f.size, 12)
  assert.equal(rejectReason(f), '', 'passes the same check as the 「+」 picker')
})

test('paste/#39: several images in one paste get -1/-2 suffixes; a nameless image gets its extension from the MIME type', () => {
  const out = pastedFiles(clip({ files: [png(), new File([new Uint8Array(3)], '', { type: 'image/jpeg' })] }), NOW)
  assert.deepEqual(out.map(f => f.name), ['粘贴图片-20261203-140708-1.png', '粘贴图片-20261203-140708-2.jpeg'])
})

test('paste/#39: plain text and rich text (Word / web copy, even with a picture rendering) stay text — [] so the browser pastes them', () => {
  assert.deepEqual(pastedFiles(clip({ text: { 'text/plain': '把第二段改简洁' } }), NOW), [])
  const word = clip({ text: { 'text/plain': '一、总体情况', 'text/html': '<p>一、总体情况</p>', 'text/rtf': '{\\rtf1}' }, files: [png('image.png')] })
  assert.deepEqual(pastedFiles(word, NOW), [], 'Word 复制的文字连带的图片渲染不变成附件')
  assert.deepEqual(pastedFiles(clip({ text: { 'text/plain': 'x', 'text/rtf': '{\\rtf1}' }, files: [png()] }), NOW), [], 'rtf alone also counts as rich text')
  assert.deepEqual(pastedFiles(null), [])
})

test('paste/#39: a copied web image (text/html + file, empty text/plain) and Finder files are taken; named files keep their name', () => {
  const web = pastedFiles(clip({ text: { 'text/html': '<img src="x">' }, files: [png()] }), NOW)
  assert.equal(web.length, 1, 'html without text = copied image')
  const docx = new File([new Uint8Array(5)], '会议纪要.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
  const shot = png('截屏 2026-12-03.png')
  const out = pastedFiles(clip({ files: [docx, shot], text: { 'text/plain': '会议纪要.docx' } }), NOW)
  assert.equal(out[0], docx, 'non-image file passed through untouched')
  assert.equal(out[1], shot, 'an image that already has a real name is not renamed')
})

test('paste/#39: falls back to dt.files when items carry no file entries; unsupported types are NOT filtered here', () => {
  const exe = new File([new Uint8Array(4)], 'setup.exe', { type: 'application/octet-stream' })
  const out = pastedFiles(clip({ files: [exe], filesOnly: true }), NOW)
  assert.deepEqual(out, [exe], 'rejectReason (in addAttachments) is the one place that refuses it')
  assert.match(rejectReason(out[0]), /类型不支持/)
})

// ---------- 页面接线：粘贴 ----------
function loadPaste({ hidden = false, running = false } = {}) {
  const body = slice('  function addAttachments(list) {', '  function removeAttachment(i) {')
  const notes = []
  const state = { attachments: new AttachmentList({ createObjectURL: () => 'blob:x', revokeObjectURL() {} }), id: 'A', quotes: [] }
  const attachBtn = { disabled: running, style: { display: hidden ? 'none' : '' } }
  const calls = { chips: 0, record: 0 }
  const fn = new Function('state', 'ctx', 'attachBtn', 'rejectReason', 'pastedFiles', 'renderChips', 'recordComposer',
    `${body}\nreturn { addAttachments, pasteFiles }`)
  const api = fn(state, { ui: { notify: (m, l) => notes.push([m, l]) } }, attachBtn, rejectReason, pastedFiles, () => { calls.chips++ }, () => { calls.record++ })
  const paste = dt => { let prevented = false; api.pasteFiles({ clipboardData: dt, preventDefault: () => { prevented = true } }); return prevented }
  return { state, notes, calls, paste, attachBtn }
}

test('paste/#39 page: Ctrl/⌘+V with an image → same addAttachments as 「+」 (chip, draft recorded), default prevented', () => {
  const p = loadPaste()
  assert.equal(p.paste(clip({ files: [png()] })), true, 'browser does not handle the file itself')
  assert.equal(p.state.attachments.length, 1)
  assert.match(p.state.attachments.files[0].name, /^粘贴图片-\d{8}-\d{6}\.png$/)
  assert.equal(p.state.attachments.items[0].url, 'blob:x', 'image gets a preview URL like a picked one')
  assert.deepEqual(p.calls, { chips: 1, record: 1 }, 'chips redrawn and #29 draft recorded')
  assert.deepEqual(p.notes, [])
})

test('paste/#39 page: plain / rich text paste is left alone (no preventDefault, nothing attached)', () => {
  const p = loadPaste()
  assert.equal(p.paste(clip({ text: { 'text/plain': '正文' } })), false)
  assert.equal(p.paste(clip({ text: { 'text/plain': '正文', 'text/html': '<b>正文</b>' }, files: [png()] })), false)
  assert.equal(p.state.attachments.length, 0)
  assert.deepEqual(p.calls, { chips: 0, record: 0 })
})

test('paste/#39 page: unsupported file → rejectReason notice (not silently dropped), default still prevented; supported ones in the same paste still land', () => {
  const p = loadPaste()
  const exe = new File([new Uint8Array(4)], 'setup.exe', { type: 'application/octet-stream' })
  const doc = new File([new Uint8Array(4)], '方案.docx', { type: '' })
  assert.equal(p.paste(clip({ files: [exe, doc] })), true, 'no browser navigation / file open')
  assert.deepEqual(p.state.attachments.files.map(f => f.name), ['方案.docx'])
  assert.equal(p.notes.length, 1)
  assert.match(p.notes[0][0], /^未添加：「setup\.exe」类型不支持/)
  assert.equal(p.notes[0][1], 'error')
})

test('paste/#39 page: frozen draft (「+」 hidden) and a running turn (「+」 disabled) refuse with a notice, attach nothing', () => {
  const frozen = loadPaste({ hidden: true })
  assert.equal(frozen.paste(clip({ files: [png()] })), true)
  assert.equal(frozen.state.attachments.length, 0)
  assert.match(frozen.notes[0][0], /定稿 \/ 归档稿的对话不带附件/)
  const running = loadPaste({ running: true })
  assert.equal(running.paste(clip({ files: [png()] })), true)
  assert.equal(running.state.attachments.length, 0)
  assert.match(running.notes[0][0], /还在运行/)
})

test('paste/#39 source: textarea wires onpaste → pasteFiles; addAttachments stays the only place that adds attachments', () => {
  assert.match(src, /const input = h\('textarea', \{[^\n]*onpaste: e => pasteFiles\(e\)/)
  assert.equal(src.split('state.attachments.add(').length - 1, 1, 'single attach channel (no paste-only bypass of rejectReason)')
  const fn = slice('  function pasteFiles(e) {', '  function removeAttachment(i) {')
  assert.match(fn, /addAttachments\(files\)/)
  assert.doesNotMatch(fn, /state\.attachments/)
})

// ---------- 页面接线：设置抽屉 ----------
function el() {
  const e = { attrs: {}, style: { display: 'none' }, kids: [], focused: 0 }
  e.setAttribute = (k, v) => { e.attrs[k] = v }
  e.replaceChildren = (...k) => { e.kids = k }
  e.append = (...k) => { e.kids.push(...k) }
  e.focus = () => { e.focused++ }
  return e
}
function loadDrawer({ running = false, id = 'A' } = {}) {
  const body = slice('  // ---------- #39 settings drawer ----------', '  const onMq = ')
  const settingsBtn = el(); const settingsBody = el(); const settingsDrawer = el(); const settingsMask = el(); const settingsHint = el()
  const closeBtn = el()
  settingsDrawer.querySelector = () => closeBtn
  const log = []
  const mounts = []
  let live = 0
  let maxLive = 0
  // 可控的 mountSettingSections：每次调用登记一份，测试决定何时 resolve。
  const mountSettingSections = (box, ctx) => new Promise(resolve => {
    const m = { box, ctx, stopped: 0, dirty: false }
    // #46 返回的卸载函数带 dirty()，与 mountSettingSections 的真实返回形状一致；测试改 m.dirty 模拟「已改未保存」。
    m.finish = () => { live++; maxLive = Math.max(maxLive, live); resolve(Object.assign(async () => { m.stopped++; live-- }, { dirty: () => m.dirty })) }
    m.fail = err => resolve(Promise.reject(err))
    mounts.push(m)
  })
  const state = { disposed: false, running, id }
  const h = (tag, attrs = {}) => ({ tag, attrs, kids: [], append(...k) { this.kids.push(...k) } })
  const fn = new Function('state', 'ctx', 'h', 'errText', 'settingsBtn', 'settingsBody', 'settingsDrawer', 'settingsMask', 'settingsHint', 'mountSettingSections', 'loadPresets', 'refreshRole', 'loadContext',
    `${body}\nreturn { openSettings, closeSettings, requestCloseSettings, disarmSettings, settings }`)
  const api = fn(state, { tag: 'ctx' }, h, e => String(e?.message || e), settingsBtn, settingsBody, settingsDrawer, settingsMask, settingsHint, mountSettingSections,
    async () => { log.push('presets') }, async () => { log.push('role') }, () => { log.push('context') })
  return { api, state, mounts, log, settingsBtn, settingsBody, settingsDrawer, settingsMask, settingsHint, closeBtn, live: () => live, maxLive: () => maxLive }
}
const tick = () => new Promise(r => setTimeout(r, 0))

test('settings/#39: gear opens the drawer in the desk and mounts the shared four sections once (same ctx)', async () => {
  const d = loadDrawer()
  const opening = d.api.openSettings()
  assert.equal(d.settingsDrawer.style.display, '', 'drawer shown at once')
  assert.equal(d.settingsMask.style.display, '')
  assert.equal(d.settingsBtn.attrs['aria-expanded'], 'true')
  assert.equal(d.closeBtn.focused, 1, 'focus moves into the dialog')
  assert.equal(d.mounts.length, 1)
  assert.equal(d.mounts[0].ctx.tag, 'ctx', 'sections get the desk ctx (same rpc channel as the settings view)')
  assert.equal(d.settingsBody.kids[0], d.mounts[0].box, 'sections mount into the drawer body')
  d.api.openSettings()
  assert.equal(d.mounts.length, 1, 'a second click while open does not mount a second copy')
  d.mounts[0].finish()
  await opening
  assert.equal(d.live(), 1)
})

test('settings/#39: close unmounts (stop called), empties the body, hides, then refreshes presets / role / context', async () => {
  const d = loadDrawer()
  const o = d.api.openSettings(); d.mounts[0].finish(); await o
  await d.api.closeSettings()
  assert.equal(d.mounts[0].stopped, 1)
  assert.equal(d.live(), 0)
  assert.deepEqual(d.settingsBody.kids, [])
  assert.equal(d.settingsDrawer.style.display, 'none')
  assert.equal(d.settingsMask.style.display, 'none')
  assert.equal(d.settingsBtn.attrs['aria-expanded'], 'false')
  assert.equal(d.settingsBtn.focused, 1, 'focus back on the gear')
  assert.deepEqual(d.log, ['presets', 'role', 'context'])
  await d.api.closeSettings()
  assert.equal(d.mounts[0].stopped, 1, 'closing twice does not stop twice')
})

test('settings/#39: reopen mounts a fresh copy; never two copies alive at once', async () => {
  const d = loadDrawer()
  for (let i = 0; i < 3; i++) {
    const o = d.api.openSettings(); d.mounts[i].finish(); await o
    await d.api.closeSettings()
  }
  assert.equal(d.mounts.length, 3)
  assert.deepEqual(d.mounts.map(m => m.stopped), [1, 1, 1])
  assert.equal(d.maxLive(), 1)
})

test('settings/#39: closed (and reopened) while the first mount is still pending → that stale copy is stopped as soon as it lands', async () => {
  const d = loadDrawer()
  const first = d.api.openSettings()
  await d.api.closeSettings()
  const second = d.api.openSettings()
  assert.equal(d.mounts.length, 2)
  d.mounts[0].finish(); await first
  assert.equal(d.mounts[0].stopped, 1, 'stale copy unmounted on arrival')
  d.mounts[1].finish(); await second
  assert.equal(d.mounts[1].stopped, 0)
  assert.equal(d.live(), 1)
  assert.equal(d.maxLive(), 1, 'the stale copy was gone before the fresh one landed')
  await d.api.closeSettings()
  assert.equal(d.live(), 0)
})

test('settings/#39: while a turn runs, close refreshes presets but leaves the role / context alone; disposed desk refreshes nothing', async () => {
  const d = loadDrawer({ running: true })
  const o = d.api.openSettings(); d.mounts[0].finish(); await o
  await d.api.closeSettings()
  assert.deepEqual(d.log, ['presets'])
  const z = loadDrawer()
  const o2 = z.api.openSettings(); z.mounts[0].finish(); await o2
  z.state.disposed = true
  await z.api.closeSettings()
  assert.equal(z.mounts[0].stopped, 1, 'unmount still runs on dispose')
  assert.deepEqual(z.log, [])
  assert.equal(z.settingsBtn.focused, 0)
  await z.api.openSettings()
  assert.equal(z.mounts.length, 1, 'no opening after dispose')
})

test('settings/#39: a failing section mount shows the error in the drawer instead of throwing', async () => {
  const d = loadDrawer()
  const o = d.api.openSettings()
  d.mounts[0].fail(new Error('rpc down'))
  await o
  await tick()
  const box = d.mounts[0].box
  assert.equal(box.kids.length, 1)
  assert.match(box.kids[0].attrs.text, /设置读取失败：rpc down/)
})

test('settings/#39 source: one shared mountSettingSections for the settings view and the drawer; gear in the toolbar; Escape and dispose close it', () => {
  assert.match(src, /async function mountSettings\(root, ctx\) \{[\s\S]*?return mountSettingSections\(box, ctx\)\n\}/)
  assert.equal(src.split('await mountPresets(').length - 1, 1, 'the four mounts appear exactly once (no second copy for the drawer)')
  assert.equal(src.split('mountSettingSections(').length - 1, 3, 'definition + settings view + drawer')
  assert.match(src, /'data-act': 'open-settings'/)
  assert.match(src, /h\('div', \{ class: 'gd-tools' \}, [^\n]*forkBtn, settingsBtn\)\),/, 'gear sits at the right end of the center toolbar')
  assert.match(src, /iconBtn\('gear', '设置'/)
  assert.match(src, /e\.key === 'Escape' && settings\.open\) \{ e\.preventDefault\(\); requestCloseSettings\(\) \}/, '#46: Escape goes through the unsaved-edits guard')
  const dispose = src.slice(src.lastIndexOf('  return async () => {'))
  assert.match(dispose, /await closeSettings\(\)/)
  assert.match(src, /h\('div', \{ class: 'gd-root' \}, left, center, right, fab, settingsMask, settingsDrawer\)/)
})

// ---------- #46 抽屉里 Esc / 点遮罩不静默丢未保存的修改 ----------
async function openedDrawer({ dirty = false } = {}) {
  const d = loadDrawer()
  const o = d.api.openSettings(); d.mounts[0].finish(); await o
  d.mounts[0].dirty = dirty
  return d
}

test('settings/#39 #46: nothing unsaved → Escape (requestCloseSettings) closes at once, exactly as before; no hint', async () => {
  const d = await openedDrawer()
  assert.equal(d.settingsHint.style.display, 'none', 'hint hidden after open (takes no row)')
  await d.api.requestCloseSettings()
  assert.equal(d.api.settings.open, false)
  assert.equal(d.settingsDrawer.style.display, 'none')
  assert.equal(d.mounts[0].stopped, 1)
  assert.equal(d.settingsHint.style.display, 'none')
  assert.deepEqual(d.log, ['presets', 'role', 'context'])
})

test('settings/#39 #46: unsaved edits → first Escape keeps the drawer and shows the hint; second Escape closes and discards', async () => {
  const d = await openedDrawer({ dirty: true })
  await d.api.requestCloseSettings()
  assert.equal(d.api.settings.open, true, 'first press does not close')
  assert.equal(d.settingsDrawer.style.display, '')
  assert.equal(d.mounts[0].stopped, 0, 'sections (and the unsaved edit) still mounted')
  assert.equal(d.settingsHint.style.display, '', 'hint shown')
  assert.deepEqual(d.log, [])
  await d.api.requestCloseSettings()
  assert.equal(d.api.settings.open, false, 'second press closes')
  assert.equal(d.settingsDrawer.style.display, 'none')
  assert.equal(d.mounts[0].stopped, 1, 'discarded by unmounting')
  assert.equal(d.settingsHint.style.display, 'none', 'hint gone with the drawer')
  // 重开一份：提示不带过去（closeSettings 已复位），第一次 Esc 照样先拦。
  const o = d.api.openSettings(); d.mounts[1].finish(); await o
  d.mounts[1].dirty = true
  assert.equal(d.settingsHint.style.display, 'none')
  assert.equal(d.api.settings.armed, false)
  await d.api.requestCloseSettings()
  assert.equal(d.api.settings.open, true)
})

test('settings/#39 #46: editing (or clicking) inside the drawer after the hint re-arms the guard; saved meanwhile → next Escape closes at once', async () => {
  const d = await openedDrawer({ dirty: true })
  await d.api.requestCloseSettings()
  d.api.disarmSettings() // 抽屉的 oninput / onchange / onclick
  assert.equal(d.settingsHint.style.display, 'none')
  await d.api.requestCloseSettings()
  assert.equal(d.api.settings.open, true, 'still guarded after further editing')
  assert.equal(d.settingsHint.style.display, '')
  d.mounts[0].dirty = false // 点了「保存」
  await d.api.requestCloseSettings()
  assert.equal(d.api.settings.open, false)
})

test('settings/#39 #46: the × button (closeSettings) closes in one click even with unsaved edits; mount still pending → Escape closes at once', async () => {
  const d = await openedDrawer({ dirty: true })
  await d.api.closeSettings()
  assert.equal(d.api.settings.open, false)
  assert.equal(d.mounts[0].stopped, 1)
  const p = loadDrawer()
  const o = p.api.openSettings()
  await p.api.requestCloseSettings()
  assert.equal(p.api.settings.open, false, 'nothing mounted yet → nothing to lose')
  p.mounts[0].finish(); await o
  assert.equal(p.mounts[0].stopped, 1)
})

test('settings/#39 #46 source: mask goes through the guard, × does not; hint lives in the drawer (hidden by default, no modal confirm)', () => {
  assert.match(src, /'data-role': 'settings-mask', style: 'display:none', onclick: \(\) => requestCloseSettings\(\) \}/)
  assert.match(src, /iconBtn\('close', '关闭设置', \{ 'data-act': 'close-settings', onclick: \(\) => closeSettings\(\) \}\)/)
  assert.match(src, /const settingsHint = h\('div', \{ class: 'gd-drawer-hint', 'data-role': 'settings-unsaved', role: 'status', style: 'display:none', text: '有未保存的修改：再按一次 Esc/)
  assert.match(src, /oninput: \(\) => disarmSettings\(\), onchange: \(\) => disarmSettings\(\), onclick: \(\) => disarmSettings\(\) \},\n[^\n]*\n    settingsHint, settingsBody\)/)
  assert.doesNotMatch(src, /\bconfirm\(/, 'no modal confirm dialog')
})

test('settings/#39 #46 source: mountSettingSections aggregates dirty() over every section that returns something', () => {
  const fn = src.slice(src.indexOf('async function mountSettingSections('), src.indexOf('async function mountDesk('))
  const returned = [...fn.matchAll(/const (\w+) = await mount\w+\(/g)].map(m => m[1])
  assert.deepEqual(returned, ['presets', 'stopSources', 'stopUsage'])
  assert.match(fn, new RegExp(`const sections = \\[${returned.join(', ')}\\]`), 'every section return value is in sections')
  assert.match(fn, /stop\.dirty = \(\) => sections\.some\(s => typeof s\?\.dirty === 'function' && s\.dirty\(\)\)/)
  assert.match(fn, /\n  return stop\n\}/)
})
