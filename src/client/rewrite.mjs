// #22 换模型重写（设计文档 §5.4 划线工具条「换模型重写」：同一段让另一个模型再出一版，两版并排，选一版）。
// 页面侧纯函数，index.mjs 只接线；这里便于单测。
//
// - 模型调用走宿主 ctx.host.models.respond（一次性、非流式；插件后端没有 host，只能在页面调）。返回的 output 是内容数组，
//   块形态多样（reasoning / message / output_text…），不假定 output[0].content[0].text 存在；取不到正文按失败处理。
// - 超时 100 秒（设计 §5.5 一次性调用的超时）。
// - 选中的新版不直接写正文（R1）：交给服务端 change.rewrite_with 落成一条 pending 修改，由用户在修改条上接受或拒绝。
import { isEffortRejection } from './reasoning.mjs'

export const REWRITE_TIMEOUT_MS = 100000

const HEADING_RE = /^#{1,6}\s/
/** 与服务端 text.mjs paragraphs 同一切法：空行分块，标题不计段号（n=0）。 */
export function paragraphs(body) {
  const out = []
  const re = /(?:^|\n)([^\n]*\S[^\n]*(?:\n[^\n]*\S[^\n]*)*)/g
  let m
  let n = 0
  while ((m = re.exec(String(body)))) {
    const text = m[1]
    const start = m.index + (m[0].length - text.length)
    const heading = HEADING_RE.test(text)
    out.push({ n: heading ? 0 : ++n, heading, start, end: start + text.length, text })
  }
  return out
}

