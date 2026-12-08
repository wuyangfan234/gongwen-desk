// #60 P3B：数据源多源可视化向导 + 首次 3 步开箱引导。
// 纯函数直接调；mountSources / mountGuide / mountGuideSetting 用最小假 DOM 整个挂一遍，按 data-act / data-field 找控件触发事件，断言 RPC 入参与页面状态；
// 工作台空态（renderEmptyPaper）从 src/client/index.mjs 按注释标记切出来，用 new Function 注入假的稿纸区与依赖跑。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { COMMON_DOC_INCLUDES, DEFAULT_EXCLUDE, HTTP_CUSTOM_DEFAULTS, checkSourceRows } from '../src/server/sources-core.mjs'
import {
  addSource, rowsForSave, rowsFromList, rowsProblems, tokenChanges, mountSources, SOURCE_TEMPLATES, includesOffice, officeInclude, setMcpPreset, setHttpProvider,
  bindTool, missingRequired, parseHeaderLines, headerLines, parseExtraArgs, datasetList,
} from '../src/client/settings-sources.mjs'
import { ONBOARD_KEY, GUIDE_OPEN_EVENT, emptyMode, guideDismissed, setGuideDismissed, guideSteps, guideInput, mountGuide, mountGuideSetting } from '../src/client/onboarding.mjs'
import { assertContracts, validateModel } from '../sdk/harness/contracts.mjs'

