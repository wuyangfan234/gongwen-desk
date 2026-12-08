// #10 「换模型」报 Invalid model picker options：pickModel 传给 ctx.ui.selectModel 的参数必须符合
// ClientModelPickerOptions = { current?: { provider: string, model: string } }，绝不能是字符串。
// The client module needs a DOM and Milkdown, so these tests lift pickModel/resolveApiMode out of the
// source text and run them against a fake ctx whose selectModel applies the host's own validation rule
// (copied from hermes-web-ui's plugin bridge: reject non-object options or a current that is not
// {provider:string, model:string}).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { agentCaps } from '../src/client/agents.mjs'
import { hermesSetModelInput } from '../src/client/hermes-model.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const start = src.indexOf('  async function pickModel() {')
const end = src.indexOf('  // ---------- execution agent (#15) ----------')
assert.ok(start > 0 && end > start, 'pickModel block not found in src/client/index.mjs')
const block = src.slice(start, end)

const errText = e => String(e?.message || e).replace(/^Error:\s*/, '').slice(0, 300)

function hostValidates(options) {
  const c = options === undefined ? {} : options
  if (!c || typeof c !== 'object' || Array.isArray(c)) return false
  if (c.current !== undefined && (!c.current || typeof c.current.provider !== 'string' || typeof c.current.model !== 'string')) return false
  return true
}

const MODELS = {
  object: 'list',
  data: [
    { id: 'qwen/qwen4-max', owned_by: 'custom:qwen', api_mode: 'chat_completions', display_name: 'qwen4-max', responses_supported: true },
    { id: 'gpt-x', owned_by: 'openai-codex', api_mode: 'codex_responses', display_name: 'gpt-x' },
  ],
}

function load({ model = null, pick, list = async () => MODELS, agent = 'hermes', doc = null, syncImpl } = {}) {
  const calls = { select: [], notify: [], stored: null, persisted: 0, synced: [], msgs: [] }
  const state = { model, agent, agentCaps: agentCaps(agent), doc } // 页面 loadAgentState 同样按 agent 查表
  const ctx = {
    ui: {
      selectModel: async options => {
        calls.select.push(options)
        if (!hostValidates(options)) throw new Error('Invalid model picker options')
        return typeof pick === 'function' ? pick(options) : pick
      },
      notify: (message, level) => calls.notify.push({ message, level }),
    },
    host: { models: { list } },
  }
  const localStorage = { setItem: (k, v) => { calls.stored = [k, v] } }
  const fns = new Function('ctx', 'state', 'localStorage', 'showModel', 'MODEL_KEY', 'errText', 'persistModel', 'hermesSetModelInput', 'syncHermesModel', 'addMsg', `${block}\nreturn { pickModel }`)(
    ctx, state, localStorage, () => {}, 'gongwen-desk:model', errText, () => { calls.persisted++ }, hermesSetModelInput,
    async sid => { calls.synced.push([sid, state.model]); if (syncImpl) return syncImpl(sid) }, (role, text) => calls.msgs.push([role, text]))
  return { ...fns, state, calls }
}

test('modelpicker: first pick (no model yet) passes host-valid options, never a string current', async () => {
  const m = load({ pick: { profile: 'default', provider: 'custom:qwen', model: 'qwen4-max', apiMode: 'chat_completions' } })
  const ref = await m.pickModel()
  assert.equal(m.calls.select.length, 1)
  assert.ok(hostValidates(m.calls.select[0]), `options rejected by host rule: ${JSON.stringify(m.calls.select[0])}`)
  assert.equal(m.calls.select[0]?.current, undefined)
  assert.deepEqual(ref, { provider: 'custom:qwen', model: 'qwen4-max' }, '#55 Hermes keeps {provider, model} only')
  assert.deepEqual(m.state.model, ref)
  assert.deepEqual(m.calls.notify, [])
  assert.equal(m.calls.stored, null, '#55 nothing written raw to the old gongwen-desk:model key')
})

test('modelpicker: re-pick sends current as {provider, model} strings', async () => {
  const m = load({ model: { provider: 'custom:qwen', model: 'qwen4-max', apiMode: 'chat_completions' }, pick: null })
  assert.equal(await m.pickModel(), null, 'cancel returns null')
  assert.deepEqual(m.calls.select[0], { current: { provider: 'custom:qwen', model: 'qwen4-max' } })
  assert.deepEqual(m.calls.notify, [], 'cancel is silent')
  assert.equal(m.state.model.model, 'qwen4-max', 'cancel keeps the old model')
})

test('modelpicker/#55: the picker path needs no apiMode any more (that lookup existed for the built-in Ekko only)', async () => {
  assert.doesNotMatch(block, /resolveApiMode|缺少接口模式信息/)
  const m = load({ pick: { provider: 'custom:nope', model: 'ghost' }, list: async () => { throw new Error('boom') } })
  assert.deepEqual(await m.pickModel(), { provider: 'custom:nope', model: 'ghost' }, 'no models.list() round-trip, no apiMode refusal')
  const half = load({ pick: { provider: '', model: 'ghost' } })
  assert.equal(await half.pickModel(), null)
  assert.match(half.calls.notify[0].message, /没有返回完整的模型信息/)
})

test('modelpicker: selectModel reject (already open / load failure) is reported, not silent', async () => {
  const m = load({ pick: () => { throw new Error('A model picker is already open for this plugin view') } })
  assert.equal(await m.pickModel(), null)
  assert.equal(m.calls.notify.length, 1)
  assert.equal(m.calls.notify[0].level, 'error')
  assert.match(m.calls.notify[0].message, /模型选择器打不开/)
  assert.doesNotMatch(m.calls.notify[0].message, /Invalid model picker options/)
})

test('modelpicker: shipped dist/client.mjs no longer passes a string current to selectModel', async () => {
  const dist = await readFile(new URL('../dist/client.mjs', import.meta.url), 'utf8')
  assert.match(dist, /selectModel\(/)
  assert.doesNotMatch(dist, /selectModel\(\{current:[\w$]+\.model\?\.model\|\|""\}\)/)
  assert.doesNotMatch(dist, /缺少接口模式信息/, '#55 the Ekko-only apiMode notice is gone from the shipped bundle')
})

// #18/#55: Hermes uses the host picker (model via session-level setModel); dsh picks from its own catalogue.
test('modelpicker/#18: Hermes opens the host picker; keeps {provider, model} only (no apiMode needed), persisted via persistModel', async () => {
  const m = load({ agent: 'hermes', pick: { provider: 'custom:qwen', model: 'qwen4-max' }, list: async () => ({ data: [] }) })
  assert.deepEqual(await m.pickModel(), { provider: 'custom:qwen', model: 'qwen4-max' })
  assert.equal(m.calls.select.length, 1)
  assert.deepEqual(m.state.model, { provider: 'custom:qwen', model: 'qwen4-max' })
  assert.equal(m.calls.persisted, 1, 'stored through persistModel (keeps the level in the same key)')
  assert.equal(m.calls.stored, null, 'not written raw to the old gongwen-desk:model key')
  assert.equal(m.calls.notify.length, 0, 'no 「缺少接口模式」 error for Hermes')
  assert.deepEqual(m.calls.synced, [], 'no Hermes session bound yet -> setModel deferred to the next send')
})

test('modelpicker/#18: Hermes with a bound session applies the pick at once; a host rejection is shown, the pick stays', async () => {
  const doc = { meta: { agent_sessions: { hermes: 's-h' } } }
  const ok = load({ agent: 'hermes', doc, pick: { provider: 'deepseek', model: 'deepseek-v4-pro' } })
  await ok.pickModel()
  assert.deepEqual(ok.calls.synced, [['s-h', { provider: 'deepseek', model: 'deepseek-v4-pro' }]])
  const bad = load({ agent: 'hermes', doc, pick: { provider: 'deepseek', model: 'deepseek-v4-pro' }, syncImpl: () => { throw new Error('Hermes 换模型失败（宿主 setModel 返回）：{"error":"x"}') } })
  assert.deepEqual(await bad.pickModel(), { provider: 'deepseek', model: 'deepseek-v4-pro' })
  assert.deepEqual(bad.calls.msgs, [['error', 'Hermes 换模型失败（宿主 setModel 返回）：{"error":"x"}']])
})

test('modelpicker/#15: dsh does not open the host picker', async () => {
  const m = load({ agent: 'dsh', pick: { provider: 'x', model: 'y', apiMode: 'chat_completions' } })
  assert.equal(await m.pickModel(), null)
  assert.equal(m.calls.select.length, 0)
})
