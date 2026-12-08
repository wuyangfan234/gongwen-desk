// #21 第 2 期 A：角色与模型分工（设计文档 §5）。
//
// 稿件仓库根的 roles.yaml 定义七个内置角色：谁来做（agent）、用哪个模型（model）、走哪条通道（channel）、
// 能做什么（permission）、主模型失败时换谁（fallback）、角色说明文件（instructions，指向 roles/*.md）。
// 最终生效值按「全局 roles.yaml → 文体预设 preset.yaml 的 roles → 本稿 meta.yaml 的 overrides.roles → 单次临时指定」
// 逐层覆盖（§5.3），resolveRole 是纯函数，返回每个字段来自哪一层。
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import YAML from 'yaml'

export const ROLES_FILE = 'roles.yaml'
export const ROLES_DIR = 'roles'
export const ROLE_IDS = ['draft', 'verify', 'polish', 'convert', 'extract', 'outline', 'utility']
export const ROLE_LABEL = { draft: '起草', verify: '核实', polish: '润色', convert: '格式转换', extract: '提取预设', outline: 'PPT 逐页稿', utility: '标题摘要' }
/** 在对话里进行的角色：只能走会话通道（一次性调用无工具、无上下文，提不了修改）。 */
export const SESSION_ROLES = ['draft', 'verify', 'polish']
export const CHANNELS = ['session', 'oneshot']
export const PERMISSIONS = ['read', 'propose', 'none']
export const ROLE_AGENTS = ['hermes', 'dsh']
/**
 * #55 老值兼容：内置 Ekko 已从写作台卸载。roles.yaml / 预设 / 本稿覆盖里写着 ekko（或宿主目录名 ekko-agent）的，
 * 读出时按 hermes 运行并在 problems 里明说；不改用户的文件。保存（saveRoles）时同一条 problem 让整批不写。
 */
export const RETIRED_AGENTS = ['ekko', 'ekko-agent']
export const retiredAgentText = (label, raw, layer = 'global') => `「${label}」的 Agent 写的是 ${String(raw).slice(0, 40)}：内置 Ekko 已从写作台卸载，本次按 Hermes 运行；${layerLabel(layer)}没有改动${layer === 'global' ? '，到设置页「模型分工」保存一次即写成 hermes' : '，改成 hermes 或删掉这项即可'}`
/** 宿主已知等级（与前端 reasoning.mjs KNOWN_EFFORTS 一致）加 dsh 目录的 off；'' 表示默认（不发）。 */
export const ROLE_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'enabled', 'off']
/** 覆盖层次，低 → 高。builtin 只在 roles.yaml 缺了某角色或某字段不合法时出现。 */
export const LAYERS = ['builtin', 'global', 'preset', 'doc', 'oneshot']
/** 本稿（doc）与单次（oneshot）两层只能改这些字段；通道、权限、指令文件只在全局与文体预设里定。 */
export const DOC_FIELDS = ['agent', 'model', 'fallback']

const ROLE_NOTE = {
  draft: '你是公文起草者，按文体骨架写正文；所有改动通过「修改」提交，由用户逐条决定。',
  verify: '你是核实者，只列出问题清单与出处，不改稿。',
  polish: '你是润色者，在不改变事实、数字、人名的前提下改进语言；所有改动通过「修改」提交。',
  convert: '你负责格式转换：把旧文档清洗成规范 Markdown，表格与正文、提纲与正文互转。',
  extract: '你负责从范文中提取文体预设：骨架、硬规则候选、标题句式，并注明依据出自哪篇哪段。',
  outline: '你负责把正文转成 PPT 逐页稿：每页标题与要点。',
  utility: '你负责标题、摘要与归档属性这类短输出。',
}

const emptyModel = () => ({ provider: '', model: '', reasoning_effort: '' })
const emptyFallback = () => ({ provider: '', model: '' })

