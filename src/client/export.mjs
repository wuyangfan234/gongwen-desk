// #20「导出 Word」的纯逻辑：按钮可用性、后台任务轮询、结果摘要、base64 → Blob 下载。不碰页面结构，便于单测。

export const EXPORT_POLL_MS = 800
export const EXPORT_MAX_POLLS = 150

const isFrozen = stage => stage === 'frozen' || stage === 'archived'

/** 导出按钮的禁用原因；返回空字符串表示可用。 */
export function exportBlocked(doc, { exporting = false } = {}) {
  if (!doc?.meta) return '先在左侧打开一篇稿'
  if (exporting) return '正在导出…'
  if (!String(doc.body || '').trim()) return '正文为空，没有可导出的内容'
  return ''
}

/** 导出按钮的悬停提示。 */
export function exportTitle(doc, opts = {}) {
  const why = exportBlocked(doc, opts)
  if (why) return why
  if (opts?.previewFonts) {
    return isFrozen(doc.meta.stage)
      ? '本机预览版：按 font_fallback 用本机已有字体替代缺失公文字体导出 Word（仅供本机看效果，非正式件）'
      : '本机预览版（过程稿）：按 font_fallback 用本机已有字体替代缺失公文字体导出 Word（仅供本机看效果，非正式件）'
  }
  return isFrozen(doc.meta.stage)
    ? '按统一公文版式导出 Word（.docx），同时做 XML 校验并生成写作说明，存入稿件 out/ 并下载'
    : '当前稿尚未定稿，导出为过程稿：按统一公文版式出 Word，存入稿件 out/ 并下载'
}

/**
 * 发起出件并等它结束。`ctx.rpc.call` 为宿主 RPC；`sleep` 与 `isDisposed` 可注入（单测）。
 * 返回 task.get 的 export 结果；失败抛出服务端原话。
 */
export async function runExport(ctx, id, { previewFonts = false, sleep = ms => new Promise(r => setTimeout(r, ms)), isDisposed = () => false, onStart } = {}) {
  const payload = previewFonts ? { id, preview_fonts: true } : { id }
  const start = await ctx.rpc.call('export.docx', payload)
  onStart?.(start)
  for (let i = 0; i < EXPORT_MAX_POLLS; i++) {
    if (isDisposed()) return null
    const t = await ctx.rpc.call('task.get', { task: start.task })
    if (t.state === 'done') {
      if (!t.export) throw new Error('出件任务没有返回结果')
      return t.export
    }
    if (t.state === 'failed') throw new Error(t.error || '出件失败')
    if (t.state === 'unknown') throw new Error('出件任务丢失（插件可能已重载），请重新导出')
    await sleep(EXPORT_POLL_MS)
  }
  throw new Error('出件超时，请稍后到稿件 out/ 目录查看')
}

/** 结果摘要：一行标题 + 若干行明细，界面与通知共用。 */
export function exportSummary(res) {
  const v = res.verify
  const preview = Boolean(res.preview_fonts)
  const head = `${preview ? '已导出本机预览版到' : '已导出到'} ${res.file}${res.draft ? '（过程稿，尚未定稿）' : ''}`
  const lines = [
    `XML 校验 PASS ${v.pass} / WARN ${v.warn} / FAIL ${v.fail}`,
    `写作说明：${res.notes}`,
  ]
  if (v.chars) lines.push(`字符数（去空白）：原稿 ${v.chars.md}，Word ${v.chars.docx}`)
  if (preview) {
    const subs = Array.isArray(res.font_substitutions) ? res.font_substitutions : []
    lines.push(subs.length
      ? `本机预览字体替换（非正式件）：${subs.map(s => `${s.from} → ${s.to}`).join('、')}`
      : '本机预览版：版式字体均已安装，未做替换（仅供本机看效果）')
  }
  if (!res.downloadable) lines.push(`文件超过浏览器下载上限，请到稿件目录取件：${res.path}`)
  // #58 缺公文字体时脚本另给一行「【字体指引】」（正式件仍写国标字体名 + 怎么装）：原样放进结果条
  const fontHint = (res.warnings || []).find(w => w.startsWith('【字体指引】'))
  if (fontHint) lines.push(fontHint.replace(/^【字体指引】/, '字体：'))
  return { head, lines, level: v.fail ? 'error' : 'success' }
}

/** base64 → Uint8Array（atob 可注入，便于 node 下测试）。 */
export function base64Bytes(b64, decode = globalThis.atob) {
  const bin = decode(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** 浏览器下载：Blob + <a download>。返回触发的文件名。 */
export function saveBlob(doc, name, bytes, { URLImpl = globalThis.URL, BlobImpl = globalThis.Blob } = {}) {
  const url = URLImpl.createObjectURL(new BlobImpl([bytes], { type: DOCX_MIME }))
  const a = doc.createElement('a')
  a.href = url
  a.download = name
  a.style.display = 'none'
  doc.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URLImpl.revokeObjectURL(url), 30000)
  return name
}
