// #15 执行 Agent：纯函数（agents.mjs）、页面 send 对三个 Agent 的 run 参数（从 index.mjs 截取 send 块，
// 与 reasoning.test.mjs 同法），以及服务端 chat.prepare 按 Agent 建/切会话。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import YAML from 'yaml'
import {
  AGENTS, AGENT_IDS, savedAgent, modelKey, availableAgents, agentModels, clampAgentModel, defaultAgentModel,
  agentEffortsFor, agentRunOptions, savedAgentModel, attachRefusal, DEFAULT_AGENT, DSH_TOOLS_VERIFIED, HERMES_EFFORT_INFO, isSessionGone,
  AGENT_CAPS, agentCaps,
} from '../src/client/agents.mjs'
import { isEffortRejection, effortLabel, clampEffort } from '../src/client/reasoning.mjs'
import { hermesSetModelInput } from '../src/client/hermes-model.mjs'

// /api/studio/agents/dsh/models as returned by Studio 0.8.32 (2026-12-02).
const DSH = {
  agentId: 'dsh', name: 'DeepSeek Harness', source: 'acp', scope: 'configured', status: 'ready',
  models: [
    { id: '["deepseek-official","deepseek-v4-flash"]', name: 'deepseek-v4-flash', isDefault: true, reasoningEfforts: ['off', 'low', 'high', 'max'] },
    { id: '["deepseek-account","deepseek-flash"]', name: 'DeepSeek-V4.1-Flash', isDefault: false },
    { id: '["deepseek-account","deepseek-v4-pro"]', name: 'DeepSeek-V4-Pro', isDefault: false },
  ],
}

test('agents/#55: Hermes is the only built-in candidate (first, default); the built-in Ekko is gone from the list', () => {
  assert.deepEqual(AGENT_IDS, ['hermes', 'dsh'])
  assert.equal(DEFAULT_AGENT, 'hermes')
  assert.equal(AGENTS[0].id, 'hermes')
  assert.ok(AGENTS.every(a => !/Ekko/i.test(`${a.id}${a.label}${a.title}`)), 'no Ekko entry, label or hint left')
})

test('agents/#55: new users, users without an agent key and users still storing the retired ekko all land on Hermes', () => {
  for (const raw of [null, undefined, '', 'codex', '  ', 42, 'ekko', ' ekko ']) assert.equal(savedAgent(raw), 'hermes', String(raw))
  assert.equal(savedAgent('hermes'), 'hermes')
  assert.equal(savedAgent('dsh'), 'dsh')
})

test('agents/#55: every agent has its own model key; the retired Ekko key gongwen-desk:model is no longer read', () => {
  assert.equal(modelKey('hermes'), 'gongwen-desk:model:hermes')
  assert.equal(modelKey('dsh'), 'gongwen-desk:model:dsh')
  assert.equal(modelKey('ekko'), 'gongwen-desk:model:hermes', 'old ekko value → Hermes key, not the old Ekko key')
  assert.equal(modelKey('nope'), 'gongwen-desk:model:hermes')
})

test('agents: dsh is listed only when installed, tools verified and preflight ok', () => {
  const row = installed => ({ id: 'dsh', status: { installed, version: '0.2.2-rc.5' } })
  assert.deepEqual(availableAgents({ agents: [row(true)] }, { ok: true }, true), { ids: ['hermes', 'dsh'], removed: [] })
  assert.deepEqual(availableAgents({ agents: [row(false)] }, { ok: true }, true).removed, [{ id: 'dsh', reason: 'dsh 未安装' }])
  assert.deepEqual(availableAgents({ agents: [row(true)] }, { ok: false, error: new Error('{"code":"DSH_CAPABILITY_UNSUPPORTED"}') }, true).ids, ['hermes'])
  assert.deepEqual(availableAgents({ agents: [{ id: 'codex' }] }).ids, ['hermes'])
  assert.deepEqual(availableAgents(null), { ids: ['hermes'], removed: [{ id: 'dsh', reason: '读不到宿主 Agent 目录' }] })
})

