// #21 页面侧：roles.mjs 纯函数，以及从 src/client/index.mjs 切出的 send / onEvent / 角色块（备用模型回退、by 上报）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { roleModelFor, runBy, fallbackFor, isEmptyReply, roleBadge, catalogModels, rowProblems, roleSig, modelOfState, modelValue, parseModelValue, rememberedModel } from '../src/client/roles.mjs'
import { runOptions, isEffortRejection, effortLabel, clampEffort } from '../src/client/reasoning.mjs'
import { agentRunOptions, attachRefusal, isDeskTool, toolMissingRound } from '../src/client/agents.mjs'
import { hermesSetModelInput } from '../src/client/hermes-model.mjs'
import { saveError, mountRoles } from '../src/client/settings-roles.mjs'

const ROLE = {
  role: 'draft', label: '起草', agent: 'hermes', model: { provider: 'deepseek', model: 'deepseek-v4-flash', reasoning_effort: '' },
  channel: 'session', permission: 'propose', fallback: { provider: 'kimi-coding', model: 'k3.1-pro' }, instructions: 'roles/draft.md',
  source: 'global', sources: { agent: 'global', model: 'global', effort: 'global', channel: 'global', permission: 'global', fallback: 'global', instructions: 'global' }, problems: [],
}

test('roles.mjs: model refs per agent, by, signature', () => {
  assert.deepEqual(roleModelFor('hermes', ROLE.model), { provider: 'deepseek', model: 'deepseek-v4-flash' })
  assert.deepEqual(roleModelFor('hermes', ROLE.model), { provider: 'deepseek', model: 'deepseek-v4-flash' })
  assert.deepEqual(roleModelFor('dsh', { provider: '', model: 'deepseek-v4-pro' }), { id: 'deepseek-v4-pro' })
  assert.equal(roleModelFor('hermes', { provider: '', model: '' }), null, 'unconfigured = follow the chat column')
  assert.deepEqual(runBy('draft', 'hermes', { provider: 'p', model: 'm', apiMode: 'x' }), { role: 'draft', agent: 'hermes', provider: 'p', model: 'm' })
  assert.deepEqual(runBy('draft', 'dsh', { id: 'v4' }), { role: 'draft', agent: 'dsh', provider: '', model: 'v4' })
  assert.deepEqual(runBy('draft', 'hermes', null), { role: 'draft', agent: 'hermes', provider: '', model: '' })
  assert.notEqual(roleSig(ROLE), roleSig({ ...ROLE, model: { ...ROLE.model, model: 'other' } }))
  assert.deepEqual(modelOfState('dsh', { id: 'x' }), { provider: '', model: 'x' })
  assert.deepEqual(parseModelValue(modelValue({ provider: 'a', model: 'b' })), { provider: 'a', model: 'b' })
})

test('roles.mjs: fallback only when configured and different from what is running', () => {
  assert.deepEqual(fallbackFor(ROLE, 'hermes', { provider: 'deepseek', model: 'deepseek-v4-flash' }), { provider: 'kimi-coding', model: 'k3.1-pro' })
  assert.equal(fallbackFor(ROLE, 'hermes', { provider: 'kimi-coding', model: 'k3.1-pro' }), null, 'already on the fallback')
  assert.equal(fallbackFor({ ...ROLE, fallback: { provider: '', model: '' } }, 'hermes', null), null)
  assert.equal(fallbackFor(null, 'hermes', null), null)
})

test('roles.mjs: empty reply = no text, no stream, no tools', () => {
  assert.equal(isEmptyReply({ output: '', streamed: '', tools: 0 }), true)
  assert.equal(isEmptyReply({ output: '  \n', streamed: '', tools: 0 }), true)
  assert.equal(isEmptyReply({ output: '好', streamed: '', tools: 0 }), false)
  assert.equal(isEmptyReply({ output: '', streamed: '已提交', tools: 0 }), false)
  assert.equal(isEmptyReply({ output: '', streamed: '', tools: 1 }), false, 'a run that only called tools is not empty')
})

test('roles.mjs: badge says 角色 · 模型 and where the model came from', () => {
  assert.deepEqual(roleBadge(ROLE, { agent: 'hermes', model: { provider: 'deepseek', model: 'deepseek-v4-flash' } }).text, '起草 · deepseek-v4-flash')
  assert.equal(roleBadge(ROLE, { agent: 'hermes', model: { model: 'x' } }).tag, '全局')
  assert.equal(roleBadge({ ...ROLE, sources: { ...ROLE.sources, model: 'doc' } }, { agent: 'hermes', model: { model: 'x' } }).tag, '本稿')
  assert.equal(roleBadge(ROLE, { agent: 'hermes', model: { model: 'x' }, oneShot: true }).tag, '仅本次')
  const fb = roleBadge(ROLE, { agent: 'hermes', model: { model: 'k3.1-pro' }, fellBack: true })
  assert.equal(fb.tag, '已改用备用模型')
  assert.equal(fb.layer, 'fallback')
  const free = roleBadge({ ...ROLE, model: { provider: '', model: '', reasoning_effort: '' } }, { agent: 'hermes', model: null })
  assert.deepEqual([free.text, free.tag], ['起草 · Hermes 默认', '跟随对话栏'])
})

