import { createHash } from 'node:crypto'

/** SHA-256 hex of the body text (UTF-8). */
export const sha256 = text => createHash('sha256').update(String(text), 'utf8').digest('hex')

/** Upper bound for draft.md, aligned with the contract and the host's 2,000,000-byte JSON limit. */
export const BODY_MAX_CHARS = 600000

const HEADING_RE = /^#{1,6}\s/

/**
 * Split a Markdown body into blocks separated by blank lines.
 * Returns [{n, heading, start, end, text}] with character offsets into body.
 * Paragraph numbers skip headings: a reader counts "第三段" without the title line,
 * so the assistant, the change cards and the user all use the same numbers.
 * Heading blocks carry n = 0 and cannot be addressed by para.
 */
export function paragraphs(body) {
  const out = []
  const re = /(?:^|\n)([^\n]*\S[^\n]*(?:\n[^\n]*\S[^\n]*)*)/g
  let m
  let n = 0
  while ((m = re.exec(body))) {
    const text = m[1]
    const start = m.index + (m[0].length - text.length)
    const heading = HEADING_RE.test(text)
    out.push({ n: heading ? 0 : ++n, heading, start, end: start + text.length, text })
  }
  return out
}

/** Body rendered for the assistant: [n] before each paragraph, [标题] before headings. */
export function numbered(body) {
  return paragraphs(body).map(p => `${p.heading ? '[标题]' : `[${p.n}]`} ${p.text}`).join('\n\n')
}

function occurrences(body, quote) {
  const hits = []
  if (!quote) return hits
  let i = body.indexOf(quote)
  while (i !== -1) { hits.push(i); i = body.indexOf(quote, i + 1) }
  return hits
}

/** Accept the quote only when it occurs exactly once. */
function unique(body, quote) {
  const hits = occurrences(body, quote)
  if (!hits.length) return { error: 'anchor_not_found' }
  if (hits.length === 1) return { index: hits[0] }
  return { error: 'anchor_ambiguous' }
}

/**
 * Locate a quote in the body the paragraph number was taken from.
 * Prefers the occurrence inside paragraph `para` when the quote appears more than once.
 * Never guesses: returns {error} when absent or ambiguous.
 * `para` is only meaningful against that exact body; after edits use locateInRound.
 */
export function locate(body, quote, para) {
  const hits = occurrences(body, quote)
  if (!hits.length) return { error: 'anchor_not_found' }
  if (hits.length === 1) return { index: hits[0] }
  const p = para > 0 ? paragraphs(body).find(x => x.n === para) : null
  const inside = p ? hits.filter(i => i >= p.start && i + quote.length <= p.end) : []
  if (inside.length === 1) return { index: inside[0] }
  return { error: 'anchor_ambiguous' }
}

/**
 * Locate a round item in the current body without trusting stale paragraph numbers.
 *
 * `base` is the body the round was proposed against (null when unknown) and `accepted`
 * the items of the same round already written, in the order they were applied.
 * When the current body is exactly `base` plus those accepted items, the item's offset
 * in `base` is shifted by the length changes of the accepted items before it — an exact
 * mapping. Otherwise (manual save, another round, unknown base) only a quote that
 * occurs exactly once is accepted. An item whose span was rewritten by an accepted item
 * is reported as anchor_not_found.
 */
export function locateInRound({ base, body, accepted = [], item }) {
  if (typeof base !== 'string') return unique(body, item.quote)
  const target = locate(base, item.quote, item.para)
  if (target.error) return unique(body, item.quote)
  const edits = []
  const appends = []
  for (const a of accepted) {
    if (a.quote === '') { appends.push(a); continue }
    const at = locate(base, a.quote, a.para)
    if (at.error) return unique(body, item.quote)
    edits.push({ start: at.index, end: at.index + a.quote.length, after: String(a.after) })
  }
  edits.sort((x, y) => x.start - y.start)
  let expected = ''
  let last = 0
  for (const e of edits) {
    if (e.start < last) return unique(body, item.quote)
    expected += base.slice(last, e.start) + e.after
    last = e.end
  }
  expected += base.slice(last)
  for (const a of appends) expected = applyAt(expected, a, -1).body
  if (expected !== body) return unique(body, item.quote)
  const start = target.index
  const end = start + item.quote.length
  if (edits.some(e => start < e.end && e.start < end)) return { error: 'anchor_not_found' }
  const shift = edits.filter(e => e.end <= start).reduce((n, e) => n + e.after.length - (e.end - e.start), 0)
  const index = start + shift
  if (body.slice(index, index + item.quote.length) !== item.quote) return { error: 'anchor_not_found' }
  return { index }
}

/** Paragraph number (`n`, 0 for a heading) of the block containing character offset `index`; -1 when outside every block. */
export function paraAt(body, index) {
  const p = paragraphs(body).find(x => index >= x.start && index < x.end)
  return p ? p.n : -1
}

