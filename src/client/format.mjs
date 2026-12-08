/** Minimal, escape-first Markdown for chat bubbles: **bold**, `code`, # headings. No raw HTML passes through. */
export function renderInline(text) {
  const esc = String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  return esc
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/^#{1,6}\s+(.+)$/gm, '<strong>$1</strong>')
}
/**
 * The host's built-in runtime names plugin tools `<server>__<name>` with `_` escaped as `_u`; Hermes (#15) reaches them
 * through the plugin's MCP server as `mcp__gongwen_desk__gongwen_desk__<name>`. Show the plugin's own name.
 */
export function toolLabel(name) {
  const m = /^(?:mcp__gongwen_desk__)?gongwen[-_]desk__(.+)$/.exec(String(name))
  return m ? m[1].replace(/_u/g, '_') : String(name)
}
/** Where a change applies, in the same numbering the assistant sees: [n] skips headings. */
export function itemPlace(item) {
  if (item.quote === '') return '文末追加'
  return item.para > 0 ? `第 ${item.para} 段` : '标题'
}
/** Composer shortcut hint; a frozen draft is read-only, so the way on is a new draft (R5), not a save. */
export function composerHintText(frozen) {
  return frozen ? '⌘↩ 发送 · 已定稿，正文只读；要再改请点「另起新稿」' : '⌘↩ 发送 · ⌘S 保存'
}
/**
 * Text shown on a change card. Inner line breaks are kept (the card renders with white-space: pre-wrap)
 * so a multi-paragraph draft reads as paragraphs; only the edge newlines an append carries are dropped.
 */
export function cardText(text) {
  return String(text).replace(/^\n+|\n+$/g, '')
}