test('agents: dsh models and levels come from its own catalogue only', () => {
  const cat = agentModels(DSH)
  assert.equal(cat.ok, true)
  assert.deepEqual(cat.models.map(m => m.name), ['deepseek-v4-flash', 'DeepSeek-V4.1-Flash', 'DeepSeek-V4-Pro'])
  assert.equal(defaultAgentModel(cat.models).name, 'deepseek-v4-flash')
  // default model (no explicit pick) → its catalogue levels, including dsh's own 'off'
  assert.deepEqual(agentEffortsFor(cat.models, ''), { supported: true, efforts: ['off', 'low', 'high', 'max'], source: 'agent' })
  // a model without reasoningEfforts → control disabled; never the host default ladder
  assert.deepEqual(agentEffortsFor(cat.models, DSH.models[2].id), { supported: false, efforts: [], source: 'agent' })
  // switching to that model drops a level picked for the default one
  assert.equal(clampEffort('high', agentEffortsFor(cat.models, DSH.models[2].id)), '')
  assert.equal(clampAgentModel('gone', cat.models), '')
  assert.equal(clampAgentModel(DSH.models[1].id, cat.models), DSH.models[1].id)
})

test('agents: catalogue not ready / empty / hidden models', () => {
  assert.deepEqual(agentModels({ status: 'auth_required', message: '请先登录', models: [] }), { ok: false, reason: 'auth_required：请先登录', models: [] })
  assert.equal(agentModels({ status: 'ready', models: [] }).reason, '模型目录为空')
  assert.equal(agentModels(null).ok, false)
  assert.deepEqual(agentModels({ status: 'ready', models: [{ id: 'a', name: 'A', hidden: true }, { id: 'b', name: 'B' }] }).models.map(m => m.id), ['b'])
})

test('agents: run options per agent (Hermes: no agent ids/apiMode; dsh: agent_id + global mode)', () => {
  assert.deepEqual(agentRunOptions('hermes', { instructions: 'I', model: null, effort: '' }), { instructions: 'I' })
  assert.deepEqual(agentRunOptions('hermes', { instructions: 'I', model: { provider: 'custom:qwen', model: 'qwen4-max' }, effort: 'high' }), { instructions: 'I' })
  assert.deepEqual(agentRunOptions('dsh', { instructions: 'I', model: null, effort: '' }), { instructions: 'I', agent_id: 'dsh', mode: 'global' })
  assert.deepEqual(agentRunOptions('dsh', { instructions: 'I', model: { id: DSH.models[0].id }, effort: 'off' }),
    { instructions: 'I', agent_id: 'dsh', mode: 'global', model: DSH.models[0].id, reasoning_effort: 'off' })
  assert.throws(() => agentRunOptions('ekko', { instructions: 'I' }), /只用于 hermes\/dsh/)
  for (const opts of [agentRunOptions('hermes', { instructions: 'I', model: { provider: 'p', model: 'm' } })]) {
    for (const k of ['agent_id', 'coding_agent_id', 'apiMode', 'mode']) assert.equal(k in opts, false, `hermes must not send ${k}`)
  }
})

test('agents: stored model values per agent; incomplete means default', () => {
  assert.deepEqual(savedAgentModel('hermes', { provider: 'p', model: 'm', reasoningEffort: 'high' }), { provider: 'p', model: 'm' })
  assert.equal(savedAgentModel('hermes', { reasoningEffort: 'high' }), null)
  assert.deepEqual(savedAgentModel('dsh', { id: 'x' }), { id: 'x' })
  assert.equal(savedAgentModel('dsh', {}), null)
  assert.equal(savedAgentModel('ekko', { id: 'x' }), null)
})

test('agents: attachments that become content blocks are refused for dsh only (since #44 Hermes takes them); the reason says they are silently dropped', () => {
  const png = { name: 'a.png', size: 1, type: 'image/png' }
  assert.equal(attachRefusal('hermes', [png]), '', '#44 复验：Hermes 收得到图片块')
  assert.match(attachRefusal('dsh', [png]), /「a\.png」.*会被静默丢弃/)
  assert.doesNotMatch(attachRefusal('dsh', [png]), /请把 Agent 切回|切回「内置 Ekko」再发送/, '#44 不让用户自己去下拉里切')
  assert.equal(attachRefusal('dsh', []), '', 'no files, nothing to refuse')
})

// ---------- send() lifted from src/client/index.mjs ----------
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const start = src.indexOf('  async function send(preset, round) {')
const end = src.indexOf('  // #15: each agent has its own model key (modelKey). #55')
assert.ok(start > 0 && end > start, 'send block not found in src/client/index.mjs')
const block = src.slice(start, end)

