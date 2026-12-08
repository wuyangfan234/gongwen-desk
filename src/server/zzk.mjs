// #24 MCP 知识库只读接入（设计文档 §7.3）：插件后端自己做最小 MCP over HTTP 客户端（initialize → tools/call）。
//
// 插件拿不到宿主的 MCP 工具（工具登记方向是「插件给宿主」），所以由后端直连端点：POST JSON-RPC，Authorization: Bearer <令牌>。
// 只读硬约束：MCP 知识库端点本身可能开着 ingest（add/update/delete_document）与 chat（ask）组，令牌有写权限；
// 这里把能调的工具写死成 ZZK_READ_TOOLS 白名单，白名单外的名字在发请求之前就拒绝——任何代码路径都拼不出写工具调用。
// 令牌安全：令牌只放进请求头；错误文案全部由这里拼成中文，不带令牌、不带请求头、不原样转出英文异常。
//
// #59 通用 MCP（mcp_preset: generic）：GenericMcpClient 只放行 sources.yaml 里绑定的那一个检索工具（tool_name），
// 名字先过只读判定（classifyTool：含写/删/改/执行类词的一律拒），第一次调用前再 tools/list 确认端点上真有这个工具、
// 端点标注没有说它是写入或破坏性工具，才发 tools/call。没绑定工具、或绑定的工具不过判定，任何 tools/call 都发不出去。
// discoverTools 只发 initialize + tools/list（协议元数据），不调任何工具。

import { DeskError } from './repo.mjs'
import { snippetAround, SNIPPET_MAX, ZZK_MODES } from './sources-core.mjs'

/** §7.3 retrieve 组 + wiki 组，共 8 个只读工具。chat 组（ask）与 ingest 组（add/update/delete_document）不在内，永远不调。 */
export const ZZK_READ_TOOLS = Object.freeze(['list_knowledge_bases', 'search_knowledge', 'grep_chunks', 'list_documents', 'read_document', 'wiki_search', 'wiki_read_page', 'wiki_index'])
/** 单次调用超时（设计 §5.5：100 秒）；起草前顺带检索用更短的 PREFETCH_TIMEOUT_MS，不拖住发送。 */
export const ZZK_TIMEOUT_MS = 100000
export const PREFETCH_TIMEOUT_MS = 20000
const PROTOCOL = '2025-03-26'

/**
 * #59 只读判定用的词表（工具名按下划线 / 连字符 / 点 / 驼峰拆词后逐词比）。
 * WRITE_WORDS：出现任一即判为写入 / 执行 / 问答类，拒绝；READ_WORDS：名称里有其一（或端点标注 readOnlyHint: true）才算只读检索工具。
 */
export const WRITE_WORDS = Object.freeze(['add', 'create', 'new', 'insert', 'update', 'upsert', 'delete', 'remove', 'del', 'drop', 'destroy', 'write', 'put', 'post', 'set', 'edit', 'modify', 'patch', 'exec', 'execute', 'run', 'shell', 'command', 'cmd', 'eval', 'upload', 'import', 'ingest', 'send', 'move', 'rename', 'copy', 'kill', 'clear', 'reset', 'purge', 'truncate', 'save', 'publish', 'commit', 'push', 'deploy', 'install', 'uninstall', 'chat', 'ask', 'generate', 'append', 'replace', 'sync', 'start', 'stop', 'restart', 'enable', 'disable', 'grant', 'revoke', 'approve', 'reject', 'merge', 'submit', 'archive', 'restore', 'trigger', 'invoke', 'call', 'email', 'mail', 'pay', 'transfer', 'login', 'logout'])
export const READ_WORDS = Object.freeze(['search', 'query', 'retrieve', 'retrieval', 'find', 'lookup', 'list', 'get', 'read', 'fetch', 'grep', 'recall', 'match', 'similar', 'semantic', 'knowledge', 'rag', 'browse', 'view', 'show', 'describe', 'count', 'stat', 'stats', 'info'])
const QUERY_PARAM_NAMES = ['query', 'q', 'question', 'text', 'keyword', 'keywords', 'search', 'query_text', 'search_query', 'input', 'prompt']
const LIMIT_PARAM_NAMES = ['limit', 'top_k', 'topk', 'k', 'size', 'page_size', 'pagesize', 'max_results', 'maxresults', 'count', 'n', 'num_results']

/** 工具名 → 小写词（search_knowledge → search, knowledge；getDocumentText → get, document, text）。 */
export function toolWords(name) {
  return String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
}

