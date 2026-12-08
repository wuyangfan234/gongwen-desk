// #13 左栏文件树：把 doc.list 的平铺结果按「年 / 月」分组，展开收起状态存在 iframe 的 localStorage。
// 纯函数，不碰 DOM，tests/tree.test.mjs 直接单测。

export const TREE_KEY = 'gongwen-desk:tree'

const ID_MONTH = /^(\d{4})-(\d{2})-/

/**
 * 稿件所属的年月分组。稿件 id 以建稿日期开头（YYYY-MM-DD-…，与稿件仓库 docs/YYYY/MM/ 目录一致），
 * 取不到时按 updated_at 的北京时间，再取不到归入「其他」。
 * @returns {{ key: string, label: string }}
 */
export function docMonth(doc) {
  const m = ID_MONTH.exec(String(doc?.id || ''))
  if (m) return { key: `${m[1]}-${m[2]}`, label: `${m[1]} / ${Number(m[2])}月` }
  const t = Date.parse(String(doc?.updated_at || ''))
  if (Number.isFinite(t)) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).formatToParts(new Date(t))
    const y = parts.find(p => p.type === 'year')?.value
    const mo = parts.find(p => p.type === 'month')?.value
    if (y && mo) return { key: `${y}-${mo}`, label: `${y} / ${Number(mo)}月` }
  }
  return { key: 'other', label: '其他' }
}

/**
 * 分组：新月份在前，「其他」垫底；组内保持 doc.list 原顺序（服务端已按更新时间排好）。
 * @returns {{ key: string, label: string, docs: object[] }[]}
 */
export function groupDocs(docs) {
  const map = new Map()
  for (const d of Array.isArray(docs) ? docs : []) {
    const { key, label } = docMonth(d)
    if (!map.has(key)) map.set(key, { key, label, docs: [] })
    map.get(key).docs.push(d)
  }
  return [...map.values()].sort((a, b) => (a.key === 'other' ? 1 : b.key === 'other' ? -1 : b.key.localeCompare(a.key)))
}

/** 存储里记的是「收起的分组」：新出现的月份默认展开。坏值一律当作全部展开。 */
export function readCollapsed(raw) {
  try {
    const v = JSON.parse(raw || 'null')
    return new Set(Array.isArray(v?.collapsed) ? v.collapsed.filter(k => typeof k === 'string') : [])
  } catch { return new Set() }
}

export const serializeCollapsed = set => JSON.stringify({ collapsed: [...set].sort() })

export function toggleCollapsed(set, key) {
  const next = new Set(set)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

const ID_SEQ = /-(\d+)$/

/**
 * 列表与标题栏显示的名字。同名稿（典型是连点「新建」得到的几篇「未命名稿」）只看标题分不出来；
 * 服务端给重名稿的 id 加了 -2、-3…（repo.mjs create/fork），这里把这个序号接到显示名后面：
 * 「未命名稿」「未命名稿-2」「未命名稿-3」。不重名、或标题本身已以该序号结尾时原样显示。只改显示，不改 meta.title。
 * @param {{ id: string, title: string }} doc @param {{ title: string }[]} docs 当前列表
 */
export function docLabel(doc, docs) {
  const title = String(doc?.title || '')
  const dup = (Array.isArray(docs) ? docs : []).filter(d => String(d?.title || '') === title).length > 1
  if (!dup) return title
  const id = String(doc?.id || '')
  const m = ID_SEQ.exec(id)
  // 去掉序号后至少还剩「YYYY-MM-DD-」+ 名字，否则那串数字是标题本身（如标题「2027」的 id 2026-12-02-2027）
  if (!m || id.length - m[0].length <= 11 || title.endsWith(`-${m[1]}`)) return title
  return `${title}-${m[1]}`
}

/** 打开某篇稿时确保它所在的分组是展开的；没变化时原样返回（调用方据此决定要不要写存储）。 */
export function expandFor(set, doc) {
  const { key } = docMonth(doc)
  if (!set.has(key)) return set
  const next = new Set(set)
  next.delete(key)
  return next
}