function load({ agent = 'hermes', model, effort = '', efforts, files = [], runImpl, meta = {}, agentsChecked, hostSession = null, setModelImpl } = {}) {
  const calls = { run: [], prepare: [], notify: [], msgs: [], cleared: 0, picked: 0, setModel: [], getSession: [], buttons: [], setAgent: [] }
  const state = { id: 'doc-1', running: false, dirty: false, doc: { meta: { ...meta } }, model: model === undefined ? null : model, effort, attachments: { files }, agent, ...(efforts ? { effortInfo: { supported: true, efforts, source: 'catalog' } } : {}), ...(agentsChecked ? { agentsChecked } : {}) }
  const live = { run: async (input, opts) => { calls.run.push(opts); if (runImpl) return runImpl(opts, calls.run.length) } }
  const ctx = {
    rpc: { call: async (name, input) => { calls.prepare.push([name, input]); return { session_id: `s-${input.agent || 'none'}`, agent: input.agent || 'none', instructions: 'INS', created: true } } },
    ui: { notify: (m, l) => calls.notify.push({ m, l }) },
    host: { sessions: {
      get: async id => { calls.getSession.push(id); return { session: hostSession || { id, provider: 'kimi-coding', model: 'k3.1-pro' } } },
      setModel: async (id, body) => { calls.setModel.push([id, body]); if (setModelImpl) return setModelImpl(id, body); return { ok: true } },
    } },
  }
  const input = { value: 'typed' }
  const errText = e => String(e?.message || e).replace(/^Error:\s*/, '').slice(0, 300)
  const attachmentInput = async (text, list) => [{ type: 'text', text }, ...list.map(f => ({ type: 'file', name: f.name }))]
  // #44 拦附件时 addMsg 返回的气泡要挂按钮：桩返回一个能 append 的对象，按钮记进 calls.buttons。
  const addMsg = (role, text) => { calls.msgs.push([role, text]); return { append: b => calls.buttons.push(b) } }
  const hh = (tag, props, ...kids) => ({ tag, ...props, kids })
  const fns = new Function('ctx', 'state', 'input', 'connect', 'addMsg', 'setRunning', 'save', 'pickModel', 'errText', 'isEffortRejection', 'effortLabel', 'attachmentInput', 'clearAttachments', 'attachRefusal', 'agentRunOptions', 'hermesSetModelInput', 'h', 'setAgent', 'DEFAULT_AGENT',
    `${block}\nreturn { send }`)(ctx, state, input, async () => live, addMsg, on => { state.running = on }, async () => {}, async () => { calls.picked++; return null }, errText, isEffortRejection, effortLabel, attachmentInput, () => { calls.cleared++ }, attachRefusal, agentRunOptions, hermesSetModelInput, hh, async id => { calls.setAgent.push(id) }, DEFAULT_AGENT)
  return { ...fns, calls, state }
}

test('send/#55: the default agent is Hermes — chat.prepare always names the agent; no run carries provider/model/apiMode', async () => {
  const m = load()
  await m.send('hi')
  assert.deepEqual(m.calls.prepare, [['chat.prepare', { id: 'doc-1', agent: 'hermes', query: 'hi' }]], 'agent is never omitted (omitting it used to mean the built-in Ekko)')
  assert.deepEqual(m.calls.run, [{ instructions: 'INS' }])
})

test('send/#15: Hermes — prepared with agent, no agent_id, sends without a model (Hermes default)', async () => {
  const m = load({ agent: 'hermes' })
  await m.send('hi')
  assert.equal(m.calls.picked, 0, 'Hermes does not force the model picker')
  assert.deepEqual(m.calls.prepare, [['chat.prepare', { id: 'doc-1', agent: 'hermes', query: 'hi' }]])
  assert.deepEqual(m.calls.run, [{ instructions: 'INS' }])
  assert.deepEqual(m.state.doc.meta, { session_id: 's-hermes', agent: 'hermes', agent_sessions: { hermes: 's-hermes' } })
})

test('send/#15: dsh — agent_id dsh, global mode, catalogue model id and level', async () => {
  const m = load({ agent: 'dsh', model: { id: DSH.models[0].id }, effort: 'high', meta: { session_id: 's-hermes', agent_sessions: { hermes: 's-hermes' } } })
  await m.send('hi')
  assert.deepEqual(m.calls.prepare, [['chat.prepare', { id: 'doc-1', agent: 'dsh', query: 'hi' }]])
  assert.deepEqual(m.calls.run, [{ instructions: 'INS', agent_id: 'dsh', mode: 'global', model: DSH.models[0].id, reasoning_effort: 'high' }])
  assert.deepEqual(m.state.doc.meta.agent_sessions, { hermes: 's-hermes', dsh: 's-dsh' })
  assert.equal(m.state.doc.meta.session_id, 's-dsh')
})

