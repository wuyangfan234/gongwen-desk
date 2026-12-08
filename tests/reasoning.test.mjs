// #12 对话栏「思考等级」：等级要真的传给宿主 run（reasoning_effort），默认时不改变旧行为，
// 宿主拒绝等级时去掉重试一次；选项按宿主模型目录 model_meta 裁剪，拿不到用宿主默认阶梯。
// send/runWithEffort 直接从 src/client/index.mjs 源码里切出来跑（客户端模块依赖 DOM 与 Milkdown），
// 所以把 live.run 改回不带等级的旧写法，这里会变红。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DEFAULT_LADDER, KNOWN_EFFORTS, effortLabel, effortsFor, clampEffort, runOptions, isEffortRejection, savedEffort } from '../src/client/reasoning.mjs'
import { attachRefusal, agentRunOptions } from '../src/client/agents.mjs'

// 宿主 /api/studio/person/models（ctx.host.bots.models.list()）#12 实测返回的片段。
const CATALOG = {
  groups: [
    { profile: 'default', provider: 'custom:qwen', api_mode: 'chat_completions', models: ['qwen4-max'], model_meta: { 'qwen4-max': { reasoning: true, reasoning_efforts: ['none', 'low', 'high', 'xhigh'] } } },
    { profile: 'default', provider: 'deepseek', api_mode: 'chat_completions', models: ['deepseek-flash'], model_meta: { 'deepseek-flash': { reasoning: true, reasoning_efforts: ['none', 'low', 'high', 'max'] } } },
    { profile: 'default', provider: 'custom:discovery-api.intern-ai.org.cn', models: ['Sage-S2.1-Flash'], model_meta: { 'Sage-S2.1-Flash': {} } },
    { profile: 'default', provider: 'custom:noreason', models: ['plain'], model_meta: { plain: { reasoning: false } } },
  ],
}

test('reasoning: options come from the host catalog model_meta (provider + model)', () => {
  assert.deepEqual(effortsFor(CATALOG, { provider: 'custom:qwen', model: 'qwen4-max' }), { supported: true, efforts: ['none', 'low', 'high', 'xhigh'], source: 'catalog' })
  assert.deepEqual(effortsFor(CATALOG, { provider: 'deepseek', model: 'deepseek-flash' }).efforts, ['none', 'low', 'high', 'max'])
})

test('reasoning: no meta / unknown model / no catalog falls back to the host default ladder', () => {
  assert.deepEqual(DEFAULT_LADDER, ['low', 'medium', 'high', 'xhigh', 'max'])
  for (const [cat, ref] of [[CATALOG, { provider: 'custom:discovery-api.intern-ai.org.cn', model: 'Sage-S2.1-Flash' }], [CATALOG, { provider: 'x', model: 'y' }], [null, { provider: 'custom:qwen', model: 'qwen4-max' }], [CATALOG, null]]) {
    assert.deepEqual(effortsFor(cat, ref), { supported: true, efforts: DEFAULT_LADDER, source: 'default' })
  }
})

test('reasoning: reasoning === false disables the control and clamps to default', () => {
  const info = effortsFor(CATALOG, { provider: 'custom:noreason', model: 'plain' })
  assert.deepEqual(info, { supported: false, efforts: [], source: 'catalog' })
  assert.equal(clampEffort('high', info), '')
})

test('reasoning: switching to a model that lacks the level resets to 默认', () => {
  const qwen = effortsFor(CATALOG, { provider: 'custom:qwen', model: 'qwen4-max' })
  assert.equal(clampEffort('max', qwen), '', 'qwen4-max 目录里没有 max')
  assert.equal(clampEffort('high', qwen), 'high')
  assert.equal(clampEffort(undefined, qwen), '')
})

