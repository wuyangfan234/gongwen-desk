// #26 第 7 期：归档页与稿库检索的页面侧纯函数（不碰 DOM，tests/archive-ui.test.mjs 直接单测）。
//
// - 左栏两种视图：「文稿」（未归档的稿，按年月分组，#13 原样）与「归档」（只列 archived，按文体 / 年月 / 项目筛选）。
// - 检索框：「文稿」视图搜全部稿（含冻结、归档），「归档」视图只搜归档稿；命中按稿名 + 段号 + 片段列出。
import { docMonth } from './ui/tree.mjs'

export const LEFT_VIEWS = ['docs', 'archive']
export const ARCHIVE_ALL = ''
export const MODE_LABEL = { fts: 'FTS5 trigram', like: 'LIKE（两字词）', 'fts+like': 'FTS5 trigram + LIKE（两字词）', none: '—' }

/** 「文稿」树只列未归档的稿（归档稿去「归档」页）。 */
export const deskDocs = docs => (Array.isArray(docs) ? docs : []).filter(d => d?.stage !== 'archived')
/** 「归档」页：只列归档稿，归档时间新的在前（没有归档时间的按更新时间）。 */
export const archivedDocs = docs => (Array.isArray(docs) ? docs : []).filter(d => d?.stage === 'archived')
  .sort((a, b) => String(b.archived_at || b.updated_at || '').localeCompare(String(a.archived_at || a.updated_at || '')) || String(b.id).localeCompare(String(a.id)))

/**
 * 三个筛选下拉的选项（只出现归档稿里真有的值）：
 * presets [{value, label, n}]（label 用文体名，查不到用 ID）、months [{value: YYYY-MM, label, n}]（新的在前）、projects [{value, label, n}]（空项目记作「未填项目」）。
 */
export function archiveFacets(docs, presetNames = {}) {
  const count = (list, key, label) => {
    const m = new Map()
    for (const d of list) { const k = key(d); const e = m.get(k) || { value: k, label: label(d, k), n: 0 }; e.n++; m.set(k, e) }
    return [...m.values()]
  }
  const list = archivedDocs(docs)
  return {
    presets: count(list, d => String(d.preset || 'blank'), (d, k) => presetNames[k] || k).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'zh-CN')),
    months: count(list, d => docMonth(d).key, d => docMonth(d).label).sort((a, b) => (a.value === 'other' ? 1 : b.value === 'other' ? -1 : b.value.localeCompare(a.value))),
    projects: count(list, d => String(d.project || ''), (d, k) => k || '未填项目').sort((a, b) => Number(a.value === '') - Number(b.value === '') || b.n - a.n || a.label.localeCompare(b.label, 'zh-CN')),
  }
}

/** 按筛选条件过滤归档稿；某项为 ARCHIVE_ALL（空字符串）表示不限。项目筛「未填项目」用特殊值 '\u0000'。 */
export const NO_PROJECT = '\u0000'
export function filterArchive(docs, { preset = ARCHIVE_ALL, month = ARCHIVE_ALL, project = ARCHIVE_ALL } = {}) {
  return archivedDocs(docs).filter(d => (!preset || String(d.preset || 'blank') === preset)
    && (!month || docMonth(d).key === month)
    && (!project || (project === NO_PROJECT ? !d.project : String(d.project || '') === project)))
}

/** 归档页一页取多少、最多翻几页（200 × 100 = 2 万篇，够用一辈子；超了如实标 truncated，页面写明只列了前多少篇）。 */
export const ARCHIVE_PAGE = 200
export const ARCHIVE_MAX_PAGES = 100
/**
 * 归档页的数据源：单独按 stage=archived 取，沿 next 游标取完。不能从「文稿」视图那份 doc.list {limit:200}
 * （按更新时间倒序的前 200 篇）里筛——归档稿之后不再更新，最容易被挤出前 200，挤出后在归档页和三个筛选里都会消失。
 * call 即 ctx.rpc.call。返回 {items, truncated}。
 */
export async function listArchived(call, { pageSize = ARCHIVE_PAGE, maxPages = ARCHIVE_MAX_PAGES } = {}) {
  const items = []
  let cursor
  for (let page = 0; page < maxPages; page++) {
    const res = await call('doc.list', { stage: 'archived', limit: pageSize, ...(cursor ? { cursor } : {}) })
    items.push(...(Array.isArray(res?.items) ? res.items : []))
    if (!res?.next) return { items, truncated: false }
    cursor = res.next
  }
  return { items, truncated: true }
}

/** 检索请求：「归档」视图只搜归档稿；空白查询返回 null（不发请求，列表恢复原样）。 */
export function searchInput(q, view) {
  const text = String(q ?? '').trim()
  if (!text) return null
  return view === 'archive' ? { q: text.slice(0, 100), limit: 30, stages: ['archived'] } : { q: text.slice(0, 100), limit: 30 }
}

/** 命中一条的出处：「第 3 段」或「标题」；有所在标题时带上。 */
export const hitPlace = h => `${h.para > 0 ? `第 ${h.para} 段` : '标题'}${h.para > 0 && h.heading ? ` · ${h.heading}` : ''}`

/** 检索结果的一行说明：命中几段、几篇、用的什么方式；无命中如实说没有（不是报错）。 */
export function searchSummary(res, q) {
  if (!res) return ''
  if (!res.hits?.length) return `没有找到「${q}」（${MODE_LABEL[res.mode] || res.mode}）`
  return `「${q}」命中 ${res.hits.length} 段，${res.docs} 篇稿（${MODE_LABEL[res.mode] || res.mode}）`
}