/**
 * #59 只读判定：{readonly, reason}。规则（先拒后放）：
 * 1. 名称拆词后含 WRITE_WORDS 任一 → 拒（写入 / 执行 / 问答类）；
 * 2. 端点标注 annotations.destructiveHint === true 或 readOnlyHint === false → 拒；
 * 3. 端点标注 readOnlyHint === true，或名称含 READ_WORDS 任一 → 放；
 * 4. 其余 → 拒（判断不了就不放）。
 */
export function classifyTool(tool) {
  const name = String(tool?.name || '')
  const words = toolWords(name)
  const bad = words.find(w => WRITE_WORDS.includes(w))
  if (bad) return { readonly: false, reason: `名称含「${bad}」，疑似写入 / 执行 / 问答类工具，已拦截` }
  const a = tool?.annotations && typeof tool.annotations === 'object' ? tool.annotations : {}
  if (a.destructiveHint === true) return { readonly: false, reason: '端点标注为破坏性工具（destructiveHint），已拦截' }
  if (a.readOnlyHint === false) return { readonly: false, reason: '端点标注为非只读工具（readOnlyHint: false），已拦截' }
  if (a.readOnlyHint === true) return { readonly: true, reason: '' }
  if (words.some(w => READ_WORDS.includes(w))) return { readonly: true, reason: '' }
  return { readonly: false, reason: '无法确认是只读检索工具（名称不含 search / query / retrieve / list / read 等，端点也没有标注 readOnlyHint），已拦截' }
}

/** 工具的参数摘要（inputSchema.properties）：[{name, type, required, description}]，最多 30 个。 */
export function toolParams(tool) {
  const schema = tool?.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : {}
  const props = schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties) ? schema.properties : {}
  const req = Array.isArray(schema.required) ? schema.required.map(String) : []
  return Object.entries(props).slice(0, 30).map(([name, p]) => ({
    name: name.slice(0, 64), type: String(Array.isArray(p?.type) ? p.type.join('|') : p?.type || 'any').slice(0, 40),
    required: req.includes(name), description: String(p?.description || '').replace(/\s+/g, ' ').slice(0, 200),
  }))
}

/** 按参数摘要猜检索词与条数参数名：{query_param, limit_param}（猜不出为空字符串）。 */
export function guessParams(params) {
  const str = params.filter(p => /string|any/.test(p.type))
  const q = QUERY_PARAM_NAMES.map(n => str.find(p => p.name.toLowerCase() === n)).find(Boolean) || str.find(p => p.required) || str[0]
  const num = params.filter(p => /integer|number/.test(p.type))
  const l = LIMIT_PARAM_NAMES.map(n => num.find(p => p.name.toLowerCase() === n)).find(Boolean)
  return { query_param: q?.name || '', limit_param: l?.name || '' }
}

export function assertReadOnlyTool(name) {
  if (!ZZK_READ_TOOLS.includes(name)) throw new DeskError('forbidden_tool', `MCP 知识库工具「${String(name).slice(0, 60)}」不在只读白名单内，已拒绝（写作台对 MCP 知识库只读，只能用 ${ZZK_READ_TOOLS.join('、')}）`)
}

/** 网络 / 鉴权 / 协议失败 → 给人看的中文；不含令牌与请求头。 */
function httpError(status) {
  if (status === 401 || status === 403) return new DeskError('zzk_auth', `MCP 知识库鉴权失败（HTTP ${status}）：令牌无效、过期或没有权限，请到设置页「数据源」重新填写令牌`)
  if (status === 404) return new DeskError('zzk_not_found', 'MCP 知识库端点不存在（HTTP 404），请核对端点地址')
  if (status === 429) return new DeskError('zzk_busy', 'MCP 知识库请求过于频繁（HTTP 429），稍后再试')
  return new DeskError('zzk_http', `MCP 知识库返回 HTTP ${status}，请稍后再试或检查端点`)
}
function netError(error, ms, timedOut) {
  if (timedOut) return new DeskError('zzk_timeout', `MCP 知识库 ${Math.round(ms / 1000)} 秒内没有响应，已放弃`)
  if (error?.name === 'AbortError') return new DeskError('zzk_aborted', 'MCP 知识库请求已中止')
  const code = error?.cause?.code || error?.code || ''
  const why = { ENOTFOUND: '域名解析失败', ECONNREFUSED: '连接被拒绝', ECONNRESET: '连接被重置', ETIMEDOUT: '连接超时', CERT_HAS_EXPIRED: '证书已过期', UND_ERR_CONNECT_TIMEOUT: '连接超时' }[code] || '网络不通或地址不对'
  return new DeskError('zzk_network', `连不上 MCP 知识库（${why}${code ? `，${code}` : ''}）`)
}

