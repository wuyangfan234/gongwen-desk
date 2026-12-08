/**
 * #54 删除稿件：确认框文案（纯函数，页面 index.mjs 的 deleteDoc 调它）。
 * 没有回收站：恢复只能靠 Git 历史，确认框里写明；已定稿 / 已归档再补一句阶段说明。
 */
export const DELETE_RECOVER = '可从 Git 历史找回。'

export function deleteConfirmText(doc) {
  const title = String(doc?.title || '').trim() || '未命名稿'
  const base = `删除《${title}》？正文、附件与历史轮次会一并删除，并从文稿库移除。${DELETE_RECOVER}`
  if (doc?.stage === 'archived') return `${base}\n这篇已归档：删除后归档页不再列出它，归档记录随稿一并删除。`
  if (doc?.stage === 'frozen') return `${base}\n这篇已定稿：定稿正文与定稿记录一并删除。`
  return base
}

export const deletedText = doc => `已删除《${String(doc?.title || '').trim() || '未命名稿'}》`
