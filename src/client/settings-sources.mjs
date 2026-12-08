// #24 设置页「数据源」（设计文档 §7.1、§10.1 第二个分区）：
// 列出本稿资料 / 本地文件库 / MCP 知识库 / HTTP 知识库 / 范文 / 联网，顺序即优先级（上下移）；可增删外部库；
// 本地库显示各根目录能索引多少个文件与索引现状，「重建索引」走后台任务；MCP 与 HTTP 知识库填地址与令牌 / API Key（只写不读，界面只显示「已配置」）；
// 「测试」真调一次检索并列出命中样例，失败照实显示原因，不报绿。
// #60 多源向导：底部按模板一键新增（本地办公文件夹 / Dify / RAGFlow / FastGPT / WeKnora MCP / 通用 MCP / 通用 HTTP 接口），
// 每种卡片只露该类型要填的字段：本地库一键勾选常见办公文档、通用 MCP 「探测工具」后点「使用此工具」绑定、HTTP 知识库三家模板只填地址 / 知识库 ID / 条数 / API Key，
// 通用 REST 才展开方法、请求头、Body 模板与结果路径。保存前页面先挡一遍（rowsProblems），服务端还会再校验。
// 纯函数（rowsFromList / moveRow / addSource / rowsForSave / tokenChanges / rowsProblems / entryLabel …）单测直接调，mountSources 只做接线。
import { saveError } from './settings-roles.mjs'
import { DEFAULT_EXCLUDE, DEFAULT_INCLUDE, COMMON_DOC_INCLUDES, HTTP_PROVIDERS, HTTP_PROVIDER_LABEL, HTTP_CUSTOM_DEFAULTS, HTTP_METHODS, SENSITIVE_HEADERS } from '../server/sources-core.mjs'

export const TYPE_LABEL = { 'folder-of-doc': '本稿资料', fts: '本地文件库', mcp: 'MCP 数据源', 'http-kb': 'HTTP 知识库', 'preset-samples': '范文', 'host-tool': '联网' }
const RECORD_LABEL = { doc: '本稿', local: '本地', zzk: '知识库', http: 'HTTP 知识库', sample: '范文', web: '联网' }
/** #59 通用 MCP 与 HTTP 知识库的配置字段：source.list 给了什么，保存时原样带回（#60 起这些字段在卡片上可编辑）。 */
const MCP_GENERIC_FIELDS = ['mcp_preset', 'tool_name', 'query_param', 'limit_param', 'extra_args']
const HTTP_BASE_FIELDS = ['provider', 'url', 'dataset_ids', 'top_k']
const HTTP_FIELDS = ['provider', 'url', 'dataset_ids', 'top_k', 'method', 'headers', 'body_template', 'result_path', 'title_field', 'content_field', 'score_field']
const HTTP_CUSTOM_FIELDS = ['method', 'body_template', 'result_path', 'title_field', 'content_field', 'score_field']
const copy = v => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v)
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
const PARAM_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/
const HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * #60 「添加数据源」的模板（顺序即按钮顺序）。act 是按钮的 data-act：本地文件夹与 WeKnora 沿用 #24 的
 * source-add-fts / source-add-mcp（旧取证脚本照常能点），其余按模板键命名。opts 原样交给 addSource。
 */
export const SOURCE_TEMPLATES = [
  { key: 'office', act: 'source-add-fts', type: 'fts', opts: { include: COMMON_DOC_INCLUDES, label: '本地文件夹' }, label: '本地办公文件夹', desc: 'Word、Excel、PPT、PDF、TXT、Markdown，本机建全文索引' },
  { key: 'dify', act: 'source-add-dify', type: 'http-kb', opts: { provider: 'dify' }, label: 'Dify 知识库', desc: '填服务地址、知识库 ID 与 API Key' },
  { key: 'ragflow', act: 'source-add-ragflow', type: 'http-kb', opts: { provider: 'ragflow' }, label: 'RAGFlow 知识库', desc: '填服务地址、知识库 ID 与 API Key' },
  { key: 'fastgpt', act: 'source-add-fastgpt', type: 'http-kb', opts: { provider: 'fastgpt' }, label: 'FastGPT 知识库', desc: '填服务地址、知识库 ID 与 API Key' },
  { key: 'weknora', act: 'source-add-mcp', type: 'mcp', opts: { preset: 'weknora', label: 'WeKnora 知识库' }, label: 'WeKnora MCP 知识库', desc: '填 MCP 端点与令牌，只调 8 个只读工具' },
  { key: 'mcp', act: 'source-add-mcp-generic', type: 'mcp', opts: { preset: 'generic' }, label: '通用 MCP', desc: '任意 MCP 端点：探测工具后绑定一个只读检索工具' },
  { key: 'rest', act: 'source-add-rest', type: 'http-kb', opts: { provider: 'custom' }, label: '通用 HTTP 接口', desc: '自定义地址、请求头、Body 模板与结果路径' },
]
/** #60 HTTP 知识库各服务类型的地址提示、知识库 ID 提示。 */
export const HTTP_URL_HINT = {
  dify: 'https://api.dify.ai/v1（自部署填 http://<主机>/v1）',
  ragflow: 'http://<主机>:9380',
  fastgpt: 'https://api.fastgpt.in/api（自部署填 http://<主机>:3000/api）',
  custom: '检索接口完整地址，如 https://<主机>/search（可含 {{query}}）',
}
const DATASET_HINT = {
  dify: 'Dify 知识库（数据集）ID，多个用逗号分隔；在知识库页面地址里能找到',
  ragflow: 'RAGFlow 知识库 ID（dataset_ids），多个用逗号分隔',
  fastgpt: 'FastGPT 知识库 ID（datasetId），多个用逗号分隔',
  custom: '可不填；填了可在 Body 模板里用 {{dataset_id}} / {{dataset_ids}}',
}

/** source.list 的条目 → 页面编辑用的行（深拷贝；token 输入框另存，永远从空开始）。 */
export function rowsFromList(list) {
  return (list || []).map(s => ({ ...s, ...(s.roots ? { roots: [...s.roots] } : {}), ...(s.include ? { include: [...s.include] } : {}), ...(s.exclude ? { exclude: [...s.exclude] } : {}), token: '', clearToken: false }))
}
/** 上下移（顺序即优先级）；越界不动。返回新数组。 */
export function moveRow(rows, i, dir) {
  const j = i + dir
  if (i < 0 || i >= rows.length || j < 0 || j >= rows.length) return rows
  const out = [...rows]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}
