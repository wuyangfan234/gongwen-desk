// #21 角色与模型分工的页面侧纯函数（设计文档 §5）。页面（index.mjs）只接线；这里便于单测。
//
// - 对话栏顶部显示「当前角色 · 模型」；点开宿主模型选择器换模型后选「仅本次 / 本稿都用」。
// - 角色的模型由服务端 role.resolve / chat.prepare 解析（全局 roles.yaml → 本稿 overrides.roles → 仅本次）；
//   模型留空 = 跟随对话栏所选（本机记忆，#12/#15/#18 原路径不变）。
// - 换模型复用已证实的路径：Hermes 走 sessions.setModel（#55 起唯一执行者）；dsh 走 run 的 model；
//   思考等级随 run 发 reasoning_effort（见 docs/CONTRACTS.md「Hermes 的模型与思考等级」）。
// - 主模型报错或空回复：改用 fallback 重试一次，界面标「已改用备用模型」，这一轮 by.model 记为备用模型。
import { DEFAULT_LADDER, KNOWN_EFFORTS } from './reasoning.mjs'

export const ROLE_IDS = ['draft', 'verify', 'polish', 'convert', 'extract', 'outline', 'utility']
export const ROLE_LABEL = { draft: '起草', verify: '核实', polish: '润色', convert: '格式转换', extract: '提取预设', outline: 'PPT 逐页稿', utility: '标题摘要' }
export const SESSION_ROLES = ['draft', 'verify', 'polish']
export const LAYER_LABEL = { builtin: '内置默认', global: '全局', preset: '文体预设', doc: '本稿', oneshot: '仅本次' }
export const CHANNEL_LABEL = { session: '会话', oneshot: '一次性' }
export const PERMISSION_LABEL = { read: '只读', propose: '可提修改', none: '无工具' }
export const ROLE_EFFORTS = [...KNOWN_EFFORTS, 'off']

/** 阶段 → 当前角色（与服务端 roles.mjs roleForStage 一致）。 */
export const roleForStage = stage => (stage === 'verify' ? 'verify' : stage === 'polish' ? 'polish' : 'draft')

const s = v => (typeof v === 'string' ? v.trim() : '')

/** 角色配置的模型 {provider, model} → 该 Agent 的页面模型状态；未配置返回 null（跟随对话栏）。 */
export function roleModelFor(agent, ref) {
  const provider = s(ref?.provider)
  const model = s(ref?.model)
  if (!model || (agent !== 'dsh' && !provider)) return null
  if (agent === 'dsh') return { id: model }
  return { provider, model }
}

/** 页面模型状态 → by 用的 {provider, model}（dsh 只有目录 id）。 */
export function modelOfState(agent, model) {
  if (!model) return { provider: '', model: '' }
  if (agent === 'dsh') return { provider: '', model: s(model.id) }
  return { provider: s(model.provider), model: s(model.model) }
}

/** chat.prepare 的 by：本轮实际使用的角色、Agent 与模型。 */
export function runBy(roleId, agent, model) {
  const m = modelOfState(agent, model)
  return { role: roleId || 'draft', agent, provider: m.provider, model: m.model }
}

/** 角色配置里影响页面的部分（Agent/模型/思考/备用）的签名；变了就要重新套用。 */
export function roleSig(role) {
  if (!role) return ''
  return JSON.stringify([role.role, role.agent, role.model?.provider, role.model?.model, role.model?.reasoning_effort, role.fallback?.provider, role.fallback?.model])
}

/**
 * 备用模型：角色配置了 fallback、且与当前正在用的模型不同，才返回 {provider, model}；否则 null。
 * 备用模型与主模型同属一个 Agent（换 Agent 要换会话，不在一次重试里做）。
 */
export function fallbackFor(role, agent, current) {
  const ref = roleModelFor(agent, role?.fallback)
  if (!ref) return null
  const cur = modelOfState(agent, current)
  const want = modelOfState(agent, ref)
  if (cur.model === want.model && (agent === 'dsh' || cur.provider === want.provider)) return null
  return ref
}

/** 空回复：运行结束时既没有输出文字、流式也没出过字，又没调用过任何工具。 */
export function isEmptyReply({ output = '', streamed = '', tools = 0 } = {}) {
  return !String(output || '').trim() && !String(streamed || '').trim() && !tools
}

/** 对话栏「当前角色 · 模型」的文字与悬停提示。 */
export function roleBadge(role, { agent, model, oneShot = false, fellBack = false, agentName = '' } = {}) {
  const label = role?.label || ROLE_LABEL[role?.role] || '起草'
  const m = modelOfState(agent, model).model
  const name = m || (agent === 'hermes' ? 'Hermes 默认' : agent === 'dsh' ? 'dsh 默认' : '未选模型')
  const configured = Boolean(role?.model?.model)
  const layer = oneShot ? 'oneshot' : configured ? role.sources?.model || 'global' : ''
  const tag = fellBack ? '已改用备用模型' : layer ? LAYER_LABEL[layer] || layer : '跟随对话栏'
  const fb = !role?.fallback?.model ? '；未配备用模型'
    : fallbackFor(role, agent, model) || fellBack ? `；备用模型：${role.fallback.model}` : `；备用模型「${role.fallback.model}」与当前模型相同，不会回退`
  const title = `当前角色「${label}」· ${agentName || agent} · ${name}（${fellBack ? '主模型失败，本轮已改用备用模型' : layer ? `模型来自${LAYER_LABEL[layer] || layer}` : '角色没配模型，跟随对话栏所选'}${fb}）· 点击换模型，${configured ? '可选「仅本次」或「本稿都用」' : '选定即记为本稿所用（本稿都用）'}`
  return { text: `${label} · ${name}`, tag, title, layer: fellBack ? 'fallback' : layer || 'chat' }
}