/** 响应体 → JSON-RPC 消息：application/json 直接解析；text/event-stream 取 id 匹配的那条 data。 */
export function parseRpcBody(text, contentType, id) {
  if (/event-stream/i.test(contentType || '')) {
    const msgs = []
    for (const block of String(text).split(/\n\n+/)) {
      const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n')
      if (data) { try { msgs.push(JSON.parse(data)) } catch { /* skip non-JSON */ } }
    }
    return msgs.find(m => m?.id === id) || msgs.at(-1) || null
  }
  try { return JSON.parse(text) } catch { return null }
}

export class McpReadClient {
  /** @param {{url: string, token: string, fetch?: typeof fetch, timeoutMs?: number}} opts */
  constructor({ url, token, fetch: fetchImpl = globalThis.fetch, timeoutMs = ZZK_TIMEOUT_MS }) {
    this.url = url
    // 令牌只在这个闭包里，不挂在实例属性上（避免被 JSON.stringify / 日志带出去）。
    this.auth = () => (token ? { authorization: `Bearer ${token}` } : {})
    // #59 端点回的错误原文（JSON-RPC error、工具 isError 文本）可能回显令牌：拼进中文文案前换成 ***。
    this.redact = s => (token ? String(s).split(token).join('***') : String(s))
    this.fetch = fetchImpl
    this.timeoutMs = Math.min(timeoutMs, ZZK_TIMEOUT_MS)
    this.session = ''
    this.ready = null
    this.seq = 0
  }

  async post(body, { signal, timeoutMs = this.timeoutMs } = {}) {
    const ms = Math.min(timeoutMs, ZZK_TIMEOUT_MS)
    const timer = new AbortController()
    const t = setTimeout(() => timer.abort(), ms)
    const sig = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal
    let res
    try {
      res = await this.fetch(this.url, { method: 'POST', signal: sig, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': PROTOCOL, ...(this.session ? { 'mcp-session-id': this.session } : {}), ...this.auth() }, body: JSON.stringify(body) })
      const sid = res.headers?.get?.('mcp-session-id')
      if (sid) this.session = sid
      if (!res.ok && res.status !== 202) throw httpError(res.status)
      if (body.id === undefined) return null
      const text = await res.text()
      const msg = parseRpcBody(text, res.headers?.get?.('content-type'), body.id)
      if (!msg) throw new DeskError('zzk_protocol', 'MCP 知识库返回的内容无法解析（不是 MCP 响应）')
      if (msg.error) throw new DeskError('zzk_error', `MCP 知识库返回错误：${this.redact(msg.error.message || msg.error.code || '未知错误').slice(0, 300)}`)
      return msg.result
    } catch (error) {
      if (error instanceof DeskError) throw error
      throw netError(error, ms, timer.signal.aborted && !signal?.aborted)
    } finally { clearTimeout(t) }
  }

  /** initialize + notifications/initialized，一个客户端只握手一次（失败下次重来）。 */
  init(opts) {
    if (!this.ready) this.ready = (async () => {
      await this.post({ jsonrpc: '2.0', id: ++this.seq, method: 'initialize', params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'gongwen-desk', version: '0.10.0' } } }, opts)
      await this.post({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }, opts)
    })().catch(error => { this.ready = null; throw error })
    return this.ready
  }

  /** 工具名闸门（发任何请求之前）：weknora 接法只认 ZZK_READ_TOOLS；GenericMcpClient 覆盖为「只认绑定的那一个」。 */
  assertTool(name) { assertReadOnlyTool(name) }
  /** 调用前的额外确认（GenericMcpClient：tools/list 核对绑定的工具）；weknora 接法不需要。 */
  async beforeCall() {}

  /**
   * #59 tools/list（协议元数据，不是工具调用）：返回端点声明的全部工具（最多翻 5 页、200 个）。
   * 只用于探测与核对绑定，不经 assertTool。
   */
  async listTools(opts = {}) {
    await this.init(opts)
    const tools = []
    let cursor
    for (let page = 0; page < 5 && tools.length < 200; page++) {
      const r = await this.post({ jsonrpc: '2.0', id: ++this.seq, method: 'tools/list', params: cursor ? { cursor } : {} }, opts)
      for (const t of Array.isArray(r?.tools) ? r.tools : []) if (t && typeof t.name === 'string') tools.push(t)
      cursor = typeof r?.nextCursor === 'string' && r.nextCursor ? r.nextCursor : undefined
      if (!cursor) break
    }
    return tools.slice(0, 200)
  }

