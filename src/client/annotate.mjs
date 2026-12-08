// #37 修改的行内批注：稿纸右侧页边距上的常驻小圆标 + 点开的气泡。
//
// 稿纸是 ProseMirror（Milkdown）：往它自己的节点上加 class / 子元素会被改回去，所以批注是 paperHost 里另叠的一层
// （与 locatePara 的 2.4 秒闪框 gd-flash-ov 是两层，互不干扰），按块的 getBoundingClientRect() 差值摆放，不碰编辑器节点。
// 标记放在版心右侧的 padding 里（不压字、不引起重排）；层本身 pointer-events:none，只有圆标与气泡接收点击。
// 段号与原文片段的定位复用 review.mjs 的 paraTarget（先按原文片段、再按段号，标题不计），块列表由调用方给
// （index.mjs 的 paperBlocks：已剔除 ProseMirror 首个虚拟光标装饰节点）。批注不持久化：每次 set / relayout 现算。
import { paraTarget } from './review.mjs'

/** 圆标直径（px）。版心右侧页边距 64px（窄屏 36px）放得下。 */
export const ANNO_SIZE = 20
/** 气泡宽度（px）。稿纸外右侧放得下就放外面，否则贴着圆标覆盖在稿纸右部。 */
export const ANNO_POP_W = 320
/** 批注栏（Word 式）：稿纸右侧外面的一列批注卡片的宽度与离稿纸的间隔。 */
export const RAIL_W = 232
export const RAIL_GAP = 12

/** 没能对上稿纸块的条目（正文已改过）：不能丢，批注栏里单列在最上面 / 圆标模式下挂一个顶部圆标。 */
export function looseItems(groups, items) {
  const seen = new Set(groups.flatMap(g => g.items))
  return (items || []).filter(i => !seen.has(i))
}

/** 批注卡片自上而下排：各自对齐所批的那一块，放不下就顺次往下推（留 gap）。heights 是各卡片的实际高度。 */
export function stack(tops, heights, gap = 8) {
  const out = []
  let floor = 0
  tops.forEach((t, k) => { const top = Math.max(t, floor); out.push(top); floor = top + (heights[k] || 0) + gap })
  return out
}

/**
 * 要画批注的条目：待处理的修改，以及被润色校验拦截、还没点「知道了」的（#25，服务端记 decided_at、状态仍是 blocked）。
 * 已接受 / 已拒绝 / 失效的不画。每条带上轮次与该轮的提出方（旧条目没有 by 时显示它）。
 */
export function annoItems(rounds) {
  return (rounds || []).flatMap(r => (r.items || []).filter(i => i.status === 'pending' || (i.status === 'blocked' && !i.decided_at)).map(i => ({ ...i, round: r.round, roundBy: r.by })))
}

/**
 * 批注只画在「这份稿纸所属的那篇稿」上：换稿时 openDoc 先把 state.doc 换成新稿、稿纸还是旧稿的，
 * 这时把新稿的修改按原文片段 / 段号摆到旧稿纸上就是串稿。不同篇一律不画。
 */
export function annoFor(items, paperDocId, docId) {
  return paperDocId && paperDocId === docId ? items : []
}

/**
 * 按稿纸块分组：blocks 是 [{heading, text}]（与 paraTarget 同口径）；返回 [{index, items}]，按块的先后排序。
 * 同一块的多条合成一组（一个圆标，数字是条数）；找不到对应块的条目（正文已改过）不画，留给右栏「修改」列表。
 * 文末追加（quote 为空）挂在最后一个非标题块上。
 */
export function groupByBlock(blocks, items) {
  const by = new Map()
  for (const it of items) {
    let i = it.quote === '' ? lastBody(blocks) : paraTarget(blocks, { para: it.para, quote: it.quote })
    if (i < 0) continue
    if (!by.has(i)) by.set(i, [])
    by.get(i).push(it)
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([index, list]) => ({ index, items: list }))
}
/** 一条修改在页面上的键：编号只在轮内唯一（换模型重写每轮都是 c1），所以带上轮次。 */
export const itemKey = i => `${i.round}:${i.id}`
function lastBody(blocks) {
  for (let i = blocks.length - 1; i >= 0; i--) if (!blocks[i].heading) return i
  return blocks.length - 1
}

/**
 * 圆标在稿纸坐标系（paperHost 左上为原点）里的位置。
 * - 横向：放在版心右侧 padding 的正中（left ≥ 版心右缘，不压字）；padding 放不下时贴着稿纸右缘内侧。
 * - 纵向：对齐块的第一行；标题（para 0）放在标题右上方（块顶上提半个圆标）。
 * host / block 是 getBoundingClientRect() 的结果；padRight 是 paperHost 的右内边距。
 */
