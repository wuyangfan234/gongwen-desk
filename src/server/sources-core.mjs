// #24 第 4 期：知识底座（设计文档 §7.1–§7.4、§3.4）的纯函数。
//
// 这里不碰文件系统、网络和 SQLite：服务端（sources.mjs / fts.mjs / zzk.mjs / index.mjs）与页面（settings-sources.mjs）共用，单测直接调。
// - normalizeSources：仓库根 sources.yaml（全局数据源登记，§7.1）的原始列表 → 规范形态 + 给人看的问题。
// - extractTerms：起稿要求 / 修改要求 → 检索词（中文三字以上走 FTS5 trigram，两字词走 LIKE；不假装能分词）。
// - globToRegExp：include 通配（只认 ** / * / ?）。
// - recordKey / mergeRecords：稿件级来源清单（docs/.../sources.yaml）按 type+path+locator 去重追加。
// - materialText：「资料」块的文字（每条带来源类型与出处）。

export const SOURCES_FILE = 'sources.yaml'
/**
 * 数据源类型（§7.1）：本稿资料、本地全文索引、MCP 知识库、HTTP 知识库（#59：Dify / RAGFlow / FastGPT / 通用 REST）、范文（#23 已接）、
 * 宿主联网工具（本期只登记不启用）。
 */
export const SOURCE_TYPES = ['folder-of-doc', 'fts', 'mcp', 'http-kb', 'preset-samples', 'host-tool']
export const TYPE_LABEL = { 'folder-of-doc': '本稿资料', fts: '本地文件库', mcp: 'MCP 数据源', 'http-kb': 'HTTP 知识库', 'preset-samples': '范文', 'host-tool': '联网' }
/** 稿件来源清单里的来源类型（scripts/export/notes.py 的 SOURCE_LABEL 键）：数据源类型 → 来源类型。 */
export const RECORD_TYPE = { 'folder-of-doc': 'doc', fts: 'local', mcp: 'zzk', 'http-kb': 'http', 'preset-samples': 'sample', 'host-tool': 'web' }
export const RECORD_LABEL = { doc: '本稿资料', local: '本地', zzk: '知识库', http: 'HTTP 知识库', sample: '范文', web: '联网' }
/** 只能各有一个的类型（本稿资料、范文、联网是写作台自己的能力，不是外部库）。 */
export const SINGLETON_TYPES = ['folder-of-doc', 'preset-samples', 'host-tool']
/** #59 起草前参与检索的类型（范文由范文节选块负责、联网本期不启用）。 */
export const SEARCH_TYPES = ['folder-of-doc', 'fts', 'mcp', 'http-kb']
/** #59 令牌 / API Key 存插件私有目录（SecretStore）的类型。 */
export const SECRET_TYPES = ['mcp', 'http-kb']
/** #59 有排除规则的类型。 */
export const EXCLUDE_TYPES = ['fts', 'mcp', 'http-kb']
export const SOURCE_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
export const ZZK_MODES = ['hybrid', 'semantic', 'keyword']
/**
 * #59 MCP 数据源的接法：weknora（缺省，#24 起的 8 个只读工具白名单与 <chunk>/<page> 解析，老 sources.yaml 没有这个键都读作它）；
 * generic（任意 MCP over HTTP 端点：先 tools/list 探测，绑定一个通过只读判定的检索工具，按 query_param / limit_param / extra_args 调用）。
 */
