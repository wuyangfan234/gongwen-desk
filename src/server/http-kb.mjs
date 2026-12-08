// #59 HTTP 知识库只读检索（sources.yaml 的 type: http-kb）：Dify、RAGFlow、FastGPT 三家开箱模板 + 通用 REST JSON API。
//
// - 只发检索请求（Dify 数据集 retrieve、RAGFlow /api/v1/retrieval、FastGPT 数据集 searchTest、通用 REST 按配置的一个地址），
//   不调任何写入、问答、上传接口；地址支持 http:// 与 https://，允许内网自部署（127.0.0.1、localhost、192.168.…）。
// - API Key 只从插件私有目录（SecretStore，0600）取，只放进请求头（三家模板固定 Authorization: Bearer；通用 REST 用 headers 里的
//   {{api_key}} 占位，没写占位时默认 Authorization: Bearer）。Key 不挂在实例属性上（闭包），错误文案全部由这里拼成中文，
//   不带 Key、不带请求头；服务端回的错误原文里若出现 Key 也换成 ***。
// - 跳转（3xx）不跟随：防止带着 Authorization 被转到别的主机；报中文让用户改成跳转后的地址。
// - 超时与中止：每次请求一个计时器（缺省 20 秒），外部 AbortSignal（资料检索 25 秒总时限）到点即中止。

import { DeskError } from './repo.mjs'
import { snippetAround, SNIPPET_MAX, HTTP_PROVIDER_LABEL, HTTP_CUSTOM_DEFAULTS, getPath, parsePath } from './sources-core.mjs'

export const HTTP_TIMEOUT_MS = 20000
/** 响应体上限：超过即判为异常（检索接口不该回这么大）。 */
export const HTTP_RESPONSE_MAX = 5 * 1024 * 1024
/** 一次检索最多并发问几个知识库（Dify / FastGPT 一个知识库一个请求）。 */
export const HTTP_DATASETS_PER_QUERY = 5

const trimSlash = u => String(u || '').trim().replace(/\/+$/, '')
const label = src => HTTP_PROVIDER_LABEL[src.provider] || 'HTTP 知识库'

/** Dify：服务地址补到 …/v1（填 https://api.dify.ai 或 https://api.dify.ai/v1 都行）。 */
export const difyBase = url => { const b = trimSlash(url); return /\/v1$/.test(b) ? b : `${b}/v1` }
/** RAGFlow：服务地址去掉误填的 /api/v1。 */
export const ragflowBase = url => trimSlash(url).replace(/\/api\/v1$/, '')
/** FastGPT：服务地址去掉误填的 /api。 */
export const fastgptBase = url => trimSlash(url).replace(/\/api$/, '')

/**
 * 模板填充：template 是 JSON 文本，字符串值里的 {{query}} {{top_k}} {{dataset_id}} {{dataset_ids}} 按 vars 替换。
 * 整个字符串恰好是一个占位（如 "{{top_k}}"、"{{dataset_ids}}"）时换成原类型（数字 / 列表），否则按文字替换。
 * 先解析再替换，检索词里的引号、反斜杠不会破坏 JSON。
 */