/**
 * 新增一个数据源，放在末尾（优先级最低）。
 * 文件夹（fts）与 MCP 数据源：ID 取不与现有重复的 local-2 / mcp-2…（#24 起的规则不变）。
 * #60 可选 opts：fts 的 include（如 COMMON_DOC_INCLUDES）；mcp 的 preset（generic = 通用 MCP，带空绑定）；
 * http-kb 的 provider（dify / ragflow / fastgpt / custom，ID 先取 dify、再 dify-2…，custom 用 rest）；label 换掉默认名称前缀。
 * 不传 opts 时与 #24/#26 的结果逐字相同。
 */
export function addSource(rows, type, opts = {}) {
  const tok = { token: '', clearToken: false, fresh: true }
  if (type === 'http-kb') {
    const provider = HTTP_PROVIDERS.includes(opts.provider) ? opts.provider : 'custom'
    const stem = provider === 'custom' ? 'rest' : provider
    const label = opts.label || (provider === 'custom' ? '通用 HTTP 接口' : `${HTTP_PROVIDER_LABEL[provider]} 知识库`)
    let n = 1
    while (rows.some(r => r.id === (n === 1 ? stem : `${stem}-${n}`))) n++
    const row = { id: n === 1 ? stem : `${stem}-${n}`, type, name: n === 1 ? label : `${label} ${n}`, enabled: true, ...tok, provider, url: '', dataset_ids: [], top_k: 6, token_set: false, exclude: [...DEFAULT_EXCLUDE['http-kb']] }
    if (provider === 'custom') Object.assign(row, { method: HTTP_CUSTOM_DEFAULTS.method, headers: {}, body_template: HTTP_CUSTOM_DEFAULTS.body_template, result_path: HTTP_CUSTOM_DEFAULTS.result_path, title_field: HTTP_CUSTOM_DEFAULTS.title_field, content_field: HTTP_CUSTOM_DEFAULTS.content_field, score_field: HTTP_CUSTOM_DEFAULTS.score_field })
    return [...rows, row]
  }
  const stem = type === 'fts' ? 'local' : 'mcp'
  let n = 2
  while (rows.some(r => r.id === `${stem}-${n}`)) n++
  const generic = type === 'mcp' && opts.preset === 'generic'
  const label = opts.label || (type === 'fts' ? '本地文件夹' : generic ? '通用 MCP' : 'MCP 数据源')
  const base = { id: `${stem}-${n}`, type, name: `${label} ${n}`, enabled: true, token: '', clearToken: false, fresh: true }
  // #26 新加的数据源带上排除规则建议值（可改可清空）。
  if (type === 'fts') return [...rows, { ...base, roots: [], include: Array.isArray(opts.include) && opts.include.length ? [...opts.include] : ['**/*.md'], exclude: [...DEFAULT_EXCLUDE.fts] }]
  const mcp = { ...base, url: '', mode: 'hybrid', wiki: true, token_set: false, exclude: [...DEFAULT_EXCLUDE.mcp] }
  if (generic) Object.assign(mcp, { wiki: false, mcp_preset: 'generic', tool_name: '', query_param: 'query', limit_param: '', extra_args: {}, exclude: [] })
  return [...rows, mcp]
}
/** #60 本地库的 include 是否已含全部常见办公文档（勾选框的状态）。 */
export const includesOffice = include => COMMON_DOC_INCLUDES.every(g => (include || []).includes(g))
/** #60 「包含常见办公文档」勾上 → COMMON_DOC_INCLUDES；取消 → 只认 Markdown（DEFAULT_INCLUDE）。 */
export const officeInclude = on => [...(on ? COMMON_DOC_INCLUDES : DEFAULT_INCLUDE)]
/** #60 切换 MCP 接法：generic 补齐空绑定；切回 weknora 时 rowsForSave 会显式带上 mcp_preset，服务端据此去掉 generic 专用键。 */
export function setMcpPreset(row, preset) {
  row.mcp_preset = preset === 'generic' ? 'generic' : 'weknora'
  row.presetTouched = true
  if (row.mcp_preset === 'generic') {
    row.tool_name ??= ''
    row.query_param ??= 'query'
    row.limit_param ??= ''
    if (!isObj(row.extra_args)) row.extra_args = {}
  }
  return row
}
/** #60 切换 HTTP 知识库服务类型：切到通用 REST 时补上出厂模板里缺的字段（已填的不动）。 */
export function setHttpProvider(row, provider) {
  row.provider = HTTP_PROVIDERS.includes(provider) ? provider : 'custom'
  if (row.provider === 'custom') {
    for (const k of HTTP_CUSTOM_FIELDS) if (row[k] === undefined || row[k] === null) row[k] = HTTP_CUSTOM_DEFAULTS[k]
    if (!isObj(row.headers)) row.headers = {}
  }
  return row
}
/** #60 「使用此工具」：source.mcp_discover 的一个工具 → 绑定 tool_name 与建议的参数名（猜不出检索词参数时用 query、条数不传）。 */
export function bindTool(row, tool) {
  row.tool_name = String(tool?.name || '')
  row.query_param = tool?.query_param || 'query'
  row.limit_param = tool?.limit_param || ''
  if (!isObj(row.extra_args)) row.extra_args = {}
  delete row.extraText; delete row.extraBad
  return row
}
/** #60 绑定的工具还有哪些必填参数没被检索词 / 条数 / 固定参数覆盖（提示用户写进「固定参数」）。 */
export function missingRequired(row, tool) {
  const have = new Set([row.query_param, row.limit_param, ...Object.keys(isObj(row.extra_args) ? row.extra_args : {})].filter(Boolean))
  return (tool?.params || []).filter(p => p.required && !have.has(p.name)).map(p => p.name)
}
/** #60 请求头文本框（一行一个「名称: 值」）→ { headers, bad }；bad 是写错的行。 */
export function parseHeaderLines(text) {
  const headers = {}
  const bad = []
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const i = line.indexOf(':')
    const name = i > 0 ? line.slice(0, i).trim() : ''
    if (!HEADER_NAME_RE.test(name)) { bad.push(line); continue }
    headers[name] = line.slice(i + 1).trim()
  }
  return { headers, bad }
}
export const headerLines = headers => Object.entries(isObj(headers) ? headers : {}).map(([k, v]) => `${k}: ${v}`).join('\n')
/** #60 固定参数（JSON 键值表）文本 → { value, error }；留空为 {}。 */
export function parseExtraArgs(text) {
  const t = String(text ?? '').trim()
  if (!t) return { value: {}, error: '' }
  try {
    const v = JSON.parse(t)
    if (!isObj(v)) return { value: null, error: '固定参数要是 JSON 键值表，如 {"knowledge_base_id": "kb1"}' }
    if (JSON.stringify(v).length > 2000) return { value: null, error: '固定参数超过 2000 字' }
    return { value: v, error: '' }
  } catch { return { value: null, error: '固定参数不是合法 JSON，如 {"knowledge_base_id": "kb1"}' } }
}
/** #60 知识库 ID 输入框（逗号 / 顿号 / 空白分隔）→ 列表（去空、去重）。 */
export const datasetList = v => [...new Set(String(v ?? '').split(/[\s,，、;；]+/).map(s => s.trim()).filter(Boolean))]