export const MCP_PRESETS = ['weknora', 'generic']
/** #59 HTTP 知识库的服务类型：三家开箱模板 + 通用 REST（自定义 URL / Header / Body 模板与结果路径）。 */
export const HTTP_PROVIDERS = ['dify', 'ragflow', 'fastgpt', 'custom']
export const HTTP_PROVIDER_LABEL = { dify: 'Dify', ragflow: 'RAGFlow', fastgpt: 'FastGPT', custom: '通用 REST' }
export const HTTP_METHODS = ['GET', 'POST']
/** #59 通用 REST 的出厂模板：POST JSON {query, top_k}，结果取顶层 results 列表的 title / content / score。 */
export const HTTP_CUSTOM_DEFAULTS = { method: 'POST', body_template: '{"query": "{{query}}", "top_k": "{{top_k}}"}', result_path: 'results', title_field: 'title', content_field: 'content', score_field: 'score' }
/** #59 Header 里只能用占位 {{api_key}} 引用密钥的头（直接写明文即判为问题并丢弃，防止密钥进 sources.yaml）。 */
export const SENSITIVE_HEADERS = ['authorization', 'proxy-authorization', 'cookie', 'x-api-key', 'api-key', 'apikey', 'x-auth-token', 'x-access-token', 'x-token']
const HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/
const PARAM_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/
const TOOL_NAME_RE = /^[A-Za-z0-9_.:/-]{1,128}$/
/** #59 本地文件库的 include 缺省仍是只认 Markdown（老仓库不变）；设置页一键勾选「常用办公文档」用 COMMON_DOC_INCLUDES。 */
export const DEFAULT_INCLUDE = ['**/*.md']
export const COMMON_DOC_INCLUDES = ['**/*.md', '**/*.markdown', '**/*.txt', '**/*.csv', '**/*.docx', '**/*.xlsx', '**/*.pptx', '**/*.odt', '**/*.rtf', '**/*.pdf', '**/*.doc']
/**
 * 本地文件库的出厂根目录：空（#57 公开化）。出厂不指向任何个人目录，用户在设置页「数据源」自己添加文件夹并启用。
 * 出厂 MCP 数据源的 ID 与稿件来源类型都沿用历史键名 zzk（令牌按 ID 存、老稿件与老 sources.yaml 照常读），界面统一显示「知识库」。
 */
export const DEFAULT_LOCAL_ROOT = ''
export const LIMITS = { sources: 20, roots: 10, include: 12, exclude: 30, name: 40, path: 500, url: 500, datasets: 10, headers: 10, header: 1000, template: 4000, field: 200, extra: 2000 }
/**
 * #26 检索召回调优（#24 真机：本地命中多为运行日志 log.md 及其同步冲突副本，MCP 知识库命中多为 raw/_staging/ 的 xlsx 转 md 碎片）。
 * 排除规则 exclude：通配（与 include 同一套：** / * / ?），本地文件库对「相对根目录的路径」匹配、MCP 知识库对命中标题（知识库里的文档路径）匹配；
 * 命中任一条即不取。sources.yaml 里没有 exclude 键时用下面的建议值（出厂与升级都一样）；写了 exclude（哪怕是空列表 []）就以文件为准——
 * 建议值不是硬编码：设置页可增删、可清空。
 */
export const DEFAULT_EXCLUDE = {
  fts: ['**/log.md', '**/log.sync-conflict-*', '**/*.sync-conflict-*', '**/_staging/**', '**/副本*'],
  mcp: ['**/*-xlsx.md', '**/*.xlsx.md'],
  'http-kb': [],
}
/** 每个数据源在一次运行里最多带几条、每条节选多长；资料块合计上限（再受上下文包 14000 / 20000 兜底）。 */
export const MATERIAL_PICK = { doc: 5, local: 6, zzk: 6, wiki: 3, http: 6 }
export const SNIPPET_MAX = 300
export const MATERIALS_MAX_CHARS = 6000

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = v => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const clip = (v, n) => str(v).slice(0, n)

/**
 * §7.1 出厂登记（sources.yaml 不存在时就用它，不建文件、不提交；第一次在设置页保存才落盘）。
 * #57 公开化：本地文件库没有根目录、MCP 知识库没有端点，二者出厂都不启用（不检索、资料块里也不出现），
 * 用户在设置页填好根目录 / 端点并打开「启用」后才参与。已有 sources.yaml 的仓库一律以文件为准（老的 id: zzk 照常读）。
 */