test('send/#15: dsh level rejected by the host -> retried once without it, still dsh', async () => {
  const m = load({ agent: 'dsh', effort: 'max', runImpl: (opts, n) => { if (n === 1) throw new Error('unsupported reasoning_effort max') } })
  await m.send('hi')
  assert.equal(m.calls.run.length, 2)
  assert.deepEqual(m.calls.run[1], { instructions: 'INS', agent_id: 'dsh', mode: 'global' })
})

test('send/#15: attachments under dsh are refused before anything is sent and stay in the composer', async () => {
  const m = load({ agent: 'dsh', files: [{ name: 'a.png', size: 1 }] })
  await m.send()
  assert.equal(m.calls.prepare.length, 0, 'nothing prepared')
  assert.equal(m.calls.run.length, 0, 'nothing sent')
  assert.equal(m.calls.cleared, 0, 'attachments kept')
  assert.match(m.calls.msgs.at(-1)[1], /会被静默丢弃/)
  assert.equal(m.calls.notify.at(-1).l, 'error')
  assert.deepEqual(m.calls.buttons, [], '#55 no switch-agent way out any more (there is no other executor to switch to)')
  assert.doesNotMatch(m.calls.msgs.at(-1)[1], /Ekko/)
})

test('send/#44: attachments under Hermes are sent as content blocks (re-verified on the real host)', async () => {
  const m = load({ agent: 'hermes', files: [{ name: 'a.png', size: 1 }] })
  await m.send()
  assert.equal(m.calls.run.length, 1)
  assert.equal(m.calls.cleared, 1)
  assert.equal(m.calls.buttons.length, 0)
})

test('send/#55: no executor forces the model picker any more (that was the built-in Ekko only)', async () => {
  for (const agent of ['hermes', 'dsh']) {
    const m = load({ agent, model: null })
    await m.send('hi')
    assert.equal(m.calls.picked, 0, agent)
    assert.equal(m.calls.run.length, 1, agent)
  }
  assert.doesNotMatch(block, /请先点「换模型」选择本次对话使用的模型/)
})

// ---------- server: chat.prepare per agent ----------
const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply, sessionCreateInput } = await import(entry)

async function server() {
  const root = await mkdtemp(join(tmpdir(), 'gd-agents-'))
  const rpc = new Map(), tools = new Map(), created = [], archived = [], gone = new Set()
  apply({ config: {}, log: { warn() {} }, lifecycle: { add() { return () => {} } }, extensions: { rpc: { register(n, f) { rpc.set(n, f) } }, tools: { register(d) { tools.set(d.name, d) } } } }, { root })
  let n = 0
  const sessions = {
    create: async input => { created.push(input); return { session: { id: `sess-${++n}` } } },
    // #14 probe/archive: a deleted session answers 404 like the host
    get: async id => { if (gone.has(id)) throw Object.assign(new Error('Session not found'), { status: 404 }); return { session: { id, is_archived: archived.includes(id) ? 1 : 0 } } },
    archive: async id => { archived.push(id); return { ok: true } },
  }
  const run = sid => ({ identity: { userId: 1, profile: 'default', ...(sid ? { sessionId: sid } : {}) }, messages: { emit() {} }, host: { sessions } })
  return { root, created, archived, gone, call: (name, input, sid) => rpc.get(name)(input, run(sid)), tool: (name, input, sid) => tools.get(name).execute(input, run(sid)), done: () => rm(root, { recursive: true, force: true }) }
}

test('server/#55: session create input per agent — default Hermes; never the host\'s implicit default runtime', () => {
  assert.deepEqual(sessionCreateInput('稿'), { title: '公文写作台 · 稿', agent: 'hermes' })
  assert.deepEqual(sessionCreateInput('稿', 'ekko'), { title: '公文写作台 · 稿', agent: 'hermes' })
  assert.deepEqual(sessionCreateInput('稿', 'hermes'), { title: '公文写作台 · 稿', agent: 'hermes' })
  assert.deepEqual(sessionCreateInput('稿', 'dsh'), { title: '公文写作台 · 稿', agent: 'dsh', mode: 'global' })
})