/** 内置默认值。模型留空 = 「跟随对话栏所选」（对话栏的模型选择器 / 本机记忆），设置页填上后才由角色决定。 */
export function builtinRole(id) {
  const session = SESSION_ROLES.includes(id)
  return {
    agent: 'hermes', model: emptyModel(), channel: session ? 'session' : 'oneshot',
    permission: id === 'verify' ? 'read' : session ? 'propose' : 'none',
    fallback: emptyFallback(), instructions: `${ROLES_DIR}/${id}.md`,
  }
}
export const builtinRoles = () => Object.fromEntries(ROLE_IDS.map(id => [id, builtinRole(id)]))

/** 阶段 → 当前角色：起草（含新建、已定稿）、核实、润色。 */
export function roleForStage(stage) {
  return stage === 'verify' ? 'verify' : stage === 'polish' ? 'polish' : 'draft'
}

const str = v => (typeof v === 'string' ? v.trim() : '')
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * 校验一个角色条目（全局或上层覆盖），返回 { value, problems }：value 只含合法字段（不合法的字段丢掉、由下层补），
 * problems 是给人看的中文说明。`layer` 决定哪些字段可写。
 */
export function checkRole(id, raw, layer = 'global') {
  const problems = []
  const value = {}
  if (raw === undefined || raw === null) return { value, problems }
  const label = ROLE_LABEL[id] || id
  if (!isObj(raw)) return { value, problems: [`「${label}」的配置应是一组键值，已忽略`] }
  const restricted = layer === 'doc' || layer === 'oneshot'
  if (restricted) for (const key of ['channel', 'permission', 'instructions']) if (raw[key] !== undefined) problems.push(`「${label}」的 ${key} 只能在全局 roles.yaml 里改，${layerLabel(layer)}的这项设置已忽略`)
  if (raw.agent !== undefined) {
    const a = str(raw.agent)
    if (ROLE_AGENTS.includes(a)) value.agent = a
    else if (RETIRED_AGENTS.includes(a)) { value.agent = 'hermes'; problems.push(retiredAgentText(label, raw.agent, layer)) }
    else problems.push(`「${label}」的 Agent「${String(raw.agent).slice(0, 40)}」不认识，可选 ${ROLE_AGENTS.join('/')}`)
  }
  if (raw.model !== undefined) {
    if (!isObj(raw.model)) problems.push(`「${label}」的 model 应写成 {provider, model, reasoning_effort}`)
    else {
      const provider = str(raw.model.provider)
      const model = str(raw.model.model)
      if (Boolean(provider) !== Boolean(model)) problems.push(`「${label}」的模型要同时填提供商和模型名（现在只填了${provider ? '提供商' : '模型名'}）`)
      else if (provider || ('provider' in raw.model && 'model' in raw.model)) { value.model = { provider, model } }
      if (raw.model.reasoning_effort !== undefined && raw.model.reasoning_effort !== null) {
        const e = str(raw.model.reasoning_effort)
        if (e && !ROLE_EFFORTS.includes(e)) problems.push(`「${label}」的思考强度「${e}」不认识，可选 ${ROLE_EFFORTS.join('/')} 或留空（默认）`)
        else value.effort = e
      } else if (value.model) value.effort = ''
    }
  }
  if (raw.fallback !== undefined && raw.fallback !== null) {
    if (!isObj(raw.fallback)) problems.push(`「${label}」的 fallback 应写成 {provider, model}`)
    else {
      const provider = str(raw.fallback.provider)
      const model = str(raw.fallback.model)
      if (Boolean(provider) !== Boolean(model)) problems.push(`「${label}」的备用模型要同时填提供商和模型名`)
      else value.fallback = { provider, model }
    }
  }
  if (!restricted) {
    if (raw.channel !== undefined) {
      const c = str(raw.channel)
      if (!CHANNELS.includes(c)) problems.push(`「${label}」的通道「${String(raw.channel).slice(0, 20)}」不认识，只能是 session（会话）或 oneshot（一次性）`)
      else if (SESSION_ROLES.includes(id) && c !== 'session') problems.push(`「${label}」在对话里进行、要调用写作台工具，只能走会话通道（一次性调用没有工具和上下文）`)
      else value.channel = c
    }
    if (raw.permission !== undefined) {
      const p = str(raw.permission)
      if (!PERMISSIONS.includes(p)) problems.push(`「${label}」的权限「${String(raw.permission).slice(0, 20)}」不认识，只能是 read（只读）、propose（可提修改）或 none（无工具）`)
      else if (id === 'verify' && p !== 'read') problems.push('「核实」只出问题清单、不改稿，权限只能是 read（只读）')
      else if (SESSION_ROLES.includes(id) && p === 'none') problems.push(`「${label}」在对话里要读稿，权限不能是 none`)
      else if (!SESSION_ROLES.includes(id) && ROLE_IDS.includes(id) && p !== 'none' && (value.channel || builtinRole(id).channel) === 'oneshot') problems.push(`「${label}」走一次性调用，没有工具，权限只能是 none`)
      else value.permission = p
    }
  }
  if (!restricted && raw.instructions !== undefined) {
    const p = str(raw.instructions)
    if (!/^roles\/[^/\\]+\.md$/.test(p) || p.includes('..')) problems.push(`「${label}」的指令文件要写成 roles/<文件名>.md，现在是「${String(raw.instructions).slice(0, 60)}」`)
    else value.instructions = p
  }
  if (value.model && value.fallback && value.fallback.provider && value.fallback.provider === value.model.provider && value.fallback.model === value.model.model) {
    problems.push(`「${label}」的备用模型和主模型相同，起不到回退作用`)
    delete value.fallback
  }
  return { value, problems }
}