export function defaultSources() {
  return [
    { id: 'doc', type: 'folder-of-doc', name: '本稿资料', enabled: true },
    { id: 'local', type: 'fts', name: '本地文件库', enabled: false, roots: DEFAULT_LOCAL_ROOT ? [DEFAULT_LOCAL_ROOT] : [], include: [...COMMON_DOC_INCLUDES], exclude: [...DEFAULT_EXCLUDE.fts] },
    { id: 'zzk', type: 'mcp', name: 'MCP 知识库', enabled: false, url: '', mode: 'hybrid', wiki: true, exclude: [...DEFAULT_EXCLUDE.mcp] },
    { id: 'sample', type: 'preset-samples', name: '范文', enabled: true },
    { id: 'web', type: 'host-tool', name: '联网', enabled: false },
  ]
}

/**
 * sources.yaml 原始值（应为列表）→ { sources, problems }。顺序即优先级（§7.1）。
 * 只认本期消费的字段；其余键只在文件里，保存时原样保留（sources.mjs 按 id 写回）。
 * 设计稿的 always: true / default: false 读作 enabled。
 */
export function normalizeSources(raw) {
  const problems = []
  if (raw === undefined || raw === null) return { sources: defaultSources(), problems }
  if (!Array.isArray(raw)) return { sources: defaultSources(), problems: ['sources.yaml 应是一个列表，已按出厂登记读取'] }
  const out = []
  const ids = new Set()
  const singles = new Set()
  for (const item of raw.slice(0, LIMITS.sources)) {
    if (!isObj(item)) { problems.push('sources.yaml 里有一项不是键值表，已忽略'); continue }
    const id = str(item.id)
    if (!SOURCE_ID_RE.test(id)) { problems.push(`数据源 ID「${id.slice(0, 40)}」不合法（小写字母、数字、连字符），已忽略`); continue }
    if (ids.has(id)) { problems.push(`数据源 ID「${id}」重复，后一项已忽略`); continue }
    const type = str(item.type)
    if (!SOURCE_TYPES.includes(type)) { problems.push(`数据源「${id}」的类型「${type.slice(0, 40)}」不认识，已忽略`); continue }
    if (SINGLETON_TYPES.includes(type) && singles.has(type)) { problems.push(`「${TYPE_LABEL[type]}」只能登记一个，「${id}」已忽略`); continue }
    ids.add(id)
    if (SINGLETON_TYPES.includes(type)) singles.add(type)
    const enabled = typeof item.enabled === 'boolean' ? item.enabled : typeof item.always === 'boolean' ? item.always : typeof item.default === 'boolean' ? item.default : type !== 'host-tool'
    const src = { id, type, name: clip(item.name, LIMITS.name) || TYPE_LABEL[type], enabled: type === 'folder-of-doc' ? true : enabled }
    if (type === 'fts') {
      src.roots = (Array.isArray(item.roots) ? item.roots : item.roots ? [item.roots] : []).map(r => clip(r, LIMITS.path)).filter(Boolean).slice(0, LIMITS.roots)
      src.include = (Array.isArray(item.include) ? item.include : item.include ? [item.include] : []).map(r => clip(r, 200)).filter(Boolean).slice(0, LIMITS.include)
      if (!src.include.length) src.include = [...DEFAULT_INCLUDE]
      if (!src.roots.length && src.enabled) problems.push(`「${src.name}」没有填根目录，检索时跳过`)
      src.exclude = excludeList(item.exclude, 'fts')
    }
    if (type === 'mcp') {
      src.url = clip(item.url, LIMITS.url)
      if (src.url && !/^https?:\/\/[^\s]+$/i.test(src.url)) { problems.push(`「${src.name}」的端点地址不是 http(s) 地址，已按未配置处理`); src.url = '' }
      src.mode = ZZK_MODES.includes(str(item.mode)) ? str(item.mode) : 'hybrid'
      src.wiki = typeof item.wiki === 'boolean' ? item.wiki : true
      src.exclude = excludeList(item.exclude, 'mcp')
      Object.assign(src, mcpFields(item, problems, src.name))
      if (src.mcp_preset === 'generic' && src.enabled && !src.tool_name) problems.push(`「${src.name}」还没有绑定检索工具，检索时跳过`)
    }
    if (type === 'http-kb') {
      Object.assign(src, httpKbFields(item, problems, src.name))
      src.exclude = excludeList(item.exclude, 'http-kb')
      if (src.enabled && !src.url) problems.push(`「${src.name}」没有填服务地址，检索时跳过`)
    }
    out.push(src)
  }
  if (!out.some(s => s.type === 'folder-of-doc')) { out.unshift(defaultSources()[0]); problems.push('缺少「本稿资料」一项（它总是启用），已补在最前') }
  return { sources: out, problems }
}