test('server/#15: one session per agent; the prepared one becomes the bound session the tools accept (#55: default Hermes, ekko refused)', async () => {
  const s = await server()
  try {
    const { id } = await s.call('doc.create', { title: '分 Agent', preset: 'blank', start_mode: 'import', import_markdown: '第一段。\n', import_name: 'a.md' })
    const h1 = await s.call('chat.prepare', { id })
    assert.deepEqual([h1.session_id, h1.agent, h1.created], ['sess-1', 'hermes', true], '#55 omitting agent means Hermes')
    const d1 = await s.call('chat.prepare', { id, agent: 'dsh' })
    assert.deepEqual([d1.session_id, d1.agent, d1.created], ['sess-2', 'dsh', true])
    assert.deepEqual(s.created, [{ title: '公文写作台 · 分 Agent', agent: 'hermes' }, { title: '公文写作台 · 分 Agent', agent: 'dsh', mode: 'global' }])
    // only the bound (dsh) session may call tools now
    assert.equal((await s.tool('get_document', { doc_id: id }, 'sess-2')).ok, true)
    assert.equal((await s.tool('get_document', { doc_id: id }, 'sess-1')).error, 'session_mismatch')
    let doc = await s.call('doc.get', { id })
    assert.deepEqual([doc.meta.session_id, doc.meta.agent, doc.meta.agent_sessions], ['sess-2', 'dsh', { hermes: 'sess-1', dsh: 'sess-2' }])
    // back to Hermes: its original session again, nothing new created
    const h2 = await s.call('chat.prepare', { id, agent: 'hermes' })
    assert.deepEqual([h2.session_id, h2.agent, h2.created], ['sess-1', 'hermes', false])
    assert.equal(s.created.length, 2)
    assert.equal((await s.tool('get_document', { doc_id: id }, 'sess-1')).ok, true)
    doc = await s.call('doc.get', { id })
    assert.deepEqual(doc.meta.agent_sessions, { hermes: 'sess-1', dsh: 'sess-2' })
    await assert.rejects(s.call('chat.prepare', { id, agent: 'codex' }), /not in enum/)
    await assert.rejects(s.call('chat.prepare', { id, agent: 'ekko' }), /not in enum/, '#55 the built-in Ekko is no longer accepted')
    assert.equal(s.created.length, 2)
  } finally { await s.done() }
})

test('server/#55: a pre-#15 draft (session_id only) still reads as {ekko: session_id}, but preparing makes a Hermes session and keeps the old one on record', async () => {
  const s = await server()
  try {
    const { id } = await s.call('doc.create', { title: '旧稿', preset: 'blank', start_mode: 'import', import_markdown: '正文。\n', import_name: 'a.md' })
    const path = join((await s.call('doc.get', { id })).meta.path, 'meta.yaml')
    const meta = YAML.parse(await readFile(path, 'utf8'))
    meta.session_id = 'legacy-sess'
    delete meta.agent; delete meta.agent_sessions
    await writeFile(path, YAML.stringify(meta))
    const doc = await s.call('doc.get', { id })
    assert.deepEqual([doc.meta.agent, doc.meta.agent_sessions], ['ekko', { ekko: 'legacy-sess' }], 'old data reads as it was (no rewrite)')
    const prep = await s.call('chat.prepare', { id })
    assert.deepEqual([prep.session_id, prep.agent, prep.created], ['sess-1', 'hermes', true])
    const after = await s.call('doc.get', { id })
    assert.deepEqual([after.meta.session_id, after.meta.agent, after.meta.agent_sessions], ['sess-1', 'hermes', { ekko: 'legacy-sess', hermes: 'sess-1' }], 'the old Ekko session id is kept, not deleted')
    const fresh = await s.call('doc.get', { id: (await s.call('doc.create', { title: '新稿', preset: 'blank', start_mode: 'brief', brief: 'x' })).id })
    assert.deepEqual([fresh.meta.session_id, fresh.meta.agent, fresh.meta.agent_sessions], ['', 'hermes', {}], '#55 a draft with no session reads as Hermes')
  } finally { await s.done() }
})