/**
 * roles.yaml 的文本 → { roles: 按角色 ID 的原始表（交给 resolveRole 逐层校验合并）, problems: 七个内置角色的配置问题 }。
 * 语法错时 roles 为空表（全部按内置默认）并报告。用户新增的角色 ID 保留在文件里，这里只检查七个内置角色。
 */
export function parseRolesYaml(text) {
  const problems = []
  let doc = {}
  try { doc = YAML.parse(String(text ?? '')) || {} } catch (error) { problems.push(`roles.yaml 不是合法的 YAML（${String(error.message).split('\n')[0].slice(0, 120)}），已按内置默认运行`); doc = {} }
  if (!isObj(doc)) doc = {}
  if (doc.roles !== undefined && !isObj(doc.roles)) problems.push('roles.yaml 的 roles 应是按角色 ID 的键值表，已按内置默认运行')
  const roles = isObj(doc.roles) ? doc.roles : {}
  for (const id of ROLE_IDS) problems.push(...checkRole(id, roles[id], 'global').problems)
  return { roles, problems }
}

const fieldsOf = v => {
  const out = []
  if (v.agent !== undefined) out.push(['agent', v.agent])
  if (v.model !== undefined) out.push(['model', v.model])
  if (v.effort !== undefined) out.push(['effort', v.effort])
  if (v.channel !== undefined) out.push(['channel', v.channel])
  if (v.permission !== undefined) out.push(['permission', v.permission])
  if (v.fallback !== undefined) out.push(['fallback', v.fallback])
  if (v.instructions !== undefined) out.push(['instructions', v.instructions])
  return out
}

/**
 * 角色最终生效值（纯函数）。
 * @param {string} id 角色 ID
 * @param {{ rolesFile?: object, presetRoles?: object, docOverrides?: object, oneShot?: object }} layers
 *   rolesFile：roles.yaml 的 roles 表（parseRolesYaml(...).roles）；presetRoles/docOverrides：按角色 ID 的覆盖表；
 *   oneShot：本次临时指定（只作用于 id 这个角色）。
 * @returns {{ role, label, agent, model:{provider,model,reasoning_effort}, channel, permission, fallback:{provider,model},
 *   instructions, source, sources, problems }} source = 实际贡献了值的最高层；sources 逐字段写来自哪一层。
 */
