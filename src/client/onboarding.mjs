// #60 首次开箱引导（3 步）：没有打开稿件时画在空白稿纸区。
// ① 稿件仓库与内置公文文体（一键按文体新建 + #65 上传范文建文体直达）② 模型与零依赖 Word 出件 / 文档解析环境（#64）③ 自有知识库接入（#65 增加本地办公文件夹直达）。
// 每一步的状态都来自实时 RPC（preset.list / env.info / roles.get / source.list），不写死；读不到照实写「读取失败」。
// 何时出现：稿库里一篇未归档的稿都没有、且没点过「不再提示」（记在 localStorage 的 ONBOARD_KEY）；
// 已有稿的老用户不打扰，常规空态里留一个「开箱引导」小入口；设置里「开箱引导」一栏可随时恢复提示。
// 纯函数（emptyMode / guideSteps / guideDismissed / setGuideDismissed）单测直接调，mountGuide / mountGuideSetting 只做接线。
import { mountEnv } from './settings-env.mjs'
import { fill } from './ui/dom.mjs'

export const ONBOARD_KEY = 'gongwen-desk:onboarded'
/** 设置里的「重新显示开箱引导」发出的事件名（冒泡到工作台根节点，工作台据此在空白稿纸区画出引导）。 */
export const GUIDE_OPEN_EVENT = 'gongwen-desk:guide-open'
/** 算「已接入的自有知识库」的类型（本稿资料、范文、联网是写作台自己的能力，不算）。 */
export const EXTERNAL_TYPES = ['fts', 'mcp', 'http-kb']

/** 是否点过「不再提示」。存储不可用时当作没点过（引导照常出现，不报错）。 */
export function guideDismissed(storage) {
  try { return storage?.getItem(ONBOARD_KEY) === '1' } catch { return false }
}
/** 记下 / 清掉「不再提示」。 */
export function setGuideDismissed(storage, on) {
  try { if (on) storage?.setItem(ONBOARD_KEY, '1'); else storage?.removeItem(ONBOARD_KEY) } catch { /* storage may be unavailable */ }
}
/**
 * 空白稿纸区画什么：'none'（有稿打开，不归这里管）/ 'guide'（开箱引导卡）/ 'plain'（常规空态 + 「开箱引导」小入口）。
 * forced：用户刚点了小入口或设置里的「重新显示」。
 */
export function emptyMode({ docOpen, docCount, dismissed, forced }) {
  if (docOpen) return 'none'
  if (forced) return 'guide'
  return !dismissed && docCount === 0 ? 'guide' : 'plain'
}

const settled = r => (r?.status === 'fulfilled' ? { ok: true, value: r.value } : r?.status === 'rejected' ? { ok: false, error: String(r.reason?.message || r.reason || '').replace(/^Error:\s*/, '').slice(0, 200) } : undefined)
/** Promise.allSettled 的四个结果 → guideSteps 的入参（缺的为 undefined＝还在读）。 */
export const guideInput = ([presets, env, roles, sources] = []) => ({ presets: settled(presets), env: settled(env), roles: settled(roles), sources: settled(sources) })

/**
 * 三步的内容与状态。每个入参是 { ok:true, value } / { ok:false, error } / undefined（还在读）。
 * 返回 [{ id, title, state: 'ok'|'todo'|'bad'|'loading', lines: [{ text, state? }], actions: [{ act, label, preset?, primary? }] }]。
 */