const contract = assertContracts(JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8')))
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const tick = () => new Promise(r => setTimeout(r, 0))

// ---------- 最小假 DOM：attrs 记下 h() 收到的全部特性（含 value），value 同时设成属性 ----------
function fakeEl(tag) {
  const e = { tag, attrs: {}, style: {}, children: [], listeners: {}, value: '', checked: false, disabled: false, textContent: '', className: '', dataset: {}, events: [] }
  e.setAttribute = (k, v) => { e.attrs[k] = v }
  e.getAttribute = k => e.attrs[k]
  e.append = (...k) => { e.children.push(...k.filter(x => x != null && x !== false)) }
  e.replaceChildren = (...k) => { e.children = k.filter(x => x != null && x !== false) }
  e.addEventListener = (t, f) => { (e.listeners[t] ||= []).push(f) }
  e.removeEventListener = () => {}
  e.dispatchEvent = ev => { e.events.push(ev); return true }
  e.click = () => { for (const f of e.listeners.click || []) f({ target: e, preventDefault() {} }) }
  e.focus = () => { e.focused = (e.focused || 0) + 1 }
  e.scrollIntoView = () => { e.scrolled = (e.scrolled || 0) + 1 }
  e.querySelector = sel => {
    const wants = [...String(sel).matchAll(/\[([\w-]+)="([^"]+)"\]/g)].map(m => [m[1], m[2]])
    return find(e, x => x !== e && wants.some(([k, v]) => x.attrs?.[k] === v))
  }
  Object.defineProperty(e, 'lastChild', { get: () => e.children[e.children.length - 1] || fakeEl('x') })
  Object.defineProperty(e, 'firstChild', { get: () => e.children[0] || null })
  Object.defineProperty(e, 'lastElementChild', { get: () => e.children[e.children.length - 1] || null })
  return e
}
function h(tag, attrs = {}, ...kids) {
  const e = fakeEl(tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue
    if (k === 'text') e.textContent = v
    else if (k === 'class') e.className = v
    else if (k === 'style') { if (typeof v === 'string') for (const d of v.split(';')) { const [a, b] = d.split(':'); if (a && a.trim()) e.style[a.trim()] = (b || '').trim() } }
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else { e.attrs[k] = v; if (k === 'value' || k === 'disabled') e[k] = v }
  }
  e.append(...kids.flat())
  return e
}
function findAll(root, pred, out = []) {
  if (!root || typeof root !== 'object') return out
  if (pred(root)) out.push(root)
  for (const k of root.children || []) findAll(k, pred, out)
  return out
}
const find = (root, pred) => findAll(root, pred)[0] || null
const byAct = (root, act) => find(root, e => e.attrs['data-act'] === act)
const textOf = e => (typeof e === 'string' ? e : `${e.textContent || ''}${(e.children || []).map(textOf).join('')}`)
const fire = (el, type, value, prop = 'value') => { if (value !== undefined) el[prop] = value; for (const f of el.listeners[type] || []) f({ target: el, preventDefault() {} }) }
const cardOf = (box, id) => find(box, e => String(e.className).startsWith('gd-src-card') && e.attrs['data-source'] === id)
const fieldIn = (card, name) => find(card, e => e.attrs['data-field'] === name)

const BASE = [
  { id: 'doc', type: 'folder-of-doc', name: '本稿资料', enabled: true },
  { id: 'sample', type: 'preset-samples', name: '范文', enabled: true },
]

// =====================================================================
// 纯函数：模板、addSource 扩展、保存形状
// =====================================================================
test('#60 templates: seven kinds in order, old data-act kept for the folder and WeKnora buttons', () => {
  assert.deepEqual(SOURCE_TEMPLATES.map(t => t.key), ['office', 'dify', 'ragflow', 'fastgpt', 'weknora', 'mcp', 'rest'])
  assert.deepEqual(SOURCE_TEMPLATES.map(t => t.act), ['source-add-fts', 'source-add-dify', 'source-add-ragflow', 'source-add-fastgpt', 'source-add-mcp', 'source-add-mcp-generic', 'source-add-rest'])
  for (const t of SOURCE_TEMPLATES) assert.match(t.label + t.desc, /[\u4e00-\u9fa5]/, 'Chinese label')
})

test('#60 addSource without opts is byte-for-byte the #24/#26 shape; opts add office includes / generic MCP / HTTP providers', () => {
  const rows = rowsFromList(BASE)
  assert.deepEqual(addSource(rows, 'fts').at(-1), { id: 'local-2', type: 'fts', name: '本地文件夹 2', enabled: true, token: '', clearToken: false, fresh: true, roots: [], include: ['**/*.md'], exclude: DEFAULT_EXCLUDE.fts })
  assert.deepEqual(addSource(rows, 'mcp').at(-1), { id: 'mcp-2', type: 'mcp', name: 'MCP 数据源 2', enabled: true, token: '', clearToken: false, fresh: true, url: '', mode: 'hybrid', wiki: true, token_set: false, exclude: DEFAULT_EXCLUDE.mcp })
  const office = addSource(rows, 'fts', { include: COMMON_DOC_INCLUDES, label: '本地文件夹' }).at(-1)
  assert.deepEqual(office.include, COMMON_DOC_INCLUDES)
  assert.notEqual(office.include, COMMON_DOC_INCLUDES, 'copied, not shared')
  const gen = addSource(rows, 'mcp', { preset: 'generic' }).at(-1)
  assert.deepEqual([gen.id, gen.name, gen.mcp_preset, gen.tool_name, gen.query_param, gen.limit_param, gen.extra_args, gen.wiki], ['mcp-2', '通用 MCP 2', 'generic', '', 'query', '', {}, false])
  let r = addSource(rows, 'http-kb', { provider: 'dify' })
  assert.deepEqual(r.at(-1), { id: 'dify', type: 'http-kb', name: 'Dify 知识库', enabled: true, token: '', clearToken: false, fresh: true, provider: 'dify', url: '', dataset_ids: [], top_k: 6, token_set: false, exclude: [] })
  r = addSource(r, 'http-kb', { provider: 'dify' })
  assert.deepEqual([r.at(-1).id, r.at(-1).name], ['dify-2', 'Dify 知识库 2'], 'second one numbered')
  const rest = addSource(rows, 'http-kb', { provider: 'custom' }).at(-1)
  assert.equal(rest.id, 'rest')
  for (const k of ['method', 'body_template', 'result_path', 'title_field', 'content_field', 'score_field']) assert.equal(rest[k], HTTP_CUSTOM_DEFAULTS[k], k)
  assert.deepEqual(rest.headers, {})
  for (const p of ['ragflow', 'fastgpt']) assert.equal(addSource(rows, 'http-kb', { provider: p }).at(-1).name, `${p === 'ragflow' ? 'RAGFlow' : 'FastGPT'} 知识库`)
})

test('#60 rowsForSave: preset HTTP rows send only base fields; custom keeps all; generic→weknora switch is explicit; untouched weknora unchanged; every row passes contract + server checks', () => {
  let rows = rowsFromList(BASE)
  for (const t of SOURCE_TEMPLATES) rows = addSource(rows, t.type, t.opts)
  const by = id => rows.find(r => r.id === id)
  by('local-2').roots = ['~/制度']
  Object.assign(by('dify'), { url: 'https://api.dify.ai/v1', dataset_ids: ['ds1'], method: 'GET', headers: { a: 'b' } }) // 切过类型留下的通用 REST 字段
  Object.assign(by('ragflow'), { url: 'http://rag:9380', dataset_ids: ['r1'] })
  Object.assign(by('fastgpt'), { url: 'http://fg/api', dataset_ids: ['f1'] })
  Object.assign(by('mcp-2'), { url: 'https://kb/mcp/1' })
  Object.assign(by('mcp-3'), { url: 'https://any/mcp', tool_name: 'search_docs', query_param: 'q', limit_param: 'k', extra_args: { kb: '1' } })
  Object.assign(by('rest'), { url: 'https://h/search', headers: { 'X-API-Key': '{{api_key}}' } })
  by('dify').token = 'sk-dify-secret'
  assert.deepEqual(rowsProblems(rows), [])
  const saved = rowsForSave(rows)
  for (const r of saved) validateModel(contract, 'sourceRow', r)
  assert.deepEqual(checkSourceRows(saved), [], 'server-side validation accepts what the wizard sends')
  assert.ok(!JSON.stringify(saved).includes('sk-dify-secret'), 'no API Key in the sources payload')
  assert.deepEqual(tokenChanges(rows).tokens, [{ id: 'dify', token: 'sk-dify-secret' }])
  const s = id => saved.find(r => r.id === id)
  assert.deepEqual(Object.keys(s('dify')).sort(), ['dataset_ids', 'enabled', 'exclude', 'id', 'name', 'provider', 'top_k', 'type', 'url'])
  assert.equal(s('rest').body_template, HTTP_CUSTOM_DEFAULTS.body_template)
  assert.deepEqual(s('rest').headers, { 'X-API-Key': '{{api_key}}' })
  assert.deepEqual(s('local-2').include, COMMON_DOC_INCLUDES)
  assert.equal(s('mcp-2').mcp_preset, undefined, 'fresh WeKnora row saves like #24')
  assert.deepEqual([s('mcp-3').mcp_preset, s('mcp-3').tool_name, s('mcp-3').query_param, s('mcp-3').limit_param, s('mcp-3').extra_args], ['generic', 'search_docs', 'q', 'k', { kb: '1' }])
  setMcpPreset(by('mcp-3'), 'weknora')
  assert.equal(rowsForSave(rows).find(r => r.id === 'mcp-3').mcp_preset, 'weknora', 'switching back is sent so the server drops the binding')
  assert.equal(rowsForSave(rows).find(r => r.id === 'mcp-3').tool_name, undefined)
})

test('#60 rowsProblems: enabled HTTP needs address + dataset (presets), top_k 1–20, header / body syntax, no plaintext secret headers; enabled generic MCP needs a bound tool and legal params', () => {
  let rows = rowsFromList(BASE)
  rows = addSource(rows, 'http-kb', { provider: 'dify' })
  rows = addSource(rows, 'http-kb', { provider: 'custom' })
  rows = addSource(rows, 'mcp', { preset: 'generic' })
  const p = () => rowsProblems(rows).join('\n')
  assert.match(p(), /「Dify 知识库」启用前要填服务地址/)
  assert.match(p(), /「Dify 知识库」启用前要填知识库 ID/)
  assert.doesNotMatch(p(), /「通用 HTTP 接口」启用前要填知识库 ID/, 'custom REST does not need dataset IDs')
  assert.match(p(), /「通用 MCP 2」启用前要先「探测工具」并绑定一个只读检索工具/)
  rows[2].enabled = false; rows[3].enabled = false; rows[4].enabled = false
  assert.deepEqual(rowsProblems(rows), [], 'disabled rows may stay half-filled')
  rows[2].top_k = 50
  assert.match(p(), /每次条数要是 1–20 的整数/)
  rows[2].top_k = 6
  rows[3].headers = { Authorization: 'Bearer sk-live' }
  assert.match(p(), /请求头「Authorization」不能写明文密钥/)
  rows[3].headers = { Authorization: 'Bearer {{api_key}}' }
  rows[3].headersBad = ['没有冒号']
  assert.match(p(), /请求头写错了：没有冒号/)
  rows[3].headersBad = []
  rows[3].body_template = '{"q": '
  assert.match(p(), /Body 模板不是合法 JSON/)
  rows[3].body_template = '{"q": "{{query}}"}'
  rows[4].query_param = '1bad'
  rows[4].extraBad = '固定参数不是合法 JSON'
  assert.match(p(), /检索词参数名「1bad」不合法/)
  assert.match(p(), /「通用 MCP 2」：固定参数不是合法 JSON/)
})

test('#60 rowsProblems: a disabled local folder with no roots (the factory 「本地文件库」 since #57) no longer blocks saving the page; enabling it still needs a root', () => {
  const rows = rowsFromList([...BASE, { id: 'local', type: 'fts', name: '本地文件库', enabled: false, roots: [], include: ['**/*.md'], exclude: [] }])
  assert.deepEqual(rowsProblems(rows), [])
  assert.deepEqual(checkSourceRows(rowsForSave(rows)), [], 'server agrees')
  rows[2].enabled = true
  assert.match(rowsProblems(rows).join(), /「本地文件库」至少要填一个根目录/)
})

test('#60 helpers: office include toggle, header lines, extra args JSON, dataset list, provider switch, tool binding', () => {
  assert.equal(includesOffice(['**/*.md']), false)
  assert.equal(includesOffice([...COMMON_DOC_INCLUDES, '**/*.htm']), true)
  assert.deepEqual(officeInclude(true), COMMON_DOC_INCLUDES)
  assert.deepEqual(officeInclude(false), ['**/*.md'])
  assert.deepEqual(parseHeaderLines('X-API-Key: {{api_key}}\n\n  Accept : application/json \n坏行\n: x'), { headers: { 'X-API-Key': '{{api_key}}', Accept: 'application/json' }, bad: ['坏行', ': x'] })
  assert.equal(headerLines({ a: '1', b: 'x:y' }), 'a: 1\nb: x:y')
  assert.deepEqual(parseHeaderLines(headerLines({ a: '1', b: 'x:y' })).headers, { a: '1', b: 'x:y' }, 'round trip')
  assert.deepEqual(parseExtraArgs(''), { value: {}, error: '' })
  assert.deepEqual(parseExtraArgs('{"kb":"1"}'), { value: { kb: '1' }, error: '' })
  assert.match(parseExtraArgs('[1]').error, /键值表/)
  assert.match(parseExtraArgs('{').error, /不是合法 JSON/)
  assert.match(parseExtraArgs(JSON.stringify({ x: 'a'.repeat(2100) })).error, /2000/)
  assert.deepEqual(datasetList(' a, b，c、a\n d '), ['a', 'b', 'c', 'd'])
  const row = { provider: 'dify', url: 'u' }
  setHttpProvider(row, 'custom')
  assert.equal(row.method, 'POST'); assert.deepEqual(row.headers, {}); assert.equal(row.result_path, 'results')
  row.result_path = 'data.records'
  setHttpProvider(row, 'ragflow'); setHttpProvider(row, 'custom')
  assert.equal(row.result_path, 'data.records', 'already-filled fields are kept')
  setHttpProvider(row, 'nonsense')
  assert.equal(row.provider, 'custom')
  const m = { mcp_preset: 'weknora' }
  setMcpPreset(m, 'generic')
  assert.deepEqual([m.mcp_preset, m.tool_name, m.query_param, m.limit_param, m.extra_args, m.presetTouched], ['generic', '', 'query', '', {}, true])
  const tool = { name: 'search', query_param: 'keyword', limit_param: 'size', params: [{ name: 'keyword', required: true }, { name: 'kb_id', required: true }, { name: 'size', required: false }] }
  bindTool(m, tool)
  assert.deepEqual([m.tool_name, m.query_param, m.limit_param], ['search', 'keyword', 'size'])
  assert.deepEqual(missingRequired(m, tool), ['kb_id'])
  m.extra_args = { kb_id: 'k1' }
  assert.deepEqual(missingRequired(m, tool), [])
  bindTool(m, { name: 'find' })
  assert.deepEqual([m.query_param, m.limit_param], ['query', ''], 'no guesses → query / no limit')
})

// =====================================================================
// mountSources 接线（假 DOM）
// =====================================================================
function sourcesCtx({ discover, list = BASE } = {}) {
  const calls = []
  let saved = null
  const ctx = { rpc: { call: async (m, p) => {
    calls.push([m, p])
    if (m === 'source.list') return { path: '/repo/sources.yaml', exists: true, problems: [], data_dir: true, sources: JSON.parse(JSON.stringify(list)) }
    if (m === 'source.save') {
      saved = p
      return { path: '/repo/sources.yaml', exists: true, problems: [], data_dir: true, commit: 'abcdef1234', sources: p.sources.map(s => ({ ...s, ...(['mcp', 'http-kb'].includes(s.type) ? { token_set: Boolean(p.tokens?.some(t => t.id === s.id)) } : {}) })) }
    }
    if (m === 'source.mcp_discover') return discover ? discover(p) : { ok: false, ms: 1, message: '没有端点', tools: [] }
    throw new Error(`unexpected ${m}`)
  } } }
  return { ctx, calls, saved: () => saved }
}
const DISCOVERED = {
  ok: true, ms: 12, message: '已连通：端点提供 3 个工具，其中 1 个可作只读检索绑定、2 个已拦截；用时 12 毫秒',
  tools: [
    { name: 'search_docs', description: '检索文档', readonly: true, params: [{ name: 'q', type: 'string', required: true, description: '' }, { name: 'kb', type: 'string', required: true, description: '' }, { name: 'k', type: 'integer', required: false, description: '' }], query_param: 'q', limit_param: 'k' },
    { name: 'delete_doc', description: '删文档', readonly: false, reason: '名称含写入 / 删除类词（delete），不能绑定', params: [] },
    { name: 'ask', description: '问答', readonly: false, reason: '问答类工具不能绑定', params: [] },
  ],
  suggested: { tool_name: 'search_docs', query_param: 'q', limit_param: 'k' }, preset_hint: 'generic',
}

test('#60 mountSources: seven template buttons; each adds a pre-filled card, marks dirty, focuses the first field; the old 「新增文件夹」 compat act still works', async () => {
  const { ctx } = sourcesCtx()
  const box = h('section')
  const stop = await mountSources(box, ctx, { h, errText: e => String(e?.message || e) })
  const tpl = find(box, e => e.attrs['data-role'] === 'source-templates')
  assert.ok(tpl, 'template area drawn')
  assert.deepEqual(findAll(tpl, e => e.tag === 'button').map(b => b.attrs['data-template']), ['office', 'dify', 'ragflow', 'fastgpt', 'weknora', 'mcp', 'rest'])
  assert.equal(stop.dirty(), false)
  byAct(tpl, 'source-add-fts').click()
  assert.equal(stop.dirty(), true)
  assert.equal(fieldIn(cardOf(box, 'local-2'), 'roots').focused, 1, 'cursor lands in the root-folder box of the new card')
  for (const b of findAll(tpl, e => e.tag === 'button').slice(1)) b.click()
  const cards = findAll(box, e => String(e.className).startsWith('gd-src-card'))
  assert.deepEqual(cards.map(c => c.attrs['data-source']), ['doc', 'sample', 'local-2', 'dify', 'ragflow', 'fastgpt', 'mcp-2', 'mcp-3', 'rest'])
  assert.deepEqual(cards.slice(2).map(c => textOf(find(c, e => e.attrs['data-role'] === 'source-kind'))), ['本地文件库', 'Dify', 'RAGFlow', 'FastGPT', 'MCP 数据源', '通用 MCP', '通用 REST'])
  assert.equal(fieldIn(cardOf(box, 'local-2'), 'include-office').checked, true, 'office folder template ticks 常见办公文档')
  assert.equal(fieldIn(cardOf(box, 'mcp-3'), 'mcp_preset').value, 'generic')
  assert.equal(fieldIn(cardOf(box, 'mcp-2'), 'mcp_preset').value, 'weknora')
  assert.equal(fieldIn(cardOf(box, 'dify'), 'provider').value, 'dify')
  assert.ok(find(cardOf(box, 'rest'), e => e.attrs['data-role'] === 'http-custom'), 'custom REST shows method / headers / body / paths')
  assert.equal(find(cardOf(box, 'dify'), e => e.attrs['data-role'] === 'http-custom'), null, 'Dify hides REST details')
  assert.equal(fieldIn(cardOf(box, 'rest'), 'url').focused, 1, 'cursor lands in the address field of the new card')
  assert.equal(cardOf(box, 'rest').scrolled, 1)
  stop()
})

test('#60 mountSources: local folder office checkbox fills / clears COMMON_DOC_INCLUDES and the glob field follows', async () => {
  const { ctx } = sourcesCtx({ list: [...BASE, { id: 'local', type: 'fts', name: '本地', enabled: false, roots: [], include: ['**/*.md'], exclude: [], index: { files: 0, segs: 0, built_at: '', running: false } }] })
  const box = h('section')
  const stop = await mountSources(box, ctx, { h, errText: String })
  let c = cardOf(box, 'local')
  assert.equal(fieldIn(c, 'include-office').checked, false)
  fire(fieldIn(c, 'include-office'), 'change', true, 'checked')
  c = cardOf(box, 'local')
  assert.equal(fieldIn(c, 'include').value, COMMON_DOC_INCLUDES.join(', '))
  assert.ok(find(c, e => e.attrs['data-role'] === 'include-note'), 'pdf / doc note shown')
  assert.equal(stop.dirty(), true)
  fire(fieldIn(c, 'include-office'), 'change', false, 'checked')
  c = cardOf(box, 'local')
  assert.equal(fieldIn(c, 'include').value, '**/*.md')
  assert.equal(find(c, e => e.attrs['data-role'] === 'include-note'), null)
})

test('#60 mountSources: generic MCP — 探测工具 calls source.mcp_discover (fresh: url + typed token, no id), lists readonly vs blocked, 使用此工具 binds name + params; save sends binding and token separately; token never an attribute', async () => {
  const seen = []
  const { ctx, calls, saved } = sourcesCtx({ discover: p => { seen.push(p); return DISCOVERED } })
  const box = h('section')
  const stop = await mountSources(box, ctx, { h, errText: String })
  byAct(box, 'source-add-mcp-generic').click()
  let c = cardOf(box, 'mcp-2')
  byAct(c, 'source-mcp-discover').click()
  await tick()
  assert.equal(seen.length, 0, 'no address → no request')
  assert.match(textOf(find(cardOf(box, 'mcp-2'), e => e.attrs['data-role'] === 'mcp-discover')), /先填端点地址/)
  c = cardOf(box, 'mcp-2')
  fire(fieldIn(c, 'url'), 'input', ' https://kb.example/mcp ')
  fire(fieldIn(c, 'token'), 'input', 'tok-123')
  byAct(c, 'source-mcp-discover').click()
  await tick(); await tick()
  assert.deepEqual(seen, [{ url: 'https://kb.example/mcp', token: 'tok-123' }])
  c = cardOf(box, 'mcp-2')
  const d = find(c, e => e.attrs['data-role'] === 'mcp-discover')
  const tools = findAll(d, e => e.attrs['data-role'] === 'mcp-tool')
  assert.deepEqual(tools.map(t => [t.attrs['data-tool'], t.attrs['data-readonly']]), [['search_docs', 'true'], ['delete_doc', 'false'], ['ask', 'false']])
  assert.equal(byAct(tools[1], 'source-mcp-bind'), null, 'blocked tools have no bind button')
  assert.match(textOf(tools[1]), /不能绑定/)
  assert.match(textOf(d), /已拦截（2）/)
  byAct(tools[0], 'source-mcp-bind').click()
  c = cardOf(box, 'mcp-2')
  assert.equal(fieldIn(c, 'tool_name').value, 'search_docs')
  assert.equal(fieldIn(c, 'query_param').value, 'q')
  assert.equal(fieldIn(c, 'limit_param').value, 'k')
  assert.match(textOf(find(c, e => e.attrs['data-role'] === 'tool-missing')), /kb/, 'required kb not covered → told to put it in 固定参数')
  fire(fieldIn(c, 'extra_args'), 'input', '{"kb":')
  byAct(box, 'sources-save').click(); await tick()
  assert.equal(calls.filter(x => x[0] === 'source.save').length, 0, 'bad JSON blocks save')
  assert.match(textOf(find(box, e => e.attrs['data-role'] === 'sources-msg')), /固定参数不是合法 JSON/)
  fire(fieldIn(c, 'extra_args'), 'input', '{"kb":"k1"}')
  const tok = fieldIn(c, 'token')
  assert.equal('value' in tok.attrs, false, 'token input never gets a value attribute')
  byAct(box, 'sources-save').click(); await tick(); await tick()
  const p = saved()
  const row = p.sources.find(s => s.id === 'mcp-2')
  assert.deepEqual([row.mcp_preset, row.tool_name, row.query_param, row.limit_param, row.extra_args, row.url], ['generic', 'search_docs', 'q', 'k', { kb: 'k1' }, 'https://kb.example/mcp'])
  assert.deepEqual(p.tokens, [{ id: 'mcp-2', token: 'tok-123' }])
  assert.ok(!JSON.stringify(p.sources).includes('tok-123'))
  assert.equal(stop.dirty(), false, 'saved → clean')
  c = cardOf(box, 'mcp-2')
  assert.equal(fieldIn(c, 'token').value, '', 'typed token cleared after save')
  assert.equal(textOf(find(c, e => e.attrs['data-role'] === 'token-state')), '已配置')
  // 已保存的行再探测：带 id（用已存令牌），不再带页面上的令牌
  byAct(c, 'source-mcp-discover').click(); await tick(); await tick()
  assert.deepEqual(seen.at(-1), { url: 'https://kb.example/mcp', id: 'mcp-2' })
})

test('#60 mountSources: discover says WeKnora → one click switches the card to the WeKnora preset; failure is shown, not green', async () => {
  const { ctx } = sourcesCtx({ discover: () => ({ ...DISCOVERED, preset_hint: 'weknora' }) })
  const box = h('section')
  await mountSources(box, ctx, { h, errText: String })
  byAct(box, 'source-add-mcp-generic').click()
  fire(fieldIn(cardOf(box, 'mcp-2'), 'url'), 'input', 'https://w/mcp/1')
  byAct(cardOf(box, 'mcp-2'), 'source-mcp-discover').click(); await tick(); await tick()
  byAct(cardOf(box, 'mcp-2'), 'source-mcp-use-weknora').click()
  const c = cardOf(box, 'mcp-2')
  assert.equal(fieldIn(c, 'mcp_preset').value, 'weknora')
  assert.equal(fieldIn(c, 'tool_name'), null, 'binding fields gone')
  assert.ok(fieldIn(c, 'mode'), 'WeKnora mode select back')
  const bad = sourcesCtx({ discover: () => ({ ok: false, ms: 3, message: '连不上端点（超时）', tools: [] }) })
  const b2 = h('section')
  await mountSources(b2, bad.ctx, { h, errText: String })
  byAct(b2, 'source-add-mcp-generic').click()
  fire(fieldIn(cardOf(b2, 'mcp-2'), 'url'), 'input', 'https://x/mcp')
  byAct(cardOf(b2, 'mcp-2'), 'source-mcp-discover').click(); await tick(); await tick()
  const d = find(cardOf(b2, 'mcp-2'), e => e.attrs['data-role'] === 'mcp-discover')
  assert.match(d.className, /\bbad\b/)
  assert.match(textOf(d), /✗ 探测失败：连不上端点（超时）/)
})

test('#60 mountSources: HTTP knowledge base — Dify fields, switch to 通用 REST reveals headers/body; plaintext Authorization refused; {{api_key}} saved; API Key sent only as token', async () => {
  const { ctx, saved } = sourcesCtx()
  const box = h('section')
  await mountSources(box, ctx, { h, errText: String })
  byAct(box, 'source-add-dify').click()
  let c = cardOf(box, 'dify')
  assert.match(fieldIn(c, 'url').attrs.placeholder, /api\.dify\.ai\/v1/)
  fire(fieldIn(c, 'url'), 'input', 'https://api.dify.ai/v1')
  byAct(box, 'sources-save').click(); await tick()
  assert.equal(saved(), null)
  assert.match(textOf(find(box, e => e.attrs['data-role'] === 'sources-msg')), /启用前要填知识库 ID/)
  fire(fieldIn(c, 'dataset_ids'), 'input', 'ds-1, ds-2')
  fire(fieldIn(c, 'top_k'), 'input', '8')
  fire(fieldIn(c, 'token'), 'input', 'app-secret-key')
  fire(fieldIn(c, 'provider'), 'change', 'custom')
  c = cardOf(box, 'dify')
  assert.ok(find(c, e => e.attrs['data-role'] === 'http-custom'))
  assert.equal(fieldIn(c, 'method').value, 'POST')
  assert.equal(fieldIn(c, 'body_template').value, HTTP_CUSTOM_DEFAULTS.body_template)
  fire(fieldIn(c, 'headers'), 'input', 'Authorization: Bearer sk-plain')
  byAct(box, 'sources-save').click(); await tick()
  assert.equal(saved(), null, 'plaintext secret header blocks save')
  assert.match(textOf(find(box, e => e.attrs['data-role'] === 'sources-msg')), /请求头「Authorization」不能写明文密钥/)
  fire(fieldIn(c, 'headers'), 'input', 'Authorization: Bearer {{api_key}}\nAccept: application/json')
  fire(fieldIn(c, 'result_path'), 'input', 'data.records')
  byAct(box, 'sources-save').click(); await tick(); await tick()
  const row = saved().sources.find(s => s.id === 'dify')
  assert.deepEqual([row.provider, row.url, row.dataset_ids, row.top_k, row.headers, row.result_path], ['custom', 'https://api.dify.ai/v1', ['ds-1', 'ds-2'], 8, { Authorization: 'Bearer {{api_key}}', Accept: 'application/json' }, 'data.records'])
  assert.deepEqual(saved().tokens, [{ id: 'dify', token: 'app-secret-key' }])
  assert.ok(!JSON.stringify(saved().sources).includes('app-secret-key'))
  validateModel(contract, 'sourceSaveInput', saved())
})

test('#60 source: wizard text has no 「sources.yaml 里改」 escape hatch left; no English UI strings added', async () => {
  const s = await readFile(new URL('../src/client/settings-sources.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(s, /在 sources\.yaml 里改|sources\.yaml 里改/)
  assert.doesNotMatch(s, /完整向导留给 P3B/)
  const o = await readFile(new URL('../src/client/onboarding.mjs', import.meta.url), 'utf8')
  for (const t of [...o.matchAll(/text: '([^']+)'/g)].map(m => m[1])) assert.match(t, /[\u4e00-\u9fa5…]/, `Chinese UI text: ${t}`)
})

// =====================================================================
// 开箱引导：纯函数
// =====================================================================
const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }

test('#60 onboarding pure: dismissed flag round-trips in localStorage; broken storage never throws; emptyMode matrix', () => {
  const s = store()
  assert.equal(ONBOARD_KEY, 'gongwen-desk:onboarded')
  assert.equal(guideDismissed(s), false)
  setGuideDismissed(s, true)
  assert.equal(s.m.get(ONBOARD_KEY), '1')
  assert.equal(guideDismissed(s), true)
  setGuideDismissed(s, false)
  assert.equal(s.m.has(ONBOARD_KEY), false)
  const broken = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } }
  assert.equal(guideDismissed(broken), false)
  assert.doesNotThrow(() => setGuideDismissed(broken, true))
  assert.equal(guideDismissed(undefined), false)
  assert.equal(emptyMode({ docOpen: true, docCount: 0, dismissed: false, forced: true }), 'none')
  assert.equal(emptyMode({ docOpen: false, docCount: 0, dismissed: false, forced: false }), 'guide', 'new repo → guide')
  assert.equal(emptyMode({ docOpen: false, docCount: 3, dismissed: false, forced: false }), 'plain', 'old user with docs is not interrupted')
  assert.equal(emptyMode({ docOpen: false, docCount: 0, dismissed: true, forced: false }), 'plain', 'skipped → plain')
  assert.equal(emptyMode({ docOpen: false, docCount: 3, dismissed: true, forced: true }), 'guide', 'reopened on demand')
})

const PRESETS = { items: [{ id: 'blank', name: '空白' }, { id: 'qing-shi', name: '请示' }, { id: 'bao-gao', name: '报告' }, { id: 'tong-zhi', name: '通知' }], root: '/home/u/drafts' }
const ENV_OK = { root: '/home/u/drafts', export_python: { ok: true, path: '/usr/bin/python3', version: '3.9.6', source: 'system' } }
const ROLES = model => ({ roles: [{ id: 'draft', model: { provider: model ? 'ark' : '', model: model || '', reasoning_effort: '' } }, { id: 'verify', model: { provider: '', model: '', reasoning_effort: '' } }] })
const SOURCES = on => ({ sources: [{ id: 'doc', type: 'folder-of-doc', name: '本稿资料', enabled: true }, { id: 'local', type: 'fts', name: '制度库', enabled: on }, { id: 'kb', type: 'http-kb', name: 'Dify 库', enabled: on }, { id: 'sample', type: 'preset-samples', name: '范文', enabled: true }] })
const ok = value => ({ ok: true, value })

test('#60 guideSteps: all green when presets, Python, draft model and an external KB are there; todo / bad / loading spelled out', () => {
  const g = guideSteps({ presets: ok(PRESETS), env: ok(ENV_OK), roles: ok(ROLES('doubao-pro')), sources: ok(SOURCES(true)) })
  assert.deepEqual(g.map(s => [s.id, s.state]), [['repo', 'ok'], ['model', 'ok'], ['sources', 'ok']])
  assert.match(g[0].lines.map(l => l.text).join('\n'), /稿件仓库：\/home\/u\/drafts/)
  assert.match(g[0].lines[1].text, /内置 3 个公文文体：请示、报告、通知/)
  assert.deepEqual(g[0].actions.map(a => [a.act, a.preset]), [['guide-new', 'qing-shi'], ['guide-new', 'bao-gao'], ['guide-new', 'tong-zhi'], ['guide-new', 'blank']])
  assert.match(g[1].lines.map(l => l.text).join('\n'), /导出 Word：已就绪（\/usr\/bin\/python3，Python 3\.9\.6）[\s\S]*起草模型：ark \/ doubao-pro/)
  assert.deepEqual(g[1].actions.map(a => a.act), ['guide-roles', 'guide-env'])
  assert.match(g[2].lines[0].text, /已启用 2 个外部库：制度库、Dify 库/, 'doc / sample are not counted')
  assert.equal(g[2].actions[0].label, '管理数据源')
  const t = guideSteps({ presets: ok({ items: [{ id: 'blank', name: '空白' }], root: '/r' }), env: ok({ export_python: { ok: false } }), roles: ok(ROLES('')), sources: ok(SOURCES(false)) })
  assert.deepEqual(t.map(s => s.state), ['todo', 'bad', 'todo'])
  assert.match(t[1].lines[0].text, /导出 Word 还不能用/)
  assert.match(t[1].lines[1].text, /起草角色还没固定模型/)
  assert.match(t[2].lines[0].text, /还没有启用外部知识库（已登记 2 个，未启用）/)
  assert.deepEqual([t[2].actions[0].label, t[2].actions[0].primary], ['去接入数据源', true])
  const f = guideSteps({ presets: { ok: false, error: '仓库不可写' }, env: { ok: false, error: 'x' }, roles: ok(ROLES('m')), sources: { ok: false, error: '坏 YAML' } })
  assert.deepEqual(f.map(s => s.state), ['bad', 'bad', 'bad'])
  assert.match(f[0].lines[0].text, /文体预设读取失败：仓库不可写/)
  assert.match(f[2].lines[0].text, /数据源读取失败：坏 YAML/)
  assert.deepEqual(guideSteps().map(s => s.state), ['loading', 'loading', 'loading'])
  assert.deepEqual(guideSteps({ env: ok(ENV_OK) })[1].state, 'loading', 'model waits for both env and roles')
  const rs = guideInput([{ status: 'fulfilled', value: PRESETS }, { status: 'rejected', reason: new Error('Error: 超时') }])
  assert.deepEqual([rs.presets.ok, rs.env.ok, rs.env.error, rs.roles, rs.sources], [true, false, '超时', undefined, undefined])
})

// =====================================================================
// 开箱引导：挂载（假 DOM）
// =====================================================================
function guideCtx(over = {}) {
  const calls = []
  const answers = { 'preset.list': PRESETS, 'env.info': { ...ENV_OK, node: 'v22', sqlite: 'ok:3', converters: [], anydoc: '', git: 'git version 2' }, 'roles.get': ROLES(''), 'source.list': SOURCES(false), ...over }
  return { calls, ctx: { rpc: { call: async m => { calls.push(m); const a = answers[m]; if (a instanceof Error) throw a; return a } }, ui: { notify() {} } } }
}

test('#60 mountGuide: three live steps from preset.list / env.info / roles.get / source.list; buttons create by preset, jump to settings sections, toggle the env panel; 不再提示 persists', async () => {
  const { ctx, calls } = guideCtx()
  const s = store()
  const box = h('div')
  const got = { news: [], settings: [], dismissed: 0 }
  const stop = mountGuide(box, ctx, { h, errText: String, storage: s, onNew: id => got.news.push(id), onSettings: r => got.settings.push(r), onDismiss: () => got.dismissed++ })
  const card = find(box, e => e.attrs['data-role'] === 'onboarding')
  assert.ok(card)
  assert.match(textOf(card), /开箱 3 步/)
  assert.deepEqual(findAll(box, e => e.tag === 'li').map(li => li.attrs['data-state']), ['loading', 'loading', 'loading'])
  await tick(); await tick()
  assert.deepEqual(calls.slice(0, 4), ['preset.list', 'env.info', 'roles.get', 'source.list'])
  const steps = () => findAll(box, e => e.tag === 'li')
  assert.deepEqual(steps().map(li => [li.attrs['data-step'], li.attrs['data-state']]), [['repo', 'ok'], ['model', 'todo'], ['sources', 'todo']])
  find(steps()[0], e => e.attrs['data-preset'] === 'tong-zhi').click()
  find(steps()[0], e => e.attrs['data-preset'] === 'blank').click()
  assert.deepEqual(got.news, ['tong-zhi', 'blank'])
  byAct(steps()[2], 'guide-sources').click()
  byAct(steps()[1], 'guide-roles').click()
  assert.deepEqual(got.settings, ['sources-settings', 'roles-settings'])
  const env = find(box, e => e.attrs['data-role'] === 'guide-env')
  assert.equal(env.style.display, 'none')
  byAct(steps()[1], 'guide-env').click()
  await tick(); await tick()
  assert.equal(env.style.display, '')
  assert.equal(calls.filter(m => m === 'env.info').length, 2, 'env panel reuses mountEnv (one more env.info)')
  assert.equal(textOf(byAct(steps()[1], 'guide-env')), '收起运行环境')
  byAct(steps()[1], 'guide-env').click()
  assert.equal(env.style.display, 'none')
  byAct(steps()[1], 'guide-env').click(); await tick()
  assert.equal(calls.filter(m => m === 'env.info').length, 2, 'mounted once, toggled after that')
  byAct(box, 'guide-dismiss').click()
  assert.equal(s.m.get(ONBOARD_KEY), '1')
  assert.equal(got.dismissed, 1)
  stop()
})

test('#60 mountGuide: an RPC failure shows 读取失败 for that step only; results arriving after unmount are not drawn', async () => {
  const { ctx } = guideCtx({ 'source.list': new Error('坏 YAML') })
  const box = h('div')
  mountGuide(box, ctx, { h, errText: String, storage: store() })
  await tick(); await tick()
  const li = findAll(box, e => e.tag === 'li')
  assert.deepEqual(li.map(x => x.attrs['data-state']), ['ok', 'todo', 'bad'])
  assert.match(textOf(li[2]), /数据源读取失败：坏 YAML/)
  const late = guideCtx()
  const b2 = h('div')
  const stop = mountGuide(b2, late.ctx, { h, errText: String, storage: store() })
  stop()
  await tick(); await tick()
  assert.deepEqual(findAll(b2, e => e.tag === 'li').map(x => x.attrs['data-state']), ['loading', 'loading', 'loading'])
})

test('#60 mountGuideSetting: shows the current state; 重新显示 clears the flag and fires the reopen event; 不再提示 sets it', () => {
  const s = store({ [ONBOARD_KEY]: '1' })
  const box = h('section')
  mountGuideSetting(box, { h, storage: s })
  assert.match(textOf(box), /不再提示（已有稿件时也不显示）/)
  assert.equal(byAct(box, 'guide-mute'), null)
  globalThis.CustomEvent ??= class { constructor(type, o) { this.type = type; Object.assign(this, o) } }
  byAct(box, 'guide-reopen').click()
  assert.equal(s.m.has(ONBOARD_KEY), false)
  assert.deepEqual(box.events.map(e => [e.type, e.bubbles]), [[GUIDE_OPEN_EVENT, true]])
  assert.match(textOf(box), /已恢复/)
  byAct(box, 'guide-mute').click()
  assert.equal(s.m.get(ONBOARD_KEY), '1')
})

// =====================================================================
// 工作台接线：空白稿纸区（renderEmptyPaper 从 index.mjs 切真代码）
// =====================================================================
const slice = (from, to) => { const a = src.indexOf(from); const b = src.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, `markers: ${from}`); return src.slice(a, b) }
function loadEmpty({ docs = [], dismissed = false, id = '' } = {}) {
  const block = slice('  // ---------- #60 空白稿纸区', '  // ---------- panel & tabs ----------')
  const storage = store(dismissed ? { [ONBOARD_KEY]: '1' } : {})
  const state = { id, docs, disposed: false }
  const paperHost = h('div')
  const shell = h('div')
  const mounts = []
  const log = []
  const presetSel = { value: 'blank', options: [{ value: 'blank' }, { value: 'tong-zhi' }] }
  const names = {
    state, paperHost, shell, h, ctx: { tag: 'ctx' }, errText: String, localStorage: storage, emptyMode, guideDismissed, GUIDE_OPEN_EVENT, PRESET_KEY: 'gongwen-desk:preset',
    deskDocs: list => list.filter(d => d.stage !== 'archived'), presetSel, settings: { open: true }, settingsDrawer: h('div'), settingsHint: h('div'), window: { addEventListener() {} },
    settingsBody: { querySelector: sel => { log.push(['query', sel]); return { children: [1, 2], querySelector: () => null, scrollIntoView: () => log.push(['scroll', sel]) } } },
    mountGuide: (box, ctx, opts) => { const m = { box, ctx, opts, stopped: 0 }; mounts.push(m); return () => { m.stopped++ } },
    createBlank: async () => { log.push(['create', presetSel.value]) }, openSettings: async () => { log.push(['open']) },
  }
  const keys = Object.keys(names)
  const fn = new Function(...keys, `${block}\nreturn { renderEmptyPaper, newFromGuide, openSection }`)(...keys.map(k => names[k]))
  return { ...fn, state, paperHost, shell, mounts, log, storage, presetSel }
}

test('#60 page: new repo → guide card in the paper area (mountGuide with desk ctx); old user with docs → plain empty state + 查看开箱引导; open doc → untouched', () => {
  const p = loadEmpty()
  p.renderEmptyPaper()
  assert.equal(p.mounts.length, 1)
  assert.equal(p.mounts[0].ctx.tag, 'ctx')
  assert.equal(p.paperHost.className, 'gd-paper gd-paper-guide')
  assert.equal(p.paperHost.firstChild, p.mounts[0].box)
  p.renderEmptyPaper()
  assert.equal(p.mounts.length, 1, 'same mode and still attached → not redrawn (loadList asks every refresh)')
  const o = loadEmpty({ docs: [{ id: 'a', stage: 'draft' }] })
  o.renderEmptyPaper()
  assert.equal(o.mounts.length, 0)
  assert.equal(o.paperHost.className, 'gd-paper')
  assert.equal(o.paperHost.firstChild.className, 'gd-paper-empty')
  assert.match(textOf(o.paperHost), /左侧选择一篇稿，或点「新建」。/)
  assert.ok(byAct(o.paperHost, 'guide-open'))
  const a = loadEmpty({ docs: [{ id: 'a', stage: 'archived' }] })
  a.renderEmptyPaper()
  assert.equal(a.mounts.length, 1, 'archived drafts alone still count as a new desk')
  const busy = loadEmpty({ id: 'a' })
  busy.renderEmptyPaper(true)
  assert.equal(busy.paperHost.children.length, 0, 'a doc is open → never touch the paper')
})

test('#60 page: 查看开箱引导 forces the guide; 不再提示 (onDismiss) goes back to the plain state; opening a doc ends the forced view; skipped users stay plain', () => {
  const o = loadEmpty({ docs: [{ id: 'a', stage: 'draft' }] })
  o.renderEmptyPaper()
  byAct(o.paperHost, 'guide-open').click()
  assert.equal(o.mounts.length, 1)
  assert.equal(o.paperHost.firstChild, o.mounts[0].box)
  o.mounts[0].opts.onDismiss()
  assert.equal(o.mounts[0].stopped, 1, 'guide unmounted')
  assert.equal(o.paperHost.firstChild.className, 'gd-paper-empty')
  byAct(o.paperHost, 'guide-open').click()
  assert.equal(o.mounts.length, 2)
  o.paperHost.replaceChildren(h('div', { class: 'ProseMirror' })) // 开了一篇稿：稿纸区被换掉
  o.renderEmptyPaper() // 回到空态（如删掉当前稿）
  assert.equal(o.mounts.length, 2, 'forced view does not survive opening a doc')
  assert.equal(o.paperHost.firstChild.className, 'gd-paper-empty')
  const skipped = loadEmpty({ dismissed: true })
  skipped.renderEmptyPaper()
  assert.equal(skipped.mounts.length, 0, 'skipped + empty repo → plain state')
  assert.ok(byAct(skipped.paperHost, 'guide-open'), 'but the small entry is still there')
})

test('#60 page: settings 重新显示 event → guide even with docs; guide buttons pick the preset then 新建, and open the settings drawer scrolled to the section', async () => {
  const o = loadEmpty({ docs: [{ id: 'a', stage: 'draft' }] })
  o.renderEmptyPaper()
  for (const f of o.shell.listeners[GUIDE_OPEN_EVENT] || []) f({})
  assert.equal(o.mounts.length, 1)
  await o.mounts[0].opts.onNew('tong-zhi')
  assert.equal(o.presetSel.value, 'tong-zhi')
  assert.equal(o.storage.getItem('gongwen-desk:preset'), 'tong-zhi')
  await o.mounts[0].opts.onNew('no-such')
  assert.deepEqual(o.log.filter(x => x[0] === 'create'), [['create', 'tong-zhi'], ['create', 'tong-zhi']], 'unknown preset leaves the select alone')
  await o.mounts[0].opts.onSettings('sources-settings')
  assert.deepEqual(o.log.slice(-3), [['open'], ['query', '[data-role="sources-settings"]'], ['scroll', '[data-role="sources-settings"]']])
})

test('#60 page source: every way back to an empty paper goes through renderEmptyPaper; settings gets the guide section without touching the dirty() aggregation', () => {
  assert.match(slice('  function resetToEmpty() {', '  // ---------- #54 end ----------'), /paperHost\.replaceChildren\(h\('div', \{ class: 'gd-paper-empty', text: '左侧选择一篇稿，或点「新建」。' \}\)\)\n {4}state\.renderEmpty\?\.\(\)/)
  assert.match(slice('  async function loadList() {', '  function renderList() {'), /state\.docs = res\.items\n {6}if \(!state\.id\) state\.renderEmpty\?\.\(\)/)
  assert.match(src, /if \(state\.docs\[0\]\) await openDoc\(state\.docs\[0\]\.id\)\n {2}else renderEmptyPaper\(\)/)
  assert.match(slice('  async function closeSettings() {', '  const onMq = '), /await loadPresets\(\)\n {4}if \(!state\.id\) state\.renderEmpty\?\.\(true\)/)
  const sec = src.slice(src.indexOf('async function mountSettingSections('), src.indexOf('async function mountDesk('))
  assert.match(sec, /'data-role': 'guide-settings'/)
  assert.match(sec, /box\.append\(guideBox\)\n {2}mountGuideSetting\(guideBox, \{ h \}\)/)
  assert.match(sec, /const sections = \[presets, stopSources, stopUsage\]/)
  assert.match(sec, /const stopSources = await mountSources\(sourcesBox, ctx, \{ h, errText \}\)\n(?: {2}\/\/[^\n]*\n)* {2}box\.dirtyEarly = \(\) => \[presets, stopSources\]\.some\(s => typeof s\?\.dirty === 'function' && s\.dirty\(\)\)/, 'early dirty() hung on the box right after 数据源 mounts')
})

test('#60 drawer: while later sections are still mounting (settings.stop not back yet), unsaved edits in 文体预设 / 数据源 still hold the first Esc', async () => {
  const body = slice('  // ---------- #39 settings drawer ----------', '  const onMq = ')
  const el = () => { const e = { attrs: {}, style: { display: 'none' }, kids: [], focus() {} }; e.setAttribute = (k, v) => { e.attrs[k] = v }; e.replaceChildren = (...k) => { e.kids = k }; Object.defineProperty(e, 'firstChild', { get: () => e.kids[0] }); return e }
  const settingsBtn = el(), settingsBody = el(), settingsDrawer = el(), settingsMask = el(), settingsHint = el()
  settingsDrawer.querySelector = () => ({ focus() {} })
  let early = false
  let finish
  const mountSettingSections = box => { box.dirtyEarly = () => early; return new Promise(r => { finish = r }) }
  const h = () => ({})
  const fn = new Function('state', 'ctx', 'h', 'errText', 'settingsBtn', 'settingsBody', 'settingsDrawer', 'settingsMask', 'settingsHint', 'mountSettingSections', 'loadPresets', 'refreshRole', 'loadContext',
    `${body}\nreturn { openSettings, requestCloseSettings, settings }`)
  const api = fn({ id: 'A' }, {}, h, String, settingsBtn, settingsBody, settingsDrawer, settingsMask, settingsHint, mountSettingSections, async () => {}, async () => {}, () => {})
  const opening = api.openSettings()
  early = true
  await api.requestCloseSettings()
  assert.equal(api.settings.open, true, 'first Esc kept the drawer')
  assert.equal(settingsHint.style.display, '', 'hint shown')
  await api.requestCloseSettings()
  assert.equal(api.settings.open, false, 'second Esc closes')
  finish(Object.assign(async () => {}, { dirty: () => false }))
  await opening
  const again = api.openSettings()
  early = false
  await api.requestCloseSettings()
  assert.equal(api.settings.open, false, 'nothing edited yet → one Esc closes, as before')
  finish(async () => {}); await again
})

test('#60 page: openSection scrolls as soon as its own section has content, without waiting for the slow sections', async () => {
  const block = slice('  // ---------- #60 空白稿纸区', '  // ---------- panel & tabs ----------')
  const log = []
  let release
  const ready = { children: [1, 2], querySelector: () => null, scrollIntoView: () => log.push('scroll') }
  const names = { state: {}, paperHost: h('div'), shell: h('div'), h, ctx: {}, errText: String, localStorage: store(), emptyMode, guideDismissed, GUIDE_OPEN_EVENT, PRESET_KEY: 'k', deskDocs: x => x, presetSel: { options: [] }, mountGuide: () => () => {}, createBlank: async () => {},
    settings: { open: true }, settingsDrawer: h('div'), settingsHint: h('div'), window: { addEventListener() {} }, settingsBody: { querySelector: () => ready }, openSettings: () => new Promise(r => { release = r }) }
  const keys = Object.keys(names)
  const { openSection } = new Function(...keys, `${block}\nreturn { openSection }`)(...keys.map(k => names[k]))
  const p = openSection('sources-settings')
  await tick()
  assert.deepEqual(log, ['scroll'], 'scrolled while openSettings is still pending')
  release(); await p
  assert.deepEqual(log, ['scroll'], 'no second jump after the rest finished mounting')
})

test('#60 drawer: a change fired while the mouse is down (edited field blurs as 保存 is pressed) keeps the hint until the click is over, so the layout does not jump under the pointer', async () => {
  const body = slice('  // ---------- #39 settings drawer ----------', '  const onMq = ')
  const el = () => { const e = { attrs: {}, style: { display: 'none' }, kids: [], focus() {} }; e.setAttribute = (k, v) => { e.attrs[k] = v }; e.replaceChildren = (...k) => { e.kids = k }; return e }
  const settingsHint = el()
  const fn = new Function('state', 'ctx', 'h', 'errText', 'settingsBtn', 'settingsBody', 'settingsDrawer', 'settingsMask', 'settingsHint', 'mountSettingSections', 'loadPresets', 'refreshRole', 'loadContext',
    `${body}\nreturn { disarmSettings, settings }`)
  const api = fn({}, {}, () => ({}), String, el(), el(), el(), el(), settingsHint, async () => {}, async () => {}, async () => {}, () => {})
  settingsHint.style.display = ''
  api.settings.armed = true
  api.settings.pressing = true
  api.disarmSettings()
  assert.equal(api.settings.armed, false, 'the two-step guard is reset at once')
  assert.equal(settingsHint.style.display, '', 'but the hint row stays while the button is held')
  assert.equal(api.settings.hideHint, true)
  api.settings.pressing = false
  api.disarmSettings()
  assert.equal(settingsHint.style.display, 'none', 'not pressing → hidden immediately (as #46)')
  const wiring = slice('  // ---------- #60 空白稿纸区', '  // ---------- panel & tabs ----------')
  assert.match(wiring, /settingsDrawer\.addEventListener\('pointerdown', \(\) => \{ settings\.pressing = true \}, true\)/)
  assert.match(wiring, /setTimeout\(\(\) => \{ if \(settings\.hideHint\) \{ settings\.hideHint = false; if \(!settings\.armed\) settingsHint\.style\.display = 'none' \} \}, 0\)/)
  assert.match(src, /window\.removeEventListener\('pointerup', onPointerUp, true\)/)
})