/**
 * #22 换模型重写落库时重新定位选段（设计文档 §5.4「锚点同时存段号和原文片段」）：
 * 1. 段号 `para` 那一段里恰好出现一次 `quote` → 用它；
 * 2. 否则全文查 `quote`，恰好命中一处 → 用它，并返回那一处的段号；
 * 3. 再不行 → {error}（anchor_not_found / anchor_ambiguous），由调用方标为失效，不猜位置。
 */
export function relocate(body, quote, para) {
  if (!quote) return { error: 'anchor_not_found' }
  const p = para > 0 ? paragraphs(body).find(x => x.n === para) : null
  if (p) {
    const i = p.text.indexOf(quote)
    if (i !== -1 && p.text.indexOf(quote, i + 1) === -1) return { index: p.start + i, para }
  }
  const hits = occurrences(body, quote)
  if (hits.length === 1) return { index: hits[0], para: Math.max(0, paraAt(body, hits[0])) }
  return { error: hits.length ? 'anchor_ambiguous' : 'anchor_not_found' }
}

/** Write one item at a resolved index. Empty quote appends `after` as new paragraph(s). */
export function applyAt(body, item, index) {
  if (item.quote === '') {
    const add = String(item.after).replace(/^\n+|\n+$/g, '')
    if (!add) return { body }
    const trimmed = body.replace(/\s+$/, '')
    return { body: trimmed ? `${trimmed}\n\n${add}\n` : `${add}\n` }
  }
  return { body: body.slice(0, index) + item.after + body.slice(index + item.quote.length) }
}

/** Apply one change item to the body its paragraph number refers to. */
export function applyItem(body, item) {
  if (item.quote === '') return applyAt(body, item, -1)
  const at = locate(body, item.quote, item.para)
  if (at.error) return { error: at.error }
  return applyAt(body, item, at.index)
}

/** Beijing-time date parts for directory naming and ids. */
export function beijingDate(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, p.value]))
  return { year: parts.year, month: parts.month, day: parts.day }
}

/** Filesystem-safe slug that keeps CJK characters. */
export function slugify(title) {
  const s = String(title).normalize('NFC')
    .replace(/[\\/:*?"<>|#%{}^~[\]`'.,;!@$&=+]/g, ' ')
    .replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return (s || 'untitled').slice(0, 40).replace(/-$/, '')
}

/**
 * #45 无工具模式：给正文留篇幅时，至少给后面的上下文包（文体骨架、规则、范文、资料……）留这么多字。
 * 正文 + 规则先占，上下文包按 buildContextPack 既有的截短顺序挤进剩下的篇幅；整段指令仍不超过 INSTRUCTIONS_MAX。
 * #55 从 index.mjs 挪到这里（index.mjs 原名再导出），核实的无工具变体（review.mjs verifyInstructions）共用。
 */
export const NO_TOOLS_PACK_ROOM = 2000
/** #55 正文没下发全时给模型的那半句（#45 原话指向已卸载的内置执行者，改说真实出路：宿主 MCP 恢复后走工具模式读全文）。 */
export const NO_TOOLS_FULL_HINT = '宿主 Hermes 的 MCP 恢复后改走工具模式即可读全文'

/**
 * #45 正文按整段放进指令（与读稿工具同一口径：标题行 [标题]、正文 [n]，见 numbered）。
 * 放不下时只给前 N 段并注明；第一段就放不下时给它的开头若干字。返回 { text, cut, n }。
 * act：没下发的段落「不要对它们 act」——起草 / 润色是「提修改」（默认，#45 原文），核实是「列问题」（#55）。
 */
export function noToolsBody(body, room, act = '提修改') {
  const paras = paragraphs(body)
  if (!paras.length) return { text: '【正文】（正文为空：要起草就用 quote 为空字符串、para 为 0 的修改在文末追加初稿）', cut: false, n: 0 }
  const lines = paras.map(p => `${p.heading ? '[标题]' : `[${p.n}]`} ${p.text}`)
  const full = lines.join('\n\n')
  const head = '【正文】（带段号）'
  if (head.length + 1 + full.length <= room) return { text: `${head}\n${full}`, cut: false, n: paras.filter(p => !p.heading).length }
  const note = n => `【正文】（带段号；正文过长只给了前 ${n} 段，后面的段落没有下发，不要对它们${act}；${NO_TOOLS_FULL_HINT}）`
  let used = 0, k = 0
  const budget = room - note(99999).length - 1
  while (k < lines.length && used + (k ? 2 : 0) + lines[k].length <= budget) { used += (k ? 2 : 0) + lines[k].length; k++ }
  if (!k) {
    // 第一段就放不下：给它的开头（quote 仍须逐字照抄这里给出的文字）。
    const first = lines[0].slice(0, Math.max(0, budget - 1))
    const lead = `【正文】（带段号；正文过长，只给了${paras[0].heading ? '标题行' : '第 1 段'}的开头 ${first.length} 字，其余没有下发；${NO_TOOLS_FULL_HINT}）`
    return { text: `${lead}\n${first}…`, cut: true, n: 0 }
  }
  const n = paras.slice(0, k).filter(p => !p.heading).length
  return { text: `${note(n)}\n${lines.slice(0, k).join('\n\n')}`, cut: true, n }
}