export function resolveRole(id, { rolesFile = {}, presetRoles = {}, docOverrides = {}, oneShot = null } = {}) {
  const base = builtinRole(id)
  const cur = { agent: base.agent, model: { provider: '', model: '' }, effort: '', channel: base.channel, permission: base.permission, fallback: base.fallback, instructions: base.instructions }
  const sources = { agent: 'builtin', model: 'builtin', effort: 'builtin', channel: 'builtin', permission: 'builtin', fallback: 'builtin', instructions: 'builtin' }
  const problems = []
  const layers = [['global', rolesFile?.[id]], ['preset', presetRoles?.[id]], ['doc', docOverrides?.[id]], ['oneshot', oneShot]]
  for (const [layer, raw] of layers) {
    if (raw === undefined || raw === null) continue
    const checked = checkRole(id, raw, layer)
    problems.push(...checked.problems.map(p => `${layerLabel(layer)}：${p}`))
    for (const [k, v] of fieldsOf(checked.value)) {
      // 空模型（provider 与 model 都空）在上层表示「不覆盖」：不把下层配置好的模型抹掉。
      if ((k === 'model' || k === 'fallback') && !v.provider && layer !== 'global') continue
      cur[k] = v
      sources[k] = layer
    }
  }
  const source = Object.values(sources).reduce((a, b) => (LAYERS.indexOf(b) > LAYERS.indexOf(a) ? b : a), 'builtin')
  return {
    role: id, label: ROLE_LABEL[id] || id, agent: cur.agent,
    model: { provider: cur.model.provider, model: cur.model.model, reasoning_effort: cur.effort },
    channel: cur.channel, permission: cur.permission, fallback: { provider: cur.fallback.provider, model: cur.fallback.model },
    instructions: cur.instructions, source, sources, problems,
  }
}

export const layerLabel = layer => ({ builtin: '内置默认', global: '全局 roles.yaml', preset: '文体预设', doc: '本稿', oneshot: '仅本次' })[layer] || layer

/** 设置页 / 写回用的整表形态：七个角色，每个字段都给全。 */
export function rolesTable(parsed) {
  return ROLE_IDS.map(id => {
    const r = resolveRole(id, { rolesFile: parsed.roles })
    return { id, label: r.label, agent: r.agent, model: r.model, channel: r.channel, permission: r.permission, fallback: r.fallback, instructions: r.instructions }
  })
}

const DEFAULT_HEADER = [
  '# 公文写作台 · 角色与模型分工（设计文档 §5）',
  '# 由插件设置页「模型分工」维护，也可以手改；保存时只改下面七个角色的已知字段，其他键原样保留。',
  '# agent：hermes | dsh；model 留空＝跟随对话栏所选模型；',
  '# channel：session 会话 | oneshot 一次性；permission：read 只读 | propose 可提修改 | none 无工具；',
  '# fallback：主模型报错或空回复时改用的备用模型（同一 Agent），留空＝不回退。',
  '',
].join('\n')

export function defaultRolesYaml() {
  return DEFAULT_HEADER + YAML.stringify({ roles: builtinRoles() })
}

async function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}

/**
 * 读仓库根 roles.yaml；不存在时写入内置默认值和 roles/*.md 说明，并做一次「初始化角色配置」提交。
 * 返回 { roles（全局生效值）, problems, text, created, commit }。
 */