export function guideSteps({ presets, env, roles, sources } = {}) {
  const fail = (x, what) => ({ text: `${what}读取失败：${x.error || '未知原因'}`, state: 'bad' })
  // ① 稿件仓库与文体
  const repo = { id: 'repo', title: '稿件仓库与公文文体', state: 'loading', lines: [], actions: [] }
  if (presets?.ok) {
    const items = (presets.value.items || []).filter(p => p.id !== 'blank')
    const root = presets.value.root || env?.value?.root || ''
    repo.lines.push({ text: `稿件仓库：${root || '（未知）'}（每篇稿一个文件夹，改动都记进 git 历史）` })
    repo.lines.push(items.length ? { text: `内置 ${items.length} 个公文文体：${items.map(p => p.name).join('、')}`, state: 'ok' } : { text: '还没有文体预设：可在设置「文体预设」里新建', state: 'todo' })
    repo.state = items.length ? 'ok' : 'todo'
    repo.actions = [...items.slice(0, 8).map(p => ({ act: 'guide-new', preset: p.id, label: `新建${p.name}` })), { act: 'guide-new', preset: 'blank', label: '新建空白稿' }]
    // #65 附加管理直达入口放在 extraActions（mountGuide 同行渲染），保持 actions 仅含 guide-new 以兼容既有约定。
    repo.extraActions = [{ act: 'guide-presets-sample', label: '上传范文建文体' }]
  } else if (presets) { repo.state = 'bad'; repo.lines.push(fail(presets, '文体预设')); repo.actions = [{ act: 'guide-new', preset: 'blank', label: '新建空白稿' }] }
  // ② 模型与 Word 出件
  const model = { id: 'model', title: '模型与 Word 出件环境', state: 'loading', lines: [], actions: [{ act: 'guide-roles', label: '设置模型分工' }, { act: 'guide-env', label: '查看运行环境' }] }
  let envState = ''
  if (env?.ok) {
    const eng = env.value.export_engine
    const py = env.value.export_python
    if (eng?.ok) {
      envState = 'ok'
      model.lines.push({ text: `导出 Word：已就绪（${eng.mode || '内置纯 Node，无需安装 Python'}）`, state: 'ok' })
      if (Array.isArray(env.value.converters) && env.value.converters.length > 0 && env.value.converters.every(c => c.ok)) {
        model.lines.push({ text: '文档解析：已内置 Word / Excel / PPT / PDF / .doc 解析，无需额外安装', state: 'ok' })
      }
    } else if (eng && !eng.ok) {
      envState = 'bad'
      model.lines.push({ text: `导出 Word 不可用：${eng.mode || '缺少 layout.yaml'}（点「查看运行环境」核对）`, state: 'bad' })
    } else if (py?.ok) {
      envState = 'ok'
      model.lines.push({ text: `导出 Word：已就绪（${py.path}，Python ${py.version}）`, state: 'ok' })
    } else {
      envState = 'bad'
      model.lines.push({ text: '导出 Word 还不能用：没有找到装好 python-docx 与 PyYAML 的 Python 3.9+（点「查看运行环境」看安装指引）', state: 'bad' })
    }
  } else if (env) { envState = 'bad'; model.lines.push(fail(env, '运行环境')) }
  let roleState = ''
  if (roles?.ok) {
    const draft = (roles.value.roles || []).find(r => r.id === 'draft')
    const m = draft?.model
    if (m?.model) { roleState = 'ok'; model.lines.push({ text: `起草模型：${m.provider ? `${m.provider} / ` : ''}${m.model}`, state: 'ok' }) } else { roleState = 'todo'; model.lines.push({ text: '起草角色还没固定模型：发送时用对话栏里选的模型，也可以在「模型分工」里固定', state: 'todo' }) }
  } else if (roles) { roleState = 'bad'; model.lines.push(fail(roles, '模型分工')) }
  if (env && roles) model.state = envState === 'bad' || roleState === 'bad' ? 'bad' : roleState === 'todo' ? 'todo' : 'ok'
  // ③ 自有知识库
  const kb = { id: 'sources', title: '接入自有知识库（可选）', state: 'loading', lines: [], actions: [] }
  if (sources?.ok) {
    const ext = (sources.value.sources || []).filter(s => EXTERNAL_TYPES.includes(s.type))
    const on = ext.filter(s => s.enabled)
    kb.state = on.length ? 'ok' : 'todo'
    kb.lines.push(on.length ? { text: `已启用 ${on.length} 个外部库：${on.map(s => s.name).join('、')}`, state: 'ok' } : { text: `还没有启用外部知识库${ext.length ? `（已登记 ${ext.length} 个，未启用）` : ''}。起草前会自动检索，命中带出处`, state: 'todo' })
    kb.lines.push({ text: '可接：本地 Word / Excel / PPT / PDF / Markdown 文件夹（支持浏览点选）、Dify、RAGFlow、FastGPT、WeKnora 或通用 MCP、通用 HTTP 接口' })
    kb.actions = [{ act: 'guide-sources', label: on.length ? '管理数据源' : '去接入数据源', primary: !on.length }, { act: 'guide-local-folder', label: '接入本地办公文件夹' }]
  } else if (sources) { kb.state = 'bad'; kb.lines.push(fail(sources, '数据源')); kb.actions = [{ act: 'guide-sources', label: '打开数据源设置' }] }
  return [repo, model, kb]
}

const MARK = { ok: '✓', todo: '!', bad: '✗', loading: '…' }
const STATE_WORD = { ok: '已就绪', todo: '待配置', bad: '有问题', loading: '读取中' }

/**
 * 把引导卡挂进 box。onNew(presetId) 新建稿；onSettings(sectionRole) 打开设置抽屉并滚到该分区；onDismiss() 用户点了「不再提示」。
 * 返回卸载函数（之后到达的 RPC 结果不再画）。
 */
