// #29 输入框按稿保存：每篇稿各有一份未发送的输入框草稿（文字 + 附件），切稿时换出、切回来恢复。
// - 文字（连同附件文件名）按稿存在 localStorage 的 COMPOSER_KEY 里，刷新页面后切回该稿仍能恢复文字。
// - 附件本身（浏览器 File）只按稿存在页面内存；刷新后拿不回来，按存下的文件名算出「丢失的附件」交给页面明示，
//   直到用户点「知道了」或该稿发送成功。
// - #38 引用（选区工具条「引用到对话」挂上的段落，[{para, text}]）是纯文本，与文字一起存在 localStorage，刷新后仍在；
//   切稿时同文字一样换出 / 换入，发送成功由 sent 一起清掉。旧草稿没有 quotes 键，读出为空列表。
// 纯模块：页面只负责把 input.value / state.attachments / state.quotes / 附件条与这里对接（见 index.mjs swapComposer）。

import { parseQuotes } from './quotes.mjs'

export const COMPOSER_KEY = 'gongwen-desk:composer'
/** 最多记多少篇稿的草稿（按最近修改时间保留），防止 localStorage 无限增长。 */
export const COMPOSER_MAX = 200

/** 读 localStorage 里的草稿表：坏值 / 不认识的结构一律当空表；每条只留 {text, files, at}，有引用时另带 quotes。 */
export function parseDrafts(raw) {
  let obj
  try { obj = JSON.parse(raw || 'null') } catch { return {} }
  const drafts = obj && typeof obj === 'object' && obj.drafts && typeof obj.drafts === 'object' ? obj.drafts : {}
  const out = {}
  for (const [id, d] of Object.entries(drafts)) {
    if (!d || typeof d !== 'object') continue
    const text = typeof d.text === 'string' ? d.text : ''
    const files = Array.isArray(d.files) ? d.files.filter(n => typeof n === 'string') : []
    const quotes = parseQuotes(d.quotes)
    if (!text.trim() && !files.length && !quotes.length) continue
    out[id] = { text, files, at: Number(d.at) || 0, ...(quotes.length ? { quotes } : {}) }
  }
  return out
}

/** 写回前按 at 倒序只留 max 条。 */
export function serializeDrafts(drafts, max = COMPOSER_MAX) {
  const keep = Object.entries(drafts).sort((a, b) => b[1].at - a[1].at).slice(0, max)
  return JSON.stringify({ v: 1, drafts: Object.fromEntries(keep) })
}

/** names 里去掉 present 里有的（按个数抵消：同名两份只带回一份时算丢一份）。 */
export function missingNames(names, present) {
  const left = [...present]
  return names.filter(n => { const i = left.indexOf(n); if (i < 0) return true; left.splice(i, 1); return false })
}

/**
 * @template L  附件列表（AttachmentList：length、files、clear()）
 */
export class ComposerDrafts {
  /**
   * @param {() => L} makeList 没有内存附件的稿拿到的空附件列表
   * @param {{load(): string|null, save(s: string): void}|null} store localStorage 适配（null = 只存内存）
   * @param {() => number} now
   */
  constructor(makeList, store = null, now = Date.now) {
    this.makeList = makeList
    this.store = store
    this.now = now
    /** @type {Map<string, L>} 别的稿的附件列表（输入框里正显示的那篇不在表里） */
    this.lists = new Map()
    /** @type {Map<string, string[]>} 刷新后拿不回来、还没被确认的附件文件名 */
    this.lostMap = new Map()
    let raw = null
    try { raw = store ? store.load() : null } catch { /* storage may be unavailable */ }
    this.saved = parseDrafts(raw)
  }

  persist() {
    if (!this.store) return
    try { this.store.save(serializeDrafts(this.saved)) } catch { /* storage may be unavailable */ }
  }

  /**
   * 记下某稿输入框当前内容（打字、加 / 删附件与引用、切走时调）。文字去掉空白为空、没有附件、没有引用、也没有待确认的丢失附件时删掉这条。
   * 存下的 files = 当前附件文件名 + 还没确认的丢失文件名（再刷新一次仍会提示）；quotes = 当前引用（没有就不写这个键）。
   */
  record(id, text, list, quotes = []) {
    if (!id) return
    const t = String(text || '')
    const files = [...list.files.map(f => f.name), ...(this.lostMap.get(id) || [])]
    const qs = parseQuotes(quotes)
    if (!t.trim() && !files.length && !qs.length) delete this.saved[id]
    else this.saved[id] = { text: t, files, at: this.now(), ...(qs.length ? { quotes: qs } : {}) }
    this.persist()
  }

  /**
   * 从 `from` 稿切到 `to` 稿：把当前输入框（text、list、quotes）记到 `from` 名下，取出 `to` 的草稿。
   * - 同一篇稿（from === to）返回 null，调用方什么都不动。
   * - `from` 为空（页面刚打开、还没有稿）不记。
   * - `to` 的附件列表：内存里有就是那一份（同一批 File），没有就是新的空列表——A 稿的附件不会出现在 B 稿。
   * - `to` 的文字与引用取自草稿表（localStorage，刷新后也在）；`lost` = 存下的文件名里内存列表没有的。
   * - #38 `to` 的引用是一份新数组：A 稿的引用不会出现在 B 稿。
   * @returns {{text: string, list: L, lost: string[], quotes: {para: number, text: string}[]} | null}
   */
  switch(from, to, text, list, quotes = []) {
    if (from === to) return null
    if (from) {
      this.record(from, text, list, quotes)
      if (list.length) this.lists.set(from, list)
      else this.lists.delete(from)
    }
    const next = this.lists.get(to) || this.makeList()
    this.lists.delete(to)
    const s = this.saved[to]
    const lost = s ? missingNames(s.files, next.files.map(f => f.name)) : []
    if (lost.length) this.lostMap.set(to, lost)
    else this.lostMap.delete(to)
    return { text: s ? s.text : '', list: next, lost, quotes: s?.quotes ? s.quotes.map(q => ({ ...q })) : [] }
  }

  /** 这篇稿待确认的丢失附件文件名。 */
  lost(id) { return this.lostMap.get(id) || [] }

  /** 用户点了「知道了」：不再提示，按当前输入框重记一次。 */
  dismissLost(id, text, list, quotes = []) {
    this.lostMap.delete(id)
    this.record(id, text, list, quotes)
  }

  /** 某稿的一轮已被宿主受理：清掉该稿存着的草稿（文字、文件名、引用、丢失提示）；附件列表由发送自己清。 */
  sent(id) {
    delete this.saved[id]
    this.lostMap.delete(id)
    this.persist()
  }

  /**
   * #54 这篇稿被删了：草稿表里的文字 / 文件名 / 引用、内存里的附件列表（clear → revokeObjectURL）、丢失提示全部忘掉，
   * 之后 switch(…, id) 拿到的是空输入框——删掉的稿切回来不复活草稿与附件。输入框正显示的那份由调用方另清。
   */
  forget(id) {
    if (!id) return
    delete this.saved[id]
    const list = this.lists.get(id)
    if (list) { list.clear(); this.lists.delete(id) }
    this.lostMap.delete(id)
    this.persist()
  }

  /** 这篇稿存着的草稿（测试与取证用）。 */
  peek(id) { return this.saved[id] || null }

  /** 页面卸载：清空内存里存着的附件列表（AttachmentList.clear 会 revokeObjectURL）；localStorage 的文字保留。 */
  clearAll() {
    for (const l of this.lists.values()) l.clear()
    this.lists.clear()
  }
}