test('server/#15×#14: every agent session is archived on creation; a deleted one is rebuilt for that agent only', async () => {
  const s = await server()
  try {
    const { id } = await s.call('doc.create', { title: '自愈', preset: 'blank', start_mode: 'import', import_markdown: '正文。\n', import_name: 'a.md' })
    const h1 = await s.call('chat.prepare', { id, agent: 'hermes' })
    const d1 = await s.call('chat.prepare', { id, agent: 'dsh' })
    assert.deepEqual([h1.archived, d1.archived], [true, true])
    assert.deepEqual(s.archived, ['sess-1', 'sess-2'], 'every agent session archived')
    // the Hermes session is deleted in Studio → rebuilt as a Hermes session, dsh's untouched
    s.gone.add('sess-1')
    const h2 = await s.call('chat.prepare', { id, agent: 'hermes' })
    assert.deepEqual([h2.session_id, h2.created, h2.replaced_session_id, h2.archived], ['sess-3', true, 'sess-1', true])
    assert.deepEqual(s.created[2], { title: '公文写作台 · 自愈', agent: 'hermes' })
    let doc = await s.call('doc.get', { id })
    assert.deepEqual(doc.meta.agent_sessions, { hermes: 'sess-3', dsh: 'sess-2' })
    // the (not currently bound) dsh session is deleted → switching back rebuilds it in dsh shape
    s.gone.add('sess-2')
    const d2 = await s.call('chat.prepare', { id, agent: 'dsh' })
    assert.deepEqual([d2.session_id, d2.agent, d2.replaced_session_id], ['sess-4', 'dsh', 'sess-2'])
    assert.deepEqual(s.created[3], { title: '公文写作台 · 自愈', agent: 'dsh', mode: 'global' })
    doc = await s.call('doc.get', { id })
    assert.deepEqual([doc.meta.session_id, doc.meta.agent, doc.meta.agent_sessions], ['sess-4', 'dsh', { hermes: 'sess-3', dsh: 'sess-4' }])
    // an alive, already-archived session is neither re-archived nor rebuilt
    const before = s.archived.length
    assert.equal((await s.call('chat.prepare', { id, agent: 'hermes' })).created, false)
    assert.equal(s.archived.length, before)
  } finally { await s.done() }
})

test('server/#15×#14: doc.get unbinding a deleted session keeps a pre-#15 meta.yaml shape', async () => {
  const s = await server()
  try {
    const { id } = await s.call('doc.create', { title: '旧绑定', preset: 'blank', start_mode: 'import', import_markdown: '正文。\n', import_name: 'a.md' })
    const path = join((await s.call('doc.get', { id })).meta.path, 'meta.yaml')
    const meta = YAML.parse(await readFile(path, 'utf8'))
    meta.session_id = 'old-dead'
    await writeFile(path, YAML.stringify(meta))
    s.gone.add('old-dead')
    const doc = await s.call('doc.get', { id })
    assert.deepEqual([doc.meta.session_id, doc.meta.agent_sessions], ['', {}])
    const after = YAML.parse(await readFile(path, 'utf8'))
    assert.equal('agent_sessions' in after, false, 'no #15 keys added by the #14 unbind')
    assert.equal(after.session_id, '')
  } finally { await s.done() }
})

test('agents/review: dsh stays out of the list until its tools are verified on a real host, even if preflight passes', () => {
  assert.equal(DSH_TOOLS_VERIFIED, false, 'flip only with real-host evidence of get_document/propose_changes under dsh')
  const out = availableAgents({ agents: [{ id: 'dsh', status: { installed: true } }] }, { ok: true })
  assert.deepEqual(out.ids, ['hermes'])
  assert.match(out.removed[0].reason, /还没在真宿主验证 dsh 下能调用写作台工具/)
})

test('agents/#18: Hermes run never carries provider/model/apiMode; a level goes out only when it is in the catalogue', () => {
  const model = { provider: 'p', model: 'm', apiMode: 'chat_completions' }
  assert.deepEqual(agentRunOptions('hermes', { instructions: 'I', model, effort: 'high' }), { instructions: 'I' }, 'no catalogue -> no level')
  assert.deepEqual(agentRunOptions('hermes', { instructions: 'I', model, effort: 'high', efforts: ['low', 'high'] }), { instructions: 'I', reasoning_effort: 'high' })
  assert.deepEqual(savedAgentModel('hermes', { provider: 'p', model: 'm', apiMode: 'x', reasoningEffort: 'high' }), { provider: 'p', model: 'm' }, 'model state is {provider, model}; the level is read separately')
  // HERMES_EFFORT_INFO stays for a caps table that switches Hermes off again.
  assert.deepEqual({ ...HERMES_EFFORT_INFO }, { supported: false, efforts: [], source: 'hermes' })
  assert.equal(clampEffort('high', HERMES_EFFORT_INFO), '')
})