export function mountGuide(box, ctx, { h, errText, onNew, onSettings, onDismiss, storage = globalThis.localStorage }) {
  let disposed = false
  let envOpen = false
  const envBox = h('section', { class: 'gd-roles gd-env gd-guide-env gd-settings', 'data-role': 'guide-env', style: 'display:none' })
  const stepsEl = h('ol', { class: 'gd-guide-steps', 'data-role': 'guide-steps' })
  const act = a => {
    if (a.act === 'guide-new') return onNew?.(a.preset)
    if (a.act === 'guide-presets-sample') return onSettings?.('presets-settings', { focus: 'preset-sample' })
    if (a.act === 'guide-roles') return onSettings?.('roles-settings')
    if (a.act === 'guide-sources') return onSettings?.('sources-settings')
    if (a.act === 'guide-local-folder') return onSettings?.('sources-settings', { focus: 'local-folder' })
    if (a.act === 'guide-env') {
      envOpen = !envOpen
      envBox.style.display = envOpen ? '' : 'none'
      if (envOpen && !envBox.dataset?.mounted) { if (envBox.dataset) envBox.dataset.mounted = '1'; mountEnv(envBox, ctx, { h, errText }).catch(() => {}) }
      draw(last)
    }
  }
  let last = guideSteps()
  function draw(steps) {
    last = steps
    stepsEl.replaceChildren(...steps.map((s, i) => {
      const allActs = [...s.actions, ...(s.extraActions || [])]
      return h('li', { class: `gd-guide-step ${s.state}`, 'data-step': s.id, 'data-state': s.state },
        h('span', { class: 'gd-guide-n', 'aria-hidden': 'true', text: s.state === 'loading' ? String(i + 1) : MARK[s.state] }),
        h('div', { class: 'gd-guide-b' },
          h('div', { class: 'gd-guide-t' }, h('span', { text: `第 ${i + 1} 步　${s.title}` }), h('span', { class: `gd-tag ${s.state === 'ok' ? 'ok' : s.state === 'bad' ? 'bad' : s.state === 'todo' ? 'warn' : ''}`, 'data-role': 'guide-state', text: STATE_WORD[s.state] })),
          ...(s.state === 'loading' ? [h('div', { class: 'gd-guide-l', text: '读取中…' })] : s.lines.map(l => h('div', { class: `gd-guide-l${l.state ? ` ${l.state}` : ''}`, text: l.text }))),
          allActs.length ? h('div', { class: 'gd-guide-acts' }, ...allActs.map(a => h('button', { type: 'button', class: `gd-btn small${a.primary ? ' primary' : ''}`, 'data-act': a.act, ...(a.preset ? { 'data-preset': a.preset } : {}), 'aria-expanded': a.act === 'guide-env' ? String(envOpen) : undefined, onclick: () => act(a) }, a.act === 'guide-env' && envOpen ? '收起运行环境' : a.label))) : null,
          s.id === 'model' ? envBox : null))
    }))
  }
  draw(last)
  box.replaceChildren(h('div', { class: 'gd-guide', 'data-role': 'onboarding', role: 'region', 'aria-label': '开箱引导' },
    h('div', { class: 'gd-guide-head' },
      h('h3', { text: '开箱 3 步' }),
      h('p', { class: 'gd-guide-sub', text: '公文写作台：左边是稿、右边是对话。助手只提「修改」，接受与否由你定；Word 由定稿按版式生成。' })),
    stepsEl,
    h('div', { class: 'gd-guide-foot' },
      h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'guide-dismiss', onclick: () => { setGuideDismissed(storage, true); onDismiss?.() } }, '跳过引导，不再提示'),
      h('span', { class: 'gd-hint', text: '之后可在「设置 → 开箱引导」重新打开。' }))))
  Promise.allSettled(['preset.list', 'env.info', 'roles.get', 'source.list'].map(m => ctx.rpc.call(m))).then(rs => { if (!disposed) draw(guideSteps(guideInput(rs))) })
  return () => { disposed = true }
}

/** 设置里的「开箱引导」一栏：显示当前是否提示，可「重新显示」（清掉不再提示并通知工作台）或「不再提示」。没有未保存状态。 */
export function mountGuideSetting(box, { h, storage = globalThis.localStorage }) {
  const msg = h('span', { class: 'gd-roles-msg', role: 'status', 'data-role': 'guide-setting-msg' })
  const btns = h('div', { class: 'gd-row gd-roles-foot' })
  function draw(note = '') {
    const off = guideDismissed(storage)
    fill(btns,
      h('button', { type: 'button', class: 'gd-btn', 'data-act': 'guide-reopen', onclick: () => {
        setGuideDismissed(storage, false)
        box.dispatchEvent?.(new CustomEvent(GUIDE_OPEN_EVENT, { bubbles: true }))
        draw('已恢复：没有打开稿件时，稿纸区显示开箱引导（关闭设置即可看到）。')
      } }, '重新显示开箱引导'),
      off ? null : h('button', { type: 'button', class: 'gd-btn', 'data-act': 'guide-mute', onclick: () => { setGuideDismissed(storage, true); draw('已设为不再提示。') } }, '不再提示'),
      msg)
    msg.className = `gd-roles-msg${note ? ' good' : ''}`
    msg.textContent = note || (off ? '现在：不再提示（已有稿件时也不显示）。' : '现在：稿库里还没有稿件时，空白稿纸区会显示开箱引导。')
  }
  box.replaceChildren(h('h3', { text: '开箱引导' }), h('p', { class: 'gd-hint', text: '三步看清稿件仓库与文体、模型与 Word 出件环境、自有知识库接入。' }), btns)
  draw()
}