/** 保存用的整表（source.save 的 sources）：只留登记字段，不带令牌、不带现状。 */
export function rowsForSave(rows) {
  return rows.map(r => {
    const out = { id: r.id, type: r.type, name: String(r.name || '').trim(), enabled: r.type === 'folder-of-doc' ? true : Boolean(r.enabled) }
    if (r.type === 'fts') { out.roots = (r.roots || []).map(s => String(s).trim()).filter(Boolean); out.include = (r.include || []).map(s => String(s).trim()).filter(Boolean) }
    if (r.type === 'mcp') {
      out.url = String(r.url || '').trim(); out.mode = r.mode || 'hybrid'; out.wiki = r.wiki !== false
      // #59 通用 MCP 的接法与绑定：source.list 给了什么原样带回；没给（老登记）就不带，服务端保留文件原值。
      if (r.mcp_preset === 'generic') for (const k of MCP_GENERIC_FIELDS) { if (r[k] !== undefined) out[k] = copy(r[k]) }
      // #60 页面上把 generic 切回 weknora：显式带 mcp_preset，服务端据此去掉绑定；没切过的 weknora 行与 #59 前逐字相同。
      else if (r.presetTouched && r.mcp_preset === 'weknora') out.mcp_preset = 'weknora'
    }
    if (r.type === 'http-kb') {
      // #60 三家模板只带基础字段（切过类型留下的通用 REST 字段不发）；通用 REST 照 #59 原样带回全部字段。
      for (const k of (r.provider === 'custom' || r.provider === undefined ? HTTP_FIELDS : HTTP_BASE_FIELDS)) if (r[k] !== undefined) out[k] = copy(r[k])
      out.url = String(r.url || '').trim()
    }
    // #26 排除规则照页面上的写（清空也写成 []，表示不排除）；旧行没有这个字段时不带，服务端保留文件原值。
    if (['fts', 'mcp', 'http-kb'].includes(r.type) && Array.isArray(r.exclude)) out.exclude = excludeLines(r.exclude)
    return out
  })
}
/** #26 排除规则：文本框一行一条 → 列表（去空白、去空行、去重）。 */
export const excludeLines = v => [...new Set((Array.isArray(v) ? v : String(v ?? '').split('\n')).map(s => String(s).trim()).filter(Boolean))]
/** #26 命中条目在「不再从这个文件取」时交给 source.exclude 的 path：本地为文件路径，MCP 知识库为标题（知识库文档路径）；wiki 页没有文件路径，不给按钮。 */
export const excludeTarget = e => (e.type === 'local' ? e.path || '' : (e.type === 'zzk' || e.type === 'http') && e.mode !== 'wiki' ? e.title || '' : '')
/** 令牌改动：填了的写入，勾了清除的清掉（MCP 行与 #59 HTTP 知识库行）。 */
export function tokenChanges(rows) {
  const mcp = rows.filter(r => r.type === 'mcp' || r.type === 'http-kb')
  return { tokens: mcp.filter(r => String(r.token || '').trim()).map(r => ({ id: r.id, token: String(r.token).trim() })), clear_tokens: mcp.filter(r => r.clearToken && !String(r.token || '').trim()).map(r => r.id) }
}
/**
 * 页面侧先挡一遍（服务端还会再校验）：ID、名称、根目录、端点。
 * #60 追加：启用的 HTTP 知识库要有服务地址、三家模板要有知识库 ID、条数 1–20；通用 REST 的请求头 / Body 模板要写对、
 * 敏感头只许 {{api_key}} 占位；启用的通用 MCP 要先绑定工具，参数名与固定参数要合法。
 */