const PERSON = { groups: [
  { profile: 'other', provider: 'deepseek', label: 'DeepSeek', models: ['deepseek-v4-flash'], api_mode: 'chat_completions', model_meta: {} },
  { profile: 'default', provider: 'minimax-oauth', label: 'MiniMax', models: ['MiniMax-M3', 'MiniMax-M3.1-Flash'], api_mode: 'anthropic_messages', model_meta: { 'MiniMax-M3': { reasoning: true, reasoning_efforts: ['none'] }, 'MiniMax-M3.1-Flash': { reasoning: false } } },
  { profile: 'default', provider: 'kimi-coding', label: 'Kimi', models: ['k3.1-pro'], api_mode: '', model_meta: {} },
] }

test('roles.mjs: host catalogue → options (default profile first, efforts from model_meta)', () => {
  const list = catalogModels(PERSON)
  assert.deepEqual(list.map(m => `${m.provider}/${m.model}`), ['minimax-oauth/MiniMax-M3', 'minimax-oauth/MiniMax-M3.1-Flash', 'kimi-coding/k3.1-pro', 'deepseek/deepseek-v4-flash'])
  assert.deepEqual(list[0].efforts, ['none'])
  assert.deepEqual(list[1].efforts, [], 'reasoning:false → no levels')
  assert.deepEqual(list[3].efforts, ['low', 'medium', 'high', 'xhigh', 'max'], 'no meta → default ladder')
  assert.deepEqual(catalogModels(null), [])
})

test('roles.mjs: settings pre-check refuses what the host catalogue cannot run', () => {
  const catalog = catalogModels(PERSON)
  const row = (o = {}) => ({ id: 'draft', agent: 'hermes', model: { provider: 'minimax-oauth', model: 'MiniMax-M3', reasoning_effort: '' }, fallback: { provider: '', model: '' }, channel: 'session', permission: 'propose', ...o })
  assert.deepEqual(rowProblems(row(), { catalog }), [])
  assert.match(rowProblems(row({ model: { provider: 'x', model: 'nope', reasoning_effort: '' } }), { catalog })[0], /不在宿主模型目录里/)
  assert.deepEqual(rowProblems(row({ model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: '' } }), { catalog }), [], 'Hermes does not need apiMode')
  assert.match(rowProblems(row({ agent: 'ekko' }), { catalog })[0], /「ekko」现在宿主里用不了/, '#55 an old ekko row is not offered as runnable')
  assert.doesNotMatch(rowProblems(row({ agent: 'ekko', model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: '' } }), { catalog }).join(''), /内置 Ekko 跑不了/, '#55 no Ekko-only apiMode rule left')
  assert.match(rowProblems(row({ model: { provider: 'minimax-oauth', model: 'MiniMax-M3', reasoning_effort: 'max' } }), { catalog })[0], /不支持思考强度「max」/)
  assert.match(rowProblems(row({ agent: 'dsh' }), { catalog })[0], /用不了/)
  assert.match(rowProblems(row({ fallback: { provider: 'minimax-oauth', model: 'MiniMax-M3' } }), { catalog }).at(-1), /和主模型相同/)
})

// ---------- index.mjs：send + onEvent + 角色块 ----------
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b)
  assert.ok(i > 0 && j > i, `block ${a} not found`)
  return src.slice(i, j)
}
const sendBlock = slice('  async function send(preset, round) {', '  // #15: each agent has its own model key (modelKey). #55')
const eventBlock = slice('  function onEvent(event, docId) {', '  async function refreshAfterRun() {')
const roleBlock = slice('  // ---------- #21 roles ----------', '  // ---------- page messages ----------')
const persistBlock = slice('  function setEffort(v) {', '  async function pickModel() {')