export function fillTemplate(template, vars) {
  const walk = v => {
    if (typeof v === 'string') {
      const whole = v.match(/^\{\{(\w+)\}\}$/)
      if (whole && Object.prototype.hasOwnProperty.call(vars, whole[1])) return vars[whole[1]]
      return v.replace(/\{\{(\w+)\}\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? (Array.isArray(vars[k]) ? vars[k].join(',') : String(vars[k])) : m))
    }
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return walk(JSON.parse(template))
}

/**
 * 一次检索要发的请求（纯函数，单测直接调）：[{url, method, headers, body?, dataset?}]。apiKey 只进 headers。
 * 三家模板：Dify / FastGPT 每个知识库一个请求（最多 HTTP_DATASETS_PER_QUERY 个），RAGFlow 一个请求带全部 dataset_ids；
 * 通用 REST 一个请求。
 */
export function buildRequests(src, query, limit, apiKey = '') {
  const json = { 'content-type': 'application/json', accept: 'application/json' }
  const bearer = apiKey ? { authorization: `Bearer ${apiKey}` } : {}
  const ids = (src.dataset_ids || []).slice(0, HTTP_DATASETS_PER_QUERY)
  if (src.provider === 'dify') {
    return ids.map(id => ({ url: `${difyBase(src.url)}/datasets/${encodeURIComponent(id)}/retrieve`, method: 'POST', headers: { ...json, ...bearer }, body: { query }, dataset: id }))
  }
  if (src.provider === 'ragflow') {
    return [{ url: `${ragflowBase(src.url)}/api/v1/retrieval`, method: 'POST', headers: { ...json, ...bearer }, body: { question: query, dataset_ids: src.dataset_ids || [], page: 1, page_size: limit } }]
  }
  if (src.provider === 'fastgpt') {
    return ids.map(id => ({ url: `${fastgptBase(src.url)}/api/core/dataset/searchTest`, method: 'POST', headers: { ...json, ...bearer }, body: { datasetId: id, text: query, limit: 5000, similarity: 0, searchMode: 'embedding', usingReRank: false }, dataset: id }))
  }
  const vars = { query, top_k: limit, dataset_id: (src.dataset_ids || [])[0] || '', dataset_ids: src.dataset_ids || [], api_key: apiKey }
  const headers = {}
  let usedKey = false
  for (const [k, v] of Object.entries(src.headers || {})) {
    if (String(v).includes('{{api_key}}')) usedKey = true
    headers[k.toLowerCase()] = String(v).replace(/\{\{(\w+)\}\}/g, (m, name) => (name === 'api_key' ? apiKey : name === 'query' ? query : name === 'top_k' ? String(limit) : m))
  }
  const method = src.method || HTTP_CUSTOM_DEFAULTS.method
  const urlVars = { ...vars, api_key: '' } // 地址里不放密钥（地址会进日志、会被代理记下）
  const url = String(src.url || '').replace(/\{\{(\w+)\}\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(urlVars, k) && k !== 'api_key' ? encodeURIComponent(Array.isArray(urlVars[k]) ? urlVars[k].join(',') : String(urlVars[k])) : m))
  const out = { url, method, headers: { accept: 'application/json', ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...(!usedKey ? bearer : {}), ...headers } }
  if (method === 'POST') out.body = fillTemplate(src.body_template || HTTP_CUSTOM_DEFAULTS.body_template, vars)
  return [out]
}

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const text = v => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

/**
 * 响应 JSON → 资料条目 [{title, locator, quote, score, mode}]（mode = 服务类型）。服务端报的业务错误（RAGFlow code≠0、FastGPT code≠200）抛中文。
 * 通用 REST：按 result_path 取列表，再按 title_field / content_field / score_field 取每条；取不到列表抛中文（写明路径）。
 */
export function parseResponse(src, json, query) {
  const terms = String(query).split(/\s+/).filter(Boolean)
  const mode = src.provider
  const entry = (title, content, locator, score) => ({ title: String(title || '（无标题）').slice(0, 300), locator, quote: snippetAround(String(content || ''), terms, SNIPPET_MAX), score: num(score), mode })
  if (src.provider === 'dify') {
    const recs = Array.isArray(json?.records) ? json.records : null
    if (!recs) throw new DeskError('http_protocol', 'Dify 返回的内容里没有 records 列表（请核对服务地址是否为 Dify API 地址，如 https://api.dify.ai/v1）')
    return recs.filter(r => text(r?.segment?.content)).map((r, i) => entry(r.segment.document?.name, r.segment.content, Number.isFinite(Number(r.segment.position)) ? `第 ${Number(r.segment.position)} 段` : `第 ${i + 1} 条`, r.score))
  }
  if (src.provider === 'ragflow') {
    if (json && json.code !== undefined && json.code !== 0) throw new DeskError('http_error', `RAGFlow 返回错误（code ${json.code}）：${text(json.message).slice(0, 200) || '未知错误'}`)
    const chunks = Array.isArray(json?.data?.chunks) ? json.data.chunks : null
    if (!chunks) throw new DeskError('http_protocol', 'RAGFlow 返回的内容里没有 data.chunks 列表（请核对服务地址，如 http://<主机>:9380）')
    return chunks.filter(c => text(c?.content || c?.content_with_weight)).map((c, i) => entry(c.document_keyword || c.docnm_kwd || c.document_name, c.content || c.content_with_weight, `第 ${i + 1} 条`, c.similarity ?? c.vector_similarity))
  }
  if (src.provider === 'fastgpt') {
    if (json && json.code !== undefined && json.code !== 200) throw new DeskError('http_error', `FastGPT 返回错误（code ${json.code}）：${text(json.message || json.statusText).slice(0, 200) || '未知错误'}`)
    const list = Array.isArray(json?.data?.list) ? json.data.list : Array.isArray(json?.data) ? json.data : null
    if (!list) throw new DeskError('http_protocol', 'FastGPT 返回的内容里没有 data.list 列表（请核对服务地址，如 https://api.fastgpt.in 或自部署地址）')
    return list.filter(x => text(x?.q) || text(x?.a)).map((x, i) => {
      const score = Array.isArray(x.score) ? x.score[0]?.value : x.score
      return entry(x.sourceName, [text(x.q), text(x.a)].filter(Boolean).join('\n'), Number.isFinite(Number(x.chunkIndex)) ? `第 ${Number(x.chunkIndex) + 1} 块` : `第 ${i + 1} 条`, score)
    })
  }
  const path = src.result_path ?? HTTP_CUSTOM_DEFAULTS.result_path
  const list = path ? getPath(json, path) : json
  if (!Array.isArray(list)) throw new DeskError('http_protocol', `按结果路径「${path || '（顶层）'}」没有取到列表，请核对 result_path`)
  const tf = parsePath(src.title_field ?? HTTP_CUSTOM_DEFAULTS.title_field) || []
  const cf = parsePath(src.content_field ?? HTTP_CUSTOM_DEFAULTS.content_field) || []
  const sf = parsePath(src.score_field ?? HTTP_CUSTOM_DEFAULTS.score_field) || []
  const out = []
  list.forEach((x, i) => {
    const content = typeof x === 'string' ? x : cf.length ? text(getPath(x, cf)) : ''
    if (!content) return
    out.push(entry(typeof x === 'string' ? '' : tf.length ? text(getPath(x, tf)) : '', content, `第 ${i + 1} 条`, typeof x === 'string' || !sf.length ? 0 : getPath(x, sf)))
  })
  return out
}

function statusError(status, src, detail) {
  const who = label(src)
  const tail = detail ? `：${detail}` : ''
  if (status === 401 || status === 403) return new DeskError('http_auth', `${who} 鉴权失败（HTTP ${status}）：API Key 无效、过期或没有这个知识库的权限，请到设置页「数据源」重新填写${tail}`)
  if (status === 404) return new DeskError('http_not_found', `${who} 地址不对或知识库不存在（HTTP 404），请核对服务地址与知识库 ID${tail}`)
  if (status === 429) return new DeskError('http_busy', `${who} 请求过于频繁（HTTP 429），稍后再试`)
  if (status >= 300 && status < 400) return new DeskError('http_redirect', `${who} 返回跳转（HTTP ${status}），为防止密钥被带到别的主机不跟随跳转：请把服务地址改成跳转后的地址（常见是 http 改 https）`)
  return new DeskError('http_http', `${who} 返回 HTTP ${status}，请稍后再试或检查服务${tail}`)
}
function netError(error, src, ms, timedOut) {
  const who = label(src)
  if (timedOut) return new DeskError('http_timeout', `${who} ${Math.round(ms / 1000)} 秒内没有响应，已放弃`)
  if (error?.name === 'AbortError') return new DeskError('http_aborted', `${who} 请求已中止`)
  const code = error?.cause?.code || error?.code || ''
  const why = { ENOTFOUND: '域名解析失败', ECONNREFUSED: '连接被拒绝', ECONNRESET: '连接被重置', ETIMEDOUT: '连接超时', CERT_HAS_EXPIRED: '证书已过期', DEPTH_ZERO_SELF_SIGNED_CERT: '自签名证书不受信任', UND_ERR_CONNECT_TIMEOUT: '连接超时' }[code] || '网络不通或地址不对'
  return new DeskError('http_network', `连不上 ${who}（${why}${code ? `，${code}` : ''}）`)
}

export class HttpKbClient {
  /** @param {{src: object, apiKey?: string, fetch?: typeof fetch, timeoutMs?: number}} opts */
  constructor({ src, apiKey = '', fetch: fetchImpl = globalThis.fetch, timeoutMs = HTTP_TIMEOUT_MS }) {
    this.src = src
    // Key 只在闭包里：不挂实例属性（JSON.stringify / 日志带不出去）。
    this.key = () => apiKey
    this.redact = s => (apiKey ? String(s).split(apiKey).join('***') : String(s))
    this.fetch = fetchImpl
    this.timeoutMs = timeoutMs
  }

  async send(req, { signal, timeoutMs = this.timeoutMs } = {}) {
    const ms = Math.min(timeoutMs, this.timeoutMs)
    const timer = new AbortController()
    const t = setTimeout(() => timer.abort(), ms)
    const sig = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal
    try {
      const res = await this.fetch(req.url, { method: req.method, signal: sig, redirect: 'manual', headers: req.headers, ...(req.body !== undefined ? { body: JSON.stringify(req.body) } : {}) })
      const raw = await res.text()
      if (raw.length > HTTP_RESPONSE_MAX) throw new DeskError('http_protocol', `${label(this.src)} 返回的内容超过 ${HTTP_RESPONSE_MAX / 1024 / 1024}MB，已放弃`)
      let json = null
      try { json = JSON.parse(raw) } catch { /* 下面按状态码 / 非 JSON 报 */ }
      if (!res.ok) {
        const detail = json && typeof json === 'object' ? text(json.message || json.msg || json.error?.message || json.error || json.statusText) : ''
        throw statusError(res.status, this.src, this.redact(detail).replace(/\s+/g, ' ').slice(0, 200))
      }
      if (json === null) throw new DeskError('http_protocol', `${label(this.src)} 返回的不是 JSON（请核对服务地址是不是检索接口）`)
      return json
    } catch (error) {
      if (error instanceof DeskError) throw error
      throw netError(error, this.src, ms, timer.signal.aborted && !signal?.aborted)
    } finally { clearTimeout(t) }
  }

  /** 检索：按服务类型发请求（多个知识库并发），合并后按分数从高到低，截到 limit 条。 */
  async search(query, { limit = this.src.top_k || 6, signal, timeoutMs } = {}) {
    const reqs = buildRequests(this.src, query, limit, this.key())
    if (!reqs.length) throw new DeskError('unavailable', '没有填知识库 ID（dataset_ids）')
    // 发送与解析的报错统一过一遍脱敏（服务端业务错误原文可能回显 Key，如 RAGFlow code≠0 的 message）。
    const clean = error => { throw error instanceof DeskError ? new DeskError(error.code, this.redact(error.message)) : error }
    const got = await Promise.allSettled(reqs.map(r => this.send(r, { signal, timeoutMs }).then(json => parseResponse(this.src, json, query)).catch(clean)))
    const ok = got.filter(g => g.status === 'fulfilled').flatMap(g => g.value)
    const bad = got.find(g => g.status === 'rejected')
    // 全失败才报错（报第一个原因）；部分知识库失败时用能用的那部分。
    if (bad && got.every(g => g.status === 'rejected')) throw bad.reason
    return ok.sort((a, b) => b.score - a.score).slice(0, limit)
  }
}