test('agents/review: a deleted host session is recognised from the host error text', () => {
  for (const m of ['{"error":"Session not found"}', '{"error":"Conversation not found"}', 'HTTP 404']) assert.ok(isSessionGone(new Error(m)), m)
  for (const m of ['HTTP 503', 'session busy', '']) assert.ok(!isSessionGone(new Error(m)), m)
})

test('send/#55: Hermes does not wait for the agent catalogue / dsh preflight (it is always listed; a hung check must not block sending)', async () => {
  const m = load({ agentsChecked: new Promise(() => {}) })
  const sent = m.send('hi')
  const outcome = await Promise.race([sent.then(() => 'sent'), new Promise(r => setTimeout(() => r('hung'), 200))])
  assert.equal(outcome, 'sent')
  assert.deepEqual(m.calls.prepare, [['chat.prepare', { id: 'doc-1', agent: 'hermes', query: 'hi' }]])
  assert.deepEqual(m.calls.run, [{ instructions: 'INS' }])
})

test('send/review: dsh waits for the agent check (it may be switched back to Hermes)', async () => {
  let release
  const m = load({ agent: 'dsh', agentsChecked: new Promise(r => { release = r }) })
  const sent = m.send('hi')
  await new Promise(r => setTimeout(r, 50))
  assert.equal(m.calls.prepare.length, 0, 'nothing sent before the check resolves')
  release()
  await sent
  assert.deepEqual(m.calls.run, [{ instructions: 'INS', agent_id: 'dsh', mode: 'global' }])
})

test('send/#18: Hermes with a picked model + level — setModel on the bound session, run has only instructions + reasoning_effort', async () => {
  const m = load({ agent: 'hermes', model: { provider: 'deepseek', model: 'deepseek-v4-pro' }, effort: 'max', efforts: ['none', 'low', 'high', 'max'] })
  await m.send('hi')
  assert.deepEqual(m.calls.setModel, [['s-hermes', { provider: 'deepseek', model: 'deepseek-v4-pro' }]])
  assert.deepEqual(m.calls.run, [{ instructions: 'INS', reasoning_effort: 'max' }])
})

test('send/#18: Hermes 「默认」 level sends no reasoning_effort; no model picked -> setModel is not called', async () => {
  const m = load({ agent: 'hermes', model: null, effort: '', efforts: ['low', 'max'] })
  await m.send('hi')
  assert.deepEqual(m.calls.setModel, [])
  assert.deepEqual(m.calls.getSession, [])
  assert.deepEqual(m.calls.run, [{ instructions: 'INS' }])
})

test('send/#18: Hermes session already on the picked model -> no redundant setModel', async () => {
  const m = load({ agent: 'hermes', model: { provider: 'deepseek', model: 'deepseek-v4-pro' }, hostSession: { provider: 'deepseek', model: 'deepseek-v4-pro' } })
  await m.send('hi')
  assert.deepEqual(m.calls.getSession, ['s-hermes'])
  assert.deepEqual(m.calls.setModel, [])
  assert.equal(m.calls.run.length, 1)
})

test('send/#18: setModel rejected by the host -> nothing sent, the host text is shown (not silent), composer kept', async () => {
  const m = load({ agent: 'hermes', model: { provider: 'p', model: 'gone' }, setModelImpl: () => { throw new Error('{"error":"model is required"}') } })
  m.state.agentCaps = AGENT_CAPS.hermes
  await m.send()
  assert.equal(m.calls.run.length, 0)
  assert.match(m.calls.msgs.at(-1)[1], /发送失败：Hermes 换模型失败（宿主 setModel 返回）：\{"error":"model is required"\}/)
  assert.equal(m.calls.notify.at(-1).l, 'error')
  assert.equal(m.state.running, false)
})

// ---------- 能力开关（用户要求 Hermes 下能选模型与思考等级；#18 验证前开关关着） ----------
const ON = { pickModel: true, effort: true, modelSource: 'host', offReason: '' }

