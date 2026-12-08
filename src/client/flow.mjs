// 去繁为简：把「每篇稿都要重复点一遍」的几步收掉。纯逻辑，不碰 DOM，便于单测。
import { isUntitled, bodyTitle } from './newdoc.mjs'
import { annoItems } from './annotate.mjs'

/** 还叫「未命名稿」、而正文首行已经有「# 标题」→ 返回该标题（自动改名用）；否则空字符串（用户起过的名字绝不动）。 */
export function autoTitle(title, body) {
  return isUntitled(title) ? bodyTitle(body) : ''
}

/**
 * 空白稿的第一版初稿：稿纸上还一个字都没有时，助手交来的整篇初稿没有「原文」可对照，直接写进稿纸。
 * 返回要自动接受的待处理条目（带 round）；稿纸已有内容、已进核实 / 定稿、或没有待处理条目时返回 []（照常由人逐条定）。
 */
export function firstDraftItems(doc) {
  if (!doc || String(doc.body || '').trim() !== '') return []
  if (!['new', 'draft'].includes(doc.meta?.stage)) return []
  // pending_changes 是按轮次分组的（doc.get 原样）：与页面画修改卡片同一个 annoItems 摊平，每条带上 round。
  return annoItems(doc.pending_changes).filter(i => i.status === 'pending')
}

/**
 * #61 无工具模式落成修改后，对话里那一行说明。服务端（change.adopt）写的是「…在修改条上逐条接受或拒绝。正文尚未改变。」；
 * 但空白稿的第一版初稿随后会被 acceptFirstDraft 直接写进稿纸（同一判据：正文为空、阶段 new / draft、这篇稿还没自动写过），
 * 照抄那句就和稿纸上已经出现的初稿矛盾（#61 新装用户第一轮真机见到）。这种情况换成如实的说法；其余情况原样返回。
 */
export function adoptedNote(message, doc, firstDrafted) {
  const text = String(message ?? '')
  const id = doc?.meta?.id
  if (!id || firstDrafted?.has?.(id) || String(doc.body || '').trim() !== '' || !['new', 'draft'].includes(doc.meta?.stage)) return text
  const tail = '，在修改条上逐条接受或拒绝。正文尚未改变。'
  if (!text.includes(tail)) return text
  return text.replace(tail, '；这是空白稿的第一版初稿，直接写进稿纸、不用逐条接受（写不进时照常留在修改条上），之后的修改照常逐条处理。')
}

/** 工具条上只放有话要说的闸门：已过、需重过、或文体要求必过的；可选又从没过过的不占位（右栏「核实」里照常三道全列）。 */
export function toolbarGates(pills) {
  return (pills || []).filter(p => p.required || p.state !== 'none')
}
