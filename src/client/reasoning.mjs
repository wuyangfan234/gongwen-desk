// 思考等级（reasoning_effort）：选项裁剪、标签、发送参数与被拒降级判定。纯函数，便于单测。
//
// 等级来源：宿主模型目录 ctx.host.bots.models.list()（/api/studio/person/models）按 provider 分组，
// 每组 model_meta[model] = { reasoning?: boolean, reasoning_efforts?: string[] }。这是宿主主聊天
// 选择器用的同一份目录。目录里没有该模型、或该模型 meta 为空时，沿用宿主的默认阶梯
// DEFAULT_LADDER；reasoning === false 表示模型不支持思考，控件禁用。
// （#12 实测：agents.models('ekko-agent') 404；models.list() 行没有任何等级字段。）

/** 宿主已知的全部等级值（宿主前端 model-reasoning-effort 模块）。 */
export const KNOWN_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'enabled']
/** 宿主在模型没有 meta 时用的默认阶梯。 */
export const DEFAULT_LADDER = ['low', 'medium', 'high', 'xhigh', 'max']
/** 与宿主中文文案一致；'' 表示「默认」= 不传 reasoning_effort。off 来自 dsh 目录（#15）。 */
export const EFFORT_LABEL = { '': '默认', none: '无', off: '关闭', minimal: '最小', low: '低', medium: '中', high: '高', xhigh: '超高', max: 'Max', ultra: 'Ultra', enabled: '开启' }

export const effortLabel = v => EFFORT_LABEL[v] ?? String(v)

const groupsOf = catalog => (Array.isArray(catalog?.groups) ? catalog.groups : Array.isArray(catalog) ? catalog : [])

/**
 * 从宿主目录找某模型的等级能力。
 * @returns {{ supported: boolean, efforts: string[], source: 'catalog' | 'default' }}
 *   supported=false：模型明确不支持思考（reasoning === false）；efforts 为可选等级（不含「默认」）。
 */
export function effortsFor(catalog, ref) {
  const provider = String(ref?.provider || '')
  const model = String(ref?.model || '')
  if (!provider || !model) return { supported: true, efforts: [...DEFAULT_LADDER], source: 'default' }
  const groups = groupsOf(catalog).filter(g => g && g.provider === provider)
  const preferred = ref?.profile ? [...groups.filter(g => g.profile === ref.profile), ...groups.filter(g => g.profile !== ref.profile)] : groups
  for (const g of preferred) {
    const meta = g?.model_meta && typeof g.model_meta === 'object' ? g.model_meta[model] : undefined
    if (!meta || typeof meta !== 'object') continue
    if (meta.reasoning === false) return { supported: false, efforts: [], source: 'catalog' }
    const list = Array.isArray(meta.reasoning_efforts) ? meta.reasoning_efforts.filter(v => typeof v === 'string' && v) : []
    if (list.length) return { supported: true, efforts: [...new Set(list)], source: 'catalog' }
  }
  return { supported: true, efforts: [...DEFAULT_LADDER], source: 'default' }
}

/** 当前等级不在可选范围（或模型不支持思考）时回到默认 ''。 */
export function clampEffort(effort, info) {
  const v = typeof effort === 'string' ? effort : ''
  if (!v || !info?.supported) return ''
  return info.efforts.includes(v) ? v : ''
}

/**
 * 宿主自带运行时的 live.run 选项（provider + model + apiMode）；默认（''）时不带 reasoning_effort。
 * #55 起页面不再调用它（唯一执行者 Hermes 走 agents.mjs agentRunOptions）；保留导出只为旧用例与对照。
 */
export function runOptions({ instructions, model, effort }) {
  const opts = { instructions, provider: model.provider, model: model.model, apiMode: model.apiMode }
  if (effort) opts.reasoning_effort = effort
  return opts
}

/** run 抛出的错误是否像「等级不被接受」——是则去掉 reasoning_effort 重试一次。 */
export function isEffortRejection(err) {
  const s = String(err?.message ?? err ?? '')
  return /reasoning|effort|unsupported|not supported|\b400\b|思考/i.test(s)
}

/** localStorage 里的旧值可能没有 reasoningEffort：视为默认。 */
export function savedEffort(saved) {
  const v = saved?.reasoningEffort
  return typeof v === 'string' && KNOWN_EFFORTS.includes(v) ? v : ''
}