/** 宿主 /api/studio/person/models 目录 → 可选模型列表（按 provider+model 去重，profile=default 的组优先）。 */
export function catalogModels(catalog) {
  const groups = Array.isArray(catalog?.groups) ? catalog.groups : Array.isArray(catalog) ? catalog : []
  const ordered = [...groups.filter(g => g?.profile === 'default'), ...groups.filter(g => g?.profile !== 'default')]
  const out = []
  const seen = new Set()
  for (const g of ordered) {
    const provider = s(g?.provider)
    if (!provider) continue
    const names = Array.isArray(g.models) ? g.models : []
    for (const raw of names) {
      const model = s(typeof raw === 'string' ? raw : raw?.id || raw?.model)
      if (!model || seen.has(`${provider}\u0001${model}`)) continue
      seen.add(`${provider}\u0001${model}`)
      const meta = g.model_meta && typeof g.model_meta === 'object' ? g.model_meta[model] : null
      const efforts = meta?.reasoning === false ? [] : Array.isArray(meta?.reasoning_efforts) && meta.reasoning_efforts.length ? [...new Set(meta.reasoning_efforts.filter(v => typeof v === 'string' && v))] : [...DEFAULT_LADDER]
      out.push({ provider, model, label: `${model}（${s(g.label) || provider}）`, apiMode: s(g.api_mode), efforts, reasoning: meta?.reasoning !== false, profile: s(g.profile) })
    }
  }
  return out
}

export const modelValue = ref => (ref?.model ? `${s(ref.provider)}\u0001${s(ref.model)}` : '')
export function parseModelValue(v) {
  const [provider = '', model = ''] = String(v || '').split('\u0001')
  return { provider, model }
}

/**
 * 设置页保存前的页面侧检查（宿主目录能不能跑这个组合），返回中文问题列表。服务端另查通道/权限等组合。
 * catalog：catalogModels 输出；dsh：dsh 自己目录的模型 [{id, efforts}]（agents.mjs agentModels）；agentIds：可用 Agent。
 */
export function rowProblems(row, { catalog = [], dsh = [], agentIds = ['hermes'] } = {}) {
  const out = []
  const label = ROLE_LABEL[row.id] || row.id
  if (!agentIds.includes(row.agent)) out.push(`「${label}」选的 Agent「${row.agent}」现在宿主里用不了`)
  const check = (ref, what) => {
    if (!ref?.model) return null
    if (row.agent === 'dsh') {
      const hit = dsh.find(m => m.id === ref.model)
      if (!hit) out.push(`「${label}」的${what}「${ref.model}」不在 dsh 的模型目录里`)
      return hit ? { efforts: hit.efforts || [] } : null
    }
    const hit = catalog.find(m => m.provider === ref.provider && m.model === ref.model)
    if (!hit) { out.push(`「${label}」的${what}「${ref.model}」（${ref.provider}）不在宿主模型目录里`); return null }
    return hit
  }
  const main = check(row.model, '模型')
  check(row.fallback, '备用模型')
  const e = s(row.model?.reasoning_effort)
  if (e && !row.model?.model) out.push(`「${label}」没选模型时思考强度只能是默认`)
  else if (e && main && !main.efforts.includes(e)) out.push(`「${label}」的模型「${row.model.model}」不支持思考强度「${e}」`)
  if (row.fallback?.model && row.model?.model && row.fallback.model === row.model.model && s(row.fallback.provider) === s(row.model.provider)) out.push(`「${label}」的备用模型和主模型相同，起不到回退作用`)
  return out
}

/**
 * #30 设置页「以后都用」：对话栏记住的模型（本机记忆 modelKey(agent) 的原文）→ 角色可写的模型值。
 * 只认目录里有的（list 为 modelsFor(agent) 的结果）；dsh 存的是 {id}。读不到、解析失败、目录里没有一律 null。
 */
export function rememberedModel(raw, agent, list = []) {
  let v = null
  try { v = JSON.parse(raw || 'null') } catch { return null }
  if (!v || typeof v !== 'object') return null
  const want = agent === 'dsh' ? { provider: '', model: s(v.id) } : { provider: s(v.provider), model: s(v.model) }
  if (!want.model) return null
  const hit = (Array.isArray(list) ? list : []).find(m => s(m.model) === want.model && (agent === 'dsh' || s(m.provider) === want.provider))
  if (!hit) return null
  const effort = s(v.reasoningEffort)
  const efforts = Array.isArray(hit.efforts) ? hit.efforts : []
  return { provider: want.provider, model: want.model, reasoning_effort: effort && efforts.includes(effort) ? effort : '' }
}