export function markerPos({ host, block, padRight, size = ANNO_SIZE, heading = false, lineH = 38 }) {
  const contentRight = host.width - padRight
  const left = padRight >= size + 4 ? contentRight + (padRight - size) / 2 : host.width - size - 2
  const top0 = block.top - host.top
  const top = heading ? Math.max(4, top0 - size / 2) : top0 + Math.max(0, (Math.min(block.height, lineH) - size) / 2)
  return { top: Math.round(top), left: Math.round(left) }
}

/** 相邻圆标纵向重叠时往下推，保持至少 2px 间隔（短段落连着两段都有修改时）。 */
export function spread(tops, size = ANNO_SIZE) {
  const out = []
  for (const t of tops) out.push(out.length && t < out[out.length - 1] + size + 2 ? out[out.length - 1] + size + 2 : t)
  return out
}

/**
 * 批注层。用法：new Annotations({ h, host, blocks, renderPop }) → set(items) 画 / 重画；relayout() 按当前块位置重摆；
 * detach() 清空（换稿、稿纸重建前）；dispose() 断开观察器。
 * - host：paperHost（position:relative 的稿纸容器）。
 * - blocks()：当前稿纸顶层块元素（已剔除装饰节点），与 locatePara 同一份。
 * - renderPop(group, close)：气泡正文（修改卡片 + 接受 / 拒绝按钮），由页面画，按钮走同一个 decide。
 * - wrap()：滚动容器（稿纸外右侧还有没有地方放气泡）。
 * 位置重算：ResizeObserver（稿纸与编辑区尺寸变了：内容增删、窗口 resize、侧栏收起）+ MutationObserver（编辑区内容变了），
 * 合并到下一帧做一次；滚动不用重算（层在稿纸里随稿纸一起滚）。
 */
export class Annotations {
  constructor({ h, host, blocks, renderPop, renderThread = null, rail = null, wrap = () => null, win = globalThis.window, RO = globalThis.ResizeObserver, MO = globalThis.MutationObserver, raf = globalThis.requestAnimationFrame, size = ANNO_SIZE }) {
    Object.assign(this, { h, host, blocks, renderPop, renderThread, rail, wrap, win, size })
    this.threads = []
    this.items = []
    this.marks = []
    this.pop = null
    this.openIndex = -1
    this.layer = h('div', { class: 'gd-anno-layer', 'data-role': 'anno-layer', 'aria-label': '修改批注' })
    this.raf = raf ? f => raf(f) : f => setTimeout(f, 16)
    this.queued = false
    this.relayouts = 0
    const kick = () => this.schedule()
    this.ro = RO ? new RO(kick) : null
    this.mo = MO ? new MO(kick) : null
    this.onResize = kick
    this.win?.addEventListener?.('resize', this.onResize)
    this.watched = null
  }

  /** 合并到下一帧重摆一次（观察器一次编辑可能触发好几回）。 */
  schedule() {
    if (this.queued) return
    this.queued = true
    this.raf(() => { this.queued = false; this.relayout() })
  }

  /** 换一批条目（换稿 / 读稿后 / 处理一条修改后）。 */
  set(items) {
    this.items = items || []
    this.relayout()
  }

  /** 稿纸重建前：清掉圆标与气泡、停止观察旧编辑区。层本身留着，下次 set 时重新挂回稿纸。 */
  detach() {
    this.items = []
    this.close()
    this.layer.replaceChildren()
    this.marks = []
    this.threads = []
    this.rail?.(false)
    this.layer.remove?.()
    this.unwatch()
  }

  dispose() {
    this.detach()
    this.ro?.disconnect?.()
    this.mo?.disconnect?.()
    this.win?.removeEventListener?.('resize', this.onResize)
  }

  unwatch() {
    if (!this.watched) return
    this.ro?.disconnect?.()
    this.mo?.disconnect?.()
    this.watched = null
  }

  /** 观察稿纸与它的编辑区（编辑区换了就换着观察）。 */
  watch(els) {
    const pm = els[0]?.parentNode || null
    if (this.watched && this.watched === pm) return
    this.unwatch()
    this.watched = pm || this.host
    this.ro?.observe?.(this.host)
    if (pm) {
      this.ro?.observe?.(pm)
      this.mo?.observe?.(pm, { childList: true, subtree: true, characterData: true })
    }
  }

