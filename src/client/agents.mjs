// #15 执行 Agent：谁来写这段稿。纯函数，便于单测；页面（index.mjs）只负责接线。
//
// #55 唯一执行者是 Hermes（内置 Ekko 已从写作台卸载；拿不到写作台工具时走无工具模式的围栏协议，见 notools.mjs）。
// 各候选的宿主调用形态（宿主 0.8.32 实测，见 docs/CONTRACTS.md「执行 Agent」）：
// - hermes：会话 sessions.create({agent:'hermes'})（宿主记 source=cli）。run 只带 instructions 与可选 reasoning_effort
//   （不带 agent_id/coding_agent_id/apiMode/provider/model）。#18 真宿主实测：模型走会话级 sessions.setModel（原地切换、
//   历史保留），思考等级按 run 传 reasoning_effort（临时覆盖 Hermes 自身配置）；模型目录用宿主 /api/studio/person/models
//   （/api/studio/agents/hermes/models 是 404）。口径见 CONTRACTS「Hermes 的模型与思考等级」，函数在 hermes-model.mjs。
// - dsh：DeepSeek Harness。会话 sessions.create({agent:'dsh', mode:'global'})；run 带 agent_id:'dsh'、
//   mode:'global'、model=目录 id。模型与等级只来自 ctx.host.agents.models('dsh')（/api/studio/agents/dsh/models）。
import { hermesRunOptions, savedHermesModel } from './hermes-model.mjs'
import { becomesBlock } from './attach.mjs'
import { TOOL_NAMES, TOOL_ROLES, TOOL_MISSING_MARK } from '../server/toolnames.mjs'

export const AGENTS = [
  { id: 'hermes', label: 'Hermes', title: 'Hermes：带全部技能、记忆与 MCP（写作台唯一的执行者）。' },
  { id: 'dsh', label: 'dsh', title: 'DeepSeek Harness（宿主编码 Agent dsh），模型与思考等级按它自己的目录。' },
]
export const AGENT_IDS = AGENTS.map(a => a.id)
export const AGENT_KEY = 'gongwen-desk:agent'
export const agentLabel = id => AGENTS.find(a => a.id === id)?.label || String(id)

/** 默认执行者（#55）：新用户、存储里没有或不认识的值都落在这里。 */
export const DEFAULT_AGENT = 'hermes'
/**
 * localStorage 里的 Agent；没有或不认识一律回到 Hermes。#55 老值兼容：存着 'ekko'（内置 Ekko 已卸载）的老用户
 * 也读成 Hermes——只改读出的值，不改写、不清理存储（键 AGENT_KEY 原样保留），不弹窗。
 */
export function savedAgent(raw) {
  const v = typeof raw === 'string' ? raw.trim() : ''
  return AGENT_IDS.includes(v) ? v : DEFAULT_AGENT
}

/**
 * 每个 Agent 的模型存储键。#55 去掉了内置 Ekko 的特例：它用过的旧键 gongwen-desk:model 不再读写，也不删（不清理用户数据）；
 * 不认识的 Agent 按 Hermes 的键。
 */
export const modelKey = agent => `gongwen-desk:model:${AGENT_IDS.includes(agent) ? agent : DEFAULT_AGENT}`

/**
 * dsh 能否真正运行的只读预检路径。宿主 0.8.32 的 dsh 对话运行时要从 dsh 可执行文件往上找到 npm 包
 * @deepseek-ai/dsh；找不到时 run 直接失败（「Unable to locate the installed DSH package」）。而 Agent 目录
 * 的 installed 只看命令在不在——DeepSeek Harness 桌面 App 自带的 dsh 命令就是「已安装但跑不起来」。
 * 这个 GET 走的是同一个查找（422 DSH_CAPABILITY_UNSUPPORTED），所以拿它当预检：只有它成功才列 dsh。
 */
export const DSH_PREFLIGHT_PATH = '/api/coding-agents/dsh/session-presets'

/**
 * dsh 下能否调用写作台工具（get_document / propose_changes）是否已在真宿主验证过。还没有（本机 dsh 跑不起来），
 * 所以为 false：哪怕将来预检通过，dsh 也不进下拉——不许「列表说能用、实际不能用」。在真宿主跑通「读稿 + 提修改
 * + 接受落盘」并补进 docs/evidence 后再改成 true。为 false 时页面不发预检请求。
 */
export const DSH_TOOLS_VERIFIED = false

/** 预检失败的说明（给控件 title 与提示用）；成功返回 ''。 */
export function dshPreflightReason(probe) {
  if (probe && probe.ok) return ''
  const text = String(probe?.error?.message ?? probe?.error ?? '')
  if (/DSH_CAPABILITY_UNSUPPORTED|Unable to locate the installed DSH package/i.test(text)) return '宿主找不到 dsh 的运行包 @deepseek-ai/dsh（本机的 dsh 命令来自 DeepSeek Harness 桌面 App），对话无法运行'
  if (/DSH_DEPENDENCY_UNAVAILABLE|DSH is not installed/i.test(text)) return '宿主报告 dsh 未安装或缺依赖，对话无法运行'
  return `无法确认宿主能运行 dsh（预检失败：${text.replace(/^Error:\s*/, '').slice(0, 120) || '无返回'}）`
}

