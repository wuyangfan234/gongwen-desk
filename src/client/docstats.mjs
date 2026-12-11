// #66 稿件实时字数、段数、预估公文页数与阅读时长统计（纯函数，不碰 DOM）。
// 段号口径与 src/server/text.mjs 的 paragraphs() 保持一致：按空行分块，跳过 Markdown 标题行（# ~ ######）。
// 页数按 GB/T 9704 公文版心每页 22 行 × 每行 28 字估算，并计入正文段首 2 字缩进与换行折行。

/** GB/T 9704 正文每行字数。 */
export const CHARS_PER_LINE = 28
/** GB/T 9704 正文每页行数。 */
export const LINES_PER_PAGE = 22
/** GB/T 9704 满页字数基准（28 × 22）。 */
export const CHARS_PER_PAGE = CHARS_PER_LINE * LINES_PER_PAGE
/** 中文公文常规审读速率（字/分钟）。 */
export const CHARS_PER_MIN = 350

const HEADING_RE = /^#{1,6}\s/
const H1_RE = /^#\s/
const BLOCK_RE = /(?:^|\n)([^\n]*\S[^\n]*(?:\n[^\n]*\S[^\n]*)*)/g
const FENCE_LINE_RE = /^\s*(?:`{3,}|~{3,}).*$/
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/
const HR_RE = /^\s*(?:[-*_]\s*){3,}$/
const HAN_RE = /\p{Script=Han}/gu
const NON_SPACE_RE = /\S/gu
const WORD_RE = /\p{Script=Han}|[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*/gu

/** 剥离 Markdown 语法标记，避免图片路径（如 assets/...）、链接地址或格式符号虚增字数。 */
export function stripMarkdown(text) {
  let s = String(text ?? '').replace(/\r\n?/g, '\n')
  s = s.replace(/<!--[\s\S]*?-->/g, '')
  s = s.replace(/!\[[^\]]*\]\([^)\n]*\)/g, '')
  s = s.replace(/!\[[^\]]*\]\[[^\]]*\]/g, '')
  s = s.replace(/\[([^\]]+)\]\([^)\n]*\)/g, '$1')
  s = s.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
  s = s.replace(/`([^`\n]+)`/g, '$1')
  const lines = s.split('\n').map(line => {
    if (FENCE_LINE_RE.test(line) || TABLE_SEP_RE.test(line) || HR_RE.test(line)) return ''
    let t = line
    t = t.replace(/^\s*(?:>\s*)+/, '')
    t = t.replace(/^\s*#{1,6}\s+/, '').replace(/\s+#+\s*$/, '')
    t = t.replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/, '')
    t = t.replace(/\|/g, ' ')
    t = t.replace(/(\*\*|__|~~)/g, '')
    t = t.replace(/(?<![A-Za-z0-9_])[*_](?=\S)|(?<=\S)[*_](?![A-Za-z0-9_])/g, '')
    t = t.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1')
    return t
  })
  return lines.join('\n')
}

const countMatches = (text, re) => {
  const m = text.match(re)
  return m ? m.length : 0
}

/**
 * 统计 Markdown 公文的实时指标。
 * @param {string} markdown
 * @returns {{ chars: number, cjk: number, words: number, paragraphs: number, headings: number, lines: number, pages: number, minutes: number, empty: boolean }}
 */
export function countDocStats(markdown) {
  const raw = String(markdown ?? '').replace(/\r\n?/g, '\n')
  const empty = !raw.trim()
  if (empty) {
    return { chars: 0, cjk: 0, words: 0, paragraphs: 0, headings: 0, lines: 0, pages: 0, minutes: 0, empty: true }
  }
  let chars = 0
  let cjk = 0
  let words = 0
  let paragraphs = 0
  let headings = 0
  let lines = 0
  BLOCK_RE.lastIndex = 0
  let m
  while ((m = BLOCK_RE.exec(raw))) {
    const block = m[1]
    const heading = HEADING_RE.test(block)
    if (heading) headings++
    else paragraphs++
    const clean = stripMarkdown(block)
    const blockChars = countMatches(clean, NON_SPACE_RE)
    chars += blockChars
    cjk += countMatches(clean, HAN_RE)
    words += countMatches(clean, WORD_RE)
    if (!blockChars) continue
    if (heading) {
      const isH1 = H1_RE.test(block)
      lines += Math.max(1, Math.ceil(blockChars / (isH1 ? 18 : CHARS_PER_LINE))) + (isH1 ? 1 : 0)
    } else {
      for (const sub of clean.split('\n')) {
        const subChars = countMatches(sub, NON_SPACE_RE)
        if (subChars > 0) lines += Math.max(1, Math.ceil((subChars + 2) / CHARS_PER_LINE))
      }
    }
  }
  const pages = chars === 0 ? 0 : Math.max(1, Math.ceil(lines / LINES_PER_PAGE))
  const minutes = chars === 0 ? 0 : Math.max(1, Math.ceil(chars / CHARS_PER_MIN))
  return { chars, cjk, words, paragraphs, headings, lines, pages, minutes, empty }
}

const fmtNum = n => Number(n || 0).toLocaleString('zh-CN')

/** 稿纸底栏紧凑展示文本。 */
export function formatStatsText(stats) {
  if (!stats || (stats.empty && !stats.chars)) return '0 字 · 0 段 · 空白稿'
  return `${fmtNum(stats.chars)} 字 · ${fmtNum(stats.paragraphs)} 段 · 约 ${fmtNum(stats.pages)} 页 · 读约 ${fmtNum(stats.minutes)} 分钟`
}

/** 稿纸底栏悬停明细说明。 */
export function formatStatsTitle(stats) {
  const s = stats || countDocStats('')
  if (s.empty && !s.chars) return `空白稿（页数按 GB/T 9704 每页 ${LINES_PER_PAGE} 行 × ${CHARS_PER_LINE} 字估算）`
  return `含标点不计空格 ${fmtNum(s.chars)} 字（汉字 ${fmtNum(s.cjk)} 字）｜标题 ${fmtNum(s.headings)} 处、正文 ${fmtNum(s.paragraphs)} 段（段号不含标题）｜估算 ${fmtNum(s.lines)} 行，约 ${fmtNum(s.pages)} 页（按 GB/T 9704 每页 ${LINES_PER_PAGE} 行 × ${CHARS_PER_LINE} 字估算）｜预计审读 ${fmtNum(s.minutes)} 分钟`
}