/** Markdown 段落 → 大致的可见文字（去列表符、引用符、链接/图片语法、反斜杠转义）。 */
export function plainOf(md) {
  return String(md)
    .replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1')
}
/** 比对用的归一化：去空白与行内格式符号（两边都去，字面的 * _ ~ ` 不影响匹配）。 */
export const norm = s => String(s ?? '').replace(/[\s*_~`\\]/g, '')

/**
 * 稿纸里选区所在的块 → draft.md 里的那一段（段号与原文）。
 * @param {string} body 正文 Markdown（与稿纸一致：页面先保存再取）
 * @param {{blockText:string, ordinal?:number, selected?:string, heading?:boolean}} sel
 *   blockText：选区所在顶层块的 textContent；ordinal：稿纸里与它文字相同的块中这是第几个（0 起）；selected：选中的文字。
 * @returns {{para:number, quote:string} | {error:string}}
 */
export function anchorForSelection(body, { blockText = '', ordinal = 0, selected = '', heading = false } = {}) {
  if (heading) return { error: '标题行不做换模型重写，请划选正文里的一段' }
  const want = norm(blockText)
  if (!want) return { error: '先在稿纸里划选一段正文' }
  const paras = paragraphs(body).filter(p => !p.heading)
  const same = paras.filter(p => norm(plainOf(p.text)) === want)
  let hit = same[ordinal] || (same.length === 1 ? same[0] : null)
  if (!hit) {
    const s = norm(selected)
    const inside = s ? paras.filter(p => norm(plainOf(p.text)).includes(s)) : []
    if (inside.length === 1) hit = inside[0]
  }
  if (!hit) return { error: '这一段在稿件正文里对不上（可能是表格或有未保存的改动），先保存，或换一段再试' }
  return { para: hit.n, quote: hit.text }
}

/** 一次性调用的提示词：只要这一段改写后的正文；事实、数字、专名、口径不变。 */
export function rewritePrompt(quote, { title = '' } = {}) {
  return [
    '你是公文写作助手。下面是一篇公文稿里的一段原文，请换一种写法把这一段重写一遍。',
    '要求：',
    '1. 只输出重写后的这一段正文。不要解释，不要前言后语，不要加引号，不要用代码块或 Markdown 围栏包裹。',
    '2. 原文里的事实、数字、日期、人名、单位名、专有名词和口径一律保持不变，只改写法。',
    '3. 仍是一段：不拆段、不加标题；原文里的 Markdown 行内格式（加粗、链接、列表符号）照原样保留。',
    '4. 用规范的中文公文语体。',
    title ? `稿件标题：${title}` : null,
    '',
    '原文：',
    String(quote),
  ].filter(line => line !== null).join('\n')
}

/**
 * Responses JSON → 正文文字。只取 assistant 的 message 块里的 output_text / text；reasoning、工具调用、refusal 不算。
 * 都取不到时退回顶层 output_text（部分实现会给）。返回 {text} 或 {error}。
 */
export function extractRewrite(res) {
  if (typeof res === 'string') return res.trim() ? { text: res.trim() } : { error: '模型没有返回正文' }
  if (!res || typeof res !== 'object') return { error: '模型服务没有返回内容' }
  const parts = []
  const refusals = []
  for (const item of Array.isArray(res.output) ? res.output : []) {
    if (!item || typeof item !== 'object') continue
    if (item.type && item.type !== 'message') continue
    if (item.role && item.role !== 'assistant') continue
    const c = item.content
    if (typeof c === 'string') { parts.push(c); continue }
    for (const b of Array.isArray(c) ? c : []) {
      if (typeof b === 'string') parts.push(b)
      else if (b && typeof b === 'object') {
        if (b.type === 'refusal' && typeof b.refusal === 'string') refusals.push(b.refusal)
        else if ((b.type === 'output_text' || b.type === 'text' || !b.type) && typeof b.text === 'string') parts.push(b.text)
      }
    }
  }
  if (!parts.length && typeof res.output_text === 'string') parts.push(res.output_text)
  const text = parts.join('').trim()
  if (text) return { text }
  if (refusals.length) return { error: `模型拒绝了这次重写：${refusals.join(' ').slice(0, 200)}` }
  const why = res.error?.message || res.incomplete_details?.reason || (res.status && res.status !== 'completed' ? `状态 ${res.status}` : '')
  return { error: `模型没有返回正文${why ? `（${String(why).slice(0, 200)}）` : ''}` }
}

const QUOTE_PAIRS = [['「', '」'], ['“', '”'], ['"', '"'], ['『', '』'], ["'", "'"]]
/** 去掉模型常加的外壳：代码围栏、「改写后：」之类的标签、整段外层引号（原文本来就带的不去）。 */
export function cleanRewrite(text, quote = '') {
  let t = String(text ?? '').trim()
  const fence = t.match(/^```[\w-]*\n([\s\S]*?)\n?```$/)
  if (fence) t = fence[1].trim()
  t = t.replace(/^(?:改写|重写)(?:后)?(?:的)?(?:这一段|段落|正文|版本)?\s*[：:]\s*/, '').trim()
  const q = String(quote).trim()
  for (const [a, b] of QUOTE_PAIRS) {
    if (t.length > 2 && t.startsWith(a) && t.endsWith(b) && !(q.startsWith(a) && q.endsWith(b))) { t = t.slice(a.length, -b.length).trim(); break }
  }
  return t
}

/** 宿主模型目录（ctx.host.models.list）里这个 {provider, model} 的模型 ID，models.respond 用它；查不到按 `<provider 去掉 custom:>/<model>` 拼。 */
export function respondModelId(ref, list) {
  const rows = Array.isArray(list?.data) ? list.data : Array.isArray(list) ? list : []
  const provider = String(ref?.provider || '')
  const model = String(ref?.model || '')
  const bare = provider.replace(/^custom:/, '')
  const hit = rows.find(m => m?.owned_by === provider && m?.display_name === model)
    || rows.find(m => m?.id === `${bare}/${model}`)
  return hit?.id || (bare ? `${bare}/${model}` : model)
}

const same = (a, b) => Boolean(a?.model) && a?.model === b?.model && String(a?.provider || '') === String(b?.provider || '')
/** 默认选中的模型：目录里第一个「不是当前角色正在用的」模型，免得「换模型」变成原样重跑。 */
export function defaultRewriteModel(catalog, current) {
  const list = Array.isArray(catalog) ? catalog : []
  return list.find(m => !same(m, current)) || null
}
export const isSameModel = same

/** models.respond 的请求体：至少 model 与 input；选了思考强度才带 reasoning.effort。 */
export function respondInput(modelId, prompt, effort = '') {
  return { model: modelId, input: prompt, ...(effort ? { reasoning: { effort } } : {}) }
}

/** 超时：到点就以中文说明失败（迟到的结果由调用方丢弃）。 */
export function withTimeout(promise, ms = REWRITE_TIMEOUT_MS, message = `超过 ${Math.round(ms / 1000)} 秒没有返回，判为超时`) {
  let timer
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms) }),
  ])
}

/**
 * 用一个模型重写一次：respond 是 ctx.host.models.respond。思考强度被拒（像等级问题的报错）时去掉强度再试一次。
 * 成功返回清理后的新版文字；超时、报错、取不到正文、与原文一字不差都抛中文错误。
 */
export async function rewriteOnce({ respond, modelId, prompt, quote = '', effort = '', timeoutMs = REWRITE_TIMEOUT_MS }) {
  const call = e => withTimeout(respond(respondInput(modelId, prompt, e)), timeoutMs)
  let res
  try { res = await call(effort) } catch (e) {
    if (!effort || !isEffortRejection(e) || /超时/.test(String(e?.message))) throw e
    res = await call('')
  }
  const got = extractRewrite(res)
  if (got.error) throw new Error(got.error)
  const text = cleanRewrite(got.text, quote)
  if (!text) throw new Error('模型没有返回正文')
  if (text === String(quote).trim()) throw new Error('模型返回的新版与原文一字不差')
  return text
}
