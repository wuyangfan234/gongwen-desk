// #21 设置页「模型分工」：七个角色各一行（Agent / 模型 / 思考强度 / 备用模型 / 通道 / 权限 / 说明文件），
// 下拉取自宿主真实目录（ctx.host.agents.list() 与 /api/studio/person/models，dsh 用它自己的目录），不在前端写死能力。
// 保存前先按目录检查（rowProblems），再交服务端 roles.save 校验通道/权限组合并写回 roles.yaml、提交。
import { availableAgents, agentModels, AGENTS, DSH_TOOLS_VERIFIED, DSH_PREFLIGHT_PATH, modelKey } from './agents.mjs'
import { effortLabel, DEFAULT_LADDER } from './reasoning.mjs'
import { catalogModels, modelValue, parseModelValue, rowProblems, rememberedModel, ROLE_LABEL, CHANNEL_LABEL, PERMISSION_LABEL, SESSION_ROLES } from './roles.mjs'

const agentName = id => AGENTS.find(a => a.id === id)?.label || id
/** 宿主把 RPC 抛出的错误包成「API Error 500: invalid_input: …」：只留给人看的那句。 */
export const saveError = e => String(e?.message || e).replace(/^Error:\s*/, '').replace(/^API Error \d+:\s*/, '').replace(/^[a-z_]+:\s*/, '').slice(0, 1000)

