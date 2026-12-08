// #38 选中段落交给对话：稿纸里划选一段 → 选区工具条「引用到对话」→ 该段作为一条引用进输入区上方的引用条（带段号）→
// 发送时按「【引用第 n 段】原文」拼在用户要求前面，随这条消息交给宿主。
// 纯模块：段号计算、引用条文字、消息拼接、加入规则；页面（index.mjs）只负责取选区、画引用条、接发送。
// 段号口径与 get_document 的 [n]、修改条、批注同一套：标题块 para=0、不计段号（见 docs/CONTRACTS.md「修改」）。

import { paraTarget } from './review.mjs'

/** 每篇稿的输入区最多挂几条引用。 */
export const QUOTES_MAX = 5
/** 引用条（chip）上显示原文的前几个字。 */
export const QUOTE_CHIP_CHARS = 20

/**
 * 稿纸第 index 块的段号。blocks 与 paraTarget 同口径（[{heading, text}]，来自 paperBlocks()，已剔除虚拟光标等装饰节点）：
 * 标题块 = 0；正文块 = 自它往前（含它）的非标题块个数。算完用 paraTarget 按段号反查一次，对不回同一块返回 -1（不猜）。
 */
export function paraOfBlock(blocks, index) {
  if (!Array.isArray(blocks) || index < 0 || index >= blocks.length) return -1
  if (blocks[index].heading) return 0
  let n = 0
  for (let i = 0; i <= index; i++) if (!blocks[i].heading) n++
  return paraTarget(blocks, { para: n }) === index ? n : -1
}

/**
 * 「第 n 段」；标题块（para 0）里一级标题写「标题」，二级及以下（引用时记 sub: true）写「小标题」，免得模型当成文章总标题。
 * 只改显示与消息里的文字，段号口径不变（所有标题块 para 都是 0）。
 */
export const quoteWhere = q => (q.para > 0 ? `第 ${q.para} 段` : q.sub ? '小标题' : '标题')

/** 引用条上的文字：「第 n 段 · 前 20 字…」（原文不超过 20 字时不加省略号）。 */
export function quoteChipText(q) {
  const t = String(q.text || '').replace(/\s+/g, ' ').trim()
  const head = [...t].slice(0, QUOTE_CHIP_CHARS).join('')
  return `${quoteWhere(q)} · ${head}${[...t].length > QUOTE_CHIP_CHARS ? '…' : ''}`
}

/** 一条引用在消息里的写法：「【引用第 n 段】原文」，标题为「【引用标题】原文」，小标题为「【引用小标题】原文」。 */
export const quoteLine = q => `【引用${quoteWhere(q)}】${q.text}`

/**
 * 发给宿主的消息：每条引用一行、按加入顺序排在前面，空一行后接用户输入的要求；没有引用就是原文字；只有引用没有文字时只有引用行。
 */
export function composeQuoted(quotes, text) {
  const lines = (quotes || []).map(quoteLine)
  if (!lines.length) return text
  return text ? `${lines.join('\n')}\n\n${text}` : lines.join('\n')
}

/** 同一段同一原文算同一条引用。 */
export const sameQuote = (a, b) => a.para === b.para && a.text === b.text

/**
 * 往引用列表里加一条：返回 {list}（新数组）或 {error}（不加，页面把 error 当提示显示）。
 * - 原文去掉首尾空白后为空：拒。
 * - 已有同一条：拒（不重复挂）。
 * - 已满 QUOTES_MAX 条：拒。
 */
export function addQuote(list, q) {
  const text = String(q?.text || '').trim()
  if (!text) return { error: '选区里没有文字，没有引用' }
  const item = { para: q.para, text, ...(q.para === 0 && q.sub ? { sub: true } : {}) }
  if (list.some(x => sameQuote(x, item))) return { error: `${quoteWhere(item)}的这段已经在引用里了` }
  if (list.length >= QUOTES_MAX) return { error: `最多引用 ${QUOTES_MAX} 段：先移除一条再引用` }
  return { list: [...list, item] }
}

/** 读存储里的引用：只认 {para: 非负整数, text: 非空字符串}（标题块可带 sub: true），最多 QUOTES_MAX 条；坏值丢弃。 */
export function parseQuotes(v) {
  if (!Array.isArray(v)) return []
  return v.filter(q => q && Number.isInteger(q.para) && q.para >= 0 && typeof q.text === 'string' && q.text.trim())
    .slice(0, QUOTES_MAX).map(q => ({ para: q.para, text: q.text, ...(q.para === 0 && q.sub === true ? { sub: true } : {}) }))
}