function load({ agent = 'hermes', role = ROLE, runImpl, prepareImpl, overrideImpl, clear, resolved, picked = null, fresh = false, apiModes = { 'kimi-coding/k3.1-pro': 'chat_completions', 'deepseek/deepseek-v4-flash': 'chat_completions' } } = {}) {
  const calls = { run: [], rpc: [], notify: [], msgs: [], setModel: [], opened: 0, buttons: {}, picks: 0 }
  // #30 fresh：新装用户——本机记忆为空、对话栏没选模型；loadAgentState 按真实现从记忆读模型（记忆空＝null）。
  const mem = fresh ? new Map() : new Map([['k', 'OLD']])
  const store = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), mem }
  const state = { id: 'doc-1', running: false, dirty: false, doc: { meta: {} }, model: fresh ? null : agent === 'dsh' ? { id: 'v4' } : { provider: 'deepseek', model: 'deepseek-v4-flash' }, effort: '', attachments: { files: [] }, agent, agentIds: ['hermes', 'dsh'],
    effortInfo: { supported: true, efforts: ['low', 'high'], source: 'catalog' },
    role, roleSig: role ? JSON.stringify([role.role]) : '', oneShot: null, fellBack: false, pending: null, bubble: null, agentCaps: { modelSource: 'host', pickModel: true, effort: true } }
  let current = role
  const live = { run: async (input, opts) => { calls.run.push(opts); if (runImpl) return runImpl(opts, calls.run.length) } }
  const ctx = {
    rpc: { call: async (name, input) => {
      calls.rpc.push([name, input])
      if (name === 'role.resolve') return resolved || current
      // 与服务端相同：本稿覆盖写入后，role.resolve 返回带 doc 层模型的角色
      if (name === 'role.override') { if (overrideImpl) await overrideImpl(input); current = input.clear ? role : { ...role, agent: input.agent, model: input.model, source: 'doc', sources: { ...role.sources, agent: 'doc', model: 'doc', effort: 'doc' } }; return { role: current } }
      if (name === 'chat.prepare' && prepareImpl) await prepareImpl(input, calls.rpc.filter(([n]) => n === 'chat.prepare').length)
      return { session_id: `s-${input.agent || 'none'}`, agent: input.agent || 'none', instructions: 'INS', created: false, role }
    } },
    ui: { notify: (m, l) => calls.notify.push({ m, l }) },
    host: { sessions: { get: async id => ({ session: { id, provider: 'deepseek', model: 'deepseek-v4-flash' } }), setModel: async (id, body) => { calls.setModel.push([id, body]); return { ok: true } } } },
  }
  const el = () => ({ style: {}, dataset: {}, textContent: '', title: '', replaceChildren() {}, focus() {}, querySelector: () => null })
  const names = {
    ctx, state, input: { value: 'typed' }, connect: async () => live, addMsg: (role, text, extra) => { calls.msgs.push([role, text, extra || '']); return { remove() {}, dataset: { raw: '' } } },
    setRunning: on => { state.running = on }, save: async () => {},
    // 宿主选择器：选中即写本机记忆（与真 pickModel 相同）
    pickModel: async () => { calls.picks++; if (!picked) return null; state.model = { ...picked }; store.setItem('k', fresh ? JSON.stringify(state.model) : 'NEW'); return state.model },
    errText: e => String(e?.message || e).replace(/^Error:\s*/, '').slice(0, 300),
    runOptions, isEffortRejection, effortLabel, attachmentInput: async t => t, clearAttachments: () => { if (clear) clear() }, attachRefusal, agentRunOptions, hermesSetModelInput,
    runBy, fallbackFor, isEmptyReply, roleSig, roleModelFor, roleBadge, modelOfState, agentLabel: a => a,
    resolveApiMode: async ref => ({ ...ref, apiMode: apiModes[`${ref.provider}/${ref.model}`] || '' }),
    showModel: () => {}, renderAgents: () => {}, openChat: async () => { calls.opened++ },
    loadAgentState: a => { state.agent = a; if (fresh) { let v = null; try { v = JSON.parse(store.getItem('k') || 'null') } catch { v = null } state.model = v?.model ? v : null } },
    roleBtn: el(), roleText: el(), roleTag: el(), roleClear: el(), scopeEl: { ...el(), replaceChildren: (...kids) => { if (kids.length) calls.scope = kids.map(k => k?.act).filter(Boolean) } }, agentModelSel: el(), modelKey: () => 'k', localStorage: store,
    h: (tag, attrs = {}) => { if (attrs['data-act']) calls.buttons[attrs['data-act']] = attrs.onclick; return { ...el(), act: attrs['data-act'] || '' } },
    clampEffort, renderEffort: () => {}, MODEL_KEY: 'gongwen-desk:model', writeJson: (k, v) => store.setItem(k, JSON.stringify(v)),
    isDeskTool, toolMissingRound, offerToolMissing: () => {},
    composerSent: () => {}, textOf: c => (typeof c === 'string' ? c : ''), renderInline: t => t, toolLabel: n => n, chatEl: { scrollTop: 0, scrollHeight: 0 }, refreshAfterRun: () => {},
  }
  const keys = Object.keys(names)
  const fns = new Function(...keys, `${sendBlock}\n${eventBlock}\n${roleBlock}\n${persistBlock}\nreturn { send, onEvent, tryFallback, refreshRole, applyRole, afterRun, pickRoleModel, setEffort, persistModel }`)(...keys.map(k => names[k]))
  return { ...fns, calls, state, store }
}
const flush = () => new Promise(r => setTimeout(r, 0))

test('send/#21: chat.prepare carries by = role + agent + the model actually used; the Hermes run carries no model', async () => {
  const m = load()
  await m.send('hi')
  const prep = m.calls.rpc.filter(([n]) => n === 'chat.prepare')
  assert.deepEqual(prep, [['chat.prepare', { id: 'doc-1', agent: 'hermes', by: { role: 'draft', agent: 'hermes', provider: 'deepseek', model: 'deepseek-v4-flash' }, query: 'hi' }]])
  assert.deepEqual(m.calls.run, [{ instructions: 'INS' }])
  assert.deepEqual(m.calls.setModel, [], 'the session is already on the role model')
  assert.equal(m.calls.rpc[0][0], 'role.resolve', 'role is re-resolved before sending (settings saved meanwhile apply now)')
})

