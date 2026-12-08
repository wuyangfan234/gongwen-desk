/**
 * #34 切稿保会话：对话栏按稿缓存。
 *
 * 一次只显示一篇稿的对话（非目标：多稿并行对话）。切走时把当前对话栏原样停放（DOM 节点、流式气泡、运行中与否、
 * 进行中的一轮 pending），切回同一篇、同一 Agent、同一宿主会话时整段取回，不重建、不重拉历史。
 * 停放时那一轮还在跑：订阅（HostSession）不关，事件照常落进停放的节点（见 index.mjs onEvent → parkedEvent），
 * 切回时直接接上这条订阅；没在跑的订阅关掉，切回时重连（sessions.connect）。
 *
 * 键 = 稿件 id + Agent + 宿主会话 id：同一篇稿换了 Agent 或会话（Studio 里删了、chat.prepare 新建了）就不算同一段对话，
 * 取不到；取的时候同一篇稿的其他条目一并作废（交给调用方关订阅）。
 */
export const CHAT_CACHE_LIMIT = 8

const keyOf = (docId, agent, sid) => `${docId}\u0000${agent}\u0000${sid}`

export class ChatCache {
  constructor(limit = CHAT_CACHE_LIMIT) {
    this.limit = limit
    this.map = new Map()
  }

  /** 停放一段对话；超出上限时挤掉最早停放的（返回被挤掉 / 被替换的条目，调用方关它们的订阅）。 */
  park(entry) {
    const key = keyOf(entry.docId, entry.agent, entry.sid)
    const out = []
    if (this.map.has(key)) { out.push(this.map.get(key)); this.map.delete(key) }
    this.map.set(key, entry)
    while (this.map.size > this.limit) {
      const [k, v] = this.map.entries().next().value
      this.map.delete(k)
      out.push(v)
    }
    return out
  }

  /** 某篇稿当前停放着的条目（不取走；事件路由用）。同一篇稿只会有一条在跑的订阅。 */
  find(docId) {
    for (const v of this.map.values()) if (v.docId === docId) return v
    return null
  }

  /**
   * 切回某篇稿：取走与 (稿, Agent, 会话) 完全对得上的那条；同稿其余条目作废。
   * 返回 { hit, dropped }：hit 为取回的条目或 null，dropped 为作废的条目（调用方关订阅）。
   */
  take(docId, agent, sid) {
    const key = keyOf(docId, agent, sid)
    const hit = sid ? this.map.get(key) || null : null
    const dropped = []
    for (const [k, v] of [...this.map]) {
      if (v.docId !== docId) continue
      this.map.delete(k)
      if (k !== key || !hit) dropped.push(v)
    }
    return { hit, dropped }
  }

  /** 页面卸载：全部取出（调用方关订阅）。 */
  clear() {
    const all = [...this.map.values()]
    this.map.clear()
    return all
  }

  get size() { return this.map.size }
}