/** 设置页保存前的整体校验：返回问题列表（空 = 可写）。rows 是规范形态的完整列表。 */
export function checkSourceRows(rows) {
  const problems = []
  if (!Array.isArray(rows) || !rows.length) return ['没有要保存的数据源']
  const ids = new Set()
  const singles = new Set()
  for (const r of rows) {
    const id = str(r?.id)
    if (!SOURCE_ID_RE.test(id)) { problems.push(`数据源 ID「${id.slice(0, 40)}」不合法：只能用小写字母、数字、连字符，1–40 位`); continue }
    if (ids.has(id)) problems.push(`数据源 ID「${id}」重复`)
    ids.add(id)
    if (!SOURCE_TYPES.includes(r.type)) { problems.push(`数据源「${id}」类型不认识`); continue }
    if (SINGLETON_TYPES.includes(r.type)) { if (singles.has(r.type)) problems.push(`「${TYPE_LABEL[r.type]}」只能登记一个`); singles.add(r.type) }
    if (!str(r.name)) problems.push(`数据源「${id}」缺名称`)
    // #57 出厂的本地文件库没有根目录且不启用：不启用的可以先空着保存，启用时才要求至少一个根目录。
    if (r.type === 'fts' && r.enabled && !(r.roots || []).some(x => str(x))) problems.push(`「${str(r.name) || id}」启用前至少要填一个根目录`)
    if (r.type === 'mcp' && str(r.url) && !/^https?:\/\/[^\s]+$/i.test(str(r.url))) problems.push(`「${str(r.name) || id}」的端点地址要以 http:// 或 https:// 开头`)
    const label = str(r.name) || id
    if (r.type === 'mcp') {
      const p = []
      const f = mcpFields(r, p, label)
      problems.push(...p)
      if (f.mcp_preset === 'generic' && r.enabled && !f.tool_name) problems.push(`「${label}」启用前要先绑定一个只读检索工具（tool_name）`)
    }
    if (r.type === 'http-kb') {
      const p = []
      const f = httpKbFields(r, p, label)
      problems.push(...p)
      if (r.enabled && !str(r.url)) problems.push(`「${label}」启用前要填服务地址`)
      if (r.enabled && f.provider !== 'custom' && !f.dataset_ids.length) problems.push(`「${label}」启用前要填知识库 ID（dataset_ids）`)
    }
  }
  if (!singles.has('folder-of-doc')) problems.push('「本稿资料」不能删除（它总是启用）')
  return problems
}

/** #26 exclude 原始值 → 规范列表：键不存在（undefined/null）用建议值；写了就照文件（单个字符串当一条），去空、去重、限长。 */
export function excludeList(raw, type) {
  if (raw === undefined || raw === null) return [...(DEFAULT_EXCLUDE[type] || [])]
  return [...new Set((Array.isArray(raw) ? raw : [raw]).map(r => clip(r, 200)).filter(Boolean))].slice(0, LIMITS.exclude)
}

const isHttpUrl = v => /^https?:\/\/[^\s]+$/i.test(v)