export async function mountRoles(box, ctx, { h, errText, storage = globalThis.localStorage }) {
  box.replaceChildren(h('h3', { text: '模型分工' }), h('div', { class: 'gd-empty', text: '读取角色配置与宿主模型目录…' }))
  let data
  let catalog = []
  let agentIds = ['hermes']
  let removed = []
  let dsh = []
  try {
    const [roles, person, agents] = await Promise.all([
      ctx.rpc.call('roles.get'),
      ctx.host.bots.models.list().catch(e => ({ error: e })),
      ctx.host.agents.list().catch(() => null),
    ])
    data = roles
    catalog = person?.error ? [] : catalogModels(person)
    let probe = { ok: false, error: '未预检' }
    if (DSH_TOOLS_VERIFIED && (agents?.agents || []).some(r => r?.id === 'dsh' && r?.status?.installed !== false)) {
      try { await ctx.host.request(DSH_PREFLIGHT_PATH); probe = { ok: true } } catch (error) { probe = { ok: false, error } }
    }
    const av = availableAgents(agents, probe)
    agentIds = av.ids
    removed = av.removed
    if (agentIds.includes('dsh')) {
      try { dsh = agentModels(await ctx.host.agents.models('dsh')).models } catch { dsh = [] }
    }
    if (person?.error) box.append(h('p', { class: 'gd-hint bad', text: `读不到宿主模型目录（${errText(person.error)}），模型下拉暂时为空` }))
  } catch (e) {
    box.lastChild.textContent = `读取失败：${errText(e)}`
    return
  }

  const rows = data.roles.map(r => ({ ...r, model: { ...r.model }, fallback: { ...r.fallback } }))
  const msg = h('div', { class: 'gd-roles-msg', role: 'status', 'data-role': 'roles-msg' })
  const tbody = h('tbody')
  const modelsFor = agent => {
    if (agent === 'dsh') return dsh.map(m => ({ provider: '', model: m.id, label: m.name, efforts: m.efforts || [] }))
    if (agent === 'hermes') { const d = catalog.filter(m => m.profile === 'default'); return d.length ? d : catalog }
    return catalog
  }
  const modelSelect = (row, key, field) => {
    const list = modelsFor(row.agent)
    const cur = row[key]
    const opts = [h('option', { value: '', text: key === 'model' ? '跟随对话栏' : '不回退' })]
    for (const m of list) opts.push(h('option', { value: modelValue(m), text: m.label }))
    // 配置里的值不在目录里：照样列出并标注，保存时会被拦下说明原因。
    if (cur?.model && !list.some(m => modelValue(m) === modelValue(cur))) opts.push(h('option', { value: modelValue(cur), text: `${cur.model}（目录里没有）` }))
    const sel = h('select', { class: 'gd-select', 'data-field': field, 'aria-label': `${ROLE_LABEL[row.id]} ${key === 'model' ? '模型' : '备用模型'}`, onchange: e => { row[key] = { ...parseModelValue(e.target.value), ...(key === 'model' ? { reasoning_effort: '' } : {}) }; draw() } }, ...opts)
    sel.value = modelValue(cur)
    return sel
  }
  const effortSelect = row => {
    const hit = modelsFor(row.agent).find(m => modelValue(m) === modelValue(row.model))
    const efforts = !row.model?.model ? [] : hit ? hit.efforts : [...DEFAULT_LADDER]
    const values = ['', ...efforts]
    if (row.model.reasoning_effort && !values.includes(row.model.reasoning_effort)) values.push(row.model.reasoning_effort)
    const sel = h('select', { class: 'gd-select', 'data-field': 'effort', 'aria-label': `${ROLE_LABEL[row.id]} 思考强度`, disabled: !row.model?.model, title: row.model?.model ? (hit ? '按宿主模型目录列出的等级' : '目录没列等级，用默认阶梯') : '先选模型，再选思考强度',
      onchange: e => { row.model.reasoning_effort = e.target.value; draw() } },
    ...values.map(v => h('option', { value: v, text: v ? effortLabel(v) : '默认' })))
    sel.value = row.model.reasoning_effort || ''
    return sel
  }
  // #30「以后都用」：只在这里出现（对话栏不多一层确认）。角色模型留空、对话栏本机记着该 Agent 的模型时，
  // 一键把它写成这个角色的全局模型（填入并立即保存 roles.yaml）。不写本机记忆、不碰任何稿件。
  const rememberedFor = row => {
    if (row.model?.model) return null
    let raw = null
    try { raw = storage?.getItem(modelKey(row.agent)) ?? null } catch { raw = null }
    return rememberedModel(raw, row.agent, modelsFor(row.agent))
  }
  const alwaysBtn = row => {
    const rem = rememberedFor(row)
    return rem ? h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'roles-use-remembered', 'data-for': row.id,
      title: `把对话栏当前所选「${rem.model}」写成「${ROLE_LABEL[row.id]}」的全局模型（roles.yaml），以后每篇稿都用它`,
      onclick: () => { row.model = { ...rem }; draw(); save() } }, `以后都用 ${rem.model}`) : null
  }
  const plainSelect = (row, field, values, labels) => {
    const sel = h('select', { class: 'gd-select', 'data-field': field, 'aria-label': `${ROLE_LABEL[row.id]} ${field === 'channel' ? '通道' : '权限'}`, onchange: e => { row[field] = e.target.value; draw() } },
      ...values.map(v => h('option', { value: v, text: labels[v] || v })))
    sel.value = row[field]
    return sel
  }
  function draw() {
    tbody.replaceChildren(...rows.map(row => {
      const agentOpts = AGENTS.filter(a => agentIds.includes(a.id) || a.id === row.agent).map(a => h('option', { value: a.id, text: agentIds.includes(a.id) ? a.label : `${a.label}（不可用）` }))
      const agentSel = h('select', { class: 'gd-select', 'data-field': 'agent', 'aria-label': `${ROLE_LABEL[row.id]} Agent`, title: removed.length ? `未列出：${removed.map(r => `${agentName(r.id)}（${r.reason}）`).join('；')}` : 'Agent',
        onchange: e => { row.agent = e.target.value; row.model = { provider: '', model: '', reasoning_effort: '' }; row.fallback = { provider: '', model: '' }; draw() } }, ...agentOpts)
      agentSel.value = row.agent
      return h('tr', { 'data-role-row': row.id },
        h('td', { class: 'gd-role-name', title: SESSION_ROLES.includes(row.id) ? '在对话里进行' : '一次性调用（单次请求，不进对话）' }, row.label || ROLE_LABEL[row.id], h('span', { class: 'gd-role-id', text: row.id }),
          h('div', { class: 'gd-role-file', 'data-field': 'instructions', title: '角色说明文件（相对稿件仓库根）；会话角色的说明随运行指令发给助手', text: row.instructions })),
        h('td', {}, agentSel), h('td', {}, modelSelect(row, 'model', 'model'), ...[alwaysBtn(row)].filter(Boolean)), h('td', {}, effortSelect(row)), h('td', {}, modelSelect(row, 'fallback', 'fallback')),
        h('td', {}, plainSelect(row, 'channel', ['session', 'oneshot'], CHANNEL_LABEL)), h('td', {}, plainSelect(row, 'permission', ['read', 'propose', 'none'], PERMISSION_LABEL)))
    }))
  }
  const saveBtn = h('button', { type: 'button', class: 'gd-btn primary', 'data-act': 'roles-save', onclick: () => save() }, '保存模型分工')
  async function save() {
    const problems = rows.flatMap(row => rowProblems(row, { catalog: row.agent === 'dsh' ? [] : modelsFor(row.agent), dsh, agentIds }))
    if (problems.length) { show('bad', `没有保存：${problems.join('；')}`); return }
    saveBtn.disabled = true
    try {
      const out = await ctx.rpc.call('roles.save', { roles: rows.map(r => ({ id: r.id, agent: r.agent, model: r.model, channel: r.channel, permission: r.permission, fallback: r.fallback, instructions: r.instructions })) })
      show('good', out.commit ? `已保存到 roles.yaml 并提交（${out.commit.slice(0, 7)}）；下一次发送即按新配置。` : '没有变化，roles.yaml 未改动。')
    } catch (e) { show('bad', saveError(e)) } finally { saveBtn.disabled = false }
  }
  function show(kind, text) { msg.className = `gd-roles-msg ${kind}`; msg.textContent = text }

  draw()
  box.replaceChildren(
    h('h3', { text: '模型分工' }),
    h('p', { class: 'gd-hint', text: `每个角色由谁做、用哪个模型。模型选「跟随对话栏」时，该角色的 Agent 与模型都按对话栏所选；模型留空而对话栏记着所选模型时，旁边的「以后都用」把它直接写成该角色的全局模型；备用模型在主模型报错或空回复时自动改用一次。保存后写入 ${data.path} 并提交。一次性角色里「提取预设」（文体预设的「提取」）与「PPT 逐页稿」（派生 PPT）已在用；「格式转换」「标题摘要」目前只保存配置，还没有调用点。` }),
    ...(data.problems.length ? [h('p', { class: 'gd-hint bad', 'data-role': 'roles-problems', text: `roles.yaml 里有已忽略的配置：${data.problems.join('；')}` })] : []),
    h('div', { class: 'gd-roles-wrap' }, h('table', { class: 'gd-roles-table' },
      h('thead', {}, h('tr', {}, ...['角色 / 说明文件', 'Agent', '模型', '思考强度', '备用模型', '通道', '权限'].map(t => h('th', { text: t })))), tbody)),
    h('div', { class: 'gd-row gd-roles-foot' }, saveBtn, msg))
}