  /** 只读工具调用。闸门外的名字在任何网络请求之前抛 forbidden_tool。返回 MCP result（content / structuredContent）。 */
  async callTool(name, args = {}, opts = {}) {
    this.assertTool(name)
    await this.init(opts)
    await this.beforeCall(name, opts)
    const result = await this.post({ jsonrpc: '2.0', id: ++this.seq, method: 'tools/call', params: { name, arguments: args } }, opts)
    if (result?.isError) throw new DeskError('zzk_tool', `MCP 知识库工具 ${name} 报错：${this.redact(result.content?.[0]?.text || '未知错误').slice(0, 300)}`)
    return result
  }

  // ---------- 八个只读工具的封装 ----------
  async listKnowledgeBases(opts) {
    const r = await this.callTool('list_knowledge_bases', {}, opts)
    const list = r?.structuredContent?.knowledge_bases || parseJsonText(r)?.knowledge_bases || []
    return list.map(k => ({ id: String(k.id || ''), name: String(k.name || '') }))
  }
  /** mode：hybrid / semantic / keyword（§7.3）。 */
  async searchKnowledge(query, { mode = 'hybrid', limit = 6, ...opts } = {}) {
    if (!ZZK_MODES.includes(mode)) throw new DeskError('invalid_input', `MCP 知识库检索模式只能是 ${ZZK_MODES.join(' / ')}`)
    const r = await this.callTool('search_knowledge', { query, mode, limit }, opts)
    return chunkEntries(r, query, r?.structuredContent?.mode || mode)
  }
  async grepChunks(query, { limit = 6, ...opts } = {}) {
    const r = await this.callTool('grep_chunks', { query, limit }, opts)
    return chunkEntries(r, query, 'grep')
  }
  listDocuments(knowledgeBaseId, { keyword, page = 1, pageSize = 20, ...opts } = {}) {
    return this.callTool('list_documents', { knowledge_base_id: knowledgeBaseId, page, page_size: pageSize, ...(keyword ? { keyword } : {}) }, opts)
  }
  readDocument(knowledgeId, { query, offset = 0, limit = 20, ...opts } = {}) {
    return this.callTool('read_document', { knowledge_id: knowledgeId, offset, limit, ...(query ? { query } : {}) }, opts)
  }
  async wikiSearch(query, { limit = 3, regex, ...opts } = {}) {
    const r = await this.callTool('wiki_search', { query, limit, ...(typeof regex === 'boolean' ? { regex } : {}) }, opts)
    return wikiEntries(r, query)
  }
  wikiReadPage(slug, opts) { return this.callTool('wiki_read_page', { slug }, opts) }
  wikiIndex(knowledgeBaseId, { limit = 50, ...opts } = {}) { return this.callTool('wiki_index', { knowledge_base_id: knowledgeBaseId, limit }, opts) }
}