/** #59 MCP 数据源的接法字段：mcp_preset 缺省 weknora（老登记）；generic 时带 tool_name / query_param / limit_param / extra_args。 */
export function mcpFields(item, problems = [], label = '') {
  const raw = str(item?.mcp_preset)
  if (raw && !MCP_PRESETS.includes(raw)) problems.push(`「${label}」的 MCP 接法「${raw.slice(0, 40)}」不认识，已按 weknora 读取`)
  const preset = MCP_PRESETS.includes(raw) ? raw : 'weknora'
  if (preset !== 'generic') return { mcp_preset: preset }
  const out = { mcp_preset: 'generic', tool_name: '', query_param: 'query', limit_param: '', extra_args: {} }
  const tool = str(item.tool_name)
  if (tool && !TOOL_NAME_RE.test(tool)) problems.push(`「${label}」的检索工具名「${tool.slice(0, 60)}」不合法，已按未绑定处理`)
  else out.tool_name = tool
  const q = str(item.query_param)
  if (q && !PARAM_RE.test(q)) problems.push(`「${label}」的检索词参数名「${q.slice(0, 60)}」不合法，已改用 query`)
  else if (q) out.query_param = q
  const l = str(item.limit_param)
  if (l && !PARAM_RE.test(l)) problems.push(`「${label}」的条数参数名「${l.slice(0, 60)}」不合法，已不传条数`)
  else out.limit_param = l
  if (item.extra_args !== undefined && item.extra_args !== null) {
    if (!isObj(item.extra_args)) problems.push(`「${label}」的固定参数 extra_args 应是键值表，已忽略`)
    else if (JSON.stringify(item.extra_args).length > LIMITS.extra) problems.push(`「${label}」的固定参数 extra_args 超过 ${LIMITS.extra} 字，已忽略`)
    else out.extra_args = JSON.parse(JSON.stringify(item.extra_args))
  }
  return out
}

/**
 * #59 HTTP 知识库字段 → 规范形态（读 sources.yaml 与保存前校验共用）。有问题的字段记进 problems 并按安全值处理：
 * 地址不是 http(s) → 空（未配置）；敏感头写了明文（不含 {{api_key}}）→ 丢掉该头；Body 模板不是 JSON → 用出厂模板；结果路径不合法 → 空。
 * 允许内网自部署地址（http://127.0.0.1、http://localhost、http://192.168.…）。
 */