test('caps: one table drives the model / level controls; Hermes on since #18 (real-host evidence in CONTRACTS)', () => {
  assert.deepEqual(Object.keys(AGENT_CAPS), AGENT_IDS)
  assert.deepEqual([AGENT_CAPS.dsh.pickModel, AGENT_CAPS.dsh.effort, AGENT_CAPS.dsh.modelSource], [true, true, 'agent'])
  assert.deepEqual([AGENT_CAPS.hermes.pickModel, AGENT_CAPS.hermes.effort, AGENT_CAPS.hermes.modelSource, AGENT_CAPS.hermes.modelRequired], [true, true, 'host', false])
  assert.ok(Object.values(AGENT_CAPS).every(c => c.modelRequired === false), '#55 no executor must pick a model before sending')
  assert.equal(agentCaps('nope'), AGENT_CAPS.hermes)
  assert.equal(agentCaps('ekko'), AGENT_CAPS.hermes, '#55 an old ekko value gets Hermes caps')
  assert.equal(agentCaps('hermes', { ...AGENT_CAPS, hermes: ON }), ON, 'the table is injectable')
})

test('caps: Hermes caps decide whether a level/model is honoured; the model never goes into the run', () => {
  const model = { provider: 'custom:qwen', model: 'qwen4-max', apiMode: 'chat_completions' }
  const efforts = ['none', 'low', 'high', 'xhigh']
  assert.deepEqual(agentRunOptions('hermes', { instructions: 'I', model, effort: 'high', efforts, caps: ON }), { instructions: 'I', reasoning_effort: 'high' })
  assert.deepEqual(agentRunOptions('hermes', { instructions: 'I', model, effort: 'high', efforts, caps: { ...ON, effort: false } }), { instructions: 'I' }, 'effort switched off')
  assert.deepEqual(agentRunOptions('hermes', { instructions: 'I', model, effort: 'high', efforts }), { instructions: 'I', reasoning_effort: 'high' }, 'default caps: on')
  assert.deepEqual(savedAgentModel('hermes', { ...model, reasoningEffort: 'high' }, ON), { provider: 'custom:qwen', model: 'qwen4-max' })
  assert.equal(savedAgentModel('hermes', { ...model }, { ...ON, pickModel: false }), null, 'pickModel off -> stored model ignored')
  assert.equal(savedAgentModel('hermes', { provider: 'p' }, ON), null)
})

test('caps/send: even if a stale state.model carries apiMode, the Hermes run stays free of provider/model/apiMode', async () => {
  const m = load({ agent: 'hermes', model: { provider: 'p', model: 'm', apiMode: 'chat_completions' }, effort: 'high', efforts: ['high'] })
  m.state.agentCaps = ON
  await m.send('hi')
  assert.deepEqual(m.calls.run, [{ instructions: 'INS', reasoning_effort: 'high' }])
  assert.deepEqual(m.calls.setModel, [['s-hermes', { provider: 'p', model: 'm' }]], 'apiMode is not sent to setModel either')
})

test('caps/page: controls are driven by state.agentCaps, not hidden per agent; the slots keep their place in the composer', () => {
  assert.doesNotMatch(src, /pickBtn\.style\.display = state\.agent === /, 'no per-agent hide of 换模型')
  assert.doesNotMatch(src, /agent !== 'ekko'\) return null/, 'pickModel is gated by caps, not by agent id')
  assert.match(src, /state\.agentCaps = agentCaps\(agent\)/)
  assert.match(src, /pickBtn\.disabled = state\.running \|\| !caps\.pickModel/)
  assert.match(src, /effortSel\.disabled = !caps\.effort \|\|/)
  assert.match(src, /effortSel\.title = !caps\.effort \? caps\.offReason/)
  assert.match(src, /h\('div', \{ class: 'gd-row gd-ctl-left' \}, attachBtn, modelSlot, effortSlot\)/)
})

test('page/#18: Hermes model goes through sessions.setModel before the run; picking it applies to a bound session at once', () => {
  assert.match(src, /if \(agent === 'hermes'\) await syncHermesModel\(prep\.session_id\)/)
  assert.match(src, /await ctx\.host\.sessions\.setModel\(sessionId, want\)/)
  assert.match(src, /return await pickHermesModel\(ref\)/, 'Hermes does not need apiMode from the picker')
  assert.doesNotMatch(src, /缺少接口模式信息/, '#55 no Ekko-only apiMode refusal left on the picker path')
  assert.match(src, /efforts: state\.effortInfo\?\.efforts/, 'Hermes level is clamped to the model catalogue')
  assert.doesNotMatch(src, /reasoning-effort/, 'the session-level /reasoning-effort endpoint is not used (Hermes ignores it)')
})