/**
 * 下拉里能出现哪些 Agent：hermes 恒在（宿主内置运行时，不在 /api/studio/agents 目录里）；
 * dsh 必须在宿主 Agent 目录里、已安装、工具已验证（toolsVerified，默认 DSH_TOOLS_VERIFIED），且运行预检通过
 * （dshProbe = { ok } | { ok:false, error }）。返回 { ids, removed: [{id, reason}] }，removed 写进控件提示。
 */
export function availableAgents(agentList, dshProbe = { ok: true }, toolsVerified = DSH_TOOLS_VERIFIED) {
  const rows = Array.isArray(agentList?.agents) ? agentList.agents : Array.isArray(agentList) ? agentList : null
  const ids = [DEFAULT_AGENT]
  const removed = []
  if (!rows) removed.push({ id: 'dsh', reason: '读不到宿主 Agent 目录' })
  else {
    const row = rows.find(r => r && r.id === 'dsh')
    const why = !row ? '宿主 Agent 目录里没有 dsh' : row.status && row.status.installed === false ? 'dsh 未安装'
      : !toolsVerified ? '还没在真宿主验证 dsh 下能调用写作台工具，先不开放' : dshPreflightReason(dshProbe)
    if (why) removed.push({ id: 'dsh', reason: why })
    else ids.push('dsh')
  }
  return { ids, removed }
}

/**
 * agents.models(id) 的返回 → 可选模型。status 不是 ready 时给出原因；hidden 的模型不列。
 * @returns {{ ok: boolean, reason: string, models: {id: string, name: string, isDefault: boolean, efforts: string[] | null}[] }}
 *   efforts 为 null 表示目录没给该模型列等级。
 */
export function agentModels(catalog) {
  if (!catalog || typeof catalog !== 'object') return { ok: false, reason: '读不到该 Agent 的模型目录', models: [] }
  const status = String(catalog.status || '')
  const rows = Array.isArray(catalog.models) ? catalog.models : []
  const models = rows.filter(m => m && typeof m.id === 'string' && m.id && !m.hidden).map(m => ({
    id: m.id, name: String(m.name || m.id), isDefault: m.isDefault === true,
    efforts: Array.isArray(m.reasoningEfforts) ? [...new Set(m.reasoningEfforts.filter(v => typeof v === 'string' && v))] : null,
  }))
  if (status && status !== 'ready') return { ok: false, reason: catalog.message ? `${status}：${catalog.message}` : `模型目录状态 ${status}`, models }
  if (!models.length) return { ok: false, reason: '模型目录为空', models }
  return { ok: true, reason: '', models }
}

/** 实际会运行的模型：选中的 id 不在目录里时回到目录默认（isDefault，没有则第一个）。'' 表示用目录默认。 */
export function clampAgentModel(id, models) {
  const v = typeof id === 'string' ? id : ''
  return v && models.some(m => m.id === v) ? v : ''
}
export const defaultAgentModel = models => models.find(m => m.isDefault) || models[0] || null

/**
 * dsh 某模型的等级：只认目录的 reasoningEfforts；目录没列 → 不支持（控件禁用，按默认运行），
 * 不套用宿主的默认阶梯。modelId 为 '' 时按目录默认模型算。
 */
export function agentEffortsFor(models, modelId) {
  const m = (modelId && models.find(x => x.id === modelId)) || defaultAgentModel(models)
  if (!m || !m.efforts || !m.efforts.length) return { supported: false, efforts: [], source: 'agent' }
  return { supported: true, efforts: [...m.efforts], source: 'agent' }
}

/**
 * 对话栏模型 / 思考等级控件的能力开关，按执行 Agent 查表（页面存进 state.agentCaps，控件与 run 参数都只看它）。
 * - pickModel：能否换模型；effort：能否选思考等级；modelSource：'host'＝宿主「换模型」选择器，'agent'＝Agent 自己的模型目录下拉。
 * - offReason：开关关着时控件悬停提示的原因。
 * - modelRequired：发送前必须先选模型；现有 Agent 都为 false（不选即用该 Agent 默认模型，思考等级也不必等选完模型）。
 * Hermes 两项 #18 真宿主验证后打开（docs/CONTRACTS.md「Hermes 的模型与思考等级」）。
 */
export const AGENT_CAPS = Object.freeze({
  hermes: Object.freeze({ pickModel: true, effort: true, modelSource: 'host', modelRequired: false, offReason: '' }),
  dsh: Object.freeze({ pickModel: true, effort: true, modelSource: 'agent', modelRequired: false, offReason: '' }),
})
export const agentCaps = (agent, table = AGENT_CAPS) => table[agent] || table[DEFAULT_AGENT]

