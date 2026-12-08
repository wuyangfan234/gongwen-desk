// #22 设置页「用量与采纳」（设计文档 §5.4、§13 建议五）：按模型 × 文体统计修改条数与采纳率。
// 数字由服务端 usage.stats 直接从稿件仓库 changes/*.yaml 现算（不另存统计账）；这里只排版。
// 打开设置页、点「刷新」、页面重新可见（从写作台切回来）时都重新读，接受/拒绝之后数字随之变化。

export const UNKNOWN_MODEL = '未知模型'
const PRESET_LABEL = { blank: '通用（blank）' }
export const presetLabel = p => PRESET_LABEL[p] || p || PRESET_LABEL.blank

/** 采纳率文字：接受 ÷ 已决定（接受 + 拒绝）；一条都没决定（rate 省略）显示「—」。 */
export function rateText(row) {
  const decided = (row?.accepted || 0) + (row?.rejected || 0)
  if (!decided || typeof row?.rate !== 'number') return '—'
  return `${(Math.round(row.rate * 1000) / 10).toFixed(1)}%`
}

/** usage.stats → 表格行（全是给人看的字符串）。 */
export function usageTable(stats) {
  return (Array.isArray(stats?.rows) ? stats.rows : []).map(r => ({
    model: r.model || UNKNOWN_MODEL,
    title: r.model ? `${r.model}${r.provider ? `（${r.provider}）` : ''}` : '没有记录模型名的修改：#21 之前的旧条目（by 只写了 assistant）或对话栏未选模型时提出的',
    preset: presetLabel(r.preset),
    total: String(r.total), accepted: String(r.accepted), rejected: String(r.rejected), pending: String(r.pending),
    stale: String(r.stale), rewrite: String(r.rewrite), rate: rateText(r),
    unknown: !r.model,
  }))
}

export const USAGE_COLUMNS = [['model', '模型'], ['preset', '文体'], ['total', '修改条数'], ['accepted', '已接受'], ['rejected', '已拒绝'], ['pending', '待处理'], ['stale', '失效'], ['rate', '采纳率'], ['rewrite', '其中换模型重写']]

export async function mountUsage(box, ctx, { h, errText }) {
  const msg = h('p', { class: 'gd-hint', 'data-role': 'usage-msg' })
  const tbody = h('tbody')
  const refreshBtn = h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'usage-refresh', onclick: () => load() }, '刷新')
  box.replaceChildren(
    h('div', { class: 'gd-row gd-usage-head' }, h('h3', { text: '用量与采纳' }), h('span', { class: 'gd-spacer' }), refreshBtn),
    h('p', { class: 'gd-hint', text: '按模型 × 文体统计助手与「换模型重写」提出的修改：条数、已接受、已拒绝、待处理与采纳率（接受 ÷ 已决定，已决定＝接受＋拒绝）。数字直接从稿件仓库每篇稿的 changes/*.yaml 现算，不另记一本账。#21 之前没有记模型名的修改归「未知模型」。' }),
    h('div', { class: 'gd-roles-wrap' }, h('table', { class: 'gd-roles-table gd-usage-table', 'data-role': 'usage-table' },
      h('thead', {}, h('tr', {}, ...USAGE_COLUMNS.map(([, t]) => h('th', { text: t })))), tbody)),
    msg)
  let busy = false
  async function load() {
    if (busy) return
    busy = true
    refreshBtn.disabled = true
    msg.className = 'gd-hint'
    msg.textContent = '统计中…'
    try {
      const stats = await ctx.rpc.call('usage.stats')
      const rows = usageTable(stats)
      tbody.replaceChildren(...(rows.length ? rows.map(r => h('tr', { 'data-model': r.unknown ? '' : r.model, class: r.unknown ? 'gd-usage-unknown' : '' },
        ...USAGE_COLUMNS.map(([k]) => h('td', { 'data-col': k, ...(k === 'model' ? { title: r.title } : {}), text: r[k] }))))
        : [h('tr', {}, h('td', { colspan: String(USAGE_COLUMNS.length), class: 'gd-empty', text: '还没有任何修改记录。' }))]))
      const now = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date())
      msg.textContent = `共 ${stats.docs} 篇稿、${stats.items} 条修改 · 统计于 ${now}（北京时间）`
    } catch (e) {
      msg.className = 'gd-hint bad'
      msg.textContent = `统计失败：${errText(e)}`
    } finally { busy = false; refreshBtn.disabled = false }
  }
  const doc = box.ownerDocument
  const onVisible = () => { if (doc.visibilityState === 'visible') load() }
  doc.addEventListener('visibilitychange', onVisible)
  const win = doc.defaultView
  win?.addEventListener?.('focus', onVisible)
  await load()
  return () => { doc.removeEventListener('visibilitychange', onVisible); win?.removeEventListener?.('focus', onVisible) }
}
