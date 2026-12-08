// #18 Hermes：模型走会话级 sessions.setModel，思考等级走 run 的 reasoning_effort
// （docs/CONTRACTS.md「Hermes 的模型与思考等级」）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { hermesSetModelInput, hermesRunOptions, savedHermesModel } from '../src/client/hermes-model.mjs'
import { runOptions } from '../src/client/reasoning.mjs'

test('#18 hermes: setModel input is exactly {provider, model}; no reasoning_effort / apiMode', () => {
  const pick = { provider: 'custom:relay-jp', model: 'claude/claude-haiku-5-5', apiMode: 'anthropic_messages', reasoningEffort: 'high', reasoning_effort: 'high' }
  // 宿主 /model 遇到 reasoning_effort 会把会话等级置空，Hermes 不认 apiMode：这两个都不许带。
  assert.deepEqual(hermesSetModelInput(pick), { provider: 'custom:relay-jp', model: 'claude/claude-haiku-5-5' })
  assert.deepEqual(hermesSetModelInput({ provider: ' kimi-coding ', model: ' k3.1-pro ' }), { provider: 'kimi-coding', model: 'k3.1-pro' })
  for (const bad of [null, {}, { provider: 'p' }, { model: 'm' }, { provider: ' ', model: 'm' }]) {
    assert.throws(() => hermesSetModelInput(bad), /provider 与 model/)
  }
})

test('#18 hermes: effort travels as run option reasoning_effort; model never does', () => {
  const efforts = ['none', 'low', 'high', 'max']
  assert.deepEqual(hermesRunOptions({ instructions: 'I', effort: 'max', efforts }), { instructions: 'I', reasoning_effort: 'max' })
  assert.deepEqual(hermesRunOptions({ instructions: 'I', effort: 'none', efforts }), { instructions: 'I', reasoning_effort: 'none' })
  const opts = hermesRunOptions({ instructions: 'I', effort: 'high', efforts, model: { provider: 'p', model: 'm', apiMode: 'x' } })
  for (const k of ['provider', 'model', 'apiMode', 'api_mode', 'reasoningEffort', 'agent_id', 'mode']) {
    assert.equal(k in opts, false, `hermes run must not carry ${k}; model goes through sessions.setModel`)
  }
})

test('#18 hermes: 「默认」 or an effort outside the model catalogue sends no reasoning_effort', () => {
  // 不发＝落回 Hermes 自身配置（~/.hermes/config.yaml agent.reasoning_effort）。
  for (const effort of ['', '  ', undefined, null]) {
    assert.deepEqual(hermesRunOptions({ instructions: 'I', effort, efforts: ['low', 'max'] }), { instructions: 'I' })
  }
  assert.deepEqual(hermesRunOptions({ instructions: 'I', effort: 'none', efforts: ['low', 'high', 'max'] }), { instructions: 'I' })
  assert.deepEqual(hermesRunOptions({ instructions: 'I', effort: 'high', efforts: undefined }), { instructions: 'I' })
  assert.equal('reasoning_effort' in hermesRunOptions({ instructions: 'I', effort: 'max', efforts: [] }), false)
})

test('#18 hermes: saved selection (gongwen-desk:model:hermes) parses to {provider, model, reasoningEffort?}', () => {
  assert.deepEqual(savedHermesModel({ provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'max' }), { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'max' })
  assert.deepEqual(savedHermesModel({ provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: '' }), { provider: 'deepseek', model: 'deepseek-v4-pro' })
  for (const bad of [null, undefined, 'x', {}, { provider: 'p' }, { model: 'm' }, { id: 'dsh-model' }]) assert.equal(savedHermesModel(bad), null)
})

test('#18 builtin Ekko run options unchanged by the hermes helpers', () => {
  const model = { provider: 'custom:qwen', model: 'qwen4-max', apiMode: 'chat_completions' }
  assert.deepEqual(runOptions({ instructions: 'I', model, effort: 'high' }), { instructions: 'I', provider: 'custom:qwen', model: 'qwen4-max', apiMode: 'chat_completions', reasoning_effort: 'high' })
})