export async function loadRoles(repo) {
  await repo.ensure()
  const file = join(repo.root, ROLES_FILE)
  let created = false
  let commit = ''
  if (!existsSync(file)) {
    commit = await repo.exclusive(async () => {
      if (existsSync(file)) return ''
      await mkdir(join(repo.root, ROLES_DIR), { recursive: true })
      for (const id of ROLE_IDS) {
        const md = join(repo.root, ROLES_DIR, `${id}.md`)
        if (!existsSync(md)) await writeAtomic(md, `# ${ROLE_LABEL[id]}（${id}）\n\n${ROLE_NOTE[id]}\n`)
      }
      await writeAtomic(file, defaultRolesYaml())
      created = true
      return repo.commit([ROLES_FILE, ROLES_DIR], '初始化角色配置')
    })
  }
  const text = await readFile(file, 'utf8')
  const parsed = parseRolesYaml(text)
  return { ...parsed, text, created, commit }
}

/**
 * 设置页保存：rows 是七个角色的完整行（rolesTable 形态）。先整体校验，有问题整批不写、抛中文说明；
 * 通过后按 YAML 文档逐字段写回（保留注释、用户手写的其他键和自定义角色），并提交「更新角色配置」。
 */
export async function saveRoles(repo, rows, { DeskError }) {
  const problems = []
  const byId = new Map()
  for (const row of rows) {
    if (!ROLE_IDS.includes(row?.id)) { problems.push(`不认识的角色「${String(row?.id).slice(0, 40)}」`); continue }
    if (byId.has(row.id)) { problems.push(`角色「${ROLE_LABEL[row.id]}」重复`); continue }
    const raw = { agent: row.agent, model: row.model, channel: row.channel, permission: row.permission, fallback: row.fallback, instructions: row.instructions }
    const { problems: p } = checkRole(row.id, raw, 'global')
    problems.push(...p)
    byId.set(row.id, row)
  }
  if (problems.length) throw new DeskError('invalid_input', `角色配置没有保存：${problems.join('；')}`)
  await loadRoles(repo) // 确保文件存在（不存在先按默认值建并提交）
  return repo.exclusive(async () => {
    const file = join(repo.root, ROLES_FILE)
    const text = await readFile(file, 'utf8')
    let doc
    try { doc = YAML.parseDocument(text) } catch { doc = null }
    if (!doc || doc.errors?.length || (doc.contents !== null && !YAML.isMap(doc.contents))) doc = YAML.parseDocument(defaultRolesYaml())
    if (!YAML.isMap(doc.get('roles'))) doc.set('roles', doc.createNode({}))
    for (const [id, row] of byId) {
      const set = (path, value) => doc.setIn(['roles', id, ...path], value)
      if (!YAML.isMap(doc.getIn(['roles', id]))) doc.setIn(['roles', id], doc.createNode({}))
      set(['agent'], str(row.agent)) // ekko / ekko-agent 已在上面的 checkRole 整批拒绝（#55），走到这里的只有 hermes / dsh
      if (!YAML.isMap(doc.getIn(['roles', id, 'model']))) set(['model'], doc.createNode({}))
      set(['model', 'provider'], str(row.model?.provider))
      set(['model', 'model'], str(row.model?.model))
      set(['model', 'reasoning_effort'], str(row.model?.reasoning_effort))
      set(['channel'], str(row.channel))
      set(['permission'], str(row.permission))
      if (!YAML.isMap(doc.getIn(['roles', id, 'fallback']))) set(['fallback'], doc.createNode({}))
      set(['fallback', 'provider'], str(row.fallback?.provider))
      set(['fallback', 'model'], str(row.fallback?.model))
      set(['instructions'], str(row.instructions) || `${ROLES_DIR}/${id}.md`)
    }
    const out = doc.toString()
    await writeAtomic(file, out)
    const commit = await repo.commit([ROLES_FILE], '更新角色配置')
    return { commit, ...parseRolesYaml(out) }
  })
}

/** meta.yaml 的 overrides.roles（旧稿没有该键：空对象）。 */
export function docRoleOverrides(meta) {
  const o = meta?.overrides
  return isObj(o) && isObj(o.roles) ? o.roles : {}
}