test('send/#21: settings changed the role model since the page opened → this send uses the new model', async () => {
  const resolved = { ...ROLE, model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: 'high' }, fallback: { provider: '', model: '' } }
  const m = load({ resolved })
  await m.send('hi')
  assert.deepEqual(m.calls.run[0], { instructions: 'INS', reasoning_effort: 'high' })
  assert.deepEqual(m.calls.setModel, [['s-hermes', { provider: 'kimi-coding', model: 'k3.1-pro' }]], 'the new role model goes through setModel')
  assert.equal(m.calls.rpc.find(([n]) => n === 'chat.prepare')[1].by.model, 'k3.1-pro')
})

test('send/#21: main model throws → fallback once, user told 已改用备用模型, by re-reported as the fallback', async () => {
  const m = load({ runImpl: (opts, n) => { if (n === 1) throw new Error('upstream 502 bad gateway') } })
  await m.send('hi')
  assert.equal(m.calls.run.length, 2)
  assert.deepEqual(m.calls.run[1], { instructions: 'INS' })
  assert.deepEqual(m.calls.setModel.at(-1), ['s-hermes', { provider: 'kimi-coding', model: 'k3.1-pro' }])
  const prep = m.calls.rpc.filter(([n]) => n === 'chat.prepare')
  assert.equal(prep.length, 2)
  assert.deepEqual(prep[1][1].by, { role: 'draft', agent: 'hermes', provider: 'kimi-coding', model: 'k3.1-pro' })
  // #24 第一次带 query 检索并记来源；重试沿用那次的指令，只更新 by：不再检索、不再写来源清单
  assert.deepEqual([prep[0][1].query, prep[0][1].skip_materials, prep[1][1].query, prep[1][1].skip_materials], ['hi', undefined, undefined, true])
  const note = m.calls.msgs.find(([r, , x]) => r === 'tool' && x === 'fallback')
  assert.match(note[1], /主模型报错：upstream 502 bad gateway，已改用备用模型「k3.1-pro」重试一次/)
  assert.equal(m.state.fellBack, true)
  assert.deepEqual(m.calls.msgs.filter(([r]) => r === 'error'), [])
})

test('send/#21: no fallback configured → the old error path, one run', async () => {
  const m = load({ role: { ...ROLE, fallback: { provider: '', model: '' } }, runImpl: () => { throw new Error('upstream 502') } })
  await m.send('hi')
  assert.equal(m.calls.run.length, 1)
  assert.deepEqual(m.calls.msgs.at(-1).slice(0, 2), ['error', '发送失败：upstream 502'])
})

test('send/#21: fallback also fails → told so, only one retry', async () => {
  const m = load({ runImpl: () => { throw new Error('down') } })
  await m.send('hi')
  assert.equal(m.calls.run.length, 2)
  assert.deepEqual(m.calls.msgs.at(-1).slice(0, 2), ['error', '备用模型也失败了：down'])
  assert.equal(m.state.running, false)
})

test('onEvent/#21: empty reply (no text, no tools) → fallback once; a second empty reply is left alone', async () => {
  const m = load()
  await m.send('hi')
  m.onEvent({ event: 'run.completed', output: '' }, 'doc-1')
  await flush(); await flush()
  assert.equal(m.calls.run.length, 2)
  assert.equal(m.calls.setModel.at(-1)[1].model, 'k3.1-pro')
  assert.ok(m.calls.msgs.some(([r, t]) => r === 'tool' && /主模型空回复，已改用备用模型/.test(t)))
  m.onEvent({ event: 'run.completed', output: '' }, 'doc-1')
  await flush()
  assert.equal(m.calls.run.length, 2, 'only one retry')
})

test('onEvent/#21: a run that only called tools is not an empty reply', async () => {
  const m = load()
  await m.send('hi')
  m.onEvent({ event: 'tool.started', name: 'propose_changes' }, 'doc-1')
  m.onEvent({ event: 'run.completed', output: '' }, 'doc-1')
  await flush()
  assert.equal(m.calls.run.length, 1)
})

test('onEvent/#21: run.failed → fallback once instead of 运行失败', async () => {
  const m = load()
  await m.send('hi')
  m.onEvent({ event: 'run.failed', error: 'model overloaded' }, 'doc-1')
  await flush(); await flush()
  assert.equal(m.calls.run.length, 2)
  assert.ok(!m.calls.msgs.some(([r, t]) => r === 'error' && /运行失败/.test(t)))
})

test('send/#21: Hermes fallback goes through sessions.setModel (proven path), run carries no model', async () => {
  const role = { ...ROLE, agent: 'hermes' }
  const m = load({ agent: 'hermes', role, runImpl: (opts, n) => { if (n === 1) throw new Error('boom') } })
  m.state.model = { provider: 'deepseek', model: 'deepseek-v4-flash' }
  await m.send('hi')
  assert.deepEqual(m.calls.setModel.at(-1), ['s-hermes', { provider: 'kimi-coding', model: 'k3.1-pro' }])
  assert.deepEqual(m.calls.run[1], { instructions: 'INS' })
})