export function rowsProblems(rows) {
  const out = []
  const ids = new Set()
  for (const r of rows) {
    if (!ID_RE.test(r.id)) out.push(`ID「${r.id}」不合法：小写字母、数字、连字符`)
    if (ids.has(r.id)) out.push(`ID「${r.id}」重复`)
    ids.add(r.id)
    if (!String(r.name || '').trim()) out.push(`「${r.id}」缺名称`)
    const label = r.name || r.id
    // #60 与服务端 checkSourceRows（#57）同口径：停用的本地库可以先空着根目录保存（出厂的「本地文件库」就是这样），启用时才要求。
    if (r.type === 'fts' && r.enabled && !(r.roots || []).some(s => String(s).trim())) out.push(`「${label}」至少要填一个根目录`)
    if (r.type === 'mcp' && String(r.url || '').trim() && !/^https?:\/\//i.test(String(r.url).trim())) out.push(`「${label}」的端点地址要以 http:// 或 https:// 开头`)
    if (r.type === 'http-kb' && String(r.url || '').trim() && !/^https?:\/\//i.test(String(r.url).trim())) out.push(`「${label}」的服务地址要以 http:// 或 https:// 开头`)
    if (r.type === 'mcp' && r.mcp_preset === 'generic') {
      if (r.enabled && !String(r.tool_name || '').trim()) out.push(`「${label}」启用前要先「探测工具」并绑定一个只读检索工具`)
      if (r.query_param && !PARAM_RE.test(r.query_param)) out.push(`「${label}」的检索词参数名「${r.query_param}」不合法`)
      if (r.limit_param && !PARAM_RE.test(r.limit_param)) out.push(`「${label}」的条数参数名「${r.limit_param}」不合法`)
      if (r.extraBad) out.push(`「${label}」：${r.extraBad}`)
    }
    if (r.type === 'http-kb') {
      if (r.enabled && !String(r.url || '').trim()) out.push(`「${label}」启用前要填服务地址`)
      if (r.enabled && r.provider && r.provider !== 'custom' && !(r.dataset_ids || []).length) out.push(`「${label}」启用前要填知识库 ID`)
      if (r.top_k !== undefined && !(Number.isInteger(r.top_k) && r.top_k >= 1 && r.top_k <= 20)) out.push(`「${label}」每次条数要是 1–20 的整数`)
      if (r.provider === 'custom') {
        if (r.headersBad?.length) out.push(`「${label}」的请求头写错了：${r.headersBad.slice(0, 2).join('；')}（一行一个「名称: 值」）`)
        for (const [k, v] of Object.entries(isObj(r.headers) ? r.headers : {})) if (SENSITIVE_HEADERS.includes(k.toLowerCase()) && !String(v).includes('{{api_key}}')) out.push(`「${label}」的请求头「${k}」不能写明文密钥：密钥填在「API Key」里，头里写 {{api_key}}`)
        if (String(r.body_template || '').trim()) { try { JSON.parse(r.body_template) } catch { out.push(`「${label}」的 Body 模板不是合法 JSON`) } }
      }
    }
  }
  return out
}
/** 一条命中的出处标签：〔本地·路径·第 n 行〕/〔知识库·标题·第 n 块〕/〔知识库·wiki·页面〕。面板与测试结果共用。 */
export function entryLabel(e) {
  const kind = `${RECORD_LABEL[e.type] || e.type}${e.mode === 'wiki' ? '·wiki' : ''}`
  return `〔${kind}·${[e.path || e.title || '', e.locator].filter(Boolean).join(' · ')}〕`
}
/** 来源类型的样式键：界面上本地 / 知识库 / wiki / 本稿四种颜色区分。 */
export const entryKind = e => (e.type === 'zzk' ? (e.mode === 'wiki' ? 'wiki' : 'zzk') : e.type === 'http' ? 'zzk' : e.type)
const bjTime = iso => { try { return new Date(iso).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) } catch { return iso } }
/** 卡片上的类型标签：HTTP 知识库写出服务类型，通用 MCP 写「通用 MCP」。 */
const typeTag = r => (r.type === 'http-kb' ? HTTP_PROVIDER_LABEL[r.provider] || TYPE_LABEL['http-kb'] : r.type === 'mcp' && r.mcp_preset === 'generic' ? '通用 MCP' : TYPE_LABEL[r.type] || r.type)

export async function mountSources(box, ctx, { h, errText }) {
  box.replaceChildren(h('h3', { text: '数据源' }), h('div', { class: 'gd-empty', text: '读取数据源登记…' }))
  let data
  try { data = await ctx.rpc.call('source.list') } catch (e) { box.lastChild.textContent = `读取失败：${errText(e)}`; return }
  let rows = rowsFromList(data.sources)
  let dirty = false
  const results = new Map() // 行 ID → {kind, text, hits}
  const disc = new WeakMap() // #60 行 → 通用 MCP 探测结果 {kind, text, tools, suggested, hint}
  const timers = new Set()
  const list = h('div', { class: 'gd-src-list', 'data-role': 'sources-list' })
  const msg = h('div', { class: 'gd-roles-msg', role: 'status', 'data-role': 'sources-msg' })
  const show = (kind, text) => { msg.className = `gd-roles-msg ${kind}`; msg.textContent = text }
  const touch = () => { dirty = true; show('', '有未保存的修改') }
  const input = (row, key, attrs = {}) => h('input', { class: 'gd-input', value: row[key] ?? '', ...attrs, oninput: e => { row[key] = e.target.value; touch() } })
  const field = (k, ...kids) => h('div', { class: 'gd-src-field' }, h('span', { class: 'gd-src-k', text: k }), ...kids)
  const textarea = (attrs, value, oninput) => { const t = h('textarea', { class: 'gd-textarea gd-src-roots', ...attrs, oninput }); t.value = value; return t }
  const checkbox = (attrs, checked, onchange) => { const c = h('input', { type: 'checkbox', ...attrs, onchange }); c.checked = checked; return c }
  const select = (attrs, options, value, onchange) => { const s = h('select', { class: 'gd-select gd-src-sel', ...attrs, onchange }, ...options.map(([v, t]) => h('option', { value: v, text: t }))); s.value = value; return s }

  function resultBox(row) {
    const r = results.get(row.id)
    if (!r) return null
    return h('div', { class: `gd-src-result ${r.kind}`, 'data-role': 'source-result', 'data-source': row.id },
      h('div', { class: 'gd-src-result-msg', text: r.text }),
      ...(r.hits || []).map(e => h('div', { class: 'gd-src-hit', 'data-kind': entryKind(e) }, h('span', { class: `gd-src-tag ${entryKind(e)}`, text: entryLabel(e) }), h('span', { text: e.quote }),
        excludeTarget(e) ? h('button', { type: 'button', class: 'gd-link gd-src-ex', 'data-act': 'source-exclude-hit', title: '加一条排除规则：以后起草、测试都不再从这个文件取', onclick: () => excludeHit(row, e) }, '不再从这个文件取') : null)))
  }
  function card(row, i) {
    const head = h('div', { class: 'gd-row gd-src-head' },
      h('button', { type: 'button', class: 'gd-link', 'data-act': 'source-up', title: '上移（提高优先级）', disabled: i === 0, onclick: () => { rows = moveRow(rows, i, -1); touch(); draw() } }, '↑'),
      h('button', { type: 'button', class: 'gd-link', 'data-act': 'source-down', title: '下移（降低优先级）', disabled: i === rows.length - 1, onclick: () => { rows = moveRow(rows, i, 1); touch(); draw() } }, '↓'),
      h('span', { class: 'gd-src-order', text: String(i + 1) }),
      input(row, 'name', { 'aria-label': `${row.id} 名称`, 'data-field': 'name', style: 'width:160px' }),
      h('span', { class: 'gd-tag', 'data-role': 'source-kind', text: typeTag(row) }),
      row.fresh ? input(row, 'id', { 'aria-label': '数据源 ID', 'data-field': 'id', style: 'width:110px', title: '数据源 ID（小写字母、数字、连字符）' }) : h('span', { class: 'gd-role-id', text: row.id }),
      h('span', { class: 'gd-spacer' }),
      row.type === 'folder-of-doc' ? h('span', { class: 'gd-hint', text: '总是启用' }) : h('label', { class: 'gd-row gd-src-on' }, checkbox({ 'data-field': 'enabled' }, row.enabled, e => { row.enabled = e.target.checked; touch() }), row.type === 'host-tool' ? '启用（本期不接入）' : '启用'),
      ['fts', 'mcp', 'http-kb'].includes(row.type) ? h('button', { type: 'button', class: 'gd-link', 'data-act': 'source-remove', onclick: () => { rows = rows.filter(r => r !== row); touch(); draw() } }, '删除') : null)
    const body = []
    if (row.type === 'folder-of-doc') body.push(h('div', { class: 'gd-hint', text: '每篇稿自己的 origin/（导入原件、附件及转出的 .md）与 assets/。起草、润色前逐行检索，命中带文件与行号。' }))
    if (row.type === 'preset-samples') body.push(h('div', { class: 'gd-hint', text: '范文在「文体预设」里管理，按文体挑篇进上下文包（范文节选）。' }))
    if (row.type === 'host-tool') body.push(h('div', { class: 'gd-hint', text: '联网检索本期只登记、不启用。' }))
    if (row.type === 'fts') body.push(...ftsFields(row))
    if (row.type === 'mcp') body.push(...mcpBody(row))
    if (row.type === 'http-kb') body.push(...httpBody(row))
    if (['fts', 'mcp', 'http-kb'].includes(row.type) && !row.fresh) {
      const q = h('input', { class: 'gd-input', 'data-field': 'test-q', 'aria-label': `${row.name} 测试检索词`, value: row.testQ || (row.type === 'fts' ? '工作' : '工作 总结'), style: 'width:160px', oninput: e => { row.testQ = e.target.value } })
      body.push(h('div', { class: 'gd-row gd-src-actions' }, q,
        h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'source-test', onclick: () => test(row) }, '测试'),
        row.type === 'fts' ? h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'source-reindex', disabled: Boolean(row.index?.running) || !row.index, onclick: () => reindex(row) }, '重建索引') : null))
    } else if (row.fresh && ['fts', 'mcp', 'http-kb'].includes(row.type)) body.push(h('div', { class: 'gd-hint', 'data-role': 'source-fresh', text: '新加的数据源：填好后点下面的「保存数据源」，保存后才能「测试」。' }))
    return h('div', { class: `gd-src-card${row.enabled || row.type === 'folder-of-doc' ? '' : ' off'}${row.fresh ? ' fresh' : ''}`, 'data-source': row.id, 'data-type': row.type }, head, ...body, resultBox(row))
  }
  function ftsFields(row) {
    const out = []
    out.push(field('根目录', textarea({ 'data-field': 'roots', rows: Math.max(2, (row.roots || []).length), 'aria-label': `${row.name} 根目录`, placeholder: '根目录，一行一个（可写 ~/…），如 ~/Documents/制度汇编' }, (row.roots || []).join('\n'), e => { row.roots = e.target.value.split('\n'); touch() })))
    // #60 一键勾选常见办公文档（COMMON_DOC_INCLUDES）；取消回到只认 Markdown。下面的通配框照样可以手改。
    out.push(field('格式', h('label', { class: 'gd-row gd-src-on', title: COMMON_DOC_INCLUDES.join('  ') },
      checkbox({ 'data-field': 'include-office' }, includesOffice(row.include), e => { row.include = officeInclude(e.target.checked); touch(); draw() }),
      '包含常见办公文档（Word / Excel / PPT / PDF / TXT / CSV 等）')))
    out.push(field('包含', h('input', { class: 'gd-input', 'data-field': 'include', value: (row.include || []).join(', '), 'aria-label': `${row.name} 包含的文件`, oninput: e => { row.include = e.target.value.split(/[,，]/).map(s => s.trim()).filter(Boolean); touch() } })))
    if ((row.include || []).some(g => /\.(pdf|doc)$/i.test(g))) out.push(h('div', { class: 'gd-hint', 'data-role': 'include-note', text: '.docx / .xlsx / .pptx / .txt / .csv 内置就能读；.pdf 与老式 .doc 要本机有转换工具（见「运行环境」），没有时跳过并在重建索引结果里写明。' }))
    for (const st of row.roots_status || []) out.push(h('div', { class: `gd-hint${st.exists ? '' : ' bad'}`, 'data-role': 'root-status', text: st.exists ? `${st.root}：可索引 ${st.count} 个文件` : st.reason || `文件夹不存在：${st.root}` }))
    out.push(excludeField(row))
    if (!row.fresh) {
      const idx = row.index
      out.push(h('div', { class: `gd-hint${idx?.error ? ' bad' : ''}`, 'data-role': 'index-status', text: idx?.error ? `索引：${idx.error}` : !idx ? '索引：插件没有私有数据目录，无法建索引' : idx.running ? '索引：正在重建…' : idx.files ? `索引：${idx.files} 个文件 / ${idx.segs} 段，上次建于 ${bjTime(idx.built_at)}（北京时间）` : '索引：还没有建，点「重建索引」' }))
    }
    return out
  }
  function mcpBody(row) {
    const generic = row.mcp_preset === 'generic'
    const out = []
    // #60 接法：WeKnora（8 个只读工具白名单）/ 通用 MCP（探测后绑定一个只读检索工具）。
    out.push(field('接法', select({ 'data-field': 'mcp_preset', 'aria-label': `${row.name} 接法` }, [['weknora', 'WeKnora（8 个只读工具）'], ['generic', '通用 MCP（探测后绑定一个工具）']], generic ? 'generic' : 'weknora', e => { setMcpPreset(row, e.target.value); touch(); draw() })))
    out.push(field('端点', input(row, 'url', { 'data-field': 'url', 'aria-label': `${row.name} 端点地址`, placeholder: generic ? 'https://…/mcp（MCP over HTTP 端点）' : 'https://…/mcp/<端点 ID>' })))
    out.push(tokenField(row, '令牌'))
    if (!generic) {
      const wiki = checkbox({ 'data-field': 'wiki' }, row.wiki !== false, e => { row.wiki = e.target.checked; touch() })
      out.push(field('检索', select({ 'data-field': 'mode', 'aria-label': `${row.name} 检索模式` }, [['hybrid', '混合'], ['semantic', '语义'], ['keyword', '关键词']].map(([v, t]) => [v, `${t}（${v}）`]), row.mode || 'hybrid', e => { row.mode = e.target.value; touch() }), h('label', { class: 'gd-row gd-src-on' }, wiki, '同时查 wiki')))
    } else {
      out.push(h('div', { class: 'gd-row gd-src-actions' },
        h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'source-mcp-discover', title: '只发 initialize + tools/list，不调任何工具；令牌只放进这次请求头', onclick: () => discover(row) }, '探测工具'),
        h('span', { class: 'gd-hint', text: '先填端点（与令牌），点「探测工具」列出端点的工具，再点「使用此工具」绑定。' })))
      out.push(discoverBox(row))
      out.push(field('工具', input(row, 'tool_name', { 'data-field': 'tool_name', 'aria-label': `${row.name} 检索工具名`, placeholder: '绑定的只读检索工具名（探测后点「使用此工具」自动填）' }), h('span', { class: `gd-tag ${row.tool_name ? 'ok' : 'bad'}`, 'data-role': 'tool-state', text: row.tool_name ? '已绑定' : '未绑定' })))
      out.push(field('参数', input(row, 'query_param', { 'data-field': 'query_param', 'aria-label': `${row.name} 检索词参数名`, placeholder: '检索词参数名（缺省 query）' }), input(row, 'limit_param', { 'data-field': 'limit_param', 'aria-label': `${row.name} 条数参数名`, placeholder: '条数参数名（可空＝不传）' })))
      if (row.extraText === undefined) row.extraText = Object.keys(isObj(row.extra_args) ? row.extra_args : {}).length ? JSON.stringify(row.extra_args) : ''
      const extraMsg = h('span', { class: `gd-hint${row.extraBad ? ' bad' : ''}`, 'data-role': 'extra-state', text: row.extraBad || '每次调用都带上的固定参数（JSON 键值表，可空）' })
      out.push(field('固定参数', textarea({ 'data-field': 'extra_args', rows: 2, 'aria-label': `${row.name} 固定参数`, placeholder: '{"knowledge_base_id": "kb1"}' }, row.extraText, e => {
        row.extraText = e.target.value
        const p = parseExtraArgs(e.target.value)
        row.extraBad = p.error
        if (!p.error) row.extra_args = p.value
        extraMsg.className = `gd-hint${p.error ? ' bad' : ''}`; extraMsg.textContent = p.error || '每次调用都带上的固定参数（JSON 键值表，可空）'
        touch()
      }), extraMsg))
    }
    out.push(excludeField(row))
    out.push(h('div', { class: 'gd-hint', 'data-role': 'mcp-readonly', text: generic
      ? `通用 MCP：只调绑定的只读检索工具 ${row.tool_name || '（未绑定）'}；写入、删除、执行、问答类工具一律拦截、不能绑定。令牌只存插件私有目录，不进稿件仓库。`
      : '只读：只调 list_knowledge_bases、search_knowledge、grep_chunks、list_documents、read_document、wiki_search、wiki_read_page、wiki_index；不调问答（ask）与写入工具。令牌只存插件私有目录，不进稿件仓库。' }))
    return out
  }
  /** #60 通用 MCP 探测结果：可绑定的只读工具（点「使用此工具」）与已拦截的工具（标灰 + 原因）。 */
  function discoverBox(row) {
    const d = disc.get(row)
    if (!d) return null
    const tools = d.tools || []
    const usable = tools.filter(t => t.readonly)
    const blocked = tools.filter(t => !t.readonly)
    return h('div', { class: `gd-src-result gd-src-disc ${d.kind}`, 'data-role': 'mcp-discover', 'data-source': row.id },
      h('div', { class: 'gd-src-result-msg', text: d.text }),
      d.hint === 'weknora' ? h('div', { class: 'gd-row' }, h('span', { class: 'gd-hint', text: '这个端点是 WeKnora：可以直接用 WeKnora 接法（不用绑定工具）。' }), h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'source-mcp-use-weknora', onclick: () => { setMcpPreset(row, 'weknora'); touch(); draw() } }, '改用 WeKnora 接法')) : null,
      usable.length ? h('div', { class: 'gd-src-disc-k', text: `可绑定的只读工具（${usable.length}）` }) : null,
      ...usable.map(t => toolRow(row, t, d.suggested)),
      blocked.length ? h('div', { class: 'gd-src-disc-k', text: `已拦截（${blocked.length}）：写入、删除、执行、问答类工具不会被调用，也不能绑定` }) : null,
      ...blocked.map(t => h('div', { class: 'gd-src-tool blocked', 'data-role': 'mcp-tool', 'data-tool': t.name, 'data-readonly': 'false' },
        h('div', { class: 'gd-row gd-src-tool-head' }, h('code', { text: t.name }), h('span', { class: 'gd-tag bad', text: '已拦截' })),
        h('div', { class: 'gd-hint', text: t.reason || '不能作只读检索绑定' }))))
  }
  function toolRow(row, t, sug) {
    const bound = row.tool_name === t.name
    const params = (t.params || []).map(p => `${p.name}${p.required ? '（必填）' : ''}：${p.type}`).join('，')
    const miss = bound ? missingRequired(row, t) : []
    return h('div', { class: `gd-src-tool${bound ? ' bound' : ''}`, 'data-role': 'mcp-tool', 'data-tool': t.name, 'data-readonly': 'true' },
      h('div', { class: 'gd-row gd-src-tool-head' }, h('code', { text: t.name }), sug?.tool_name === t.name ? h('span', { class: 'gd-tag ok', text: '建议' }) : null, h('span', { class: 'gd-spacer' }),
        bound ? h('span', { class: 'gd-tag ok', 'data-role': 'tool-bound', text: '已绑定' }) : h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'source-mcp-bind', onclick: () => { bindTool(row, t); touch(); draw() } }, '使用此工具')),
      t.description ? h('div', { class: 'gd-hint', text: t.description }) : null,
      params ? h('div', { class: 'gd-hint', text: `参数：${params}${t.query_param ? `；检索词 → ${t.query_param}` : ''}${t.limit_param ? `；条数 → ${t.limit_param}` : ''}` }) : null,
      miss.length ? h('div', { class: 'gd-hint bad', 'data-role': 'tool-missing', text: `还有必填参数 ${miss.join('、')}：请写进下面的「固定参数」` }) : null)
  }
  async function discover(row) {
    const url = String(row.url || '').trim()
    if (!url) { disc.set(row, { kind: 'bad', text: '✗ 先填端点地址再探测' }); draw(); return }
    disc.set(row, { kind: '', text: '探测中…（只发 initialize + tools/list，不调任何工具）' })
    draw()
    const token = String(row.token || '').trim()
    // 已保存的行带 id（用已存的令牌）；页面上改过的地址、刚粘的令牌只放进这次请求，不写盘。
    const payload = { url, ...(row.fresh ? {} : { id: row.id }), ...(token ? { token } : {}) }
    try {
      const out = await ctx.rpc.call('source.mcp_discover', payload)
      disc.set(row, { kind: out.ok ? 'good' : 'bad', text: out.ok ? `✓ ${out.message}` : `✗ 探测失败：${out.message}`, tools: out.tools || [], suggested: out.suggested, hint: out.preset_hint })
    } catch (e) { disc.set(row, { kind: 'bad', text: `✗ 探测失败：${saveError(e)}` }) }
    if (rows.includes(row)) draw()
  }
  function httpBody(row) {
    const prov = row.provider || 'custom'
    const custom = prov === 'custom'
    const out = []
    out.push(field('服务', select({ 'data-field': 'provider', 'aria-label': `${row.name} 服务类型` }, HTTP_PROVIDERS.map(p => [p, HTTP_PROVIDER_LABEL[p]]), prov, e => { setHttpProvider(row, e.target.value); touch(); draw() })))
    out.push(field('地址', input(row, 'url', { 'data-field': 'url', 'aria-label': `${row.name} 服务地址`, placeholder: HTTP_URL_HINT[prov] })))
    out.push(field('知识库 ID', h('input', { class: 'gd-input', 'data-field': 'dataset_ids', 'aria-label': `${row.name} 知识库 ID`, value: (row.dataset_ids || []).join(', '), placeholder: DATASET_HINT[prov], oninput: e => { row.dataset_ids = datasetList(e.target.value); touch() } })))
    out.push(field('条数', h('input', { class: 'gd-input gd-src-num', type: 'number', min: '1', max: '20', step: '1', 'data-field': 'top_k', 'aria-label': `${row.name} 每次最多取几条`, value: String(row.top_k ?? 6), oninput: e => { row.top_k = e.target.value === '' ? undefined : Number(e.target.value); touch() } }), h('span', { class: 'gd-hint', text: '每次检索最多取几条（1–20），起草资料块最多带 6 条' })))
    out.push(tokenField(row, 'API Key'))
    if (custom) {
      out.push(h('div', { class: 'gd-src-adv', 'data-role': 'http-custom' },
        h('div', { class: 'gd-src-disc-k', text: '通用 REST 接口' }),
        field('方法', select({ 'data-field': 'method', 'aria-label': `${row.name} 请求方法` }, HTTP_METHODS.map(m => [m, m]), row.method || 'POST', e => { row.method = e.target.value; touch() })),
        field('请求头', (() => {
          const t = textarea({ 'data-field': 'headers', rows: 2, 'aria-label': `${row.name} 请求头`, placeholder: '一行一个，如 X-API-Key: {{api_key}}' }, row.headersText ?? headerLines(row.headers), e => {
            row.headersText = e.target.value
            const p = parseHeaderLines(e.target.value)
            row.headers = p.headers; row.headersBad = p.bad
            touch()
          })
          return t
        })()),
        h('div', { class: 'gd-hint', text: '密钥只填在上面的「API Key」里，请求头里写 {{api_key}} 占位（Authorization / X-API-Key 等写明文会被拒）；没有头引用 {{api_key}} 时默认带 Authorization: Bearer <API Key>。' }),
        field('Body', textarea({ 'data-field': 'body_template', rows: 3, 'aria-label': `${row.name} Body 模板`, placeholder: HTTP_CUSTOM_DEFAULTS.body_template }, row.body_template ?? '', e => { row.body_template = e.target.value; touch() })),
        h('div', { class: 'gd-hint', text: 'POST 的 JSON 模板，可用 {{query}} {{top_k}} {{dataset_id}} {{dataset_ids}} 占位；GET 不发 Body。' }),
        field('结果路径', input(row, 'result_path', { 'data-field': 'result_path', 'aria-label': `${row.name} 结果路径`, placeholder: '如 data.records；空＝响应本身就是列表' })),
        field('字段映射', input(row, 'title_field', { 'data-field': 'title_field', 'aria-label': `${row.name} 标题字段`, placeholder: '标题 title' }), input(row, 'content_field', { 'data-field': 'content_field', 'aria-label': `${row.name} 正文字段`, placeholder: '正文 content' }), input(row, 'score_field', { 'data-field': 'score_field', 'aria-label': `${row.name} 分数字段`, placeholder: '分数 score' }))))
    }
    out.push(excludeField(row))
    out.push(h('div', { class: 'gd-hint', text: '只读：只发检索请求，不调写入、问答、上传接口。API Key 只存插件私有目录，不进稿件仓库、不回传。' }))
    return out
  }
  /** 令牌 / API Key 输入（只写不读：服务端从不回传原文，界面只显示「已配置 / 未配置」）。 */
  function tokenField(row, word) {
    const tok = h('input', { class: 'gd-input', type: 'password', autocomplete: 'off', 'data-field': 'token', 'aria-label': `${row.name} ${word}`, placeholder: row.token_set ? '已配置（留空不改）' : `未配置：粘贴${word}`, oninput: e => { row.token = e.target.value; touch() } })
    tok.value = row.token || '' // 只是本页刚输入、还没保存的值（属性不写进 DOM 特性）；服务端从不回传令牌
    const clear = row.token_set ? h('label', { class: 'gd-row gd-src-on' }, checkbox({ 'data-field': 'clear-token' }, row.clearToken, e => { row.clearToken = e.target.checked; touch() }), `清除${word}`) : null
    return field(word, tok, h('span', { class: `gd-tag ${row.token_set ? 'ok' : 'bad'}`, 'data-role': 'token-state', text: row.token_set ? '已配置' : '未配置' }), clear)
  }
  /** #26 排除规则：一行一条通配；本地按相对根目录的路径、MCP 知识库按命中标题匹配。 */
  function excludeField(row) {
    const ta = textarea({ 'data-field': 'exclude', rows: Math.max(2, (row.exclude || []).length), 'aria-label': `${row.name} 排除规则`, placeholder: '排除规则，一行一条（如 **/log.md、**/_staging/**）；留空＝不排除' }, (row.exclude || []).join('\n'), e => { row.exclude = excludeLines(e.target.value); touch() })
    return field('排除', ta, h('span', { class: 'gd-hint', text: row.type === 'fts' ? '按相对根目录的路径匹配，命中的文件不建索引、不取' : '按命中的文档标题（知识库里的路径）匹配，命中的不取' }))
  }
  async function excludeHit(row, e) {
    if (dirty) { show('bad', '有未保存的修改：先点「保存数据源」，再一键加排除规则'); return }
    try {
      const out = await ctx.rpc.call('source.exclude', { id: row.id, path: excludeTarget(e) })
      data = out
      rows = rowsFromList(out.sources)
      dirty = false
      results.delete(row.id)
      draw()
      show('good', out.added ? `已加排除规则「${out.rule}」并提交（${out.commit.slice(0, 7)}）；再点「测试」看看命中变化${row.type === 'fts' ? '，「重建索引」会把它从库里删掉' : ''}。` : `这个文件已被规则「${out.rule}」排除，没有改动。`)
    } catch (err) { show('bad', saveError(err)) }
  }
  function draw() { list.replaceChildren(...rows.map(card)) }
  /** #60 按模板新增：多一张预填好的卡片，滚到它并把光标放进第一个要填的框。 */
  function addFromTemplate(t) {
    rows = addSource(rows, t.type, t.opts)
    touch()
    draw()
    const el = list.lastElementChild || list.children?.[list.children.length - 1]
    el?.scrollIntoView?.({ block: 'nearest' })
    el?.querySelector?.('[data-field="roots"], [data-field="url"]')?.focus?.()
    show('', `已加一张「${t.label}」卡片：填好后点「保存数据源」`)
  }

  async function reload(note) {
    data = await ctx.rpc.call('source.list')
    rows = rowsFromList(data.sources)
    dirty = false
    draw()
    if (note) show('good', note)
  }
  async function test(row) {
    if (dirty) { show('bad', '有未保存的修改：先点「保存数据源」再测试（测试用的是已保存的登记）'); return }
    results.set(row.id, { kind: '', text: '测试中…' })
    draw()
    try {
      const out = await ctx.rpc.call('source.test', { id: row.id, q: String(row.testQ || (row.type === 'fts' ? '工作' : '工作 总结')).slice(0, 200) })
      results.set(row.id, { kind: out.ok ? 'good' : 'bad', text: out.ok ? `✓ ${out.message}` : `✗ 测试失败：${out.message}`, hits: out.hits })
    } catch (e) { results.set(row.id, { kind: 'bad', text: `✗ 测试失败：${saveError(e)}` }) }
    draw()
  }
  async function reindex(row) {
    if (dirty) { show('bad', '有未保存的修改：先点「保存数据源」再重建索引'); return }
    let task
    try { ({ task } = await ctx.rpc.call('source.reindex', { id: row.id })) } catch (e) { results.set(row.id, { kind: 'bad', text: `✗ ${saveError(e)}` }); draw(); return }
    row.index = { ...(row.index || {}), running: true }
    results.set(row.id, { kind: '', text: '重建索引中…' })
    draw()
    const poll = async () => {
      timers.delete(timer)
      let st
      try { st = await ctx.rpc.call('task.get', { task }) } catch (e) { results.set(row.id, { kind: 'bad', text: `✗ 查询进度失败：${saveError(e)}` }); draw(); return }
      if (st.state === 'running') {
        results.set(row.id, { kind: '', text: `重建索引中… 已处理 ${st.progress?.done || 0} / ${st.progress?.total || '?'} 个文件` })
        draw()
        timer = setTimeout(poll, 1000); timers.add(timer); return
      }
      const r = st.reindex
      const text = st.state === 'done'
        ? `✓ 索引完成：遍历 ${r.total} 个文件，新建/更新 ${r.indexed}、未变跳过 ${r.skipped}、删除 ${r.removed}${r.too_large ? `、过大未建 ${r.too_large}` : ''}${r.failed ? `、读不出 ${r.failed}${r.failures?.length ? `（${r.failures.slice(0, 3).join('；')}${r.failures.length > 3 ? ' 等' : ''}）` : ''}` : ''}；库里共 ${r.files} 个文件 / ${r.segs} 段，用时 ${(r.ms / 1000).toFixed(1)} 秒${r.missing.length ? `。${r.missing.join('；')}` : ''}`
        : `✗ 重建索引失败：${st.error || st.state}`
      await reload().catch(() => {})
      results.set(row.id, { kind: st.state === 'done' ? 'good' : 'bad', text })
      draw()
    }
    let timer = setTimeout(poll, 800)
    timers.add(timer)
  }
  const saveBtn = h('button', { type: 'button', class: 'gd-btn primary', 'data-act': 'sources-save', onclick: () => save() }, '保存数据源')
  async function save() {
    const problems = rowsProblems(rows)
    if (problems.length) { show('bad', `没有保存：${problems.join('；')}`); return }
    saveBtn.disabled = true
    try {
      const tok = tokenChanges(rows)
      const out = await ctx.rpc.call('source.save', { sources: rowsForSave(rows), ...(tok.tokens.length ? { tokens: tok.tokens } : {}), ...(tok.clear_tokens.length ? { clear_tokens: tok.clear_tokens } : {}) })
      data = out
      rows = rowsFromList(out.sources) // 令牌输入框随之回到空（只显示「已配置 / 未配置」）
      dirty = false
      draw()
      show('good', `${out.commit ? `已保存到 sources.yaml 并提交（${out.commit.slice(0, 7)}）` : 'sources.yaml 没有变化'}${tok.tokens.length ? `；令牌已更新（${tok.tokens.length} 个，只存插件私有目录）` : ''}${tok.clear_tokens.length ? `；已清除 ${tok.clear_tokens.length} 个令牌` : ''}。`)
    } catch (e) { show('bad', saveError(e)) } finally { saveBtn.disabled = false }
  }

  draw()
  const templates = h('div', { class: 'gd-src-tpl', 'data-role': 'source-templates' },
    h('div', { class: 'gd-src-tpl-t', text: '添加数据源：点一种，列表末尾多一张预填好的卡片' }),
    h('div', { class: 'gd-src-tpl-grid' }, ...SOURCE_TEMPLATES.map(t => h('button', { type: 'button', class: 'gd-src-tpl-b', 'data-act': t.act, 'data-template': t.key, title: t.desc, onclick: () => addFromTemplate(t) },
      h('span', { class: 'gd-src-tpl-n', text: t.label }), h('span', { class: 'gd-src-tpl-d', text: t.desc })))))
  box.replaceChildren(
    h('h3', { text: '数据源' }),
    h('p', { class: 'gd-hint', text: `起草、润色运行前按下面的顺序检索（顺序即优先级），命中的资料带出处进上下文包「资料」块，并记进本稿 sources.yaml。登记保存在 ${data.path}${data.exists ? '' : '（尚未保存过，下面是出厂登记）'}；本地索引与令牌在插件私有目录，不进稿件仓库。` }),
    ...(data.problems.length ? [h('p', { class: 'gd-hint bad', 'data-role': 'sources-problems', text: `sources.yaml 里有已忽略的配置：${data.problems.join('；')}` })] : []),
    ...(data.data_dir ? [] : [h('p', { class: 'gd-hint bad', text: '插件没有私有数据目录：本地索引与令牌不可用。' })]),
    list,
    templates,
    h('div', { class: 'gd-row gd-roles-foot' }, saveBtn, msg))
  // #46 返回卸载函数，附 dirty()：设置抽屉据此拦 Esc / 点遮罩，不静默丢未保存的登记修改。
  return Object.assign(() => { for (const t of timers) clearTimeout(t); timers.clear() }, { dirty: () => dirty })
}