function parseJsonText(r) { try { return JSON.parse(r?.content?.[0]?.text || '') } catch { return null } }
const decode = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** search_knowledge / grep_chunks 结果 → 资料条目（文档标题 + 第几块 + 节选）。structuredContent 优先，没有时解析文本里的 <chunk>。 */
export function chunkEntries(r, query, mode) {
  let results = r?.structuredContent?.results
  if (!Array.isArray(results)) {
    results = []
    for (const m of String(r?.content?.[0]?.text || '').matchAll(/<chunk([^>]*)>([\s\S]*?)<\/chunk>/g)) {
      const attr = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map(a => [a[1], decode(a[2])]))
      const content = m[2].match(/<content>([\s\S]*?)<\/content>/)?.[1] || m[2].match(/<match_snippet>([\s\S]*?)<\/match_snippet>/)?.[1] || ''
      results.push({ ...attr, chunk_index: Number(attr.chunk_index), score: Number(attr.score), content: decode(content) })
    }
  }
  const terms = String(query).split(/\s+/).filter(Boolean)
  return results.map(x => ({
    title: String(x.knowledge_title || x.knowledge_id || '（无标题）'),
    locator: Number.isFinite(Number(x.chunk_index)) ? `第 ${Number(x.chunk_index) + 1} 块` : '',
    quote: snippetAround(String(x.content || x.match_snippet || '').replace(/^# Summary\s*/, ''), terms, SNIPPET_MAX),
    score: Number(x.score) || 0, mode, knowledge_id: String(x.knowledge_id || ''), chunk_id: String(x.chunk_id || ''),
  }))
}

/** wiki_search 结果（文本里的 <page>）→ 资料条目（页面名 + slug + 摘要）。 */
export function wikiEntries(r, query) {
  const text = String(r?.structuredContent?.content || r?.content?.[0]?.text || '')
  const out = []
  for (const m of text.matchAll(/<page>([\s\S]*?)<\/page>/g)) {
    const link = decode(m[1].match(/<link>([\s\S]*?)<\/link>/)?.[1] || '')
    const [slug, label] = link.replace(/^\[\[|\]\]$/g, '').split('|')
    const summary = decode(m[1].match(/<summary>([\s\S]*?)<\/summary>/)?.[1] || m[1].match(/<match_snippet>([\s\S]*?)<\/match_snippet>/)?.[1] || '')
    if (!slug) continue
    out.push({ title: label || slug, locator: `wiki:${slug}`, quote: snippetAround(summary, String(query).split(/[\s|]+/), SNIPPET_MAX), score: 0, mode: 'wiki' })
  }
  return out
}

/**
 * #59 通用 MCP 检索客户端（mcp_preset: generic）。只放行绑定的 toolName：
 * - 发请求之前：名字必须等于 toolName，且 classifyTool 按名字判为只读（含写 / 删 / 执行类词的直接拒）；
 * - 第一次 tools/call 之前：tools/list 里必须真有这个工具，且端点标注没说它是写入 / 破坏性工具（再过一次 classifyTool）。
 * 核对结果按客户端缓存（失败下次重来）；source.save 清空客户端缓存后重新核对。
 */
export class GenericMcpClient extends McpReadClient {
  constructor({ toolName = '', queryParam = 'query', limitParam = '', extraArgs = {}, ...rest }) {
    super(rest)
    this.toolName = String(toolName || '')
    this.queryParam = String(queryParam || 'query')
    this.limitParam = String(limitParam || '')
    this.extraArgs = extraArgs && typeof extraArgs === 'object' && !Array.isArray(extraArgs) ? extraArgs : {}
    this.bound = null
  }
  assertTool(name) {
    if (!this.toolName) throw new DeskError('forbidden_tool', 'MCP 数据源还没有绑定检索工具：先探测工具，再选一个只读检索工具保存')
    if (name !== this.toolName) throw new DeskError('forbidden_tool', `MCP 工具「${String(name).slice(0, 60)}」不是这个数据源绑定的检索工具（${this.toolName}），已拒绝`)
    const c = classifyTool({ name })
    if (!c.readonly && toolWords(name).some(w => WRITE_WORDS.includes(w))) throw new DeskError('forbidden_tool', `MCP 工具「${String(name).slice(0, 60)}」${c.reason}`)
  }
  async beforeCall(name, opts) {
    if (!this.bound) this.bound = (async () => {
      const tools = await this.listTools(opts)
      const tool = tools.find(t => t.name === name)
      if (!tool) throw new DeskError('forbidden_tool', `端点上没有工具「${name.slice(0, 60)}」（tools/list 里找不到），请重新探测后再绑定`)
      const c = classifyTool(tool)
      if (!c.readonly) throw new DeskError('forbidden_tool', `MCP 工具「${name.slice(0, 60)}」${c.reason}`)
      return tool
    })().catch(error => { this.bound = null; throw error })
    return this.bound
  }
  /** 按绑定的工具与参数模板检索：{...extra_args, [query_param]: query, [limit_param]: limit} → 标准资料条目。 */
  async search(query, { limit = 6, ...opts } = {}) {
    const args = { ...this.extraArgs, [this.queryParam]: query, ...(this.limitParam ? { [this.limitParam]: limit } : {}) }
    const r = await this.callTool(this.toolName, args, opts)
    return genericEntries(r, query, this.toolName).slice(0, limit)
  }
}

/**
 * #59 探测：initialize + tools/list，按 classifyTool 标出每个工具能不能绑定，并给出建议的检索工具与参数名。不调任何工具。
 * 返回 {server, tools:[{name, description, readonly, reason?, params, query_param?, limit_param?}], suggested?, preset_hint}。
 */
export async function discoverTools(client, opts = {}) {
  const tools = await client.listTools(opts)
  const out = tools.map(t => {
    const c = classifyTool(t)
    const params = toolParams(t)
    const g = guessParams(params)
    return {
      name: String(t.name).slice(0, 128), description: String(t.description || '').replace(/\s+/g, ' ').slice(0, 300), readonly: c.readonly,
      ...(c.reason ? { reason: c.reason } : {}), params, ...(g.query_param ? { query_param: g.query_param } : {}), ...(g.limit_param ? { limit_param: g.limit_param } : {}),
    }
  })
  const pick = out.filter(t => t.readonly && t.query_param)
  const best = pick.find(t => toolWords(t.name).some(w => ['search', 'retrieve', 'retrieval', 'query'].includes(w))) || pick[0]
  const names = new Set(out.map(t => t.name))
  return {
    tools: out,
    ...(best ? { suggested: { tool_name: best.name, query_param: best.query_param, limit_param: best.limit_param || '' } } : {}),
    preset_hint: ['search_knowledge', 'list_knowledge_bases'].every(n => names.has(n)) ? 'weknora' : 'generic',
  }
}

const TITLE_KEYS = ['title', 'name', 'document_name', 'doc_name', 'document_title', 'knowledge_title', 'filename', 'file_name', 'source', 'path', 'url', 'id']
const CONTENT_KEYS = ['content', 'text', 'snippet', 'chunk', 'page_content', 'pageContent', 'body', 'summary', 'match_snippet', 'value', 'document']
const SCORE_KEYS = ['score', 'similarity', 'relevance', 'relevance_score']
const LIST_KEYS = ['results', 'items', 'documents', 'chunks', 'records', 'hits', 'matches', 'list', 'data']

/** 在一个 JSON 值里找结果列表：本身是列表；或常见键（results / items / … / data 下一层）；或第一个列表值。 */
export function findList(v, depth = 0) {
  if (Array.isArray(v)) return v
  if (!v || typeof v !== 'object' || depth > 2) return null
  for (const k of LIST_KEYS) if (Object.prototype.hasOwnProperty.call(v, k)) { const got = findList(v[k], depth + 1); if (got) return got }
  for (const val of Object.values(v)) if (Array.isArray(val)) return val
  return null
}
const firstStr = (o, keys) => { for (const k of keys) { const x = o?.[k]; if (typeof x === 'string' && x.trim()) return x; if (typeof x === 'number') return String(x) } return '' }

/** #59 通用 MCP 工具结果 → 资料条目 [{title, locator, quote, score, mode: 'mcp'}]。structuredContent → 文本里的 JSON → <chunk> → 每段文本一条。 */
export function genericEntries(r, query, toolName = '') {
  const terms = String(query).split(/\s+/).filter(Boolean)
  const texts = (Array.isArray(r?.content) ? r.content : []).filter(c => c?.type === 'text' && typeof c.text === 'string').map(c => c.text)
  let list = r?.structuredContent ? findList(r.structuredContent) : null
  if (!list) for (const t of texts) { try { list = findList(JSON.parse(t)); if (list) break } catch { /* 不是 JSON */ } }
  if (!list && texts.some(t => /<chunk[\s>]/.test(t))) return chunkEntries({ content: [{ type: 'text', text: texts.join('\n') }] }, query, 'mcp')
  if (!list) list = texts.filter(t => t.trim())
  const out = []
  list.forEach((x, i) => {
    const o = typeof x === 'string' ? { content: x } : x && typeof x === 'object' ? x : null
    if (!o) return
    let content = firstStr(o, CONTENT_KEYS)
    if (!content && o.segment && typeof o.segment === 'object') content = firstStr(o.segment, CONTENT_KEYS)
    if (!content) return
    const title = firstStr(o, TITLE_KEYS) || `${toolName || '检索'}结果`
    const idx = Number(o.chunk_index ?? o.position ?? o.index)
    const page = Number(o.page ?? o.page_number)
    const score = Number(SCORE_KEYS.map(k => o[k]).find(v => v !== undefined))
    out.push({ title: title.slice(0, 300), locator: Number.isFinite(page) && page > 0 ? `第 ${page} 页` : Number.isFinite(idx) && o.chunk_index !== undefined ? `第 ${idx + 1} 块` : `第 ${i + 1} 条`, quote: snippetAround(content, terms, SNIPPET_MAX), score: Number.isFinite(score) ? score : 0, mode: 'mcp' })
  })
  return out
}