  /** 按当前块位置重画全部圆标；开着的气泡若那一块仍有修改就跟着重画，否则关掉。 */
  relayout() {
    this.relayouts++
    const els = this.items.length ? this.blocks() : []
    const groups = groupByBlock(els.map(el => ({ heading: /^H[1-6]$/.test(el.tagName), text: el.textContent || '' })), this.items)
    const loose = looseItems(groups, this.items)
    // 批注栏放不放得下由页面说了算（它同时给稿纸让出位置）；没有条目时一定收起。
    const railOn = Boolean(this.renderThread && this.rail?.(groups.length + loose.length > 0))
    if (!groups.length && !loose.length) {
      this.layer.replaceChildren()
      this.marks = []
      this.threads = []
      this.close()
      this.layer.remove?.()
      if (!this.items.length) this.unwatch()
      return
    }
    if (this.layer.parentNode !== this.host) this.host.append(this.layer)
    this.watch(els)
    const host = this.host.getBoundingClientRect()
    const padRight = this.padRight()
    const rects = groups.map(g => els[g.index].getBoundingClientRect())
    if (railOn) { this.drawRail(groups, loose, rects, host); return }
    this.threads = []
    const pos = groups.map((g, k) => markerPos({ host, block: rects[k], padRight, size: this.size, heading: /^H[1-6]$/.test(els[g.index].tagName) && g.items.every(i => i.para === 0) }))
    const tops = spread(pos.map(p => p.top), this.size)
    this.marks = groups.map((g, k) => {
      const blocked = g.items.every(i => i.status === 'blocked')
      const first = g.items[0]
      const where = first.quote === '' ? '文末追加' : first.para > 0 ? `第 ${first.para} 段` : '标题'
      const el = this.h('button', {
        type: 'button', class: `gd-anno-mark${blocked ? ' blocked' : ''}${this.openIndex === g.index ? ' open' : ''}`, 'data-act': 'anno-open', 'data-para': String(first.para), 'data-block': String(g.index), 'data-n': String(g.items.length),
        title: `${where}：${g.items.length} 条${blocked ? '被拦截的' : '待处理'}修改（点开查看原文与改后）`, 'aria-label': `${where} ${g.items.length} 条修改`,
        onclick: e => { e?.stopPropagation?.(); this.openIndex === g.index ? this.close() : this.open(g.index) },
      }, String(g.items.length))
      Object.assign(el.style, { top: `${tops[k]}px`, left: `${pos[k].left}px` })
      return { el, index: g.index, items: g.items, top: tops[k], left: pos[k].left, bottom: Math.round(rects[k].top + rects[k].height - host.top) }
    })
    // 对不上原文位置的条目：稿纸右上角单挂一个圆标（块号 -1），点开照样能处理。
    if (loose.length) {
      const left = this.marks[0]?.left ?? markerPos({ host, block: { top: host.top, height: 0 }, padRight, size: this.size }).left
      const el = this.h('button', {
        type: 'button', class: `gd-anno-mark loose${this.openIndex === -2 ? ' open' : ''}`, 'data-act': 'anno-open', 'data-block': '-2', 'data-n': String(loose.length),
        title: `${loose.length} 条修改对不上原文位置（正文改过了），点开处理`, 'aria-label': `${loose.length} 条对不上位置的修改`,
        onclick: e => { e?.stopPropagation?.(); this.openIndex === -2 ? this.close() : this.open(-2) },
      }, String(loose.length))
      Object.assign(el.style, { top: '6px', left: `${left}px` })
      this.marks.unshift({ el, index: -2, items: loose, top: 6, left, bottom: 6 + this.size })
    }
    this.layer.replaceChildren(...this.marks.map(m => m.el))
    if (this.openIndex !== -1) {
      if (this.marks.some(m => m.index === this.openIndex)) this.open(this.openIndex)
      else this.close()
    }
  }