/**
 * 发给 live.run 的选项。
 * - hermes：hermes-model.mjs 的 hermesRunOptions：只有 instructions，等级开关打开且等级在 efforts（当前模型目录）里时
 *   才带 reasoning_effort。provider/model/apiMode 永不进 run（宿主 cli 运行以会话记录的模型为准，模型走 setModel）。
 * - dsh：agent_id:'dsh'、mode:'global'；选了模型才带 model（目录 id）；选了等级才带 reasoning_effort。
 */
export function agentRunOptions(agent, { instructions, model, effort, efforts, caps = agentCaps(agent) }) {
  if (agent === 'hermes') return hermesRunOptions({ instructions, effort: caps.effort ? effort : '', efforts })
  if (agent === 'dsh') {
    const opts = { instructions, agent_id: 'dsh', mode: 'global' }
    if (model?.id) opts.model = model.id
    if (effort) opts.reasoning_effort = effort
    return opts
  }
  throw new Error(`agentRunOptions 只用于 hermes/dsh，收到 ${agent}`)
}

/** Hermes/dsh 的模型存储值 → 状态；不完整一律视为「用默认」。Hermes 为 {provider, model}（等级另读），开关关着时忽略。 */
export function savedAgentModel(agent, saved, caps = agentCaps(agent)) {
  if (agent === 'hermes') {
    const m = caps.pickModel ? savedHermesModel(saved) : null
    return m ? { provider: m.provider, model: m.model } : null
  }
  if (agent === 'dsh') return typeof saved?.id === 'string' && saved.id ? { id: saved.id } : null
  return null
}

/** Hermes 能力开关关着时的思考等级信息（见 AGENT_CAPS）。 */
export const HERMES_EFFORT_INFO = Object.freeze({ supported: false, efforts: [], source: 'hermes' })

/** 宿主读会话报「会话已不存在」（被用户在 Studio 删了）：GET 会话 404 Session/Conversation not found。 */
export function isSessionGone(err) {
  return /Session not found|Conversation not found|\b404\b/i.test(String(err?.message ?? err ?? ''))
}

/**
 * 附件：哪些 Agent 收得到内容块附件（图片块 / file 块），见 docs/CONTRACTS.md「执行 Agent」的「附件」。
 * - Hermes：#44 真宿主复验（2026-12-03，qwen4-max 与 kiro/claude-opus-5.5 都读出图里的 ZQ-8842，qwen4-max 读出 .txt 里的
 *   TX-3307）后加入；#11 当时（k3.1-pro）图片被静默丢弃的结论已过期。
 * - dsh：没验证过，仍拦。
 * 不在表里的 Agent 只拦「会变成内容块」的那些（判据只有一处：attach.mjs 的 becomesBlock＝图片、.txt/.md、超 1.4MB 的办公文档）；
 * ≤1.4MB 的办公文档走 doc.attach 转成 origin/ 下的 .md，运行输入是纯文字 + .md 路径，任何 Agent 都读得到，不拦。
 */
export const ATTACH_AGENTS = ['hermes']

/**
 * #44 追加：一轮跑完却没拿到写作台工具（#43：Hermes 执行进程插件发现超时，同一进程重发无效）。
 * 判据两条同时成立：这一轮 tool.started 里没有名字含写作台工具片段（document / changes / local）的，
 * 且回复里有兜底话术的开头 TOOL_MISSING_MARK。#55 对任何 Agent 都判（不再有「切过去就有工具」的豁免）。
 */
export const DESK_TOOL_FRAGS = [TOOL_NAMES.get, TOOL_NAMES.propose, TOOL_NAMES.search].map(n => TOOL_ROLES[n].frag)
export const isDeskTool = name => DESK_TOOL_FRAGS.some(f => String(name || '').includes(f))
/** #53 交核实清单工具（名字含 review）：核实这一轮调没调过它，决定「没交清单」的说法（只回了文字 / 交了但被拒）。 */
export const isReviewTool = name => String(name || '').includes(TOOL_ROLES[TOOL_NAMES.review].frag)
export const toolMissingRound = ({ deskTools = 0, reply = '' }) => !deskTools && String(reply).includes(TOOL_MISSING_MARK)
/** 这批附件里在该 Agent 下会被静默丢弃的那些（Hermes 恒为空）。 */
export const blockedAttachments = (agent, files = []) => (ATTACH_AGENTS.includes(agent) ? [] : files.filter(becomesBlock))
/** 为什么拦（只说原因，不让用户自己去下拉里切 Agent）；不用拦时为 ''。 */
export function attachRefusal(agent, files = []) {
  const blocked = blockedAttachments(agent, files)
  if (!blocked.length) return ''
  const label = agentLabel(agent)
  return `${blocked.map(f => `「${f.name}」`).join('')}在执行 Agent「${label}」下会被静默丢弃：图片、文本文件和超过 1.4MB 的办公文档是作为内容块发出的，${label} 收不到（模型看不到内容）。`
}
