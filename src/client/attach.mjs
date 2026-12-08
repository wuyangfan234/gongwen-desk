// Chat attachments (#11): upload through the host's own endpoint and build run content blocks.
// The SDK has no upload API (docs/HOST_API.md); the plugin frame is same-origin with the host, so it
// calls POST /api/studio/uploads exactly like the host chat composer does and passes the returned
// authorised `path` on — never a local file path.

/** Host upload limit (plugin state snapshot maxUploadBytes). */
export const ATTACH_MAX_BYTES = 52428800
/** doc.attach carries the file as base64 inside one RPC JSON value (2,000,000-byte host limit). */
export const FALLBACK_MAX_BYTES = 1400000
export const ATTACH_EXTS = ['docx', 'doc', 'pdf', 'md', 'txt', 'xlsx', 'pptx', 'rtf', 'odt']
/**
 * Office documents are binary: the host passes a file block on as a path and the model's read_file only
 * returns text, so these always go through doc.attach, which converts them to Markdown (src/server/convert.mjs,
 * built-in for docx/xlsx/pptx/odt/rtf; pdf/doc via a local tool).
 * Kept in step with ATTACH_CONVERT_EXTS in src/server/repo.mjs.
 */
export const CONVERT_EXTS = ['docx', 'doc', 'pdf', 'xlsx', 'pptx', 'rtf', 'odt']
export const ATTACH_ACCEPT = `image/*,${ATTACH_EXTS.map(e => `.${e}`).join(',')}`
export const UPLOAD_URL = '/api/studio/uploads'

const extOf = name => (/\.([A-Za-z0-9]{1,8})$/.exec(String(name))?.[1] || '').toLowerCase()
export const isImage = file => String(file?.type || '').startsWith('image/')
export const needsConvert = file => !isImage(file) && CONVERT_EXTS.includes(extOf(file?.name))
/**
 * #44 Whether a file goes to the host as a content block (image / file block) rather than as a converted .md:
 * images, .txt, .md, and office documents over FALLBACK_MAX_BYTES. The single split used by prepareRunInput
 * and by the per-agent attachment refusal (agents.mjs), so the two can never disagree.
 */
export const becomesBlock = file => !needsConvert(file) || file.size > FALLBACK_MAX_BYTES

/** Why a picked file cannot be attached, or '' when it can. Checked before any request is made. */
export function rejectReason(file) {
  if (!file || !file.name) return '无效的文件'
  if (!isImage(file) && !ATTACH_EXTS.includes(extOf(file.name))) return `「${file.name}」类型不支持（仅图片与 ${ATTACH_EXTS.join('/')}）`
  if (file.size > ATTACH_MAX_BYTES) return `「${file.name}」超过 50MB 上限`
  if (!file.size) return `「${file.name}」是空文件`
  return ''
}

/**
 * #39 Files carried by a paste (Ctrl/⌘+V), in clipboard order; [] = let the browser paste text as usual.
 * - Rich text copied from Word / a web page (non-empty text/plain plus text/html or text/rtf) is text, even
 *   when the clipboard also offers a picture rendering of it: never turned into an attachment.
 * - Otherwise every `kind === 'file'` item (screenshots, a copied image, files copied in Finder); falls back to
 *   `dt.files` for browsers that only fill that list.
 * Screenshots arrive as a bare `image.png` (or nameless): renamed 「粘贴图片-YYYYMMDD-HHMMSS[-n].ext」 (Beijing time)
 * so several pastes are told apart on the chips. Nothing is filtered here — the caller runs every file through
 * the same addAttachments / rejectReason as the 「+」 picker, so unsupported types get the usual notice.
 */
export function pastedFiles(dt, now = new Date()) {
  if (!dt) return []
  const types = Array.from(dt.types || [])
  const text = types.includes('text/plain') ? String(dt.getData?.('text/plain') || '') : ''
  if (text.trim() && (types.includes('text/html') || types.includes('text/rtf'))) return []
  let files = Array.from(dt.items || []).filter(it => it?.kind === 'file').map(it => it.getAsFile?.()).filter(Boolean)
  if (!files.length) files = Array.from(dt.files || []).filter(Boolean)
  return files.map((f, i) => pastedName(f, now, files.length > 1 ? i + 1 : 0))
}