export function httpKbFields(item, problems = [], label = '') {
  const prov = str(item?.provider)
  if (prov && !HTTP_PROVIDERS.includes(prov)) problems.push(`「${label}」的服务类型「${prov.slice(0, 40)}」不认识，已按通用 REST 读取`)
  const provider = HTTP_PROVIDERS.includes(prov) ? prov : 'custom'
  let url = clip(item?.url, LIMITS.url)
  if (url && !isHttpUrl(url)) { problems.push(`「${label}」的服务地址要以 http:// 或 https:// 开头，已按未配置处理`); url = '' }
  const ids = Array.isArray(item?.dataset_ids) ? item.dataset_ids : item?.dataset_ids ? [item.dataset_ids] : item?.dataset_id ? [item.dataset_id] : []
  const dataset_ids = [...new Set(ids.map(v => clip(v, 200)).filter(Boolean))].slice(0, LIMITS.datasets)
  const k = Number(item?.top_k)
  const top_k = Number.isInteger(k) && k >= 1 && k <= 20 ? k : 6
  if (item?.top_k !== undefined && item?.top_k !== null && top_k !== k) problems.push(`「${label}」的 top_k 要是 1–20 的整数，已改用 6`)
  const out = { provider, url, dataset_ids, top_k }
  if (provider !== 'custom') return out
  const m = str(item.method).toUpperCase()
  out.method = HTTP_METHODS.includes(m) ? m : HTTP_CUSTOM_DEFAULTS.method
  if (m && !HTTP_METHODS.includes(m)) problems.push(`「${label}」的请求方法只能是 GET 或 POST，已改用 POST`)
  out.headers = {}
  if (item.headers !== undefined && item.headers !== null) {
    if (!isObj(item.headers)) problems.push(`「${label}」的 headers 应是键值表，已忽略`)
    else for (const [name, value] of Object.entries(item.headers).slice(0, LIMITS.headers)) {
      const v = typeof value === 'string' || typeof value === 'number' ? String(value) : ''
      if (!HEADER_NAME_RE.test(name) || /[\r\n]/.test(v) || v.length > LIMITS.header) { problems.push(`「${label}」的请求头「${String(name).slice(0, 40)}」不合法，已忽略`); continue }
      if (SENSITIVE_HEADERS.includes(name.toLowerCase()) && !v.includes('{{api_key}}')) { problems.push(`「${label}」的请求头「${name}」写了明文密钥，已忽略：密钥请填在「API Key」里，头里写 {{api_key}} 占位`); continue }
      out.headers[name] = v
    }
  }
  const tpl = item.body_template === undefined || item.body_template === null ? '' : isObj(item.body_template) || Array.isArray(item.body_template) ? JSON.stringify(item.body_template) : str(item.body_template)
  out.body_template = HTTP_CUSTOM_DEFAULTS.body_template
  if (tpl) {
    let ok = tpl.length <= LIMITS.template
    if (ok) { try { JSON.parse(tpl) } catch { ok = false } }
    if (ok) out.body_template = tpl
    else problems.push(`「${label}」的 Body 模板不是合法 JSON（或超过 ${LIMITS.template} 字），已改用出厂模板`)
  }
  for (const key of ['result_path', 'title_field', 'content_field', 'score_field']) {
    const v = item[key] === undefined || item[key] === null ? HTTP_CUSTOM_DEFAULTS[key] : clip(item[key], LIMITS.field)
    if (v && !parsePath(v)) { problems.push(`「${label}」的 ${key}「${v.slice(0, 60)}」不是合法的取值路径（如 data.records、segment.content），已清空`); out[key] = '' } else out[key] = v
  }
  return out
}

const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
/** #59 取值路径「data.records」「items[0].text」→ 段列表；不合法（空段、__proto__ 等）返回 null。空串返回 []（取对象本身）。 */
export function parsePath(path) {
  const p = String(path ?? '').trim()
  if (!p) return []
  if (p.length > LIMITS.field) return null
  const parts = []
  for (const seg of p.replace(/\[(\d+)\]/g, '.$1').split('.')) {
    if (!seg || BAD_KEYS.has(seg) || !/^[A-Za-z0-9_$@:-]+$/.test(seg)) return null
    parts.push(seg)
  }
  return parts
}
/** #59 安全取值：只走自有属性，不碰原型链；路径不合法或取不到返回 undefined。 */
export function getPath(obj, path) {
  const parts = Array.isArray(path) ? path : parsePath(path)
  if (!parts) return undefined
  let cur = obj
  for (const k of parts) {
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, k)) return undefined
    cur = cur[k]
  }
  return cur
}

/**
 * #26 这条路径被哪条排除规则命中（返回那条规则；没命中返回 ''）。路径统一成 / 分隔、去掉开头的 ./ 与 /；
 * 规则不带 / 时（如 log.md、副本*）按文件名匹配任意层目录。
 */
export function excludedBy(path, patterns = []) {
  const p = String(path || '').split('\\').join('/').replace(/^\.?\/+/, '')
  if (!p) return ''
  for (const pat of patterns || []) {
    const g = String(pat || '').trim()
    if (!g) continue
    if (globToRegExp(g.includes('/') ? g : `**/${g}`).test(p)) return g
  }
  return ''
}

/**
 * #26 「不再从这个文件取」一键加的规则：本地文件库取相对根目录的路径原样（只排除这一个文件），MCP 知识库取标题路径原样。
 * 通配符字符（* ? ）在路径里罕见，原样转成 ? 单字符通配，保证规则至少命中这个文件。
 */