test('reasoning: labels match the host Chinese wording', () => {
  assert.deepEqual(['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].map(effortLabel), ['默认', '无', '最小', '低', '中', '高', '超高', 'Max', 'Ultra'])
  for (const v of KNOWN_EFFORTS) assert.ok(effortLabel(v))
})

test('reasoning: saved model without reasoningEffort (old localStorage) is 默认', () => {
  assert.equal(savedEffort({ provider: 'p', model: 'm', apiMode: 'chat_completions' }), '')
  assert.equal(savedEffort({ reasoningEffort: 'max' }), 'max')
  assert.equal(savedEffort({ reasoningEffort: 'bogus' }), '')
})

test('reasoning: runOptions omits reasoning_effort for 默认 and sets it otherwise', () => {
  const model = { provider: 'deepseek', model: 'deepseek-flash', apiMode: 'chat_completions' }
  assert.deepEqual(runOptions({ instructions: 'I', model, effort: '' }), { instructions: 'I', provider: 'deepseek', model: 'deepseek-flash', apiMode: 'chat_completions' })
  assert.equal(runOptions({ instructions: 'I', model, effort: 'max' }).reasoning_effort, 'max')
})

test('reasoning: rejection detection', () => {
  for (const m of ['HTTP 400: bad request', 'Unsupported reasoning_effort: max', 'reasoning effort not supported']) assert.ok(isEffortRejection(new Error(m)), m)
  for (const m of ['network down', 'HTTP 500', 'session busy']) assert.ok(!isEffortRejection(new Error(m)), m)
})

// ---------- send() lifted from src/client/index.mjs ----------
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const start = src.indexOf('  async function send(preset, round) {')
const end = src.indexOf('  // #15: each agent has its own model key (modelKey). #55')
assert.ok(start > 0 && end > start, 'send block not found in src/client/index.mjs')
const block = src.slice(start, end)

function load({ effort = '', runImpl, files = [] } = {}) {
  const calls = { run: [], inputs: [], notify: [], msgs: [], cleared: 0 }
  const state = { id: 'doc-1', running: false, dirty: false, doc: { meta: {} }, model: null, effort, effortInfo: { supported: true, efforts: [...KNOWN_EFFORTS], source: 'catalog' }, attachments: { files }, agent: 'hermes' }
  const live = { run: async (input, opts) => { calls.inputs.push(input); calls.run.push(opts); if (runImpl) return runImpl(opts, calls.run.length) } }
  const ctx = { rpc: { call: async () => ({ session_id: 's-1', instructions: 'INS', created: false }) }, ui: { notify: (m, l) => calls.notify.push({ m, l }) } }
  const input = { value: 'with files' }
  const errText = e => String(e?.message || e).replace(/^Error:\s*/, '').slice(0, 300)
  const attachmentInput = async (text, list) => [{ type: 'text', text }, ...list.map(f => ({ type: 'file', name: f.name }))]
  const fns = new Function('ctx', 'state', 'input', 'connect', 'addMsg', 'setRunning', 'save', 'pickModel', 'errText', 'runOptions', 'isEffortRejection', 'effortLabel', 'attachmentInput', 'clearAttachments', 'attachRefusal', 'agentRunOptions',
    `${block}\nreturn { send }`)(ctx, state, input, async () => live, (role, text) => calls.msgs.push([role, text]), on => { state.running = on }, async () => {}, async () => null, errText, runOptions, isEffortRejection, effortLabel, attachmentInput, () => { calls.cleared++ }, attachRefusal, agentRunOptions)
  return { ...fns, calls, state }
}

test('reasoning/send: 默认 sends no reasoning_effort (#55: the Hermes run is instructions only)', async () => {
  const m = load()
  await m.send('hi')
  assert.equal(m.calls.run.length, 1)
  assert.deepEqual(m.calls.run[0], { instructions: 'INS' })
})

test('reasoning/send: a chosen level is passed to the host run as reasoning_effort', async () => {
  const m = load({ effort: 'max' })
  await m.send('hi')
  assert.equal(m.calls.run.length, 1)
  assert.equal(m.calls.run[0].reasoning_effort, 'max')
})

test('reasoning/send: host rejects the level -> retried once without it, user told, message still sent', async () => {
  const m = load({ effort: 'max', runImpl: (opts, n) => { if (n === 1) throw new Error('HTTP 400: unsupported reasoning_effort "max"') } })
  await m.send('hi')
  assert.equal(m.calls.run.length, 2)
  assert.equal(m.calls.run[0].reasoning_effort, 'max')
  assert.equal('reasoning_effort' in m.calls.run[1], false)
  assert.equal(m.calls.notify.length, 1)
  assert.match(m.calls.notify[0].m, /Max.*已按默认发送/)
  assert.deepEqual(m.calls.msgs.filter(([r]) => r === 'error'), [])
})

test('reasoning/send: unrelated errors are not retried and use the old error path', async () => {
  const m = load({ effort: 'high', runImpl: () => { throw new Error('session busy') } })
  await m.send('hi')
  assert.equal(m.calls.run.length, 1)
  assert.deepEqual(m.calls.msgs.at(-1), ['error', '发送失败：session busy'])
  assert.equal(m.state.running, false)
})

test('reasoning/send: retry that also fails shows the original error path', async () => {
  const m = load({ effort: 'high', runImpl: (opts, n) => { throw new Error(n === 1 ? 'HTTP 400 reasoning' : 'still broken') } })
  await m.send('hi')
  assert.equal(m.calls.run.length, 2)
  assert.deepEqual(m.calls.msgs.at(-1), ['error', '发送失败：still broken'])
})

test('reasoning/send: attachments (#11 content blocks) and the level go out in the same run', async () => {
  const m = load({ effort: 'high', files: [{ name: 'a.png', size: 1 }] })
  await m.send()
  assert.equal(m.calls.run.length, 1)
  assert.equal(m.calls.run[0].reasoning_effort, 'high')
  assert.deepEqual(m.calls.inputs[0], [{ type: 'text', text: 'with files' }, { type: 'file', name: 'a.png' }])
  assert.equal(m.calls.cleared, 1, 'attachments cleared once the run is accepted')
})
