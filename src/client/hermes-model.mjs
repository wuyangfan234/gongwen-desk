// #18 Hermes 的模型与思考等级（纯函数；页面接线待 #13 合并后另行派发）。
// 真宿主实测（docs/CONTRACTS.md「Hermes 的模型与思考等级」、docs/evidence/todo18-*）：
// - 模型：会话级 ctx.host.sessions.setModel(sessionId, {provider, model})。宿主通知 Hermes 原地 switch_model，
//   session_id 不变、历史保留。run 里的 provider/model 不用：宿主以会话记录的模型为准（只有 one_shot_model 才优先 run 参数）。
// - 思考等级：按 run 传 reasoning_effort（宿主 run 的通用字段）。宿主 cli 运行取 run.reasoning_effort ?? 会话记录，
//   交给 Hermes bridge；bridge 在本次 run 临时覆盖 session.agent.reasoning_config，跑完还原。
//   不传时落回 Hermes 自身配置（~/.hermes/config.yaml 的 agent.reasoning_effort）。
// - 宿主 /model 只认 model/provider/apiMode，body 里的 reasoning_effort 被忽略，且会把会话记录的等级置空；
//   Hermes 不认 apiMode（宿主对 hermes 一律置空）。所以 setModel 入参只有 provider 与 model。

/** Hermes 换模型时传给 ctx.host.sessions.setModel 的第二个参数。model 为页面模型选择 `{provider, model}`。 */
export function hermesSetModelInput(model) {
  const provider = typeof model?.provider === 'string' ? model.provider.trim() : ''
  const id = typeof model?.model === 'string' ? model.model.trim() : ''
  if (!provider || !id) throw new Error('Hermes 换模型需要 provider 与 model')
  return { provider, model: id }
}

/**
 * Hermes 的 run 选项：只有 instructions，选了等级才带 reasoning_effort。
 * efforts 为当前模型目录里的 reasoning_efforts（/api/studio/person/models 的 model_meta）。等级为空（「默认」）
 * 或不在目录里时不发，落回 Hermes 自身配置。模型永远不进 run 选项（走 setModel）。
 */
export function hermesRunOptions({ instructions, effort, efforts }) {
  const opts = { instructions }
  const e = typeof effort === 'string' ? effort.trim() : ''
  if (e && Array.isArray(efforts) && efforts.includes(e)) opts.reasoning_effort = e
  return opts
}

/** localStorage `gongwen-desk:model:hermes` 的值 → `{provider, model, reasoningEffort?}`；不完整一律视为「默认」(null)。 */
export function savedHermesModel(saved) {
  const provider = typeof saved?.provider === 'string' ? saved.provider.trim() : ''
  const model = typeof saved?.model === 'string' ? saved.model.trim() : ''
  if (!provider || !model) return null
  const out = { provider, model }
  const e = typeof saved.reasoningEffort === 'string' ? saved.reasoningEffort.trim() : ''
  if (e) out.reasoningEffort = e
  return out
}