test('applyRole/#21: an unconfigured role (no model) keeps the chat column agent; a configured one switches it', async () => {
  const m = load({ agent: 'hermes' })
  await m.applyRole({ ...ROLE, agent: 'dsh', model: { provider: '', model: '', reasoning_effort: '' } })
  assert.equal(m.state.agent, 'hermes')
  const changed = await m.applyRole({ ...ROLE, agent: 'dsh', model: { provider: '', model: 'v4', reasoning_effort: '' } })
  assert.equal(changed, true)
  assert.equal(m.state.agent, 'dsh')
  assert.deepEqual(m.state.model, { id: 'v4' })
  // #55 a role model for Hermes is applied as is (no apiMode lookup any more)
  const h = load({ agent: 'hermes' })
  await h.applyRole({ ...ROLE, model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: '' } })
  assert.deepEqual(h.state.model, { provider: 'kimi-coding', model: 'k3.1-pro' })
})

test('page wiring/#21: role bar in the chat head, scope choice, model on change cards, settings section', () => {
  assert.match(src, /h\('div', \{ class: 'gd-head gd-chat-head' \}, agentSel, roleBtn, roleClear, h\('span', \{ class: 'gd-spacer' \}\), iconBtn\('close', '收起对话面板'/)
  assert.match(src, /'data-act': 'role-model'/)
  // 去繁为简：换模型不再问「仅本次 / 本稿都用 / 取消」，页面上没有范围条
  assert.doesNotMatch(src, /scope-once|scope-doc|scope-cancel|chooseScope|scopeEl/)
  assert.match(src, /ctx\.rpc\.call\('role\.override', \{ id: state\.id, role: state\.role\.role, agent: state\.agent, model:/)
  assert.match(src, /i\.by\?\.model \? h\('span', \{ class: 'gd-by', 'data-role': 'change-model'/)
  assert.match(src, /'data-act': 'pick-model'[^\n]*onclick: \(\) => pickRoleModel\(\)/)
  assert.match(src, /await mountRoles\(rolesBox, ctx, \{ h, errText \}\)/)
  // renderRoleBar runs on every showModel (so the bar never shows a stale model)
  assert.match(slice('  function showModel() {', '  // 等级选项：'), /renderRoleBar\(\)/)
})

test('afterRun/#21: after a 仅本次 run the bar goes back to the role model at once (not on the next send)', async () => {
  const m = load()
  m.state.oneShot = { agent: 'hermes', model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: '' } }
  m.state.model = { provider: 'kimi-coding', model: 'k3.1-pro' }
  await m.afterRun()
  assert.equal(m.state.oneShot, null)
  assert.deepEqual(m.state.model, { provider: 'deepseek', model: 'deepseek-v4-flash' })
  assert.ok(m.calls.rpc.some(([n]) => n === 'role.resolve'))
  // 没用「仅本次」的普通一轮：什么都不做（不多发请求）
  const n = load()
  await n.afterRun()
  assert.equal(n.calls.rpc.length, 0)
})

test('roles.mjs: badge does not promise a fallback that equals the running model', () => {
  const same = roleBadge({ ...ROLE, fallback: { provider: 'deepseek', model: 'deepseek-v4-flash' } }, { agent: 'hermes', model: { provider: 'deepseek', model: 'deepseek-v4-flash' } })
  assert.match(same.title, /与当前模型相同，不会回退/)
  assert.match(roleBadge(ROLE, { agent: 'hermes', model: { provider: 'deepseek', model: 'deepseek-v4-flash' } }).title, /备用模型：k3\.1-pro/)
})

test('settings/#21: a refused save shows only the Chinese sentence (no API Error 500 / code prefix)', () => {
  assert.equal(saveError(new Error('API Error 500: invalid_input: 角色配置没有保存：「核实」只出问题清单')), '角色配置没有保存：「核实」只出问题清单')
  assert.equal(saveError('网络断了'), '网络断了')
})

test('pickRoleModel/去繁为简: a role with its own model → the pick is written to this doc at once (no scope bar); closing the picker changes nothing', async () => {
  const picked = { provider: 'kimi-coding', model: 'k3.1-pro' }
  const doc = load({ picked })
  await pickNoBar(doc)
  assert.deepEqual(doc.calls.rpc.find(([n]) => n === 'role.override')[1], { id: 'doc-1', role: 'draft', agent: 'hermes', model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: '' } })
  assert.equal(doc.state.oneShot, null)
  assert.ok(doc.calls.notify.some(({ m: t }) => /本稿「起草」改用 k3\.1-pro/.test(t)))

  // 选择器里什么都没选（关掉）：不写本稿，模型还是原来那个
  const closed = load()
  await pickNoBar(closed)
  assert.ok(!closed.calls.rpc.some(([n]) => n === 'role.override'))
  assert.equal(closed.state.model.model, 'deepseek-v4-flash')
  assert.equal(closed.store.mem.get('k'), 'OLD')
})

// ---------- 审查退回必改 1：残留 pending 不得让上一轮的话被重发 ----------
test('send/#21: after run.stopped, a next send that fails before running does NOT resend the old input via the fallback', async () => {
  const m = load({ prepareImpl: (input, n) => { if (n === 2) throw new Error('network down') } })
  await m.send('第一轮')
  m.onEvent({ event: 'run.stopped' }, 'doc-1')
  assert.equal(m.state.pending, null, 'run.stopped ends the round')
  await m.send('第二轮')
  assert.equal(m.calls.run.length, 1, 'live.run is not called again with the previous input')
  assert.ok(!m.calls.msgs.some(([r, , x]) => r === 'tool' && x === 'fallback'), 'no 已改用备用模型 note')
  assert.deepEqual(m.calls.msgs.at(-1).slice(0, 2), ['error', '发送失败：network down'])
})

test('send/#21: pending is cleared at the start of every send and when a send fails without a fallback', async () => {
  // 没配备用模型、主模型直接报错：catch 也要清 pending
  const m = load({ role: { ...ROLE, fallback: { provider: '', model: '' } }, runImpl: () => { throw new Error('boom') } })
  await m.send('hi')
  assert.equal(m.state.pending, null)
  // 上一轮残留（例如宿主没发结束事件）：下一次发送一开始就清掉，prepare 失败时不碰它
  const n = load({ prepareImpl: (input, k) => { if (k === 2) throw new Error('down') } })
  await n.send('一')
  assert.ok(n.state.pending, 'first round still pending (no end event yet)')
  n.state.running = false
  await n.send('二')
  assert.equal(n.calls.run.length, 1)
  assert.deepEqual(n.calls.msgs.at(-1).slice(0, 2), ['error', '发送失败：down'])
})

// ---------- 审查退回必改 2：角色带来的模型不写进本机记忆 ----------
test('persistModel/#21: changing the effort under a role-configured model does not overwrite gongwen-desk:model', async () => {
  const m = load()
  m.state.agentCaps = { modelSource: 'host', pickModel: true, effort: true }
  m.state.effortInfo = { supported: true, efforts: ['low', 'high'], source: 'catalog' }
  await m.applyRole(ROLE)
  assert.equal(m.state.modelFromRole, true)
  m.setEffort('high')
  m.persistModel()
  assert.equal(m.store.mem.get('k'), 'OLD', 'role model must not leak into the chat column memory')
  // 对照：对话栏自己选的模型（不是角色带来的）照常记住
  m.state.modelFromRole = false
  m.setEffort('low')
  assert.match(m.store.mem.get('k'), /"reasoningEffort":"low"/)
})

// ---------- 审查建议 ----------
test('afterRun/#21: 仅本次 is dropped when the round ends in failure too (run.failed / send error)', async () => {
  const noFb = { ...ROLE, fallback: { provider: '', model: '' } }
  const m = load({ role: noFb })
  await m.send('hi')
  m.state.oneShot = { agent: 'hermes', model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: '' } }
  m.onEvent({ event: 'run.failed', error: 'x' }, 'doc-1')
  await flush(); await flush()
  assert.equal(m.state.oneShot, null, 'run.failed ends the round')
  const n = load({ role: noFb, prepareImpl: () => { throw new Error('down') } })
  n.state.oneShot = { agent: 'hermes', model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: '' } }
  n.state.roleSig = JSON.stringify(['x']) // 让 refreshRole 不因签名不同而重套（仅本次期间本来也不动）
  await n.send('hi')
  await flush()
  assert.equal(n.state.oneShot, null, 'a send that throws ends the round')
})

test('send/#21: when the fallback takes over a thrown run, the attachments are cleared (not sent twice)', async () => {
  let cleared = 0
  const m2 = load({ runImpl: (opts, n) => { if (n === 1) throw new Error('502') }, clear: () => { cleared++ } })
  m2.state.attachments.files = [{ name: 'a.png', size: 1 }]
  await m2.send()
  assert.equal(m2.calls.run.length, 2)
  assert.equal(cleared, 1)
})

test('onEvent/#21: the host stop sequence (abort.started → abort.completed) ends the round like run.stopped', async () => {
  const m = load({ prepareImpl: (input, n) => { if (n === 2) throw new Error('network down') } })
  await m.send('第一轮')
  m.state.running = true
  m.onEvent({ event: 'abort.started', graceMs: 5000 }, 'doc-1')
  assert.equal(m.state.running, true, 'abort.started alone does not end the round')
  m.onEvent({ event: 'abort.completed', synced: true }, 'doc-1')
  assert.equal(m.state.running, false)
  assert.equal(m.state.pending, null)
  await m.send('第二轮')
  assert.equal(m.calls.run.length, 1, 'the stopped input is not resent')
  assert.deepEqual(m.calls.msgs.at(-1).slice(0, 2), ['error', '发送失败：network down'])
})

// ---------- #30 角色没配模型（出厂 roles.yaml）：选了即「本稿都用」，不弹范围条 ----------
const FACTORY = { ...ROLE, model: { provider: '', model: '', reasoning_effort: '' }, fallback: { provider: '', model: '' }, sources: { ...ROLE.sources, model: 'builtin', fallback: 'builtin' } }
// 没有范围条时 pickRoleModel 自己跑完；若（被改坏后）弹了范围条，这里先断言失败，不会一直等用户点按钮
async function pickNoBar(m) {
  const p = m.pickRoleModel(); await flush(); await flush()
  assert.equal(m.calls.scope, undefined, 'no 仅本次 / 本稿都用 bar')
  await p
}
async function threeRounds(m) {
  for (const n of [1, 2, 3]) {
    await m.send(`第${n}轮`)
    m.onEvent({ event: 'run.completed', output: '好' }, 'doc-1')
    await flush(); await flush()
  }
}

test('pickRoleModel/#30: factory role (no model) → picked model goes straight to 本稿都用, no scope bar; three sends never open the picker again', async () => {
  const m = load({ fresh: true, role: FACTORY, picked: { provider: 'kimi-coding', model: 'k3.1-pro' } })
  await pickNoBar(m)
  assert.deepEqual(m.calls.rpc.find(([n]) => n === 'role.override')[1], { id: 'doc-1', role: 'draft', agent: 'hermes', model: { provider: 'kimi-coding', model: 'k3.1-pro', reasoning_effort: '' } })
  assert.equal(m.state.oneShot, null)
  assert.equal(m.state.modelFromRole, true, 'the model now comes from the doc layer')
  assert.ok(m.calls.notify.some(({ m: t }) => /本稿「起草」改用 k3\.1-pro/.test(t)))
  await threeRounds(m)
  assert.equal(m.calls.picks, 1, 'no picker on any of the three sends')
  assert.equal(m.calls.run.length, 3)
  assert.ok(m.calls.setModel.length >= 1 && m.calls.setModel.every(([, b]) => b.model === 'k3.1-pro'), 'every send runs on the picked model (Hermes: via setModel)')
  assert.deepEqual(m.calls.msgs.filter(([r]) => r === 'error'), [])
})

test('pickRoleModel/#30: a role configured for another agent is written for the agent in the chat column', async () => {
  const o = load({ agent: 'hermes', role: { ...ROLE, agent: 'dsh' }, picked: { provider: 'kimi-coding', model: 'k3.1-pro' } })
  await pickNoBar(o)
  assert.equal(o.calls.rpc.find(([n]) => n === 'role.override')[1].agent, 'hermes')
})

test('pickRoleModel/#30 + #21: after the factory pick the model is role-brought (doc layer) — changing the effort does not write gongwen-desk:model', async () => {
  const m = load({ role: FACTORY, picked: { provider: 'kimi-coding', model: 'k3.1-pro' } })
  m.state.agentCaps = { modelSource: 'host', pickModel: true, effort: true }
  m.state.effortInfo = { supported: true, efforts: ['low', 'high'], source: 'catalog' }
  await pickNoBar(m)
  const before = m.store.mem.get('k')
  m.setEffort('high')
  assert.equal(m.store.mem.get('k'), before, 'the level change is not written over the remembered model')
  assert.doesNotMatch(String(m.store.mem.get('k')), /reasoningEffort/)
})

test('pickRoleModel/#30: frozen draft refuses the override → error shown, no scope bar, nothing half-applied', async () => {
  const m = load({ role: FACTORY, picked: { provider: 'kimi-coding', model: 'k3.1-pro' }, overrideImpl: () => { throw new Error('API Error 500: frozen: 已定稿的稿不能改') } })
  await pickNoBar(m)
  assert.ok(m.calls.notify.some(({ m: t, l }) => l === 'error' && /没有写入本稿/.test(t)))
  assert.equal(m.state.oneShot, null)
})

test('roles.mjs/#30: badge hint says the pick is kept for this draft when the role has no model', () => {
  assert.match(roleBadge(FACTORY, { agent: 'hermes', model: null }).title, /选定即记为本稿所用（本稿都用）/)
  assert.match(roleBadge(ROLE, { agent: 'hermes', model: { model: 'x' } }).title, /可选「仅本次」或「本稿都用」/)
})

test('send/#30: factory role, after the one pick two sends in a row do not open the picker again', async () => {
  const m = load({ fresh: true, role: FACTORY, picked: { provider: 'kimi-coding', model: 'k3.1-pro' } })
  await pickNoBar(m)
  for (const n of [1, 2]) {
    await m.send(`第${n}轮`)
    m.onEvent({ event: 'run.completed', output: '好' }, 'doc-1')
    await flush(); await flush()
  }
  assert.equal(m.calls.picks, 1, 'picked once, never again')
  assert.equal(m.calls.run.length, 2)
  assert.ok(m.calls.setModel.length >= 1 && m.calls.setModel.every(([, b]) => b.model === 'k3.1-pro'))
})

test('persistModel/#30: a fallback that took over is a role model — changing the effort afterwards does not write gongwen-desk:model', async () => {
  const m = load({ runImpl: (opts, n) => { if (n === 1) throw new Error('upstream 502') } })
  m.state.agentCaps = { modelSource: 'host', pickModel: true, effort: true }
  m.state.effortInfo = { supported: true, efforts: ['low', 'high'], source: 'catalog' }
  m.state.modelFromRole = false // 即使此前是对话栏自己的模型，备用接手后也算角色带来的
  await m.send('hi')
  assert.equal(m.state.fellBack, true)
  assert.equal(m.state.model.model, 'k3.1-pro')
  assert.equal(m.state.modelFromRole, true)
  m.setEffort('high')
  assert.equal(m.store.mem.get('k'), 'OLD', 'fallback model must not leak into the chat column memory')
})

test('roles.mjs/#30: rememberedModel only takes what the catalogue can run', () => {
  const list = [{ provider: 'custom:qwen', model: 'qwen4-max', efforts: ['low', 'high'] }]
  assert.deepEqual(rememberedModel('{"provider":"custom:qwen","model":"qwen4-max","apiMode":"chat_completions","reasoningEffort":"high"}', 'hermes', list), { provider: 'custom:qwen', model: 'qwen4-max', reasoning_effort: 'high' })
  assert.deepEqual(rememberedModel('{"provider":"custom:qwen","model":"qwen4-max","reasoningEffort":"max"}', 'hermes', list).reasoning_effort, '', 'effort the model does not list is dropped')
  assert.equal(rememberedModel('{"provider":"other","model":"qwen4-max"}', 'hermes', list), null)
  assert.equal(rememberedModel(null, 'hermes', list), null)
  assert.equal(rememberedModel('not json', 'hermes', list), null)
  assert.equal(rememberedModel('{}', 'hermes', list), null)
  assert.deepEqual(rememberedModel('{"id":"v4"}', 'dsh', [{ provider: '', model: 'v4', efforts: [] }]), { provider: '', model: 'v4', reasoning_effort: '' })
})

// ---------- #30 设置页「以后都用」：写全局 roles.yaml，只在这里出现 ----------
function fakeDom() {
  const mk = (tag, attrs = {}, ...kids) => {
    const n = { tag, attrs, dataset: {}, style: {}, children: kids.flat().filter(k => k != null && k !== false), className: attrs.class || '', textContent: attrs.text || '', value: '', disabled: Boolean(attrs.disabled),
      replaceChildren(...k) { n.children = k.flat().filter(x => x != null) }, append(...k) { n.children.push(...k.flat().filter(x => x != null)) },
      get lastChild() { return n.children.at(-1) } }
    return n
  }
  const all = n => [n, ...(n.children || []).filter(c => typeof c === 'object').flatMap(all)]
  return { h: mk, all }
}
async function mountSettings({ stored, rolesRow = {} } = {}) {
  const { h, all } = fakeDom()
  const box = h('section')
  const saved = []
  const row = id => ({ id, label: id, agent: 'hermes', model: { provider: '', model: '', reasoning_effort: '' }, channel: 'session', permission: id === 'verify' ? 'read' : 'propose', fallback: { provider: '', model: '' }, instructions: `roles/${id}.md`, ...(rolesRow[id] || {}) })
  const ctx = {
    rpc: { call: async (name, input) => { if (name === 'roles.get') return { roles: ['draft', 'verify'].map(row), problems: [], path: '/x/roles.yaml' }; if (name === 'roles.save') { saved.push(input); return { commit: 'abcdef1234' } } } },
    host: { bots: { models: { list: async () => ({ groups: [{ provider: 'custom:qwen', label: 'qwen', models: ['qwen4-max'], api_mode: 'chat_completions', profile: 'default' }] }) } }, agents: { list: async () => null } },
  }
  const mem = new Map(stored ? [['gongwen-desk:model:hermes', stored]] : [])
  await mountRoles(box, ctx, { h, errText: e => String(e), storage: { getItem: k => (mem.has(k) ? mem.get(k) : null) } })
  const btns = () => all(box).filter(n => n.attrs?.['data-act'] === 'roles-use-remembered')
  return { box, btns, saved, mem }
}

test('settings/#30: 以后都用 appears for roles without a model when the chat column remembers a runnable model, and saves roles.yaml', async () => {
  const s = await mountSettings({ stored: '{"provider":"custom:qwen","model":"qwen4-max","apiMode":"chat_completions"}', rolesRow: { verify: { model: { provider: 'custom:qwen', model: 'qwen4-max', reasoning_effort: '' } } } })
  assert.deepEqual(s.btns().map(b => b.attrs['data-for']), ['draft'], 'only the role whose model is empty')
  assert.equal(s.btns()[0].children[0], '以后都用 qwen4-max')
  s.btns()[0].attrs.onclick()
  await flush(); await flush()
  assert.equal(s.saved.length, 1, 'one click = written to roles.yaml (no extra confirm)')
  assert.deepEqual(s.saved[0].roles.find(r => r.id === 'draft').model, { provider: 'custom:qwen', model: 'qwen4-max', reasoning_effort: '' })
  assert.deepEqual(s.btns(), [], 'button gone once the role has its model')
  assert.equal(s.mem.get('gongwen-desk:model:hermes'), '{"provider":"custom:qwen","model":"qwen4-max","apiMode":"chat_completions"}', 'local memory untouched')
})

test('settings/#30: no 以后都用 when nothing is remembered or the remembered model is not in the catalogue', async () => {
  assert.deepEqual((await mountSettings()).btns(), [])
  assert.deepEqual((await mountSettings({ stored: '{"provider":"gone","model":"old"}' })).btns(), [])
})

test('page wiring/#30: the chat column has no 以后都用 (settings only)', () => {
  assert.doesNotMatch(src, /以后都用'\)|scope-always/)
})