export function excludeRuleFor(path) {
  return String(path || '').split('\\').join('/').replace(/^\.?\/+/, '').replace(/[*?]/g, '?').slice(0, 200)
}

/** include 通配 → 正则（相对根目录的 / 路径）：** 任意层目录，* 不跨目录，? 单个字符；其余字符按字面。 */
export function globToRegExp(glob) {
  let re = ''
  const g = String(glob)
  for (let i = 0; i < g.length; i++) {
    const c = g[i]
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') { re += '(?:.*/)?'; i += 2 } else { re += '.*'; i += 1 }
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, 'i')
}

const STOP_WORDS = ['关于', '请帮', '帮我', '起草', '一篇', '一份', '写一', '撰写', '修改', '润色', '改写', '情况', '有关', '进行', '我们', '你们', '他们', '这个', '那个', '一下', '内容', '材料', '文章', '汇报', '报告', '工作', '方面', '以及', '需要', '要求', '注意', '按照', '根据', '已经', '可以', '我的', '本稿', '第一', '第二', '第三']
const SPLIT_CHARS = /[的了和与及在对把将被从向给为是也就都而并或等请帮我你他她它这那每各该其此些个吗呢吧啊着过]/

/**
 * 检索词：从一段要求文字里抽出若干词，供本地 FTS 与 MCP 知识库共用。
 * - 按标点、空白和虚词切开；连续汉字 2–4 字整段作一个词；更长的切成首尾相接的三字窗口（「年度工作总结」→ 年度工、度工作、工作总、作总结…），
 *   一段命中的窗口越多越靠前——这是 trigram 的近似，不是分词。
 * - 英文数字按词（≥2 个字符）。去掉常见无检索价值的词。整段词在前、窗口在后，最多 max 个。
 * 三字以上的词走 FTS5 trigram，两字词只能走 LIKE（FTS5 trigram 对不足 3 个字符的查询返回 0 条，见 fts.mjs）。
 */
export function extractTerms(text, max = 12) {
  const whole = []
  const grams = []
  const seen = new Set()
  const push = (list, t) => { const k = t.toLowerCase(); if (t.length >= 2 && !seen.has(k) && !STOP_WORDS.includes(t)) { seen.add(k); list.push(t) } }
  for (const run of String(text ?? '').match(/[\u4e00-\u9fff]+|[A-Za-z0-9][A-Za-z0-9._-]+/g) || []) {
    if (!/^[\u4e00-\u9fff]+$/.test(run)) { push(whole, run); continue }
    for (let piece of run.split(SPLIT_CHARS)) {
      for (const w of STOP_WORDS) piece = piece.split(w).join(' ')
      for (const p of piece.split(' ')) {
        if (p.length <= 4) push(whole, p)
        else for (let i = 0; i + 3 <= p.length; i++) push(grams, p.slice(i, i + 3))
      }
    }
  }
  return [...whole, ...grams].slice(0, max)
}

/** 一段文字里第一处命中某个检索词的位置附近，截成不超过 max 字的节选（不跨出原文）。 */
export function snippetAround(text, terms, max = SNIPPET_MAX) {
  // 图片标记对模型没用，只占字数：去掉 ![…](…) 与 Obsidian 的 ![[…]]。
  const t = String(text ?? '').replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\](\([^)]*\))?/g, '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  let at = -1
  for (const term of terms || []) {
    const i = t.toLowerCase().indexOf(String(term).toLowerCase())
    if (i >= 0 && (at < 0 || i < at)) at = i
  }
  const start = Math.max(0, Math.min(at < 0 ? 0 : at - Math.floor(max / 4), t.length - max))
  return `${start ? '…' : ''}${t.slice(start, start + max - (start ? 1 : 0) - 1)}…`
}

