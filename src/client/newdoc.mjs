// #16 新建/导入的纯逻辑：不碰 DOM，便于单测。
// 「新建」直接建一篇空白稿（start_mode=brief、brief 为空 → 服务端写空正文、stage=new），
// 不弹表单、不必填、不替用户发消息；需求由用户在对话框里自己说。

export const DEFAULT_TITLE = '未命名稿'
export const IMPORT_ACCEPT = '.md,.markdown,.txt,.docx,.doc,.pdf,.odt,.rtf,.xlsx,.pptx,.csv'
export const IMPORT_MAX_BYTES = 1400000
const TEXT_IMPORT = /\.(md|markdown|txt)$/i

/** doc.create 参数：空白稿。标题固定默认值，绝不因标题为空而阻断。#23 preset：左栏「文体」下拉所选，省略为出厂空白。 */
export function blankDocParams(preset = 'blank') {
  return { title: DEFAULT_TITLE, preset: String(preset || 'blank'), start_mode: 'brief', brief: '' }
}

/** 未命名稿（含重名后由用户保留的默认标题）在列表里淡色显示。 */
export function isUntitled(title) {
  return String(title || '').trim() === DEFAULT_TITLE
}

/** #28 正文里第一个一级标题（`# xxx`，不认 `##`）的文字；必须是第一个非空行（与出件取标题的位置一致），否则为空字符串。 */
export function bodyTitle(body) {
  const first = String(body || '').split('\n').find(line => line.trim() !== '')
  const m = first && first.match(/^#[ \t]+(.+?)[ \t#]*$/)
  return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 200) : ''
}

/**
 * #28 改标题对话框：提示文字与「留空时用什么」。正文首行有 `# 标题` 且与现标题不同 → 留空即用它（起草后一键改名）；
 * 否则留空＝不改。宿主 ctx.ui.prompt 只有一个参数，默认值只能写进提示文字。
 */
export function renamePrompt(title, body) {
  const suggest = bodyTitle(body)
  const useSuggest = suggest && suggest !== String(title || '').trim()
  return {
    message: `改标题（现为「${title}」；导出 Word 的文件名随标题变）。新标题${useSuggest ? `（留空则用正文标题「${suggest}」）` : '（留空则不改）'}：`,
    fallback: useSuggest ? suggest : '',
  }
}

/** #28 对话框返回值 → 要提交的新标题；null（取消）或留空且无默认 → ''（不调用 doc.rename）。 */
export function renameTarget(typed, fallback) {
  if (typed === null || typed === undefined) return ''
  return String(typed).replace(/\s+/g, ' ').trim() || String(fallback || '')
}

/**
 * 导入路线：文本类直接读成 Markdown 走 doc.create；办公文档走 doc.import_file 后台转换。
 * @param {{ name: string, size: number }} file
 * @returns {{ kind: 'text' | 'office', title: string, name: string }}
 */
export function importPlan(file) {
  if (!file || !file.name) throw new Error('请选择文档')
  const name = String(file.name)
  const title = name.replace(/\.[^.]+$/, '').trim() || DEFAULT_TITLE
  if (TEXT_IMPORT.test(name)) return { kind: 'text', title, name }
  if (Number(file.size) > IMPORT_MAX_BYTES) throw new Error('原件超过 1.4MB，请先转为 Markdown 再导入')
  return { kind: 'office', title, name }
}