const pasteStamp = now => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]))
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}`
}
function pastedName(file, now, n) {
  if (!isImage(file) || (file.name && !/^image\.[A-Za-z0-9]+$/.test(file.name))) return file
  const ext = extOf(file.name) || (String(file.type).split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png'
  return new File([file], `粘贴图片-${pasteStamp(now)}${n ? `-${n}` : ''}.${ext}`, { type: file.type, lastModified: file.lastModified || now.getTime() })
}

/** Byte size for chips: 812 B / 3.4 KB / 12.0 MB. */
export function formatSize(n) {
  const b = Number(n) || 0
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}

/** Same headers the host composer sends: its API key and the active profile. */
export function uploadHeaders(storage, profile) {
  const headers = {}
  let key = ''
  let active = profile || ''
  try { key = storage?.getItem('hermes_api_key') || '' } catch { /* storage unavailable */ }
  if (!active) try { active = storage?.getItem('hermes_active_profile_name') || '' } catch { /* storage unavailable */ }
  if (key) headers.Authorization = `Bearer ${key}`
  if (active) headers['X-Hermes-Profile'] = active
  return headers
}

/**
 * Upload files to the host in one multipart request. Resolves to [{name, path}] in input order;
 * throws on a non-2xx status, a network error or a malformed reply (the caller falls back to doc.attach).
 */
export async function uploadToHost(files, { fetchImpl = globalThis.fetch, storage = globalThis.localStorage, profile = '', signal } = {}) {
  const form = new FormData()
  for (const f of files) form.append('file', f, f.name)
  const res = await fetchImpl(UPLOAD_URL, { method: 'POST', body: form, headers: uploadHeaders(storage, profile), signal })
  if (!res.ok) {
    let detail = ''
    try { detail = (await res.json())?.error || '' } catch { /* not JSON */ }
    throw new Error(`宿主上传失败：HTTP ${res.status}${detail ? ` ${String(detail).slice(0, 200)}` : ''}`)
  }
  const out = (await res.json())?.files
  if (!Array.isArray(out) || out.length !== files.length || out.some(f => !f || typeof f.path !== 'string' || !f.path)) throw new Error('宿主上传返回格式不对')
  return out.map((f, i) => ({ name: String(f.name || files[i].name), path: f.path }))
}

/**
 * Run input. No attachments → the plain string (unchanged behaviour). With attachments → the host
 * content-block array: one text block, then image blocks for images and file blocks for the rest.
 */
export function buildRunInput(text, files = [], uploaded = []) {
  if (!files.length) return text
  const blocks = []
  if (text) blocks.push({ type: 'text', text })
  files.forEach((f, i) => {
    const block = { type: isImage(f) ? 'image' : 'file', name: uploaded[i].name, path: uploaded[i].path }
    if (f.type) block.media_type = f.type
    blocks.push(block)
  })
  return blocks
}

/**
 * Lead text prepended when the files went to the draft's origin/ instead of the host. `dir` is the draft's
 * absolute directory (docMeta.path) so the model's read-only file tool can resolve the relative paths.
 */
export function fallbackNote(paths, dir = '') {
  const line = `附件已存入稿件目录：${paths.join('、')}（模型可用工具读取）`
  return dir ? `${line}\n稿件目录：${dir}` : line
}

/**
 * Picked attachments and their thumbnail object URLs. Every URL created here is revoked on remove/clear,
 * so a long-lived page does not leak blob memory. `urls` is injectable for tests (defaults to URL).
 */
export class AttachmentList {
  constructor(urls = globalThis.URL) { this.urls = urls; this.items = [] }
  get length() { return this.items.length }
  get files() { return this.items.map(a => a.file) }
  add(file) { this.items.push({ file, url: isImage(file) ? this.urls.createObjectURL(file) : '' }) }
  remove(i) {
    const [gone] = this.items.splice(i, 1)
    if (gone?.url) this.urls.revokeObjectURL(gone.url)
  }
  clear() {
    for (const a of this.items) if (a.url) this.urls.revokeObjectURL(a.url)
    this.items = []
  }
}

const joinDir = (dir, rel) => (dir ? `${dir.replace(/\/+$/, '')}/${rel}` : rel)

/** Lines telling the model (and the user) what happened to one office document. */
export function convertNote(name, res, dir = '') {
  if (res.markdown) return `附件已存入稿件目录：${res.markdown}（由 ${name} 转换）\nMarkdown 路径：${joinDir(dir, res.markdown)}`
  return `「${name}」这个文件我暂时读不了，已存进稿件目录 ${res.path}${res.convert_error ? `（转换失败：${res.convert_error}）` : ''}`
}

/**
 * Run input for a send with attachments.
 * - Images, .txt, .md: host upload first (content blocks); on any upload failure each goes to the draft's
 *   origin/ through `attach(file) → {path}` (doc.attach) and the text gets the fallback note. Files over
 *   FALLBACK_MAX_BYTES cannot fall back: throws before any doc.attach call, so nothing is half-stored.
 * - Office documents (CONVERT_EXTS) up to FALLBACK_MAX_BYTES: always doc.attach, which keeps the original and
 *   a converted .md in origin/; the text says where the .md is, or that the file cannot be read for now.
 *   Larger ones cannot be converted (RPC size limit): they go up as a host file block with a notice.
 * Resolves to { input, fallbackError, notices }: input is a plain string unless host blocks were uploaded;
 * fallbackError is the upload error when the fallback was used; notices are user-facing lines to show.
 */
export async function prepareRunInput(text, files, { upload, attach, dir = '' }) {
  const convert = files.filter(f => !becomesBlock(f))
  const direct = files.filter(f => !convert.includes(f))
  const notices = direct.filter(needsConvert).map(f => `「${f.name}」超过 1.4MB，暂时转不了 Markdown，已按原件发给模型，模型可能读不了`)
  let uploaded = null
  let uploadError = null
  if (direct.length) {
    try { uploaded = await upload(direct) } catch (e) { uploadError = e }
  }
  const lines = []
  if (uploadError) {
    const reason = String(uploadError?.message || uploadError).replace(/^Error:\s*/, '')
    const big = direct.filter(f => f.size > FALLBACK_MAX_BYTES)
    if (big.length) throw new Error(`${reason}；${big.map(f => `「${f.name}」`).join('')}超过 1.4MB，也无法存入稿件目录。附件仍在输入区，可稍后重试`)
    const paths = []
    for (const f of direct) paths.push((await attach(f)).path)
    lines.push(fallbackNote(paths, dir))
  }
  for (const f of convert) {
    const res = await attach(f)
    const note = convertNote(f.name, res, dir)
    lines.push(note)
    if (!res.markdown) notices.push(note)
  }
  const lead = [...lines, text].filter(Boolean).join('\n')
  const input = uploaded ? buildRunInput(lead, direct, uploaded) : lead
  return { input, fallbackError: uploadError, notices }
}