/** 稿件来源清单一条的去重键：来源类型 + 路径/标题 + 定位（§3.4；任务书 #24 D3）。 */
export const recordKey = r => `${r.type}\u0000${r.path || r.title || ''}\u0000${r.locator || ''}`

/**
 * 稿件级 sources.yaml 追加：existing 是文件里现有的列表（可能是旧形态或手写），incoming 是本次运行实际带入的条目。
 * 同键已存在的不重复记（不改它的 fetched_at）；新条目编号接着 s<n> 往下排。返回 { list, added }。
 * 每条写：id、type（来源类型）、source（同 type，写作说明脚本按此字段分类，设计 §3.4 字段名）、title / path、ref（出处一行）、
 * locator、quote（节选）、mode（检索方式）、fetched_at、layer: fact（检索到的原文片段）。
 */
export function mergeRecords(existing, incoming, fetchedAt) {
  const list = Array.isArray(existing) ? existing.filter(isObj) : []
  const keys = new Set(list.map(r => recordKey({ type: r.type || r.source, path: r.path, title: r.title, locator: r.locator })))
  let n = list.reduce((m, r) => Math.max(m, Number(String(r.id || '').replace(/^s/, '')) || 0), 0)
  const added = []
  for (const e of incoming) {
    const k = recordKey(e)
    if (keys.has(k)) continue
    keys.add(k)
    const rec = { id: `s${++n}`, type: e.type, source: e.type }
    if (e.title) rec.title = clip(e.title, 300)
    if (e.path) rec.path = clip(e.path, 1000)
    rec.ref = clip(refOf(e), 1000)
    rec.locator = clip(e.locator, 200)
    if (e.quote) rec.quote = clip(e.quote, SNIPPET_MAX)
    rec.mode = clip(e.mode, 40)
    if (e.source_id) rec.source_id = e.source_id
    rec.fetched_at = fetchedAt
    rec.layer = 'fact'
    list.push(rec)
    added.push(rec)
  }
  return { list, added }
}

/** 出处一行：「〔本地·路径·第 12 行〕」里方括号内的那段（也是 sources.yaml 的 ref）。 */
export function refOf(e) {
  const where = e.path || e.title || ''
  return [where, e.locator].filter(Boolean).join(' · ')
}
export const citeOf = e => `〔${RECORD_LABEL[e.type] || e.type}${e.mode === 'wiki' ? '·wiki' : ''}·${refOf(e)}〕`

/**
 * 「资料」块一块（一个数据源）的文字。m = { name, sourceType, status, reason, query, mode, entries }。
 * status：ok 有命中；empty 查了没有命中；unavailable 不可用（未配置、未建索引、连不上……，原因如实写）。
 */
export function materialText(m) {
  const head = `【资料·${m.name}】`
  if (m.status === 'unavailable') return `${head}${m.reason || '不可用'}。本次没有带入这一处的资料；这不等于「没有相关资料」，需要时提示用户到设置页「数据源」处理，不要编造。`
  const catalog = m.catalog?.length ? `本稿资料目录：${m.catalog.slice(0, 30).join('、')}${m.catalog.length > 30 ? ` 等 ${m.catalog.length} 个` : ''}` : ''
  if (!m.entries?.length) return [`${head}${m.reason || `按「${m.query || '（无检索词）'}」检索${m.mode ? `（${m.mode}）` : ''}，没有命中`}。`, catalog].filter(Boolean).join('\n')
  return [
    `${head}按「${m.query}」检索${m.mode ? `（${m.mode}）` : ''}，带入 ${m.entries.length} 条。用到其中的事实、数字时在回复里注明方括号里的出处；没给出处的说法不要当事实写进正文。`,
    catalog,
    ...m.entries.map((e, i) => `${i + 1}. ${citeOf(e)}${e.heading ? `（${e.heading}）` : ''}${e.quote}`),
    m.reason ? `（${m.reason}）` : '',
  ].filter(Boolean).join('\n')
}