  /**
   * 批注栏（Word 式）：每个有修改的块一张批注卡片，常驻在稿纸右侧外面、对齐所批的那一块；被批的块铺一层淡底色，
   * 鼠标停在卡片上（或焦点进去）时加深，看得出这条批注说的是哪一段。对不上位置的条目单列在最上面。
   */
  drawRail(groups, loose, rects, host) {
    this.close()
    this.marks = []
    const left = Math.round(host.width + RAIL_GAP)
    const entries = [
      ...(loose.length ? [{ index: -2, items: loose, top: 0, band: null }] : []),
      ...groups.map((g, k) => ({ index: g.index, items: g.items, top: Math.max(0, Math.round(rects[k].top - host.top)), band: { top: Math.round(rects[k].top - host.top), height: Math.round(rects[k].height) } })),
    ]
    this.threads = entries.map(e => {
      const band = e.band ? this.h('div', { class: 'gd-anno-band', 'data-role': 'anno-band', 'data-block': String(e.index) }) : null
      if (band) Object.assign(band.style, { top: `${e.band.top}px`, height: `${e.band.height}px` })
      const lit = on => band?.classList?.toggle?.('on', on)
      const el = this.h('div', {
        class: `gd-anno-thread${e.index === -2 ? ' loose' : ''}`, 'data-role': 'anno-thread', 'data-block': String(e.index), 'data-n': String(e.items.length),
        onmouseenter: () => lit(true), onmouseleave: () => lit(false), onfocusin: () => lit(true), onfocusout: () => lit(false), onclick: ev => ev?.stopPropagation?.(),
      }, ...[].concat(this.renderThread({ index: e.index, items: e.items, para: e.items[0].para, loose: e.index === -2 })))
      Object.assign(el.style, { top: `${e.top}px`, left: `${left}px`, width: `${RAIL_W}px` })
      return { ...e, el, band }
    })
    this.layer.replaceChildren(...this.threads.flatMap(t => [t.band, t.el]).filter(Boolean))
    // 卡片高度画出来才知道：量完再顺次往下推，互不压住。
    const tops = stack(this.threads.map(t => t.top), this.threads.map(t => t.el.offsetHeight || 0))
    this.threads.forEach((t, k) => { t.top = tops[k]; t.el.style.top = `${tops[k]}px` })
  }

  padRight() {
    const v = parseFloat(this.win?.getComputedStyle?.(this.host)?.paddingRight)
    return Number.isFinite(v) ? v : 64
  }

  /** 点开一个圆标：气泡列出这一块的全部修改。 */
  open(index) {
    const m = this.marks.find(x => x.index === index)
    if (!m) return
    this.openIndex = index
    for (const x of this.marks) x.el.classList?.toggle?.('open', x === m)
    if (!this.pop) {
      this.pop = this.h('div', { class: 'gd-anno-pop', role: 'dialog', 'data-role': 'anno-pop', 'aria-label': '这一段的修改', onkeydown: e => { if (e.key === 'Escape') this.close() }, onclick: e => e?.stopPropagation?.() })
    }
    const pop = this.pop
    pop.dataset.block = String(index)
    pop.replaceChildren(...[].concat(this.renderPop({ index, items: m.items, para: m.items[0].para }, () => this.close())))
    // 稿纸外右侧放得下就放外面（不挡字）；否则右对齐放在这一段的下方（被改的这段整段露着，盖住的是后文，
    // 点开才有，关掉不留痕迹）。
    const host = this.host.getBoundingClientRect()
    const wrap = this.wrap()?.getBoundingClientRect?.()
    const outside = wrap ? wrap.right - host.right - 12 >= ANNO_POP_W : false
    const left = outside ? host.width + 8 : Math.max(8, m.left + this.size - ANNO_POP_W)
    const top = outside ? m.top - 6 : Math.max(m.top + this.size, m.bottom) + 6
    Object.assign(pop.style, { top: `${top}px`, left: `${left}px`, width: `${ANNO_POP_W}px` })
    pop.dataset.side = outside ? 'outside' : 'inside'
    if (pop.parentNode !== this.layer) this.layer.append(pop)
  }

  /** 开着的气泡里那些条目的键（轮次:编号）；没开着为 []。处理一条修改前记下，重画后据此找回同一块。 */
  openKeys() {
    const m = this.marks.find(x => x.index === this.openIndex)
    return m ? m.items.map(itemKey) : []
  }

  /**
   * 重画后重新打开「还含有这些条目之一」的那一块（按条目找块，不用旧块号：接受后正文变了、块号可能移位）。
   * 那一块的修改都处理完了（没有圆标含这些条目）就保持关闭。返回是否打开了。
   */
  reopen(keys) {
    const want = new Set(keys || [])
    const m = want.size ? this.marks.find(x => x.items.some(i => want.has(itemKey(i)))) : null
    if (!m) return false
    this.open(m.index)
    return true
  }

  close() {
    this.openIndex = -1
    for (const x of this.marks) x.el.classList?.toggle?.('open', false)
    if (this.pop) { this.pop.replaceChildren(); this.pop.remove?.() }
  }
}
