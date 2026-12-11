import css from './styles.css'
import { createPaper, editorCss } from './editor.mjs'
import { renderInline, toolLabel, itemPlace, composerHintText, cardText } from './format.mjs'
import { ATTACH_ACCEPT, AttachmentList, rejectReason, pastedFiles, formatSize, uploadToHost, prepareRunInput } from './attach.mjs'
import { ComposerDrafts, COMPOSER_KEY } from './composer.mjs'
import { deleteConfirmText, deletedText } from './deletedoc.mjs'
import { paraOfBlock, quoteChipText, quoteWhere, composeQuoted, addQuote, sameQuote } from './quotes.mjs'
import { ChatCache } from './chatcache.mjs'
import { RunStatus } from './runstatus.mjs'
import { DEFAULT_LADDER, effortLabel, effortsFor, clampEffort, isEffortRejection } from './reasoning.mjs'
import { IMPORT_ACCEPT, blankDocParams, importPlan, isUntitled, renamePrompt, renameTarget } from './newdoc.mjs'
import { AGENTS, AGENT_KEY, agentCaps, agentLabel, savedAgent, modelKey, availableAgents, agentModels, clampAgentModel, defaultAgentModel, agentEffortsFor, agentRunOptions, savedAgentModel, attachRefusal, isDeskTool, isReviewTool, toolMissingRound, DSH_PREFLIGHT_PATH, DSH_TOOLS_VERIFIED, HERMES_EFFORT_INFO, isSessionGone } from './agents.mjs'
import { hermesSetModelInput } from './hermes-model.mjs'
import { TREE_KEY, groupDocs, readCollapsed, serializeCollapsed, toggleCollapsed, expandFor, docLabel } from './ui/tree.mjs'
import { ICONS } from './ui/icons.mjs'
import { fill } from './ui/dom.mjs'
import { exportBlocked, exportTitle, runExport, exportSummary, base64Bytes, saveBlob } from './export.mjs'
import { roleForStage, roleModelFor, runBy, roleSig, fallbackFor, isEmptyReply, roleBadge, modelOfState, catalogModels, modelValue, parseModelValue } from './roles.mjs'
import { mountRoles, saveError } from './settings-roles.mjs'
import { mountUsage } from './settings-usage.mjs'
import { mountRuntime } from './settings-runtime.mjs'
import { mountEnv } from './settings-env.mjs'
import { probeHermesRuntime, runtimeNote } from './hermes-runtime.mjs'
import { mountPresets } from './settings-presets.mjs'
import { mountSources, entryLabel, entryKind } from './settings-sources.mjs'
import { mountGuide, mountGuideSetting, emptyMode, guideDismissed, GUIDE_OPEN_EVENT } from './onboarding.mjs'
import { PRESET_KEY } from './presets.mjs'
import { autoTitle, firstDraftItems, toolbarGates, adoptedNote } from './flow.mjs'
import { DOC_IMAGE_ACCEPT, isImageFile, isAssetSrc, imageAlt, imagesNote, fitImage, AssetUrls } from './images.mjs'
import { VERIFY_SEGMENTS, VERIFY_PROMPT, VERIFY_PROMPT_NO_TOOLS, VERIFY_WAIT_MS, runSummary, verifyOutcome, verifyRunView, issuesEmptyText, gatePills, charDiff, paraTarget, checkItems, checkSummary, reviewSummary, emptyLedgerRow, ledgerItems, SEVERITY_LABEL, ISSUE_STATUS_LABEL, MATCH_LABEL, DIFF_KIND_LABEL } from './review.mjs'
import { LEFT_VIEWS, deskDocs, archivedDocs, archiveFacets, filterArchive, listArchived, searchInput, searchSummary, hitPlace, NO_PROJECT } from './archive.mjs'
import { runOutline, pptSummary, factsLine, handoffText, CHECK_LABEL, FIELD_LABEL } from './ppt.mjs'
import { PptProgress, PptAborted, isAborted, untilAborted, PPT_STOPPED_TEXT, PPT_INFLIGHT_NOTE } from './pptprogress.mjs'
import { Annotations, annoItems, annoFor } from './annotate.mjs'
import { anchorForSelection, norm, rewritePrompt, rewriteOnce, respondModelId, defaultRewriteModel, isSameModel, REWRITE_TIMEOUT_MS } from './rewrite.mjs'
import { NoToolsMarks, parseChangesReply, parseReviewReply, stripReviewFence, problemsText, noToolsBanner, wrapNoToolsTurn, NO_TOOLS_RESEND_LABEL, SessionModes, sessionFlip, sessionResetText, UNADOPTED_TEXT, UNADOPTED_RESET_LABEL } from './notools.mjs'
import { countDocStats, formatStatsText, formatStatsTitle } from './docstats.mjs'
import { quickPrompts, applyPromptText } from './prompts.mjs'

/** #66 左栏折叠偏好键名与打字统计防抖时长。 */
const LEFT_COLLAPSED_KEY = 'gongwen-desk:left-collapsed'
const STATS_DEBOUNCE_MS = 100

/** #24 「引用内容」勾选的防抖时长：停手这么久才重拼（重拼会重查本地索引与 MCP 知识库）。 */
export const CONTEXT_DEBOUNCE_MS = 400
const STAGE_LABEL = { new: '新建', draft: '起草', verify: '核实', polish: '润色', frozen: '已定稿', archived: '已归档' }

const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'text') el.textContent = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)))
  return el
}
const fmtTime = iso => {
  if (!iso) return ''
  try { return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) } catch { return iso }
}
const errText = e => String(e?.message || e).replace(/^Error:\s*/, '').slice(0, 300)
const textOf = content => {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map(c => (typeof c === 'string' ? c : c?.text || '')).join('')
  return content?.text || ''
}
const toBase64 = buffer => {
  const bytes = new Uint8Array(buffer)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

// 内联 SVG 图标（静态常量，见 ui/icons.mjs）
const ic = name => { const s = document.createElement('span'); s.className = 'gd-ic'; s.innerHTML = ICONS[name] || ''; return s }
// 图标按钮：一律带 aria-label 与 title（悬停提示），键盘可达
const iconBtn = (name, label, attrs = {}) => h('button', { type: 'button', ...attrs, class: `gd-ibtn ${attrs.class || ''}`.trim(), 'aria-label': label, title: attrs.title || label }, ic(name))

/**
 * 宿主主题桥给出 --studio-color-scheme（light/dark）时以它为准，写到 <html data-gd-scheme>；
 * 旧宿主没有这个变量时退回系统 prefers-color-scheme（styles.css 两条入口）。
 */
function syncScheme(doc) {
  const el = doc?.documentElement
  if (!el) return () => {}
  const read = () => {
    const v = getComputedStyle(el).getPropertyValue('--studio-color-scheme').trim()
    if (v === 'dark' || v === 'light') { if (el.dataset.gdScheme !== v) el.dataset.gdScheme = v } else if (el.dataset.gdScheme) delete el.dataset.gdScheme
  }
  read()
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(read) : null
  mo?.observe(el, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] })
  doc.head && mo?.observe(doc.head, { childList: true, subtree: true, characterData: true })
  return () => mo?.disconnect()
}

/** @param {HTMLElement} root @param {import('@ekko-studio/plugin-sdk').ClientContext} ctx */
export async function mount(root, ctx) {
  root.lang = 'zh-CN'
  const style = h('style', { text: `${editorCss}\n${css}` })
  root.append(style)
  const stopScheme = syncScheme(root.ownerDocument)
  const dispose = ctx.view?.id === 'settings' || ctx.slot === 'settings' ? await mountSettings(root, ctx) : await mountDesk(root, ctx)
  return async () => { stopScheme(); if (typeof dispose === 'function') await dispose() }
}

async function mountSettings(root, ctx) {
  // #58 「运行环境」（settings-env.mjs）：导出 Python、文档转换、公文字体的实测结论与安装指引，放在设置页最上面。
  const envBox = h('section', { class: 'gd-roles gd-env', 'data-role': 'env-settings' })
  const box = h('div', { class: 'gd-root gd-settings', style: 'display:block;height:auto' }, h('h2', { text: '写作工作台设置' }), envBox)
  root.append(box)
  await mountEnv(envBox, ctx, { h, errText })
  return mountSettingSections(box, ctx)
}

/**
 * 设置的五个分区（文体预设 / 数据源 / 模型分工 / Hermes 运行时 / 用量与采纳），挂进 box，返回卸载函数。
 * 独立设置视图（mountSettings）与 #39 工作台内的设置抽屉（openSettings）共用这一份，不另写第二套。
 * onRuntime：#55「Hermes 运行时」探测结论交回工作台（无工具提示与核实面板用同一条）；独立设置视图不传。
 */
async function mountSettingSections(box, ctx, { onRuntime } = {}) {
  // #23 「文体预设」（§10.1 设置页第一个分区）：列表、新建 / 重命名 / 删除；单页上传范文、看统计、提取、删改骨架与规则、保存。
  const presetsBox = h('section', { class: 'gd-roles gd-presets', 'data-role': 'presets-settings' })
  // #21 「模型分工」：七个角色各一行，下拉取自宿主真实目录，保存写回 roles.yaml 并提交。
  const rolesBox = h('section', { class: 'gd-roles', 'data-role': 'roles-settings' })
  // #22 「用量与采纳」：与「模型分工」并列，按模型 × 文体统计修改条数与采纳率（服务端 usage.stats 现算）。
  const usageBox = h('section', { class: 'gd-roles gd-usage', 'data-role': 'usage-settings' })
  // #24 「数据源」（§10.1 第二个分区）：登记、顺序、本地索引、MCP 知识库端点与令牌、测试。
  const sourcesBox = h('section', { class: 'gd-roles gd-sources', 'data-role': 'sources-settings' })
  // #55 「Hermes 运行时」：放在「模型分工」下面，只读探宿主 MCP 状态（可用 / 模块不可用 / 探不到），不可用时给自查路径。
  const runtimeBox = h('section', { class: 'gd-roles gd-runtime', 'data-role': 'runtime-settings' })
  box.append(presetsBox, sourcesBox, rolesBox, runtimeBox, usageBox)
  // #60 「开箱引导」：放在最后，可随时重新显示 / 不再提示（onboarding.mjs；没有未保存状态，不进 dirty 汇总）。
  const guideBox = h('section', { class: 'gd-roles gd-guide-set', 'data-role': 'guide-settings' })
  box.append(guideBox)
  mountGuideSetting(guideBox, { h })
  const presets = await mountPresets(presetsBox, ctx, { h, errText })
  const stopSources = await mountSources(sourcesBox, ctx, { h, errText })
  // #60 后面的分区还在挂（Hermes 运行时探测在隔离宿主里要 5 秒左右）时，用户已经能在文体预设 / 数据源里改东西：
  // 先把这两个分区的「已改未保存」挂在 box 上，抽屉的 Esc / 遮罩守卫在 stop 还没回来时读它（requestCloseSettings）。
  box.dirtyEarly = () => [presets, stopSources].some(s => typeof s?.dirty === 'function' && s.dirty())
  await mountRoles(rolesBox, ctx, { h, errText })
  await mountRuntime(runtimeBox, ctx, { h, ...(onRuntime ? { onResult: onRuntime } : {}) })
  const stopUsage = await mountUsage(usageBox, ctx, { h, errText })
  const stop = async () => { if (typeof stopSources === 'function') stopSources(); if (typeof stopUsage === 'function') await stopUsage() }
  // #46 「有没有已改未保存」：分区的返回值可带 dirty()（文体预设、数据源各有自己的未保存状态），这里统一汇总给设置抽屉拦 Esc / 点遮罩。
  // 新分区把返回值放进 sections、并在返回值上挂 dirty() 即可，抽屉一侧不必改（tests/todo39.test.mjs 的 #46 用例锁住「sections 收齐了所有带返回值的分区」）。
  const sections = [presets, stopSources, stopUsage]
  stop.dirty = () => sections.some(s => typeof s?.dirty === 'function' && s.dirty())
  return stop
}

async function mountDesk(root, ctx) {
  const state = { docs: [], id: '', doc: null, paper: null, dirty: false, live: null, liveSession: '', running: false, model: null, effort: '', effortInfo: { supported: true, efforts: [...DEFAULT_LADDER], source: 'default' }, catalog: null, bubble: null, saving: false, disposed: false, attachments: new AttachmentList(),
    // #15 执行 Agent：agent 为当前所选；model/effort 始终是「当前所选 Agent」的值（各 Agent 分键存储）。
    // #55 唯一执行者是 Hermes（内置 Ekko 已卸载；本文件里的 'hermes' 字面量即 agents.mjs 的 DEFAULT_AGENT，页面截块单测不必另注入）。hermesRuntime：宿主 Hermes 运行时的 MCP 诊断（hermes-runtime.mjs），探到前为 null。
    agent: 'hermes', agentCaps: agentCaps('hermes'), agentIds: ['hermes'], hermesRuntime: null, agentRemoved: [], agentCatalog: { ok: false, reason: '', models: [] }, agentCatalogFor: '',
    // #21 当前角色（role.resolve / chat.prepare 的生效值）、已套用的签名、「仅本次」临时模型、本轮是否已改用备用模型、进行中的运行。
    role: null, roleSig: '', oneShot: null, firstDrafted: new Set(), paperExtra: (d, frozen) => paperImages(d, frozen), keepImages: (files, target) => keepImages(files, target), afterRefresh: () => acceptFirstDraft(), beforeSend: () => backToDraft(), fellBack: false, pending: null, modelFromRole: false,
    // #29 输入框按稿保存：每篇稿未发送的文字与附件各存一份（composer.mjs），切稿换出、切回恢复。
    // 文字与附件文件名写 localStorage（COMPOSER_KEY），附件 File 只在内存；frozenDropped：定稿时移出输入框的附件名（明示用）。
    composers: new ComposerDrafts(() => new AttachmentList(), { load: () => localStorage.getItem(COMPOSER_KEY), save: v => localStorage.setItem(COMPOSER_KEY, v) }),
    frozenDropped: null,
    // #38 quotes：当前稿输入区挂着的引用（选区工具条「引用到对话」），[{para, text}]；随草稿按稿存（composer.mjs）。
    quotes: [],
    // #34 openSeq：每次 openDoc 递增，await 回来发现已不是最后一次打开就整段丢弃（连点 A→B→C 只认 C）；
    // chatSeq：openChat 同理；chatDoc：对话栏里现在画的是哪篇稿（事件按它路由，不按 state.id）；chats：切走的稿停放的对话栏。
    openSeq: 0, chatSeq: 0, chatDoc: '', chats: new ChatCache() }
  // #45 无工具模式标记（按稿件 × Agent，存 localStorage，30 分钟有效；见 notools.mjs 文首）。标记一变就重画稿纸上的提示条。
  state.noTools = new NoToolsMarks(localStorage, { onChange: () => renderNoTools() })
  // #45 每条宿主会话的出生模式（工具 / 无工具）：模式翻转时重开会话（Hermes 续接会话只认第一轮的运行指令）。
  state.sessionModes = new SessionModes(localStorage)

  // ---------- layout（#13 三栏工作台：左文件树 / 中稿纸 / 右卡片式对话面板） ----------
  state.collapsed = (() => { try { return readCollapsed(localStorage.getItem(TREE_KEY)) } catch { return new Set() } })()
  const listEl = h('ul', { class: 'gd-list gd-tree', role: 'tree', 'aria-label': '文稿' })
  // #16 「新建」一点即得空白稿；「导入」是独立入口，直接弹出文件选择。
  const newBtn = h('button', { type: 'button', class: 'gd-pill', 'data-act': 'new', title: '新建一篇空白稿，在右侧对话框里说需求', 'aria-label': '新建', onclick: () => createBlank() }, ic('plus'), '新建')
  const importInput = h('input', { type: 'file', accept: IMPORT_ACCEPT, style: 'display:none', 'data-role': 'import-input', onchange: e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importDoc(f) } })
  const importBtn = iconBtn('upload', '导入', { 'data-act': 'import', title: '导入 Markdown、Word、PDF 作为新稿', onclick: () => importInput.click() })
  // #23 新建 / 导入用哪个文体（preset.list；记在本机 localStorage，默认空白）。
  const presetSel = h('select', { class: 'gd-select gd-preset-pick', 'data-act': 'preset-pick', 'aria-label': '文体', title: '新建与导入的文体', onchange: e => { try { localStorage.setItem(PRESET_KEY, e.target.value) } catch { /* storage may be unavailable */ } } },
    h('option', { value: 'blank', text: '空白' }))
  const countEl = h('span', { class: 'gd-foot-n' })
  // #26 左栏两种视图：「文稿」（未归档，按年月）/「归档」（只读归档稿，按文体、年月、项目筛选）；检索框搜稿库全文。
  const viewDocsBtn = h('button', { type: 'button', class: 'gd-seg-b', role: 'tab', 'data-act': 'view-docs', 'aria-selected': 'true', onclick: () => setLeftView('docs') }, '文稿')
  const viewArchBtn = h('button', { type: 'button', class: 'gd-seg-b', role: 'tab', 'data-act': 'view-archive', 'aria-selected': 'false', onclick: () => setLeftView('archive') }, ic('folder'), '归档')
  const searchBox = h('input', { type: 'search', class: 'gd-search-in', 'data-role': 'doc-search', placeholder: '搜索全部稿件正文', 'aria-label': '检索稿库', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); runSearch() } if (e.key === 'Escape') { searchBox.value = ''; runSearch() } } })
  const searchBtn = iconBtn('search', '检索', { 'data-act': 'doc-search', onclick: () => runSearch() })
  const searchInfo = h('div', { class: 'gd-search-info', 'data-role': 'search-info', role: 'status', style: 'display:none' })
  const archPreset = h('select', { class: 'gd-select gd-arch-f', 'data-act': 'archive-preset', 'aria-label': '按文体筛选', onchange: () => renderList() })
  const archMonth = h('select', { class: 'gd-select gd-arch-f', 'data-act': 'archive-month', 'aria-label': '按年月筛选', onchange: () => renderList() })
  const archProject = h('select', { class: 'gd-select gd-arch-f', 'data-act': 'archive-project', 'aria-label': '按项目筛选', onchange: () => renderList() })
  const archFilters = h('div', { class: 'gd-arch-filters', 'data-role': 'archive-filters', style: 'display:none' }, archPreset, archMonth, archProject)
  const groupTitle = h('span', { class: 'gd-group-t', text: '你的文稿' })
  const leftToggleBtn = iconBtn('sidebar', '收起侧栏', { class: 'gd-left-toggle', 'data-act': 'toggle-left', title: '收起左侧文稿栏（⌘\\）', 'aria-expanded': 'true', onclick: () => toggleLeft(true) })
  const left = h('section', { class: 'gd-col gd-left', 'aria-label': '文稿' },
    h('div', { class: 'gd-ws' }, h('span', { class: 'gd-ws-ic' }, ic('spark')), h('span', { class: 'gd-ws-name', text: '公文写作台' }), leftToggleBtn),
    h('div', { class: 'gd-seg', role: 'tablist', 'aria-label': '左栏视图' }, viewDocsBtn, viewArchBtn),
    h('div', { class: 'gd-search' }, searchBox, searchBtn),
    searchInfo,
    h('div', { class: 'gd-group-head' }, groupTitle, importBtn, newBtn, importInput),
    h('div', { class: 'gd-preset-row', 'data-role': 'preset-row' }, h('span', { class: 'gd-preset-k', text: '文体' }), presetSel),
    archFilters,
    h('div', { class: 'gd-scroll' }, listEl),
    h('div', { class: 'gd-foot' }, countEl))

  const titleEl = h('h2', { class: 'gd-doc-title', text: '未打开文稿' })
  // #28 改标题：标题旁的小笔；正文首行有「# 标题」时对话框留空即用它。定稿 / 归档稿照常显示（标题不是正文，只改 meta）。
  const renameBtn = iconBtn('pen', '改标题', { class: 'gd-rename', 'data-act': 'rename', title: '改标题（导出 Word 的文件名随之变）', style: 'display:none', onclick: () => renameDoc() })
  const stageTag = h('span', { class: 'gd-tag', style: 'display:none' })
  const statusEl = h('span', { class: 'gd-status' })
  // #25 三道闸门（核实 / 润色 / 校验）：「需重过」一眼可见；点一下打开右栏「核实」。
  const gatesEl = h('span', { class: 'gd-gates', 'data-role': 'gates', role: 'group', 'aria-label': '闸门', style: 'display:none' })
  const stageSel = h('select', { class: 'gd-select gd-stage', 'data-act': 'stage', 'aria-label': '阶段', style: 'display:none', title: '阶段', onchange: e => setStage(e.target.value) },
    ...['draft', 'verify', 'polish'].map(s => h('option', { value: s, text: `阶段：${STAGE_LABEL[s]}` })))
  const saveBtn = iconBtn('save', '保存', { 'data-act': 'save', title: '保存（⌘S）', disabled: true, onclick: () => save() })
  const histBtn = iconBtn('history', '历史', { 'data-act': 'history', title: '历史版本', disabled: true, onclick: () => toggleHistory() })
  // 正文配图：选图 → 存进本稿 assets/ → 在光标所在段落后插入（也可以直接把图片粘贴 / 拖进稿纸）。
  const imgInput = h('input', { type: 'file', multiple: true, accept: DOC_IMAGE_ACCEPT, style: 'display:none', 'data-role': 'image-input', onchange: e => { insertImages(e.target.files); e.target.value = '' } })
  const imgBtn = iconBtn('image', '插图', { 'data-act': 'insert-image', title: '插入图片：放在光标所在段落后面；图片存进本稿，导出 Word 时带上（也可直接粘贴或拖进稿纸）', disabled: true, onclick: () => imgInput.click() })
  const panelBtn = iconBtn('panel', '对话面板', { 'data-act': 'panel', title: '显示 / 收起右侧对话面板', 'aria-expanded': 'true', onclick: () => togglePanel() })
  const freezeBtn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'freeze', title: '定稿：正文锁定，再改须另起新稿', disabled: true, onclick: () => freeze() }, '定稿')
  // R5: a frozen draft is never unfrozen; this is its only way on.
  const forkBtn = h('button', { type: 'button', class: 'gd-btn primary', 'data-act': 'fork', style: 'display:none', title: '以这份定稿为底生成一篇新稿，在新稿里继续改；定稿本身不动', onclick: () => fork() }, '另起新稿')
  // #26 定稿之后的三件事：归档（frozen → archived，只读、没有解档）、设为范文（选文体）、派生 PPT（逐页稿交 PPT Master）。
  const archiveBtn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'archive', style: 'display:none', title: '归档：放进「归档」页，只读、没有解档；要再改用「另起新稿」', onclick: () => archiveDoc() }, '归档')
  const sampleBtn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'set-sample', style: 'display:none', title: '把这篇定稿设为某个文体的范文（只读原稿）', onclick: () => openSamplePick() }, '设为范文')
  const pptBtn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'derive-ppt', style: 'display:none', title: '从定稿派生 PPT 逐页稿（只含定稿里的事实），交本机 PPT Master 生成', onclick: () => derivePpt() }, '派生 PPT')
  // #39 插件内直达设置：工具条最右的齿轮打开工作台内的设置抽屉（四分区与独立设置页同一套，见 openSettings）。
  const settingsBtn = iconBtn('gear', '设置', { 'data-act': 'open-settings', title: '设置：文体预设 / 数据源 / 模型分工 / Hermes 运行时 / 用量与采纳', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => openSettings() })
  const settingsBody = h('div', { class: 'gd-settings gd-drawer-body', 'data-role': 'settings-body' })
  // #46 有未保存修改时第一次 Esc / 点遮罩不关，在标题行下给这一句；平时 display:none，不占行。
  const settingsHint = h('div', { class: 'gd-drawer-hint', 'data-role': 'settings-unsaved', role: 'status', style: 'display:none', text: '有未保存的修改：再按一次 Esc（或再点一次遮罩）放弃；要留下请先点「保存」。' })
  const settingsDrawer = h('div', { class: 'gd-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': '写作工作台设置', 'data-role': 'settings-drawer', style: 'display:none', oninput: () => disarmSettings(), onchange: () => disarmSettings(), onclick: () => disarmSettings() },
    h('div', { class: 'gd-drawer-head' }, h('h2', { text: '设置' }), iconBtn('close', '关闭设置', { 'data-act': 'close-settings', onclick: () => closeSettings() })),
    settingsHint, settingsBody)
  const settingsMask = h('div', { class: 'gd-drawer-mask', 'data-role': 'settings-mask', style: 'display:none', onclick: () => requestCloseSettings() })
  const sampleEl = h('div', { class: 'gd-export gd-sample', 'data-role': 'sample-panel', style: 'display:none' })
  // #36 不设 role=status：派生中面板里有每秒刷新的秒数，整块播报会每秒读一次；阶段文字自带 aria-live（pptprogress.mjs）。
  const pptEl = h('div', { class: 'gd-export gd-ppt', 'data-role': 'ppt-result', style: 'display:none' })
  // #20/#64 导出 Word：定稿与过程稿都可导出；勾选「本机预览版」按 font_fallback 替换缺失公文字体（仅本机看效果，非正式件）。
  const exportBtn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'export', title: exportTitle(null), 'aria-label': '导出 Word', disabled: true, onclick: () => exportDoc() }, ic('download'), '导出 Word')
  const exportPreviewChk = h('input', { type: 'checkbox', 'data-act': 'export-preview', 'aria-label': '本机预览版', onchange: () => { state.exportPreview = exportPreviewChk.checked; renderExportBtn() } })
  const exportPreviewLabel = h('label', { class: 'gd-export-preview', title: '勾选后导出「本机预览版」：按 layout.yaml font_fallback 用本机已有字体替代缺失的公文字体，仅供本机看效果，不是正式件' }, exportPreviewChk, '本机预览版')
  const exportSlot = h('span', { class: 'gd-ctl-slot gd-export-slot', 'data-slot': 'export', title: exportTitle(null) }, exportBtn, exportPreviewLabel)
  const exportEl = h('div', { class: 'gd-export', 'data-role': 'export-result', role: 'status', style: 'display:none' })
  const historyEl = h('div', { class: 'gd-history', style: 'display:none' })
  const changesEl = h('div', { class: 'gd-changes', style: 'display:none' })
  // #45 无工具模式常驻提示条（稿纸上方）：当前所选 Agent 在本稿被认定拿不到写作台工具时显示；#55 写明宿主侧原因，带「查看 Hermes 运行时」。
  const noToolsEl = h('div', { class: 'gd-notools', 'data-role': 'notools-bar', role: 'status', style: 'display:none' })
  const paperHost = h('div', { class: 'gd-paper' }, h('div', { class: 'gd-paper-empty', text: '左侧选择一篇稿，或点「新建」。' }))
  // #22 换模型重写的两版并排面板：贴在所选段落下方（稿纸列内绝对定位），见 startRewrite。
  const rwPanel = h('div', { class: 'gd-rw', 'data-role': 'rewrite-panel', role: 'region', 'aria-label': '换模型重写', style: 'display:none' })
  const pageCol = h('div', { class: 'gd-page-col' }, exportEl, sampleEl, pptEl, historyEl, noToolsEl, changesEl, paperHost)
  // #66 左栏折叠后的常驻边缘展开把手（空态下底栏隐藏时仍可一键展开）与稿纸底部实时状态栏。
  const leftEdgeBtn = iconBtn('sidebar', '展开侧栏', { class: 'gd-left-edge', 'data-act': 'expand-left', title: '展开左侧文稿栏（⌘\\）', 'aria-expanded': 'false', onclick: () => toggleLeft(false) })
  const footExpandBtn = h('button', { type: 'button', class: 'gd-foot-btn gd-foot-expand', 'data-act': 'foot-expand-left', title: '展开左侧文稿栏（⌘\\）', style: 'display:none', onclick: () => toggleLeft(false) }, ic('sidebar'), '侧栏')
  const docStatsEl = h('span', { class: 'gd-doc-stats', 'data-role': 'doc-stats', 'aria-live': 'off' })
  const readonlyBadge = h('span', { class: 'gd-foot-badge', 'data-role': 'readonly-badge', style: 'display:none' })
  const focusBtnIc = ic('focus')
  const focusBtnTx = h('span', { text: '专注' })
  const focusBtn = h('button', { type: 'button', class: 'gd-foot-btn gd-focus-btn', 'data-act': 'toggle-focus', 'aria-pressed': 'false', title: '专注写作模式：同时收起左右栏（⌘⇧\\）', onclick: () => toggleFocus() }, focusBtnIc, focusBtnTx)
  const paperFoot = h('div', { class: 'gd-paper-foot', 'data-role': 'paper-foot', style: 'display:none' },
    h('div', { class: 'gd-paper-foot-l' }, footExpandBtn, docStatsEl),
    h('div', { class: 'gd-paper-foot-r' }, readonlyBadge, focusBtn))
  const center = h('section', { class: 'gd-col gd-center', 'aria-label': '稿纸' },
    h('div', { class: 'gd-head gd-center-head gd-toolbar', role: 'toolbar', 'aria-label': '稿件工具' },
      h('div', { class: 'gd-tools' }, stageSel, saveBtn, histBtn, imgBtn, imgInput),
      h('div', { class: 'gd-doc-id' }, titleEl, renameBtn, stageTag, statusEl, gatesEl),
      h('div', { class: 'gd-tools' }, panelBtn, exportSlot, freezeBtn, archiveBtn, sampleBtn, pptBtn, forkBtn, settingsBtn)),
    leftEdgeBtn,
    h('div', { class: 'gd-paper-wrap' }, pageCol),
    paperFoot)

  // #15 谁来写这段稿；只列能调用本插件工具的 Agent（dsh 未安装时移除，原因写在 title）。
  const agentSel = h('select', { class: 'gd-select gd-agent', 'data-act': 'agent', 'aria-label': '执行 Agent', title: '执行 Agent', onchange: e => setAgent(e.target.value) })
  // 模型与思考等级在输入框底部控制行（左：附件「+」、模型、思考等级）。哪个能用由 state.agentCaps 决定（agents.mjs
  // AGENT_CAPS）：关着的控件照样占位、置灰，悬停提示写原因；开关打开后同一个控件直接可用，不改结构。
  const modelLabel = h('span', { class: 'gd-model-name', text: '选模型' })
  // 宿主目录（Hermes）：点开宿主「换模型」选择器。
  const pickBtn = h('button', { type: 'button', class: 'gd-pill gd-model-pill', 'data-act': 'pick-model', 'aria-label': '换模型', title: '换模型', onclick: () => pickRoleModel() }, modelLabel, ic('chev'))
  // dsh 的模型来自它自己的目录（宿主「换模型」选择器只列 Person 目录），所以用本地下拉。
  const agentModelSel = h('select', { class: 'gd-select gd-agent-model', 'data-act': 'agent-model', 'aria-label': '模型', title: '模型', style: 'display:none', onchange: e => setAgentModel(e.target.value) })
  // 思考等级：宿主选择器不带等级（ClientModelSelection 无 reasoningEffort），所以这里自己做控件。
  const effortSel = h('select', { class: 'gd-select gd-effort', 'data-act': 'effort', 'aria-label': '思考等级', title: '思考等级', disabled: true, onchange: e => setEffort(e.target.value) })
  // 禁用的控件不触发悬停：提示同时写在外层占位上。
  const modelSlot = h('span', { class: 'gd-ctl-slot', 'data-slot': 'model' }, pickBtn, agentModelSel)
  const effortSlot = h('span', { class: 'gd-ctl-slot', 'data-slot': 'effort' }, effortSel)
  // #21 对话栏顶部「当前角色 · 模型」：点击打开宿主模型选择器，再选「仅本次 / 本稿都用」。
  const roleText = h('span', { class: 'gd-role-t', text: '起草 · 未选模型' })
  const roleTag = h('span', { class: 'gd-role-tag', 'data-role': 'role-source' })
  const roleBtn = h('button', { type: 'button', class: 'gd-pill gd-role', 'data-act': 'role-model', 'aria-label': '当前角色与模型', title: '当前角色与模型', disabled: true, onclick: () => pickRoleModel() }, roleText, roleTag)
  const roleClear = h('button', { type: 'button', class: 'gd-link', 'data-act': 'role-clear', title: '清除本稿对这个角色的模型设置，回到全局「模型分工」', style: 'display:none', onclick: () => clearDocOverride() }, '恢复全局')
  const chatEl = h('div', { class: 'gd-chat', 'aria-live': 'polite' })
  const composerHint = h('span', { class: 'gd-hint', text: composerHintText(false) })
  const input = h('textarea', { class: 'gd-textarea', 'aria-label': '修改要求', placeholder: '修改要求，例如：把第二段改得更简洁', disabled: true, oninput: () => recordComposer(), onpaste: e => pasteFiles(e), onkeydown: e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() } } })
  const sendBtn = h('button', { type: 'button', class: 'gd-send', 'data-act': 'send', title: '发送（⌘↩）', 'aria-label': '发送', disabled: true, onclick: () => send() }, ic('up'))
  const stopBtn = iconBtn('stop', '停止', { 'data-act': 'stop', style: 'display:none', onclick: () => state.live?.stop().catch(() => {}) })
  // #35 运行态条：紧贴输入区上方，发送即出现「思考中… · 已用 N 秒」，随事件切换阶段；旁边带一个「停止」（与输入区停止键同一动作）。
  // 思考块与工具条目也由它的当前一轮（RunTrace）画进对话（runstatus.mjs）。
  state.status = new RunStatus({ h, onStop: () => state.live?.stop().catch(() => {}) })
  // #11 chat attachments: images and files go to the host upload endpoint; see attach.mjs.
  const attachInput = h('input', { type: 'file', multiple: true, accept: ATTACH_ACCEPT, style: 'display:none', 'data-role': 'attach-input', onchange: e => { addAttachments(e.target.files); e.target.value = '' } })
  const attachBtn = h('button', { type: 'button', class: 'gd-round gd-attach-btn', 'data-act': 'attach', title: '添加图片或文件（单个不超过 50MB）', 'aria-label': '附件', disabled: true, onclick: () => attachInput.click() }, ic('plus'))
  const chipsEl = h('div', { class: 'gd-chips', style: 'display:none' })
  // #38 引用条：选区工具条「引用到对话」挂上的段落，一条一个 chip（第 n 段 · 前 20 字…，带 ×）；与附件分开，不进 attachments。
  const quoteEl = h('div', { class: 'gd-chips gd-quotes', 'data-role': 'quotes', 'aria-label': '引用的段落', style: 'display:none' })
  // #29 附件没能带回来时（刷新后 File 丢失、定稿时移出）在输入区明示，点「知道了」收起。
  const lostEl = h('div', { class: 'gd-attach-lost', 'data-role': 'attach-lost', role: 'status', style: 'display:none' })
  // 右栏双 Tab：「对话」与「修改」；修改 Tab 镜像中栏的修改卡片（同一份 state.doc，不另发请求）。
  const changesCount = h('span', { class: 'gd-tab-n', style: 'display:none' })
  const tabChat = h('button', { type: 'button', class: 'gd-tab', role: 'tab', 'data-tab': 'chat', 'aria-selected': 'true', onclick: () => setTab('chat') }, ic('chat'), '对话')
  const tabChanges = h('button', { type: 'button', class: 'gd-tab', role: 'tab', 'data-tab': 'changes', 'aria-selected': 'false', onclick: () => setTab('changes') }, ic('diff'), '修改', changesCount)
  const changesSide = h('div', { class: 'gd-side-changes', role: 'tabpanel', 'aria-label': '修改', style: 'display:none' })
  // #23 「引用内容」：本稿下一次运行的上下文包（§7.4），逐块查看、临时取消；只对下一次发送生效，不改文件。
  const tabContext = h('button', { type: 'button', class: 'gd-tab', role: 'tab', 'data-tab': 'context', 'aria-selected': 'false', onclick: () => setTab('context') }, ic('doc'), '引用内容')
  const contextSide = h('div', { class: 'gd-side-changes gd-side-context', role: 'tabpanel', 'aria-label': '引用内容', 'data-role': 'context-panel', style: 'display:none' })
  // #25 「核实」：核实清单、三种对照视图、自动校验、闸门、数据台账、领导意见。
  const tabVerify = h('button', { type: 'button', class: 'gd-tab', role: 'tab', 'data-tab': 'verify', 'aria-selected': 'false', onclick: () => setTab('verify') }, ic('check'), '核实')
  const verifySide = h('div', { class: 'gd-side-changes gd-side-verify', role: 'tabpanel', 'aria-label': '核实', 'data-role': 'verify-panel', style: 'display:none' })
  // #66 输入区上方的公文快捷指令胶囊条：点击仅填入输入框并聚焦（不自动发送），未开稿或运行中禁用。
  const promptBar = h('div', { class: 'gd-prompt-bar', 'data-role': 'prompt-bar', 'aria-label': '公文快捷指令' })
  const chatPane = h('div', { class: 'gd-chat-pane', role: 'tabpanel', 'aria-label': '对话' },
    h('div', { class: 'gd-head gd-chat-head' }, agentSel, roleBtn, roleClear, h('span', { class: 'gd-spacer' }), iconBtn('close', '收起对话面板', { 'data-act': 'close-panel', onclick: () => togglePanel(false) })),
    chatEl,
    state.status.el,
    h('div', { class: 'gd-composer-wrap' },
      promptBar,
      h('div', { class: 'gd-composer' }, lostEl, quoteEl, chipsEl, input, attachInput,
        h('div', { class: 'gd-row gd-ctl' }, h('div', { class: 'gd-row gd-ctl-left' }, attachBtn, modelSlot, effortSlot), h('div', { class: 'gd-row' }, stopBtn, sendBtn))),
      composerHint))
  const right = h('section', { class: 'gd-col gd-right', 'aria-label': '助手' },
    // 一个对话框：右栏只有对话。「修改」改成稿纸旁的批注；「引用内容」「核实」两个页签不再挂到页面上
    // （tabChanges / tabContext / tabVerify 与三个面板只留着对象，不进 DOM；资料照常随每轮下发，要核对就在对话里说）。
    chatPane)
  // 窗口 <1200px 时右栏收成这个悬浮按钮，点开为浮层。
  const fab = h('button', { type: 'button', class: 'gd-fab', 'data-act': 'open-panel', title: '打开对话面板', 'aria-label': '打开对话面板', onclick: () => togglePanel(true) }, ic('chat'))

  const shell = h('div', { class: 'gd-root' }, left, center, right, fab, settingsMask, settingsDrawer)
  root.append(shell)

  // ---------- #60 空白稿纸区：开箱引导 / 常规空态（onboarding.mjs） ----------
  // 没开稿时调 renderEmptyPaper：稿库一篇未归档稿都没有且没点过「不再提示」→ 引导卡；否则常规空态 + 「查看开箱引导」小入口。
  // 模式没变、画的那一份还在稿纸区时不重画（loadList 每次刷新都会来问一遍）；稿纸区被别的内容换掉（开过稿）后，「查看开箱引导」的强制显示随之作废。
  state.guide = { mode: '', node: null, stop: null, forced: false }
  function renderEmptyPaper(force = false) {
    if (state.id || state.disposed) return
    const g = state.guide
    const attached = Boolean(g.node) && paperHost.firstChild === g.node
    if (!force && !attached) g.forced = false
    const mode = emptyMode({ docOpen: false, docCount: deskDocs(state.docs).length, dismissed: guideDismissed(localStorage), forced: g.forced })
    if (!force && attached && mode === g.mode) return
    g.stop?.(); g.stop = null
    g.mode = mode
    if (mode === 'guide') {
      const box = h('div', { class: 'gd-guide-host' })
      paperHost.className = 'gd-paper gd-paper-guide'
      paperHost.replaceChildren(box)
      g.node = box
      g.stop = mountGuide(box, ctx, { h, errText, onNew: id => newFromGuide(id), onSettings: (role, opts) => openSection(role, opts), onDismiss: () => { g.forced = false; renderEmptyPaper(true) } })
    } else {
      g.node = h('div', { class: 'gd-paper-empty' }, '左侧选择一篇稿，或点「新建」。', h('br'),
        h('button', { type: 'button', class: 'gd-link', 'data-act': 'guide-open', title: '三步看清稿件仓库与文体、模型与出件环境、自有知识库接入', onclick: () => { g.forced = true; renderEmptyPaper(true) } }, '查看开箱引导'))
      paperHost.className = 'gd-paper'
      paperHost.replaceChildren(g.node)
    }
  }
  state.renderEmpty = force => renderEmptyPaper(force)
  // 设置抽屉：记下鼠标是否按着（disarmSettings 据此把收起提示推迟到这次点击之后，见那里的注释）。
  settingsDrawer.addEventListener('pointerdown', () => { settings.pressing = true }, true)
  const onPointerUp = () => {
    if (!settings.pressing) return
    settings.pressing = false
    setTimeout(() => { if (settings.hideHint) { settings.hideHint = false; if (!settings.armed) settingsHint.style.display = 'none' } }, 0)
  }
  window.addEventListener('pointerup', onPointerUp, true)
  window.addEventListener('pointercancel', onPointerUp, true)
  // 设置「开箱引导」一栏点了「重新显示」：事件从抽屉冒泡上来，空白稿纸区立刻换成引导卡（有稿开着时等回到空态再显示）。
  shell.addEventListener(GUIDE_OPEN_EVENT, () => { state.guide.forced = true; renderEmptyPaper(true) })
  /** #60 引导里「新建通知」这类按钮：先把左栏文体下拉切到该文体（与手选一样记进本机），再走「新建」。 */
  async function newFromGuide(preset) {
    if ([...presetSel.options].some(o => o.value === preset)) { presetSel.value = preset; try { localStorage.setItem(PRESET_KEY, preset) } catch { /* storage may be unavailable */ } }
    await createBlank()
  }
  /**
   * #60 打开设置并滚到某一栏（数据源 / 模型分工）。该栏自己的内容一画好（不再是「读取中」占位）就滚过去，
   * 不等后面的分区挂完（Hermes 运行时探测要几秒）；一直没等到才在全部挂完后再滚。
   */
  async function openSection(role, opts) {
    const opening = openSettings()
    const sel = `[data-role="${role}"]`
    const focusTarget = el => {
      if (!opts?.focus || !el?.querySelector) return
      if (opts.focus === 'preset-sample') {
        const target = el.querySelector('[data-field="new-name"]') || el.querySelector('[data-act="preset-create-with-samples"]')
        target?.scrollIntoView?.({ block: 'nearest' })
        target?.focus?.()
      } else if (opts.focus === 'local-folder') {
        const card = el.querySelector('[data-type="fts"]')
        card?.scrollIntoView?.({ block: 'nearest' })
        const btn = card?.querySelector?.('[data-act="source-browse-dir"]') || el.querySelector('[data-act="source-add-fts"]')
        btn?.focus?.()
      }
    }
    let done = false
    for (let i = 0; i < 80 && settings.open && !done; i++) {
      const el = settingsBody.querySelector(sel)
      if (el && el.children.length > 1 && !el.querySelector(':scope > .gd-empty')) { el.scrollIntoView?.({ block: 'start' }); focusTarget(el); done = true } else await new Promise(r => setTimeout(r, 100))
    }
    await opening
    if (!done) {
      const el = settingsBody.querySelector(sel)
      el?.scrollIntoView?.({ block: 'start' })
      focusTarget(el)
    }
  }

  // ---------- panel & tabs ----------
  const narrowMq = window.matchMedia?.('(max-width: 1199px)')
  const panelShown = () => (narrowMq?.matches ? shell.classList.contains('panel-open') : !shell.classList.contains('panel-hidden'))
  state.leftHidden = (() => { try { return localStorage.getItem(LEFT_COLLAPSED_KEY) === '1' } catch { return false } })()
  state.focusMode = false
  state.focusPrev = null
  const scheduleAnnoLayout = () => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (!state.disposed) state.anno?.relayout?.() })
    else state.anno?.relayout?.()
  }
  function syncLayoutControls() {
    shell.classList.toggle('left-hidden', Boolean(state.leftHidden))
    shell.classList.toggle('focus-mode', Boolean(state.focusMode))
    leftToggleBtn.setAttribute('aria-expanded', String(!state.leftHidden))
    leftEdgeBtn.setAttribute('aria-expanded', String(!state.leftHidden))
    footExpandBtn.style.display = state.leftHidden ? '' : 'none'
    focusBtn.setAttribute('aria-pressed', String(Boolean(state.focusMode)))
    focusBtn.classList.toggle('active', Boolean(state.focusMode))
    focusBtn.title = state.focusMode ? '退出专注模式，恢复侧栏（⌘⇧\\）' : '专注写作模式：同时收起左右栏（⌘⇧\\）'
    focusBtnIc.innerHTML = ICONS[state.focusMode ? 'unfocus' : 'focus'] || ''
    focusBtnTx.textContent = state.focusMode ? '退出专注' : '专注'
  }
  function toggleLeft(force, { persist = true, keepFocus = false } = {}) {
    const hide = force === undefined ? !state.leftHidden : Boolean(force)
    state.leftHidden = hide
    if (persist) { try { localStorage.setItem(LEFT_COLLAPSED_KEY, hide ? '1' : '0') } catch { /* 存储不可用时忽略 */ } }
    if (!hide && !keepFocus && state.focusMode) { state.focusMode = false; state.focusPrev = null }
    syncLayoutControls()
    scheduleAnnoLayout()
  }
  function togglePanel(force, { keepFocus = false } = {}) {
    const show = force === undefined ? !panelShown() : Boolean(force)
    if (narrowMq?.matches) shell.classList.toggle('panel-open', show)
    else shell.classList.toggle('panel-hidden', !show)
    panelBtn.setAttribute('aria-expanded', String(panelShown()))
    if (show && !keepFocus && state.focusMode) { state.focusMode = false; state.focusPrev = null; syncLayoutControls() }
    scheduleAnnoLayout()
  }
  function toggleFocus(force) {
    const on = force === undefined ? !state.focusMode : Boolean(force)
    if (on) {
      if (!state.focusMode) state.focusPrev = { leftHidden: Boolean(state.leftHidden), panelOpen: panelShown() }
      state.focusMode = true
      toggleLeft(true, { persist: false, keepFocus: true })
      togglePanel(false, { keepFocus: true })
      return
    }
    const prev = state.focusPrev
    state.focusMode = false
    state.focusPrev = null
    const restoreBoth = !prev || (prev.leftHidden && !prev.panelOpen)
    toggleLeft(restoreBoth ? false : prev.leftHidden, { persist: false, keepFocus: true })
    togglePanel(restoreBoth ? !narrowMq?.matches : prev.panelOpen, { keepFocus: true })
  }
  // ---------- #39 settings drawer ----------
  // 每次打开现挂四分区、关闭即卸载（调各分区返回的 stop）并清空：同一时刻工作台里至多一份设置在挂，
  // 也不会拿着打开前的旧数据。四分区对 localStorage 只读（settings-roles 读 modelKey 取「以后都用」候选），写的是稿件仓库里的文件。
  // #46 armed：已因「有未保存的修改」拦过一次 Esc / 点遮罩，下一次同类手势就关闭并丢弃。
  const settings = { open: false, seq: 0, stop: null, armed: false }
  function disarmSettings() {
    settings.armed = false
    // #60 鼠标按着时先不收提示：改过的输入框在按下「保存」那一刻失焦触发 change，此时收起提示会让抽屉正文上移一行，
    // 松手落到别处，这一下「保存」就点空了（真机实测）。松手、这次点击派发完再收（见 #60 段的 pointerup）。
    if (settings.pressing) { settings.hideHint = true; return }
    settingsHint.style.display = 'none'
  }
  // #46 Esc 与点遮罩（容易误触的两种关闭手势）走这里：没有未保存修改 → 和以前一样一次就关；
  // 有 → 第一次只在抽屉里亮一句提示、不关，第二次才关闭并丢弃。不弹模态确认框。
  // 点 × 是瞄准了按钮的明确动作，仍直接 closeSettings（一次就关、丢弃未保存修改）。提示亮着时在抽屉里再编辑或点击（含点「保存」）会撤销「已拦过一次」、收起提示。
  function requestCloseSettings() {
    if (!settings.open) return
    const dirty = typeof settings.stop?.dirty === 'function' ? settings.stop.dirty() : Boolean(settingsBody.firstChild?.dirtyEarly?.()) // #60 分区还没挂完也照样拦
    if (!dirty || settings.armed) return closeSettings()
    settings.armed = true
    settingsHint.style.display = ''
  }
  async function openSettings() {
    if (settings.open || state.disposed) return
    settings.open = true
    const seq = ++settings.seq
    settingsBtn.setAttribute('aria-expanded', 'true')
    settingsMask.style.display = ''
    settingsDrawer.style.display = ''
    const body = h('div', { class: 'gd-drawer-sections' })
    settingsBody.replaceChildren(body)
    settingsDrawer.querySelector('[data-act="close-settings"]')?.focus()
    let stop = null
    try { stop = await mountSettingSections(body, ctx, { onRuntime: diag => setRuntime(diag) }) } catch (e) { body.append(h('div', { class: 'gd-empty', text: `设置读取失败：${errText(e)}` })) }
    // 挂载期间已关掉（或已重开出新的一份）：这份马上卸掉，不留第二份。
    if (seq !== settings.seq || !settings.open) { if (typeof stop === 'function') await Promise.resolve(stop()).catch(() => {}); return }
    settings.stop = stop
  }
  async function closeSettings() {
    if (!settings.open) return
    settings.open = false
    settings.seq++
    disarmSettings()
    settingsBtn.setAttribute('aria-expanded', 'false')
    settingsMask.style.display = 'none'
    settingsDrawer.style.display = 'none'
    settingsBody.replaceChildren()
    const stop = settings.stop
    settings.stop = null
    if (typeof stop === 'function') await Promise.resolve(stop()).catch(() => {})
    if (state.disposed) return
    settingsBtn.focus()
    // 设置里改过的东西回到工作台：左栏文体下拉（预设新建 / 改名 / 删除）、对话栏角色条（模型分工）、引用内容（数据源）。
    await loadPresets()
    if (!state.id) state.renderEmpty?.(true) // #60 没开稿：开箱引导重读一遍（刚配好的数据源 / 模型立刻反映）
    if (state.id && !state.running) { await refreshRole(); loadContext() }
  }
  const onMq = () => panelBtn.setAttribute('aria-expanded', String(panelShown()))
  narrowMq?.addEventListener?.('change', onMq)
  onMq()
  syncLayoutControls()
  function setTab(tab) {
    // 一个对话框：右栏只有对话，旧入口（tab 取什么值都一样）一律落在对话上。
    void tab
    chatPane.style.display = ''
  }
  // 对话空态：问候语 + 当前稿件引用卡片 + 一句说明。引用卡片下行只写类型「文稿」、不写阶段：卡片只在 openChat 时画，
  // setStage/freeze 走 keepChat 不重画，写阶段会过期；阶段看顶部工具条。保留 gd-empty 类：addMsg 据此清空空态。
  function greet(text, attrs = {}) {
    const m = state.doc?.meta
    const slot = h('div', { class: 'gd-greet-prompts', 'data-role': 'greet-prompts', 'aria-label': '推荐快捷指令' })
    state.fillGreetPrompts?.(slot)
    return h('div', { class: 'gd-empty gd-greet', ...attrs },
      h('div', { class: 'gd-greet-badge', 'aria-hidden': 'true' }, ic('spark')),
      h('div', { class: 'gd-greet-t', text: '有什么我可以帮你的？' }),
      m ? h('div', { class: 'gd-ref', title: m.title }, h('span', { class: 'gd-ref-ic' }, ic('doc')),
        h('span', { class: 'gd-ref-tx' }, h('span', { class: 'gd-ref-n', text: m.title }), h('span', { class: 'gd-ref-k', text: '文稿' }))) : null,
      h('div', { class: 'gd-greet-s', text }),
      slot)
  }
  chatEl.append(greet('打开文稿后，在这里提修改要求。助手只提交「修改」，接受与否由你定。'))

  // ---------- #66 实时稿件统计与公文快捷指令 ----------
  const currentBodyText = () => (typeof state.liveBody === 'string' && state.liveBodyFor === state.id ? state.liveBody : (state.doc?.body ?? ''))
  function renderStatsNow(markdown) {
    clearTimeout(state.statsTimer)
    state.statsTimer = null
    if (!state.id || !state.doc) {
      state.liveBody = null
      state.liveBodyFor = ''
      state.lastDocEmpty = null
      paperFoot.style.display = 'none'
      docStatsEl.textContent = ''
      docStatsEl.title = ''
      readonlyBadge.style.display = 'none'
      readonlyBadge.textContent = ''
      return
    }
    const md = typeof markdown === 'string' ? markdown : currentBodyText()
    state.liveBody = md
    state.liveBodyFor = state.id
    const stats = countDocStats(md)
    paperFoot.style.display = ''
    docStatsEl.textContent = formatStatsText(stats)
    docStatsEl.title = formatStatsTitle(stats)
    const st = state.doc.meta?.stage
    const isFrozen = st === 'frozen' || st === 'archived'
    readonlyBadge.style.display = isFrozen ? '' : 'none'
    readonlyBadge.className = `gd-foot-badge ${st === 'archived' ? 'archived' : ''}`.trim()
    readonlyBadge.textContent = st === 'archived' ? '只读 · 已归档' : isFrozen ? '只读 · 已定稿' : ''
    const prevEmpty = state.lastDocEmpty
    state.lastDocEmpty = stats.empty
    if (prevEmpty !== null && prevEmpty !== stats.empty) syncPrompts()
  }
  state.renderStats = (markdown, { debounce = false } = {}) => {
    clearTimeout(state.statsTimer)
    if (debounce && state.id && state.doc) {
      if (typeof markdown === 'string') { state.liveBody = markdown; state.liveBodyFor = state.id }
      state.statsTimer = setTimeout(() => { if (!state.disposed) renderStatsNow(markdown) }, STATS_DEBOUNCE_MS)
      return
    }
    renderStatsNow(markdown)
  }
  function fillComposerPrompt(promptText) {
    if (!state.id || !state.doc || state.running || input.disabled) return
    const res = applyPromptText(input.value, promptText)
    if (res.changed) {
      input.value = res.value
      recordComposer()
    }
    input.focus?.()
    try { const end = input.value.length; input.setSelectionRange?.(end, end) } catch { /* 忽略不支持选区的环境 */ }
  }
  function promptContext() {
    const m = state.doc?.meta
    const preset = m?.preset || 'blank'
    const presetName = state.presetNames?.[preset] || [...(presetSel.options || [])].find(o => o.value === preset)?.textContent || ''
    return { stage: m?.stage || 'draft', preset, presetName, empty: !String(currentBodyText()).trim() }
  }
  function fillPromptSlot(slot, surface) {
    if (!slot) return
    const hasDoc = Boolean(state.id && state.doc)
    if (surface === 'greet' && !hasDoc) {
      if (slot.dataset) slot.dataset.promptSig = ''
      slot.style.display = 'none'
      slot.replaceChildren()
      return
    }
    const disabled = !hasDoc || Boolean(state.running) || Boolean(input.disabled)
    const pctx = hasDoc ? promptContext() : { stage: 'draft', preset: '', presetName: '', empty: true }
    const sig = `${surface}|${hasDoc ? 1 : 0}|${disabled ? 1 : 0}|${pctx.stage}|${pctx.preset}|${pctx.presetName}|${pctx.empty ? 1 : 0}`
    if (slot.dataset?.promptSig === sig) return
    if (slot.dataset) slot.dataset.promptSig = sig
    slot.style.display = ''
    const lockTip = !hasDoc ? '先在左侧打开或新建一篇文稿' : '助手正在运行，请稍候'
    const items = quickPrompts({ ...pctx, surface })
    if (surface === 'greet') {
      slot.replaceChildren(...items.map(it => h('button', {
        type: 'button',
        class: 'gd-greet-chip',
        'data-act': 'quick-prompt',
        'data-surface': 'greet',
        'data-prompt-id': it.id,
        disabled,
        title: disabled ? lockTip : `${it.prompt}\n（点击填入输入框，不自动发送）`,
        onclick: () => fillComposerPrompt(it.prompt),
      }, h('span', { class: 'gd-greet-chip-t', text: it.label }), h('span', { class: 'gd-greet-chip-d', text: it.desc }))))
      return
    }
    slot.replaceChildren(...items.map(it => h('button', {
      type: 'button',
      class: 'gd-prompt-chip',
      'data-act': 'quick-prompt',
      'data-surface': 'bar',
      'data-prompt-id': it.id,
      disabled,
      title: disabled ? lockTip : `${it.desc}（点击填入输入框，不自动发送）`,
      onclick: () => fillComposerPrompt(it.prompt),
    }, it.label)))
  }
  state.fillGreetPrompts = slot => fillPromptSlot(slot, 'greet')
  function syncPrompts() {
    fillPromptSlot(promptBar, 'bar')
    chatEl.querySelectorAll('.gd-greet-prompts').forEach(slot => fillPromptSlot(slot, 'greet'))
  }
  state.syncPrompts = syncPrompts
  syncPrompts()

  const onKey = e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save() }
    else if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.isComposing && (e.key === '\\' || e.code === 'Backslash')) {
      if (settings.open || root.querySelector('.gd-modal-mask')) return
      e.preventDefault()
      if (e.shiftKey) toggleFocus()
      else toggleLeft()
    }
    else if (e.key === 'Escape' && settings.open) { e.preventDefault(); requestCloseSettings() } // #39；#46 有未保存修改时两步关
  }
  window.addEventListener('keydown', onKey)

  // ---------- list & create ----------
  async function loadList() {
    try {
      const res = await ctx.rpc.call('doc.list', { limit: 200 })
      state.docs = res.items
      if (!state.id) state.renderEmpty?.() // #60 没开稿时稿库数变了（第一篇建出来 / 最后一篇删掉）→ 空白稿纸区跟着换
      // #26 归档页另有数据源（state.archived，按 stage=archived 取完）：在归档视图时一起刷新，否则只刷文稿树。
      if (state.leftView === 'archive') await loadArchived()
      else renderList()
      return res
    } catch (e) { listEl.replaceChildren(h('li', { class: 'gd-empty', text: `读取失败：${errText(e)}` })) }
  }
  // #13 文件树：根级为年月文件夹（「2026 / 12月」），其下是稿件；收起的分组记在 localStorage（TREE_KEY）。
  function renderList() {
    // #26 检索结果在时列命中，不画文稿树；「归档」视图列归档稿（带筛选）。
    if (state.search) { renderSearch(); return }
    if (state.leftView === 'archive') { renderArchive(); return }
    const docs = deskDocs(state.docs)
    countEl.textContent = docs.length ? `共 ${docs.length} 篇` : ''
    if (!docs.length) { listEl.replaceChildren(h('div', { class: 'gd-empty', text: '还没有文稿。点「新建」得到一篇空白稿，或点「导入」带入已有文档。' })); return }
    listEl.replaceChildren(...groupDocs(docs).map(g => {
      const open = !state.collapsed.has(g.key)
      return h('li', { class: open ? 'gd-folder open' : 'gd-folder', role: 'treeitem', 'aria-expanded': String(open), 'data-group': g.key },
        h('button', { type: 'button', class: 'gd-node', 'data-act': 'folder', title: open ? `收起 ${g.label}` : `展开 ${g.label}`, onclick: () => toggleGroup(g.key) },
          ic('chev'), h('span', { class: 'gd-folder-ic' }, ic('folder')), h('span', { class: 'gd-node-t', text: g.label }), h('span', { class: 'gd-node-n', text: String(g.docs.length) })),
        open ? h('ul', { role: 'group' }, ...g.docs.map(docRow)) : null)
    }))
  }
  const docRow = d => h('li', { class: d.id === state.id ? 'gd-doc active' : 'gd-doc', role: 'treeitem', tabindex: '0', 'aria-selected': String(d.id === state.id), 'data-id': d.id,
    title: `${docLabel(d, state.docs)}\n${STAGE_LABEL[d.stage] || d.stage} · 更新于 ${fmtTime(d.updated_at)}${d.pending ? ` · ${d.pending} 条修改待处理` : ''}`,
    onclick: () => openDoc(d.id), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDoc(d.id) } } },
    h('span', { class: 'gd-doc-ic' }, ic('doc')),
    h('span', { class: isUntitled(d.title) ? 't untitled' : 't', text: docLabel(d, state.docs) }),
    h('span', { class: 'm' }, d.pending ? h('span', { class: 'gd-tag pending', text: `${d.pending} 条修改` }) : null, h('span', { class: `gd-tag ${d.stage === 'frozen' ? 'frozen' : ''}`, text: STAGE_LABEL[d.stage] || d.stage })),
    delBtn(d, state.docs))
  // ---------- #54 删除稿件 ----------
  // 行尾删除按钮（左栏文稿树与归档页共用）：平时透明，行悬停 / 行内聚焦时可见（opacity，不用 display:none——那样 Tab 到不了）。
  // 按钮在 <li> 里：click 与 keydown 都要 stopPropagation，否则在按钮上按 Enter / 空格会冒泡到行的 onkeydown 顺带打开这篇。
  function delBtn(d, all) {
    const label = docLabel(d, all)
    return h('button', { type: 'button', class: 'gd-row-del', 'data-act': 'doc-delete', title: '删除这篇稿', 'aria-label': `删除《${label}》`,
      onclick: e => { e.stopPropagation(); deleteDoc(d) }, onkeydown: e => { e.stopPropagation() } }, ic('trash'))
  }
  // 先确认（文案按阶段不同）→ doc.delete → 忘掉本页里这篇的一切（对话、草稿、附件、在跑的任务）→ 删的是当前稿就回空态 → 刷新列表。
  // 失败只提示，不动任何页面状态、不刷新列表。
  async function deleteDoc(d) {
    if (state.deleting) return
    const ok = await ctx.ui.confirm?.(deleteConfirmText(d))
    if (!ok) return
    state.deleting = true
    try {
      const res = await ctx.rpc.call('doc.delete', { id: d.id })
      forgetDoc(d.id)
      if (state.id === d.id) resetToEmpty()
      ctx.ui.notify(deletedText({ title: res.title || d.title }), 'success')
      await loadList()
      if (state.search) runSearch()
    } catch (e) { ctx.ui.notify(`删除失败：${errText(e)}`, 'error') } finally { state.deleting = false }
  }
  // 被删的稿在本页留下的东西全部丢掉：停放的对话栏（关订阅）、输入框草稿与附件、核实运行、派生 PPT、重写面板。切回该 id 不复活。
  function forgetDoc(id) {
    state.chats.take(id, '', '').dropped.forEach(closeParked)
    state.composers.forget(id)
    if (state.frozenDropped?.id === id) state.frozenDropped = null
    if (state.verifyRun?.id === id) {
      clearTimeout(state.verifyTimer)
      const live = state.verifyLive
      state.verifyLive = null
      if (live) Promise.resolve(live.close()).catch(() => {})
      state.verifyRun = null
    }
    if (state.pptRun?.id === id) state.pptRun.ac.abort()
    if (state.rewrite?.id === id) closeRewrite()
  }
  // 删的是当前打开的稿：稿纸、标题、工具条、对话栏、输入区全部回到页面刚打开、没有稿时的样子；进行中的打开 / 对话作废。
  function resetToEmpty() {
    state.openSeq++
    state.chatSeq++
    closeLive()
    state.chatDoc = ''; state.chatAgent = ''; state.chatReady = false
    state.bubble = null; state.pending = null
    state.status?.take()
    state.anno?.detach()
    state.paperFor = ''
    state.paper?.destroy()
    state.paper = null
    state.doc = null
    state.id = ''
    state.dirty = false
    state.verify = null
    state.verifyView = { seg: 'issues' }
    state.ctxOff = new Set()
    paperHost.className = 'gd-paper'
    paperHost.replaceChildren(h('div', { class: 'gd-paper-empty', text: '左侧选择一篇稿，或点「新建」。' }))
    state.renderEmpty?.() // #60 换成开箱引导或带「查看开箱引导」入口的常规空态
    titleEl.textContent = '未打开文稿'
    titleEl.title = ''
    for (const el of [renameBtn, stageTag, stageSel, forkBtn, archiveBtn, sampleBtn, pptBtn, gatesEl]) el.style.display = 'none'
    saveBtn.style.display = ''; saveBtn.disabled = true
    histBtn.disabled = true
    freezeBtn.style.display = ''; freezeBtn.disabled = true
    statusEl.className = 'gd-status'; statusEl.textContent = ''; statusEl.title = ''
    renderExportBtn()
    for (const el of [exportEl, sampleEl, historyEl]) { el.style.display = 'none'; el.replaceChildren() }
    state.exported = null; state.sampleFor = ''
    if (!state.pptBusy) { pptEl.style.display = 'none'; pptEl.replaceChildren(); state.ppt = null }
    state.attachments.clear()
    state.attachments = new AttachmentList()
    input.value = ''
    state.quotes = []
    state.frozenDropped = null
    input.disabled = true
    attachBtn.style.display = ''
    composerHint.textContent = composerHintText(false)
    renderQuotes(); renderChips(); renderLost('')
    setRunning(false)
    renderChanges()
    renderNoTools()
    if (paperHost?.dataset) delete paperHost.dataset.stage
    state.renderStats?.(null)
    state.syncPrompts?.()
    loadVerify()
    loadContext()
    chatEl.replaceChildren(greet('打开文稿后，在这里提修改要求。助手只提交「修改」，接受与否由你定。'))
    renderList()
  }
  // ---------- #54 end ----------
  const persistTree = () => { try { localStorage.setItem(TREE_KEY, serializeCollapsed(state.collapsed)) } catch { /* storage may be unavailable */ } }
  function toggleGroup(key) {
    state.collapsed = toggleCollapsed(state.collapsed, key)
    persistTree()
    renderList()
    listEl.querySelector(`[data-group="${CSS.escape(key)}"] > .gd-node`)?.focus()
  }

  const setCreating = on => { newBtn.disabled = on; importBtn.disabled = on }

  // 空白稿：不弹表单、不校验、不发消息、不调模型；打开后光标落在对话框。
  async function createBlank() {
    if (newBtn.disabled) return
    setCreating(true)
    try {
      const res = await ctx.rpc.call('doc.create', blankDocParams(presetSel.value || 'blank'))
      await loadList()
      await openDoc(res.id)
      if (state.id === res.id && !input.disabled) { togglePanel(true); setTab('chat'); input.focus() }
    } catch (e) { ctx.ui.notify(`新建失败：${errText(e)}`, 'error') } finally { setCreating(false) }
  }

  async function importDoc(file) {
    setCreating(true)
    try {
      const plan = importPlan(file)
      if (plan.kind === 'text') {
        const res = await ctx.rpc.call('doc.create', { title: plan.title, preset: presetSel.value || 'blank', start_mode: 'import', import_markdown: await file.text(), import_name: plan.name })
        await loadList(); await openDoc(res.id)
        return
      }
      const { task } = await ctx.rpc.call('doc.import_file', { title: plan.title, preset: presetSel.value || 'blank', name: plan.name, data_base64: toBase64(await file.arrayBuffer()) })
      ctx.ui.notify('正在转换文档…', 'info')
      for (let i = 0; i < 120 && !state.disposed; i++) {
        const t = await ctx.rpc.call('task.get', { task })
        if (t.state === 'done') { await loadList(); await openDoc(t.doc_id); return }
        if (t.state === 'failed' || t.state === 'unknown') throw new Error(t.error || '转换任务丢失')
        await new Promise(r => setTimeout(r, 1000))
      }
      if (!state.disposed) throw new Error('转换超时')
    } catch (e) { ctx.ui.notify(`导入失败：${errText(e)}`, 'error') } finally { setCreating(false) }
  }

  // ---------- document ----------
  async function openDoc(id, { keepChat = false } = {}) {
    // #34 每次打开记一个序号：下面每个 await 回来先看自己还是不是最后一次打开，不是就整段丢弃、不碰任何界面状态。
    // 否则连点 A→B 时 A 的 doc.get 晚回，会把稿纸、标题、对话栏画回 A（左栏高亮却是 B）。
    const seq = ++state.openSeq
    const stale = () => seq !== state.openSeq || state.disposed
    // #34 keepChat 只对「对话栏里正画着的这篇」有意义；换到别的稿（或这篇的对话栏还没画出来）一律按换稿处理。
    // state.id 只在下面换，换之前 parkChat 先把 chatDoc 清空，所以 chatDoc === id 即「同一篇、已打开」。
    if (state.chatDoc !== id) keepChat = false
    // #29 正在发出的一轮还没交接完（见 send）先等它，再换稿。
    if (state.handoff && state.id !== id) await state.handoff
    if (stale()) return
    if (state.dirty && state.id && state.id !== id) await save()
    if (stale()) return
    if (state.rewrite && state.rewrite.id !== id) closeRewrite() // #22 换稿：别的稿的重写面板关掉
    parkChat(id) // #34 原稿的对话栏停放起来（切回时整段取回）
    swapComposer(state.id, id) // #29 输入框文字与附件只属于当时那篇稿
    state.id = id
    const opened = expandFor(state.collapsed, state.docs.find(d => d.id === id) || { id })
    if (opened !== state.collapsed) { state.collapsed = opened; persistTree() }
    renderList()
    let doc
    try { doc = await ctx.rpc.call('doc.get', { id }) } catch (e) { if (!stale()) ctx.ui.notify(`打开失败：${errText(e)}`, 'error'); return }
    if (stale()) return
    if (state.exported?.doc_id !== id) { exportEl.style.display = 'none'; exportEl.replaceChildren(); state.exported = null }
    // #26 逐页稿结果与「设为范文」面板只属于当时那篇：换稿就收起（派生进行中换稿，结果只发通知不画到别的稿上）。
    if (state.ppt?.id !== id && !state.pptBusy) { pptEl.style.display = 'none'; pptEl.replaceChildren(); state.ppt = null }
    if (state.pptRun) pptFollowDoc(id) // #36 派生进行中切稿：进度面板与秒表跟着稿走
    if (state.sampleFor !== id) { sampleEl.style.display = 'none'; sampleEl.replaceChildren() }
    state.sampleFor = id
    const prevRole = state.doc?.meta?.id === id ? state.role?.role : ''
    state.doc = doc
    renderHeader()
    renderChanges()
    await renderPaper()
    if (stale()) return
    // 去繁为简：打开一篇空白稿时初稿已经在等（助手写的时候切走了）→ 同样直接写进稿纸。
    // 放在稿纸画完之后、接对话之前：对话接不上（宿主运行时不可用）也不耽误初稿进稿纸。
    state.afterRefresh?.()
    historyEl.style.display = 'none'
    // #21 换稿或阶段换了角色（起草 / 核实 / 润色）时重新解析并套用角色的 Agent 与模型；角色换了 Agent 时也要重画对话。
    let agentChanged = false
    if (!keepChat || prevRole !== roleForStage(doc.meta.stage)) agentChanged = await loadRole(!keepChat)
    if (stale()) return
    if (!keepChat || agentChanged) await openChat()
    if (stale()) return
    // #23 换稿（或阶段换了角色）：临时取消的块只属于原来那篇 / 那个角色，清掉后重拼「引用内容」。
    if (!keepChat || prevRole !== roleForStage(doc.meta.stage)) state.ctxOff = new Set()
    if (contextSide.style.display !== 'none' || !keepChat) loadContext()
    // #25 闸门与核实台：换稿清掉上一篇的视图状态；每次读稿都刷新闸门（正文变了「需重过」立刻可见）。
    if (!keepChat) state.verifyView = { seg: state.verifyView?.seg || 'issues' }
    loadVerify()
  }

  function renderHeader() {
    const d = state.doc
    if (!d) return
    const m = d.meta
    // 同名稿带上 id 序号（「未命名稿-2」），与左栏一致，否则分不清打开的是哪篇
    titleEl.textContent = docLabel({ id: m.id, title: m.title }, state.docs)
    // #28 工具条窄时标题会被省略号截断：悬停看全称
    titleEl.title = m.title
    const frozen = m.stage === 'frozen' || m.stage === 'archived'
    renameBtn.style.display = ''
    renameBtn.disabled = Boolean(state.renaming)
    // 阶段下拉在时它就显示阶段，标签只在冻结态（下拉隐藏）出现，工具条不重复
    stageTag.style.display = frozen ? '' : 'none'
    stageTag.className = `gd-tag ${m.stage === 'frozen' ? 'frozen' : m.stage === 'archived' ? 'archived' : ''}`
    stageTag.textContent = STAGE_LABEL[m.stage] || m.stage
    // 一个对话框：阶段不再由人切（下拉不显示）；停在核实 / 润色的旧稿，发消息时自动回到起草（backToDraft）。
    stageSel.style.display = 'none'
    stageSel.value = ['draft', 'verify', 'polish'].includes(m.stage) ? m.stage : 'draft'
    saveBtn.disabled = frozen || !state.dirty
    saveBtn.style.display = frozen ? 'none' : ''
    histBtn.disabled = false
    freezeBtn.disabled = frozen
    freezeBtn.style.display = frozen ? 'none' : ''
    forkBtn.style.display = frozen ? '' : 'none'
    forkBtn.disabled = !frozen
    // #26 归档只对 frozen；设为范文、派生 PPT 对 frozen 与 archived。
    archiveBtn.style.display = m.stage === 'frozen' ? '' : 'none'
    sampleBtn.style.display = frozen ? '' : 'none'
    pptBtn.style.display = frozen ? '' : 'none'
    pptBtn.disabled = Boolean(state.pptBusy)
    pptBtn.textContent = state.pptBusy ? '派生中…' : '派生 PPT'
    renderExportBtn()
    statusEl.className = `gd-status ${state.dirty ? 'dirty' : ''}`
    // 工具条只说「存没存」；正文版本号对写稿的人没有用，收进悬停。
    statusEl.textContent = state.dirty ? '未保存' : '已保存'
    statusEl.title = `正文版本 ${d.body_hash.slice(0, 7)}${m.forked_from ? ` · 另起自 ${m.forked_from}${m.forked_from_commit ? ` @ ${m.forked_from_commit.slice(0, 7)}` : ''}` : ''}`
    input.disabled = false
    sendBtn.disabled = state.running
    attachBtn.style.display = frozen ? 'none' : ''
    attachBtn.disabled = state.running
    if (paperHost?.dataset) paperHost.dataset.stage = m.stage || ''
    const useLive = Boolean(state.dirty && state.liveBodyFor === m.id)
    state.renderStats?.(useLive ? undefined : d.body, { debounce: Boolean(useLive && state.statsTimer) })
    state.syncPrompts?.()
    // #29 定稿 / 归档稿的对话不带附件：从输入框移出，但在输入区明示移出了哪些（不静默丢）；文字保留。
    if (frozen && state.attachments.length) {
      state.frozenDropped = { id: state.id, names: state.attachments.files.map(f => f.name) }
      clearAttachments()
      recordComposer()
      renderLost()
    }
    composerHint.textContent = composerHintText(frozen)
    renderNoTools()
  }
  // #45 稿纸上方的常驻提示条：当前所选 Agent 在本稿处于无工具模式时显示（#55 起对任何 Agent 都显示，不再有豁免）。
  // 打开稿件（renderHeader）、切 Agent / 重画对话栏（openChat）、标记变化（NoToolsMarks onChange）、运行时诊断回来（setRuntime）时重画。
  function renderNoTools() {
    const on = Boolean(state.doc && state.noTools?.active(state.id, state.agent))
    noToolsEl.style.display = on ? '' : 'none'
    if (!on) { noToolsEl.replaceChildren(); return }
    noToolsEl.replaceChildren(
      h('span', { class: 't', text: `${noToolsBanner(agentLabel(state.agent))}。${runtimeNote(state.hermesRuntime)}` }),
      h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'notools-runtime', title: '打开设置，看宿主 Hermes 运行时的 MCP 状态与自查路径', onclick: () => openRuntime() }, '查看 Hermes 运行时'))
  }
  /** #55 运行时诊断结论（页面打开时探一次；设置页「Hermes 运行时」每探一次也交回这里）。 */
  function setRuntime(diag) {
    if (state.disposed) return
    state.hermesRuntime = diag || null
    renderNoTools()
    if (state.verifyRun && state.id === state.verifyRun.id && !state.verifyRun.running) renderVerify()
  }
  /** #55 打开设置并滚到「Hermes 运行时」一栏。 */
  async function openRuntime() {
    await openSettings()
    settingsBody.querySelector('[data-role="runtime-settings"]')?.scrollIntoView?.({ block: 'start' })
  }

  async function renderPaper() {
    // #37 稿纸要重建：旧稿纸上的批注圆标与气泡先清掉（不带到新稿纸上），批注只认 paperFor 那篇。
    state.anno?.detach()
    state.paperFor = ''
    state.paper?.destroy()
    state.paper = null
    state.dirty = false
    const d = state.doc
    const frozen = d.meta.stage === 'frozen' || d.meta.stage === 'archived'
    paperHost.className = `gd-paper ${frozen ? 'frozen' : ''}`
    if (paperHost?.dataset) paperHost.dataset.stage = d.meta.stage || ''
    state.liveBody = d.body
    state.liveBodyFor = d.meta.id
    paperHost.replaceChildren()
    try {
      const paper = await createPaper(paperHost, { markdown: d.body, readonly: frozen, onChange: (dirty, md) => { if (state.paper === paper) { state.dirty = dirty; state.renderStats?.(md, { debounce: true }); renderHeader() } }, ...(state.paperExtra?.(d, frozen) || {}) })
      // #34 建稿纸期间又换了稿：这张是旧稿的，销毁、不挂到 state.paper（否则保存会把旧稿正文写进新稿）。
      if (state.doc !== d) { paper?.destroy(); return }
      state.paper = paper
      state.paperFor = d.meta.id
      state.renderStats?.(typeof paper.getMarkdown === 'function' ? paper.getMarkdown() : d.body)
    } catch (e) {
      if (state.doc !== d) return
      paperHost.replaceChildren(h('div', { class: 'gd-paper-empty', text: `稿纸加载失败：${errText(e)}` }))
    }
    renderHeader()
    // #37 稿纸画好了：把这篇的待处理修改画成右侧页边距上的批注圆标。
    state.anno?.set(annoFor(annoItems(state.doc.pending_changes), state.paperFor, state.doc.meta.id))
  }

  // 修改卡片画两处（#37 起）：右栏「修改」Tab 的完整列表，与稿纸右侧页边距上的批注（圆标 + 点开的气泡，annotate.mjs）。
  // 中栏稿纸上方只留一行汇总。都从同一份 state.doc 现画，按钮走同一个 decide。
  function renderChanges() {
    // #25 被润色校验拦截、还没点「知道了」的条目也画出来（拦截原因写在卡上，不能接受）。
    const items = annoItems(state.doc?.pending_changes)
    changesCount.textContent = String(items.length)
    changesCount.style.display = items.length ? '' : 'none'
    state.anno?.set(annoFor(items, state.paperFor, state.doc?.meta?.id))
    if (!items.length) {
      changesEl.style.display = 'none'; changesEl.replaceChildren()
      changesSide.replaceChildren(h('div', { class: 'gd-empty', text: state.doc ? '没有待处理的修改。' : '打开文稿后，助手提交的修改会出现在这里。' }))
      return
    }
    changesEl.style.display = ''
    changesEl.replaceChildren(changesSummary(items))
    changesSide.replaceChildren(...changeCards(items))
  }
  /** #37 稿纸上方的一行汇总：条数 + 去哪儿处理（右侧标记 / 右栏列表），不再罗列卡片。 */
  function changesSummary(all) {
    const n = all.filter(i => i.status === 'pending').length
    const blocked = all.length - n
    return h('div', { class: 'gd-changes-sum', 'data-role': 'changes-summary' },
      h('span', { text: `助手提了 ${n} 条修改${blocked ? ` · 被拦截 ${blocked} 条` : ''} · 批注在稿纸右侧，逐条接受或拒绝` }),
      // 右栏不再有「修改」页签：一次处理全部的入口放在这里。
      h('button', { type: 'button', class: 'gd-btn small ok', 'data-act': 'sum-accept-all', disabled: changeLocks().frozen || !n, onclick: () => deciding(null, () => decideMany(all.filter(i => i.status === 'pending'), 'accept')) }, '全部接受'),
      h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'sum-reject-all', disabled: changeLocks().rejectLocked || !n, onclick: () => deciding(null, () => decideMany(all.filter(i => i.status === 'pending'), 'reject')) }, '全部拒绝'))
  }
  const changeLocks = () => ({ frozen: ['frozen', 'archived', 'verify'].includes(state.doc.meta.stage), rejectLocked: ['frozen', 'archived'].includes(state.doc.meta.stage) })
  function changeCards(all) {
    const { frozen } = changeLocks()
    // #25 「全部接受」只接受待处理的；被拦截的条目另画（blockedCard）。
    const items = all.filter(i => i.status === 'pending')
    const allBtn = h('button', { type: 'button', class: 'gd-btn small ok', 'data-act': 'accept-all', disabled: frozen || !items.length, onclick: () => deciding(null, () => decideMany(items, 'accept')) }, '全部接受')
    return [
      h('div', { class: 'gd-changes-head' }, h('span', { text: `待处理修改 ${items.length} 条${all.length > items.length ? ` · 被拦截 ${all.length - items.length} 条` : ''}` }), allBtn),
      ...all.map(i => changeCard(i)),
    ]
  }
  /** 一条修改的卡片：右栏列表与稿纸批注气泡共用（同样的原文 / 改后 / 理由 / 依据 / 轮次 / 模型，同一个 decide）。 */
  function changeCard(i) {
    if (i.status === 'blocked') return blockedCard(i)
    const { frozen, rejectLocked } = changeLocks()
    return h('div', { class: 'gd-change', 'data-round': String(i.round), 'data-item': i.id },
      h('div', { class: 'meta' }, `第 ${i.round} 轮 · ${i.id} · ${itemPlace(i)}`,
        // #21 出自哪个模型：小号灰字；#21 之前的旧条目没有 by，照旧显示轮次的提出方。
        i.by?.model ? h('span', { class: 'gd-by', 'data-role': 'change-model', title: `出自 ${i.by.model}${i.by.provider ? `（${i.by.provider}）` : ''} · ${i.by.agent || ''} · 角色 ${i.by.role || ''}` }, ` · ${i.by.model}`) : ` · ${i.roundBy}`,
        // #22 换模型重写落成的条目标一下来源
        i.via === 'rewrite' ? h('span', { class: 'gd-via', 'data-role': 'change-via', text: ' · 换模型重写' }) : i.via === 'no_tools' ? h('span', { class: 'gd-via', 'data-role': 'change-via', title: '执行 Agent 本轮没有写作台工具：助手按文本格式回传、写作台代为落成的修改', text: ' · 无工具模式' }) : null),
      h('div', { class: 'diff' }, i.quote ? h('del', { text: cardText(i.quote) }) : null, i.quote && i.after ? ' → ' : null, i.after ? h('ins', { text: cardText(i.after) }) : h('em', { text: '（删除）' })),
      h('div', { class: 'why', text: i.reason + (i.basis ? `（依据：${i.basis}）` : '') }),
      h('div', { class: 'acts' },
        h('button', { type: 'button', class: 'gd-round ok', 'data-act': 'accept', title: '接受这条修改', 'aria-label': `接受修改 ${i.id}`, disabled: frozen, onclick: () => deciding(i.id, () => decide(i.round, [i.id], 'accept')) }, ic('check')),
        h('button', { type: 'button', class: 'gd-round no', 'data-act': 'reject', title: '拒绝这条修改', 'aria-label': `拒绝修改 ${i.id}`, disabled: rejectLocked, onclick: () => deciding(i.id, () => decide(i.round, [i.id], 'reject')) }, ic('close'))))
  }
  /**
   * Word 式批注：一条修改就是助手在这一段旁边写的一条批注——先是它的话（理由），再是「原文 → 改后」，
   * 下面三个动作：接受、拒绝、回复（把这条带进对话框，像回同事的批注一样接着说）。被拦截的条目沿用 blockedCard。
   */
  function commentCard(i) {
    if (i.status === 'blocked') return blockedCard(i)
    const { frozen, rejectLocked } = changeLocks()
    return h('div', { class: 'gd-change gd-cmt', 'data-round': String(i.round), 'data-item': i.id },
      h('div', { class: 'gd-cmt-head' },
        h('span', { class: 'gd-cmt-av', 'aria-hidden': 'true', text: '助' }),
        h('span', { class: 'gd-cmt-who', text: '助手' }),
        h('span', { class: 'gd-cmt-meta', title: i.by?.model ? `出自 ${i.by.model}` : '', text: `${itemPlace(i)}${i.by?.model ? ` · ${i.by.model}` : ''}` })),
      h('div', { class: 'why', text: i.reason + (i.basis ? `（依据：${i.basis}）` : '') }),
      h('div', { class: 'diff' }, i.quote ? h('del', { text: cardText(i.quote) }) : null, i.quote && i.after ? ' → ' : null, i.after ? h('ins', { text: cardText(i.after) }) : h('em', { text: '（删除）' })),
      h('div', { class: 'gd-cmt-acts' },
        h('button', { type: 'button', class: 'gd-btn small ok', 'data-act': 'accept', 'aria-label': `接受修改 ${i.id}`, disabled: frozen, onclick: () => deciding(i.id, () => decide(i.round, [i.id], 'accept')) }, '接受'),
        h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'reject', 'aria-label': `拒绝修改 ${i.id}`, disabled: rejectLocked, onclick: () => deciding(i.id, () => decide(i.round, [i.id], 'reject')) }, '拒绝'),
        h('button', { type: 'button', class: 'gd-link', 'data-act': 'cmt-reply', title: '把这条批注带进对话框，接着跟助手说', disabled: frozen, onclick: () => replyTo(i) }, '回复')))
  }
  /** 批注栏里一个块的全部批注；对不上原文位置的那一组多一行说明。 */
  function annoThread(group) {
    return [
      group.loose ? h('div', { class: 'gd-cmt-loose', text: '这几条对不上原文位置（正文改过了）：' }) : null,
      ...group.items.map(i => commentCard(i)),
    ].filter(Boolean)
  }
  /** 回复一条批注：原文片段挂成引用（有的话），输入框空着时先替人写好开头，光标落在对话框里。 */
  function replyTo(i) {
    togglePanel(true)
    const after = cardText(i.after || '')
    if (!input.value.trim()) input.value = `关于${itemPlace(i)}这条修改${after ? `（你建议改成「${after.slice(0, 40)}${after.length > 40 ? '…' : ''}」）` : ''}：`
    if (!i.quote || !addQuoteToComposer({ para: i.para, text: i.quote })) { recordComposer(); input.focus?.() }
  }
  /** #37 批注气泡：这一块的全部修改（卡片同右栏）+ 关闭。关掉不留痕迹。 */
  function annoPop(group, close) {
    const first = group.items[0]
    return [
      h('div', { class: 'gd-anno-pop-head' },
        h('span', { text: `${itemPlace(first)} · ${group.items.length} 条修改` }),
        iconBtn('close', '关闭批注', { 'data-act': 'anno-close', onclick: () => close() })),
      ...group.items.map(i => changeCard(i)),
    ]
  }

  /** #25 被自动校验拦截的修改：红框、写明原因（数字 / 专名有变），只有「知道了」（服务端记 decided_at，状态仍是 blocked）。 */
  function blockedCard(i) {
    return h('div', { class: 'gd-change blocked', 'data-round': String(i.round), 'data-item': i.id, 'data-role': 'blocked-change' },
      h('div', { class: 'meta' }, `第 ${i.round} 轮 · ${i.id} · ${itemPlace(i)}`, h('span', { class: 'gd-tag bad', 'data-role': 'blocked-tag', text: '被自动校验拦截' })),
      h('div', { class: 'diff' }, i.quote ? h('del', { text: cardText(i.quote) }) : null, i.quote && i.after ? ' → ' : null, i.after ? h('ins', { text: cardText(i.after) }) : h('em', { text: '（删除）' })),
      h('div', { class: 'why bad', 'data-role': 'block-reason', text: `${i.block_reason || '数字或专名有变'}：润色不改事实，这条不能接受。` }),
      h('div', { class: 'acts' }, h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'dismiss-blocked', title: '知道了（不再显示这条）', onclick: () => deciding(i.id, () => decide(i.round, [i.id], 'reject')) }, '知道了')))
  }

  // #19 处理一条修改要等服务端写盘 + 重新读稿（实测 1～2 秒）。这段时间里两处修改卡片的按钮全部禁用、被点的卡片淡出：
  // 点了立刻有反应，也挡住双击（重复处理会让服务端多写一条「处理修改」/「拒绝修改」空提交）。结束后按最新稿重画。
  async function deciding(itemId, fn) {
    if (state.deciding) return
    state.deciding = true
    // #37 稿纸上开着的批注气泡与右栏列表一起禁用、淡出（气泡里的按钮走同一个 decide）。
    for (const box of [changesEl, changesSide, state.anno?.pop, state.anno?.layer].filter(Boolean)) {
      box.querySelectorAll('button').forEach(b => { b.disabled = true })
      if (itemId) box.querySelectorAll(`.gd-change[data-item="${CSS.escape(itemId)}"]`).forEach(c => c.classList.add('busy'))
      else box.querySelectorAll('.gd-change').forEach(c => c.classList.add('busy'))
    }
    // #37 处理前记下开着的气泡里有哪些条目、稿纸属于哪篇：重画（openDoc → renderPaper 会 detach 关掉气泡）之后，
    // 同一块还剩修改就重新打开（按条目找回块，不用旧块号）；那一块清空了、或已换稿，就保持关闭。
    const reopenKeys = state.anno?.openKeys?.() || []
    const reopenFor = state.paperFor
    try { await fn() } finally {
      state.deciding = false; renderChanges()
      if (reopenKeys.length && state.paperFor === reopenFor) state.anno.reopen(reopenKeys)
    }
  }

  async function decideMany(items, decision) {
    const byRound = new Map()
    for (const i of items) byRound.set(i.round, [...(byRound.get(i.round) || []), i.id])
    for (const [round, ids] of byRound) await decide(round, ids, decision, { reload: false })
    await openDoc(state.id, { keepChat: true })
    await settleTitle()
  }

  async function decide(round, ids, decision, { reload = true } = {}) {
    try {
      if (state.dirty) await save()
      const res = await ctx.rpc.call('change.decide', { id: state.id, round, item_ids: ids, decision })
      const stale = res.items.filter(i => i.status === 'stale').length
      if (stale) ctx.ui.notify(`${stale} 条修改的原文已不存在，已标为失效`, 'error')
      if (reload) { await openDoc(state.id, { keepChat: true }); await settleTitle() }
      loadList()
    } catch (e) { ctx.ui.notify(`处理失败：${errText(e)}`, 'error') }
  }

  /** 还叫「未命名稿」的稿，正文首行有了「# 标题」就直接用它当标题（不弹框）；起过名的稿不动，小笔照常可改。 */
  async function settleTitle() {
    const doc = state.doc, m = doc?.meta
    const title = m && !state.renaming ? autoTitle(m.title, doc.body) : ''
    if (!title) return
    try {
      const res = await ctx.rpc.call('doc.rename', { id: m.id, title })
      // await 期间换了稿：只写回原稿对象，不碰当前稿的标题。
      m.title = res.meta.title
      if (state.doc === doc) {
        renderHeader()
        for (const ref of chatEl.querySelectorAll('.gd-greet .gd-ref')) { ref.title = res.meta.title; const n = ref.querySelector('.gd-ref-n'); if (n) n.textContent = res.meta.title }
      }
      loadList()
    } catch { /* 取不到就留着「未命名稿」，小笔仍可手改 */ }
  }

  /** 空白稿的第一版初稿直接写进稿纸（没有原文可对照）；每篇稿只自动一次，失败了回到照常逐条处理。 */
  function acceptFirstDraft() {
    const id = state.doc?.meta?.id
    const items = firstDraftItems(state.doc)
    if (!id || !items.length || state.deciding || state.dirty || state.running || state.firstDrafted.has(id)) return
    state.firstDrafted.add(id)
    deciding(null, async () => { await decideMany(items, 'accept'); if (state.doc?.meta?.id === id && state.doc.body.trim()) ctx.ui.notify('初稿已写入稿纸', 'success') })
  }

  async function save() {
    if (!state.paper || !state.dirty || state.saving) return
    state.saving = true
    // #34 存的是发起时那篇：await 期间换了稿，结果只写回原稿对象，不碰当前稿的状态与界面。
    // id 取稿纸所属那篇（doc.meta.id）：openDoc 一开头就换了 state.id，目标稿读回来之前稿纸仍是原稿的。
    const doc = state.doc, id = doc?.meta?.id || state.id
    try {
      const body = state.paper.getMarkdown()
      const res = await ctx.rpc.call('doc.save', { id, body, base_hash: doc.body_hash })
      if (state.doc !== doc) { doc.body = body; if (res.body_hash) doc.body_hash = res.body_hash; return }
      if (res.status === 'conflict') { ctx.ui.notify('正文已被别处修改，已重新载入', 'error'); state.dirty = false; await openDoc(state.id, { keepChat: true }); return }
      state.doc.body = body
      state.doc.body_hash = res.body_hash
      state.doc.meta.stage = res.stage
      state.dirty = false
      if (res.stale_items) await openDoc(state.id, { keepChat: true })
      else loadVerify()
      renderHeader()
      loadList()
    } catch (e) { ctx.ui.notify(`保存失败：${errText(e)}`, 'error') } finally { state.saving = false }
  }

  async function setStage(to) {
    // #25 闸门不满足时服务端拒绝（gate_required）：去掉宿主加的「API Error 500: <code>:」前缀，下拉复位到原阶段。
    try { await save(); await ctx.rpc.call('doc.set_stage', { id: state.id, to }); await openDoc(state.id, { keepChat: true }); loadList() } catch (e) { ctx.ui.notify(saveError(e), 'error'); renderHeader() }
  }

  /** 核实页签撤掉之后，文体设了必过闸门的稿仍要有路可走：工具条上那组闸门点一下，没过的逐道过（服务端照常把关）。 */
  async function passRequired(v) {
    for (const p of gatePills(v.gates, v.required).filter(p => p.required && p.state !== 'valid')) {
      if (p.gate === 'check') await runCheck()
      else await passGateUi(p.gate)
    }
  }

  // ---------- 正文配图 ----------
  const assetUrls = new AssetUrls({
    load: (id, path) => ctx.rpc.call('asset.get', { id, path }),
    toBlob: res => new Blob([base64Bytes(res.data_base64)], { type: res.media_type }),
  })
  /** 每次建稿纸时调：给稿纸一个「assets/… → 可显示地址」的换法，并按能不能改稿开关「插图」按钮。 */
  function paperImages(d, frozen) {
    imgBtn.disabled = frozen
    imgBtn.style.display = frozen ? 'none' : ''
    const id = d.meta.id
    return { resolveImage: src => (isAssetSrc(src) ? assetUrls.get(id, src) : '') }
  }
  /** 浏览器解码 + 画布重编码（webp / heic / 过大的图 → 白底 jpg）。 */
  const fitOpts = {
    decode: file => createImageBitmap(file),
    render: (bitmap, w, hgt) => new Promise((resolve, reject) => {
      const c = pageDoc.createElement('canvas'); c.width = w; c.height = hgt
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, hgt); g.drawImage(bitmap, 0, 0, w, hgt)
      c.toBlob(b => (b ? resolve(b) : reject(new Error('图片转换失败'))), 'image/jpeg', 0.86)
    }),
  }
  /** 一张图片 → 存进这篇稿的 assets/；返回 {path, name}。 */
  async function saveDocImage(id, file) {
    const fit = await fitImage(file, fitOpts)
    const res = await ctx.rpc.call('asset.add', { id, name: fit.name || '图片.png', media_base64: toBase64(await fit.arrayBuffer()) })
    assetUrls.put(id, res.path, fit)
    return { path: res.path, name: file.name || '' }
  }
  /** 「插图」按钮、粘贴、拖放：存图并插到光标所在段落后面（稿纸没点过就放文末）。插完正文是「未保存」，照常 ⌘S。 */
  async function insertImages(list) {
    const files = Array.from(list || []).filter(isImageFile)
    const doc = state.doc, id = doc?.meta?.id
    if (!files.length || !id || !state.paper) return
    if (['frozen', 'archived'].includes(doc.meta.stage)) { ctx.ui.notify('本稿已定稿，不能再插图；要改请点「另起新稿」', 'error'); return }
    imgBtn.disabled = true
    let n = 0
    try {
      for (const file of files) {
        try {
          const saved = await saveDocImage(id, file)
          // await 期间换了稿：图已存进原稿 assets/，但不往别的稿纸上插。
          if (state.doc !== doc || !state.paper) { ctx.ui.notify(`图片已存入原稿 ${saved.path}，但稿件已切换，没有插入`, 'info'); return }
          state.paper.insertImage(saved.path, imageAlt(file.name))
          n++
        } catch (e) { ctx.ui.notify(`图片没有插入：${errText(e)}`, 'error') }
      }
      if (n) ctx.ui.notify(`已插入 ${n} 张图片，保存后生效`, 'success')
    } finally { if (state.doc === doc) imgBtn.disabled = false }
  }
  /** 对话里附的图片：发送时顺手存进发起那篇稿的 assets/，返回给助手看的一行说明（存不进的不拦发送）。 */
  async function keepImages(files, target) {
    const images = Array.from(files || []).filter(isImageFile)
    if (!images.length || !target?.id || ['frozen', 'archived'].includes(state.doc?.meta?.stage)) return ''
    const saved = []
    for (const file of images) {
      try { saved.push(await saveDocImage(target.id, file)) } catch { /* 存不进：图片照样随消息给助手看，只是不能插进正文 */ }
    }
    return imagesNote(saved)
  }
  const imagesFrom = dt => Array.from(dt?.files || []).filter(isImageFile)
  // 稿纸上粘贴 / 拖进图片：拦下来走插图（编辑器自己不会存图片）；没有图片的粘贴照常交给编辑器。
  const onPaperPaste = e => { const files = imagesFrom(e.clipboardData); if (!files.length) return; e.preventDefault(); e.stopPropagation(); insertImages(files) }
  const onPaperDrop = e => { const files = imagesFrom(e.dataTransfer); if (!files.length) return; e.preventDefault(); e.stopPropagation(); insertImages(files) }
  paperHost.addEventListener('paste', onPaperPaste, true)
  paperHost.addEventListener('drop', onPaperDrop, true)

  /** 阶段下拉撤掉之后：停在核实 / 润色的稿，发消息前自动回到起草（核实阶段不许提修改，润色阶段会拦数字改动）。 */
  async function backToDraft() {
    const stage = state.doc?.meta?.stage
    if (stage === 'verify' || stage === 'polish') await setStage('draft')
  }

  async function freeze() {
    const ok = await ctx.ui.confirm?.('定稿后正文锁定，再改须另起新稿。确定定稿？')
    if (ok === false) return
    try { await save(); await ctx.rpc.call('doc.freeze', { id: state.id }); await openDoc(state.id, { keepChat: true }); loadList() } catch (e) { ctx.ui.notify(saveError(e), 'error') }
  }

  // #28 改标题：服务端只改 meta.yaml 的 title 并提交（ID / 目录不变）。未保存的正文先保存，建议标题按最新正文取。
  async function renameDoc() {
    const m = state.doc?.meta
    if (!m || state.renaming) return
    const { message, fallback } = renamePrompt(m.title, state.paper && state.dirty ? state.paper.getMarkdown() : state.doc.body)
    const title = renameTarget(await ctx.ui.prompt?.(message), fallback)
    if (!title || state.id !== m.id) return
    state.renaming = true
    renderHeader()
    try {
      if (state.dirty) await save()
      const res = await ctx.rpc.call('doc.rename', { id: m.id, title })
      if (res.status === 'renamed') ctx.ui.notify(`标题已改为「${res.meta.title}」`, 'success')
      if (state.id === m.id) {
        state.doc.meta.title = res.meta.title
        // 对话空态的稿件引用卡片只在 openChat 时画：就地改名，不重画对话
        for (const ref of chatEl.querySelectorAll('.gd-greet .gd-ref')) { ref.title = res.meta.title; const n = ref.querySelector('.gd-ref-n'); if (n) n.textContent = res.meta.title }
      }
      // 左栏树 / 归档页随 loadList 刷新（归档视图会重取归档稿）；检索结果是另一份数据，有检索词就重搜一次。
      await loadList()
      if (searchBox.value.trim()) runSearch()
    } catch (e) { ctx.ui.notify(`改标题失败：${saveError(e)}`, 'error') } finally { state.renaming = false; renderHeader() }
  }

  async function fork() {
    const src = state.doc?.meta
    if (!src) return
    const typed = await ctx.ui.prompt?.(`另起新稿：以《${src.title}》的定稿为底生成新稿，定稿本身不动。新稿标题（留空则为「${src.title}（新稿）」）：`)
    if (typed === null) return
    forkBtn.disabled = true
    try {
      const res = await ctx.rpc.call('doc.fork', typed && typed.trim() ? { id: src.id, title: typed.trim() } : { id: src.id })
      ctx.ui.notify('已另起新稿，可以在新稿里继续改', 'success')
      // #27 真机发现：从「归档」页对归档稿另起新稿，新稿是起草稿、不在归档列表里——左栏切回「文稿」，新稿在树里选中可见。
      if (state.leftView === 'archive') await setLeftView('docs')
      await loadList()
      await openDoc(res.id)
    } catch (e) { ctx.ui.notify(`另起新稿失败：${errText(e)}`, 'error') } finally { forkBtn.disabled = false; renderHeader() }
  }

  // ---------- #20 导出 Word ----------
  function renderExportBtn() {
    const opts = { exporting: state.exporting, previewFonts: Boolean(state.exportPreview) }
    const t = exportTitle(state.doc, opts)
    const blocked = Boolean(exportBlocked(state.doc, opts))
    exportBtn.disabled = blocked
    exportPreviewChk.disabled = state.exporting || !state.doc?.meta
    exportBtn.title = t
    exportSlot.title = t
    exportBtn.lastChild.textContent = state.exporting ? '导出中…' : (state.exportPreview ? '导出预览版' : '导出 Word')
  }
  async function exportDoc() {
    if (state.exporting || exportBlocked(state.doc)) return
    const id = state.id
    const previewFonts = Boolean(state.exportPreview)
    state.exporting = true
    renderExportBtn()
    try {
      if (state.dirty) await save()
      if (state.dirty) throw new Error('正文未能保存，未导出')
      const res = await runExport(ctx, id, {
        previewFonts,
        isDisposed: () => state.disposed,
        onStart: start => ctx.ui.notify(previewFonts
          ? (start.draft ? '当前稿尚未定稿，正在导出过程稿的本机预览版…' : '正在按本机字体回退表导出预览版 Word…')
          : (start.draft ? '当前稿尚未定稿，导出为过程稿；正在排版并校验…' : '正在按统一版式出 Word 并校验…'), 'info'),
      })
      if (!res) return
      let downloaded = ''
      if (res.downloadable) {
        try {
          const file = await ctx.rpc.call('export.download', { id, name: res.name })
          downloaded = saveBlob(root.ownerDocument || document, file.name, base64Bytes(file.data_base64))
        } catch (e) { ctx.ui.notify(`已导出到 ${res.file}，但浏览器下载失败：${errText(e)}`, 'error') }
      }
      // 导出期间切到了别的稿：只发通知，结果面板不画到别的稿上
      if (state.id === id) { state.exported = res; renderExport(res, downloaded) }
      const sum = exportSummary(res)
      ctx.ui.notify(`${sum.head}；${sum.lines[0]}${downloaded ? '；已开始下载' : ''}`, sum.level)
    } catch (e) { ctx.ui.notify(`导出失败：${errText(e)}`, 'error') } finally { state.exporting = false; renderExportBtn() }
  }
  function renderExport(res, downloaded) {
    const sum = exportSummary(res)
    const v = res.verify
    const again = res.downloadable ? h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'export-download', title: `再次下载 ${res.name}`, onclick: async () => {
      try { const f = await ctx.rpc.call('export.download', { id: res.doc_id, name: res.name }); saveBlob(root.ownerDocument || document, f.name, base64Bytes(f.data_base64)) } catch (e) { ctx.ui.notify(`下载失败：${errText(e)}`, 'error') }
    } }, ic('download'), '再次下载') : null
    exportEl.className = `gd-export ${v.fail ? 'bad' : 'good'}`
    exportEl.replaceChildren(
      h('div', { class: 'gd-export-head' }, h('span', { class: 'gd-export-t', text: sum.head }), h('span', { class: 'gd-spacer' }), again,
        iconBtn('close', '关闭导出结果', { 'data-act': 'export-close', onclick: () => { exportEl.style.display = 'none' } })),
      h('div', { class: 'gd-export-v' },
        h('span', { class: 'gd-tag ok', text: `PASS ${v.pass}` }), h('span', { class: `gd-tag ${v.warn ? 'warn' : ''}`, text: `WARN ${v.warn}` }), h('span', { class: `gd-tag ${v.fail ? 'bad' : ''}`, text: `FAIL ${v.fail}` }),
        h('span', { class: 'gd-export-s', text: downloaded ? `已开始下载 ${downloaded}` : '' })),
      ...sum.lines.slice(1).map(t => h('div', { class: 'gd-export-l', text: t })),
      ...v.failed_items.map(r => h('div', { class: 'gd-export-l bad', text: `FAIL ${r.item}：期望 ${r.expect}，实际 ${r.actual}` })),
      ...v.warn_items.map(r => h('div', { class: 'gd-export-l', text: `WARN ${r.item}：${r.actual}` })))
    exportEl.style.display = ''
  }

  async function toggleHistory() {
    if (historyEl.style.display !== 'none') { historyEl.style.display = 'none'; return }
    try {
      const { versions } = await ctx.rpc.call('doc.history', { id: state.id })
      historyEl.replaceChildren(...versions.map(v => h('div', {}, h('code', { text: v.commit.slice(0, 7) }), h('span', { text: fmtTime(v.at) }), h('span', { text: v.note }))))
      historyEl.style.display = ''
    } catch (e) { ctx.ui.notify(errText(e), 'error') }
  }

  // ---------- chat ----------
  function msgEl(role, text, extra = '') {
    const el = h('div', { class: `gd-msg ${role} ${extra}` })
    el.dataset.raw = text
    if (role === 'assistant') el.innerHTML = renderInline(text)
    else el.textContent = text
    return el
  }
  function addMsg(role, text, extra = '') {
    return addNode(msgEl(role, text, extra))
  }
  // #35 思考块等非消息节点也走这里进对话（清空态、滚到底）。
  function addNode(el) {
    if (chatEl.firstChild?.classList?.contains('gd-empty')) chatEl.replaceChildren()
    chatEl.append(el)
    chatEl.scrollTop = chatEl.scrollHeight
    return el
  }
  function setRunning(on) {
    state.running = on
    sendBtn.disabled = on || !state.id
    attachBtn.disabled = on || !state.id
    chipsEl.querySelectorAll('button').forEach(b => { b.disabled = on })
    stopBtn.style.display = on ? '' : 'none'
    agentSel.disabled = on
    agentModelSel.disabled = on || !state.agentCatalog.ok
    pickBtn.disabled = on || !state.agentCaps.pickModel
    roleBtn.disabled = on || !state.id || !state.role
    renderEffort()
    // #35 运行态条：开始计时 / 收尾（显示结果后自动隐藏）。
    state.status?.running(on)
    state.syncPrompts?.()
  }

  // #15 每个 Agent 在本稿各有一条会话；这里显示当前所选 Agent 那条的历史（只读，不改绑定）。
  // agent_sessions 缺失（#15 之前的旧后端）时 session_id 是当年内置 Ekko 的会话：#55 已卸载，不再画它，按「还没有会话」处理。
  const agentSession = meta => (meta.agent_sessions ? meta.agent_sessions[state.agent] || '' : '')
  async function openChat() {
    // #34 每次画对话栏记一个序号与稿件：await 回来已换稿 / 又重画过就停手（旧稿的历史不能画进新稿的对话栏）。
    const token = ++state.chatSeq
    const docId = state.id
    const stale = () => token !== state.chatSeq || state.id !== docId || state.disposed
    renderNoTools()
    const meta = state.doc.meta
    const sid = agentSession(meta)
    state.chatReady = false // 历史拉完才算画好；没画好就切走的不停放（切回时重拉，不拿半截对话栏充数）
    // #34 切回停放过的稿：同一 Agent、同一宿主会话就整段取回——消息、流式气泡、运行中与否都是切走时（及之后在后台收到）的样子，
    // 不重建、不重拉历史；那一轮还在跑就直接接上原来的订阅，没在跑就重连（sessions.connect）。
    const { hit, dropped } = state.chats.take(docId, state.agent, sid)
    dropped.forEach(closeParked)
    if (hit) {
      chatEl.replaceChildren(...hit.nodes)
      chatEl.scrollTop = chatEl.scrollHeight
      state.chatDoc = docId; state.chatAgent = state.agent
      state.bubble = hit.bubble
      state.pending = hit.pending
      // #35 还在跑的那一轮：运行态条接上停放时的记录（计时从原开始时刻接着算）。
      if (hit.running) state.status?.put(hit.trace)
      setRunning(hit.running)
      state.chatReady = true
      if (hit.live) {
        const old = state.live
        state.live = hit.live; state.liveSession = sid
        if (old && old !== hit.live) Promise.resolve(old.close()).catch(() => {})
        return
      }
      await connect(sid, docId)
      return
    }
    chatEl.replaceChildren(greet(`由「${agentLabel(state.agent)}」执行。在下方输入修改要求；助手只提交「修改」，接受与否由你定。`))
    state.chatDoc = docId; state.chatAgent = state.agent
    state.bubble = null
    setRunning(false)
    if (!sid) { await closeLive(); return }
    // 先探测一次会话还在不在：用户在 Studio 删掉后（不论是不是当前绑定的那条、是不是打开稿件之后才删的）
    // 不再报「读取对话历史失败」，而是说明下一次发送会新建（chat.prepare 会探测到 404 并重建，#14）。
    // 探测本身失败但不是 404 时照旧往下走。
    try { await ctx.host.sessions.get(sid) } catch (e) {
      if (stale()) return
      if (isSessionGone(e)) {
        if (meta.agent_sessions) delete meta.agent_sessions[state.agent]
        await closeLive()
        chatEl.replaceChildren(greet(`「${agentLabel(state.agent)}」在本稿的原会话已在 Studio 被删除；下一次发送会新建一条。`, { 'data-role': 'session-gone' }))
        return
      }
    }
    if (stale()) return
    await connect(sid, docId)
    if (stale()) return
    try {
      const res = await ctx.host.sessions.messages(sid, { limit: 60 })
      if (stale()) return
      const list = Array.isArray(res?.messages) ? res.messages : []
      for (const m of list.slice(-60)) {
        const text = textOf(m.content).trim()
        if (!text) continue
        // #45 无工具那一轮的用户消息开头带着「【写作台无工具说明】…【/写作台无工具说明】」（notools.mjs NO_TOOLS_TURN_RE），重画时去掉。
        if (m.role === 'user') addMsg('user', text.replace(/^【本次运行指令】[\s\S]*?\n\n/, '').replace(/^【写作台无工具说明】[\s\S]*?【\/写作台无工具说明】\n\n/, ''))
        else if (m.role === 'assistant') addMsg('assistant', text)
      }
      state.chatReady = true
    } catch (e) { if (!stale()) addMsg('error', `读取对话历史失败：${errText(e)}`) }
  }

  async function closeLive() {
    const live = state.live
    state.live = null; state.liveSession = ''
    if (live) await Promise.resolve(live.close()).catch(() => {})
  }

  async function connect(sessionId, docId = state.id) {
    if (state.live && state.liveSession === sessionId) return state.live
    await closeLive()
    const token = state.chatSeq
    const live = await ctx.host.sessions.connect(sessionId, event => onEvent(event, docId))
    // #34 连上之前已换稿或重画了对话栏：这条订阅不是现在要的，关掉（不挂到 state.live，免得盖掉新稿的订阅）。
    if (token !== state.chatSeq || state.id !== docId) { Promise.resolve(live?.close?.()).catch(() => {}); return null }
    state.live = live
    state.liveSession = sessionId
    return state.live
  }

  // #34 切走：把对话栏原样停放到原稿名下（chatcache.mjs）。这一轮还在跑就不关订阅，事件继续落进停放的节点（parkedEvent）；
  // 没在跑的关订阅，切回时重连。对话栏随即清空，等目标稿的 openChat 来画。
  function parkChat(nextId) {
    const docId = state.chatDoc
    if (!docId || docId === nextId) return
    state.chatDoc = ''
    state.chatSeq++ // 原稿还没画完的 openChat / connect 作废
    const running = state.running
    const live = running ? state.live : null
    // #35 这一轮的运行记录（阶段、计时、思考块、工具条目）随对话栏停放；运行态条立即停表、隐藏。
    const trace = state.status?.take() || null
    const entry = { docId, agent: state.chatAgent, sid: state.liveSession, nodes: [...chatEl.childNodes], running, bubble: state.bubble, pending: state.pending, live, trace: running ? trace : null }
    if (live) { state.live = null; state.liveSession = '' } else closeLive()
    state.bubble = null
    state.pending = null
    chatEl.replaceChildren()
    if (running) setRunning(false)
    // 历史没拉完（chatReady 假）又没在跑：不停放，切回时按会话重拉。
    if (entry.sid && (state.chatReady || running)) state.chats.park(entry).forEach(closeParked)
    else closeParked(entry)
    state.chatReady = false
  }
  function closeParked(p) {
    const live = p?.live
    if (!live) return
    p.live = null
    Promise.resolve(live.close()).catch(() => {})
  }
  // #34 停放着的稿在后台收到的事件：画进停放的节点（不碰当前对话栏与按钮）。一轮结束就关订阅；
  // 后台这一轮主模型失败不自动改用备用模型（切回后可重发），切回时 openDoc 会重读稿件、带出新的修改条。
  function parkedEvent(p, event) {
    const type = String(event.event || '')
    const add = (role, text, extra = '') => {
      if (p.nodes[0]?.classList?.contains('gd-empty')) p.nodes = []
      const el = msgEl(role, text, extra)
      p.nodes.push(el)
      return el
    }
    const end = () => { p.running = false; p.pending = null; p.bubble = null; closeParked(p) }
    // #35 后台这一轮的阶段与思考块也记进停放的记录（切回时运行态条接着显示）。
    p.trace?.event(event, el => { if (p.nodes[0]?.classList?.contains('gd-empty')) p.nodes = []; p.nodes.push(el) })
    if (type === 'message.delta' && typeof event.delta === 'string') {
      if (!p.bubble) p.bubble = add('assistant', '')
      p.bubble.dataset.raw += event.delta
      p.bubble.innerHTML = renderInline(p.bubble.dataset.raw)
    } else if (type === 'tool.started' || type === 'tool.start') {
      const el = add('tool', `调用 ${toolLabel(event.name || event.tool_name || event.tool || event.toolName || '') || '工具'}`); p.bubble = null
      p.trace?.toolLine(el, event)
      if (p.pending) p.pending.tools++
    } else if (type === 'tool.completed') p.trace?.toolDone(event)
    else if (type === 'tool.failed') { if (!p.trace?.toolFail(event)) add('tool', `${toolLabel(event.name || event.tool_name || event.tool || event.toolName || '') || '工具'} 未成功`, 'fail') }
    else if (type === 'run.completed') {
      const out = textOf(event.output)
      // #45 无工具模式那一轮在后台跑完：照样落修改，说明画进停放的节点（切回时 openDoc 重读稿件带出修改条）。
      const pend = p.pending
      const raw = p.bubble?.dataset.raw || ''
      if (!p.bubble && out.trim()) add('assistant', out)
      else if (p.bubble && out.trim() && !p.bubble.dataset.raw.trim()) { p.bubble.dataset.raw = out; p.bubble.innerHTML = renderInline(out) }
      if (pend?.noTools) adoptReply(p.docId, pend, raw.trim() ? raw : out, add)
      // #45 后台这一轮是工具模式、回复里却有修改块：只说明（切回后可自己重发）。
      else if (pend && state.noTools && parseChangesReply(raw.trim() ? raw : out).found) add('error', UNADOPTED_TEXT, 'gd-refusal')
      end()
    } else if (type === 'run.failed') { add('error', `运行失败：${String(event.error || '').slice(0, 300)}`); end() }
    else if (type === 'run.stopped' || type === 'run.cancelled' || type === 'abort.completed' || type === 'abort.timeout') end()
    else if (type === 'run.started' || type === 'run.accepted') p.running = true
  }

  function onEvent(event, docId) {
    // #34 按「对话栏里画的是哪篇」路由（不按 state.id：openDoc 一开头就换了 state.id，目标稿的对话栏要等 doc.get 回来才画）。
    // 不是它的：停放着且订阅还开着就画进停放的节点，否则丢弃。
    if (docId !== (state.chatDoc ?? state.id)) { const p = state.chats?.find(docId); if (p?.live) parkedEvent(p, event); return }
    const type = String(event.event || '')
    // #35 运行态条换阶段；reasoning.delta 画进折叠的思考块（不进助手气泡、不进 bubble.dataset.raw）。
    state.status?.event(event, addNode)
    if (type === 'message.delta' && typeof event.delta === 'string') {
      if (!state.bubble) state.bubble = addMsg('assistant', '')
      state.bubble.dataset.raw += event.delta
      state.bubble.innerHTML = renderInline(state.bubble.dataset.raw)
      chatEl.scrollTop = chatEl.scrollHeight
    } else if (type.startsWith('tool.')) {
      const name = toolLabel(event.name || event.tool_name || event.tool || event.toolName || '')
      const tr = state.status?.current
      if (type === 'tool.started' || type === 'tool.start') {
        // #35 紧挨着的同名调用合并成一行计数；新的一行换成「图标 + 中文名 + 工具名 + 结果」结构。
        if (!tr?.toolStart(event, chatEl.lastElementChild)) { const el = addMsg('tool', `调用 ${name || '工具'}`); tr?.toolLine(el, event) }
        state.bubble = null; if (state.pending) { state.pending.tools++; if (isDeskTool(event.name || event.tool_name || event.tool || event.toolName)) state.pending.deskTools++ }
      } else if (type === 'tool.completed') tr?.toolDone(event) // #35 结果摘要 + 耗时
      else if (type === 'tool.failed') { if (!tr?.toolFail(event)) addMsg('tool', `${name || '工具'} 未成功`, 'fail') }
    } else if (type === 'run.completed') {
      const out = textOf(event.output)
      // #21 空回复（没字、没调工具）：有备用模型就改用它重试一次。
      if (state.role && state.pending && !state.pending.fellBack && isEmptyReply({ output: out, streamed: state.bubble?.dataset.raw || '', tools: state.pending.tools })
        && fallbackFor(state.role, state.pending.agent, state.model)) {
        state.bubble?.remove(); state.bubble = null
        // #35 主模型这条 run.completed 不算「已完成」：备用模型受理前就失败时（tryFallback 的 catch 直接 setRunning(false)）显示「已结束」
        if (state.status?.trace && !state.status.trace.closed) state.status.trace.end = ''
        tryFallback('空回复')
        return
      }
      const p = state.pending
      state.pending = null
      if (!state.bubble && out.trim()) addMsg('assistant', out)
      else if (state.bubble && out.trim() && !state.bubble.dataset.raw.trim()) { state.bubble.dataset.raw = out; state.bubble.innerHTML = renderInline(out) }
      // #45 无工具模式这一轮：从回复里抽 gongwen-changes 代码块交 change.adopt 落成修改（流式文字优先，没有才用 output，免得同一块算两遍）。
      // 这一轮真调到了写作台工具＝工具回来了，清掉标记（下一轮回工具模式）。
      if (p?.noTools) {
        if (p.deskTools) state.noTools?.clear(docId, p.agent)
        adoptReply(docId, p, state.bubble?.dataset.raw?.trim() ? state.bubble.dataset.raw : out)
      } else if (p && toolMissingRound({ deskTools: p.deskTools, reply: `${state.bubble?.dataset.raw || ''}\n${out}` })) {
        // #44 这一轮没拿到写作台工具（回复是兜底话术、且没调过任何写作台工具）。
        // #45 把本稿的这个 Agent 标成「无工具」：之后的发送改走无工具模式；#55 出路只有「用无工具模式重发本轮」+ 看运行时状态。
        state.noTools?.mark(docId, p.agent)
        offerToolMissing(p.agent, p.round, docId)
      } else if (p && state.noTools && parseChangesReply(state.bubble?.dataset.raw?.trim() ? state.bubble.dataset.raw : out).found) {
        // #45 工具模式这一轮回复里却有 gongwen-changes 修改块（助手以为自己在无工具模式）：不采用，但必须明说，并给重开会话。
        offerUnadopted(p.agent, p.round, docId)
      }
      state.bubble = null
      setRunning(false)
      afterRun()
      refreshAfterRun()
    } else if (type === 'run.failed') {
      if (state.role && state.pending && !state.pending.fellBack && fallbackFor(state.role, state.pending.agent, state.model)) {
        state.bubble = null
        tryFallback(`报错：${String(event.error || '').slice(0, 200)}`)
        return
      }
      state.pending = null
      addMsg('error', `运行失败：${String(event.error || '').slice(0, 300)}`)
      state.bubble = null
      setRunning(false)
      afterRun()
    } else if (type === 'run.stopped' || type === 'run.cancelled' || type === 'abort.completed' || type === 'abort.timeout') {
      // 点「停止」后宿主在会话通道上发的是 abort.started → abort.completed（超时为 abort.timeout），不发 run.stopped
      // （#21 真宿主实测；run.stopped 只出现在宿主另一条 chat.run.stopped 事件里）。不认它，页面会一直停在「运行中」。
      // #21 这一轮结束：不留 pending，否则下一次发送在赋新值前失败时会拿上一轮的输入去走备用模型重发。
      state.pending = null
      state.bubble = null
      setRunning(false)
      afterRun()
    } else if (type === 'run.started' || type === 'run.accepted') setRunning(true)
  }

  async function refreshAfterRun() {
    if (!state.id) return
    const id = state.id, seq = state.openSeq
    try {
      const doc = await ctx.rpc.call('doc.get', { id })
      // #34 读稿期间换了稿（或重开了这篇）：这份是旧的，丢弃——否则会把稿纸、标题画回上一篇（一轮刚结束就切稿时必现）。
      if (state.id !== id || state.openSeq !== seq) return
      if (state.dirty) { state.doc.pending_changes = doc.pending_changes; renderChanges(); return }
      const bodyChanged = doc.body_hash !== state.doc.body_hash
      state.doc = doc
      renderChanges(); renderHeader()
      if (bodyChanged) await renderPaper()
      loadList()
      state.afterRefresh?.()
    } catch { /* keep current view */ }
  }

  // ---------- attachments ----------
  function addAttachments(list) {
    for (const file of Array.from(list || [])) {
      const why = rejectReason(file)
      if (why) { ctx.ui.notify(`未添加：${why}`, 'error'); continue }
      state.attachments.add(file)
    }
    renderChips()
    recordComposer()
  }
  /**
   * #39 Ctrl/⌘+V 粘贴：剪贴板里的图片 / 文件交给 addAttachments（与「+」同一条：rejectReason 校验并提示、预览、可删、随消息发送）。
   * 纯文本与带格式文字（Word / 网页复制）不拦，照常粘进输入框；拿到文件时阻止默认行为，浏览器不会去打开它。
   */
  function pasteFiles(e) {
    const files = pastedFiles(e.clipboardData)
    if (!files.length) return
    e.preventDefault()
    if (attachBtn.style.display === 'none') { ctx.ui.notify('未添加：定稿 / 归档稿的对话不带附件', 'error'); return }
    if (attachBtn.disabled) { ctx.ui.notify('未添加：这一轮还在运行，结束后再粘贴', 'error'); return }
    addAttachments(files)
  }
  function removeAttachment(i) {
    state.attachments.remove(i)
    renderChips()
    recordComposer()
  }
  // #29 当前稿输入框（文字 + 附件文件名 + #38 引用）记进草稿表（localStorage）。
  function recordComposer() {
    if (state.id) state.composers.record(state.id, input.value, state.attachments, state.quotes)
  }
  // #38 引用条：画当前稿的引用；× 移除一条。发送时引用已拷贝锁定，运行中移除不影响这一轮，所以 × 不随运行禁用。
  function renderQuotes() {
    const qs = state.quotes || []
    quoteEl.style.display = qs.length ? '' : 'none'
    quoteEl.replaceChildren(...qs.map((q, i) => h('span', { class: 'gd-chip gd-quote', 'data-para': String(q.para), title: q.text },
      h('span', { class: 'n', text: quoteChipText(q) }),
      h('button', { class: 'x', 'data-act': 'remove-quote', title: '移除引用', 'aria-label': `移除引用 ${quoteChipText(q)}`, onclick: () => removeQuote(i) }, '×'))))
  }
  function removeQuote(i) {
    state.quotes = state.quotes.filter((_, k) => k !== i)
    renderQuotes()
    recordComposer()
  }
  // #38 加一条引用（已满 / 重复 / 空文字时提示且不加），然后焦点回到输入框、光标放末尾。
  function addQuoteToComposer(q) {
    const out = addQuote(state.quotes || [], q)
    if (out.error) { ctx.ui.notify(out.error, 'error'); return false }
    state.quotes = out.list
    renderQuotes()
    recordComposer()
    input.focus?.()
    const end = input.value.length
    input.setSelectionRange?.(end, end)
    return true
  }
  // #38 这一轮已被宿主受理：从发起那篇稿的引用里去掉本轮发出的（仍在这篇时；切走了由 composerSent 清它存着的草稿）。
  function quotesSent(docId, sentQuotes) {
    if (state.id !== docId) return
    state.quotes = (state.quotes || []).filter(q => !sentQuotes.some(s => sameQuote(s, q)))
    renderQuotes()
  }
  function renderLost(id = state.id) {
    const lost = state.composers.lost(id)
    const dropped = state.frozenDropped?.id === id ? state.frozenDropped.names : []
    const lines = [
      lost.length ? `刷新页面后，上次没发出的附件已丢失：${lost.join('、')}。需要的话请重新添加。` : '',
      dropped.length ? `本稿已定稿，对话不能带附件，已从输入框移出：${dropped.join('、')}。` : '',
    ].filter(Boolean)
    lostEl.style.display = lines.length ? '' : 'none'
    lostEl.replaceChildren(...lines.map(t => h('span', { class: 't', text: t })),
      ...(lines.length ? [h('button', { type: 'button', class: 'x', 'data-act': 'dismiss-lost', onclick: () => dismissLost() }, '知道了')] : []))
  }
  function dismissLost() {
    state.frozenDropped = null
    state.composers.dismissLost(state.id, input.value, state.attachments, state.quotes)
    renderLost()
  }
  // list：发送时锁定的那篇稿的附件列表——发送途中切了稿，清的仍是发起那篇的附件，不碰当前稿的。
  function clearAttachments(list = state.attachments) {
    list.clear()
    renderChips()
  }
  // #29 发起那篇的这一轮已被宿主受理：清它存着的草稿；仍在这篇时按输入框现状重记（受理前又打了字不丢）。
  function composerSent(docId) {
    state.composers.sent(docId)
    if (state.id === docId) { recordComposer(); renderLost() }
  }
  // #29 切稿：当前输入框（文字 + 附件）存到原稿名下，换上目标稿存着的（没有就是空的）。同一篇稿不动。
  function swapComposer(from, to) {
    const next = state.composers.switch(from, to, input.value, state.attachments, state.quotes)
    if (!next) return
    state.attachments = next.list
    input.value = next.text
    state.quotes = next.quotes
    renderQuotes()
    renderChips()
    renderLost(to)
  }
  function renderChips() {
    chipsEl.style.display = state.attachments.length ? '' : 'none'
    chipsEl.replaceChildren(...state.attachments.items.map((a, i) => h('span', { class: 'gd-chip', 'data-name': a.file.name, title: a.file.name },
      a.url ? h('img', { src: a.url, alt: '' }) : h('span', { class: 'gd-chip-ext', text: (a.file.name.split('.').pop() || '').slice(0, 4).toUpperCase() }),
      h('span', { class: 'n', text: a.file.name }), h('span', { class: 's', text: formatSize(a.file.size) }),
      h('button', { class: 'x', 'data-act': 'remove-attach', title: '移除', 'aria-label': `移除 ${a.file.name}`, disabled: state.running, onclick: () => removeAttachment(i) }, '×'))))
  }
  /**
   * Run input for the picked attachments: content blocks referencing host-authorised upload paths;
   * when the host upload fails, the files go to this draft's origin/ (doc.attach) and the text gets a lead line.
   */
  // target：发送发起时的稿件 {id, dir}（#29：途中切稿也存进发起那篇的 origin/，不跟着 state.id 走）。
  async function attachmentInput(text, files, target = { id: state.id, dir: state.doc?.meta?.path || '' }) {
    // 正文配图：随消息发来的图片同时存进本稿 assets/，并把路径告诉助手（它才能把图插进正文）。
    const kept = await state.keepImages?.(files, target)
    if (kept) text = [kept, text].filter(Boolean).join('\n')
    const out = await prepareRunInput(text, files, {
      upload: list => uploadToHost(list, { profile: ctx.identity?.profile || '' }),
      attach: async f => ctx.rpc.call('doc.attach', { id: target.id, name: f.name, media_base64: toBase64(await f.arrayBuffer()) }),
      dir: target.dir,
    })
    if (out.fallbackError) ctx.ui.notify(`${errText(out.fallbackError)}；附件已改存稿件目录 origin/`, 'info')
    for (const n of out.notices) ctx.ui.notify(n, 'error')
    return out.input
  }

  // #29 一轮发送从点「发送」到宿主受理 run（或失败）之间叫「交接中」：state.handoff 是这段的 promise。
  // openDoc 换稿先等它——换稿会把会话连接换成另一篇的，交接中换稿会让这一轮发不出去、报错画进另一篇的对话。
  // 交接中再点发送不重复发。
  // #44 round：重发已发出的某一轮（{text, files, quotes}，见 pending.round）——不读也不清输入框，走同一条发送路径。
  async function send(preset, round) {
    if (state.handoff) return
    let release
    state.handoff = new Promise(resolve => { release = resolve })
    try { await sendNow(preset, round) } finally { state.handoff = null; release() }
  }

  async function sendNow(preset, round) {
    // #44 输入框发起的一轮才读 / 清输入框、附件与引用（预设指令、重发某一轮都不碰它们）。
    const fromComposer = preset === undefined && !round
    const text = (round ? round.text : preset ?? input.value).trim()
    // #29 这一轮属于发起时的那篇稿：稿件 id、目录与附件列表在这里锁定，后面的 await 期间切稿也不换。
    const docId = state.id
    const target = { id: docId, dir: state.doc?.meta?.path || '' }
    const atts = state.attachments
    const files = round ? round.files : fromComposer ? atts.files : []
    // #38 引用也在这里锁定（一份拷贝）：只随用户自己发的消息走，预设指令不带；只有引用、没有文字也能发。
    const quotes = round ? round.quotes : fromComposer && state.quotes ? [...state.quotes] : []
    if ((!text && !files.length && !quotes.length) || !docId || state.running) return
    // 一个对话框：停在核实 / 润色阶段的稿先回到起草，否则助手的修改会被阶段拦下。
    await state.beforeSend?.()
    // 宿主 Agent 目录与 dsh 预检还没回来时先等它：不可用的 Agent 会被切回 Hermes，不能抢先发出去。
    // Hermes 恒在下拉里、不会被移出，所以不等——目录或预检挂住时它照样能发。
    if (state.agent !== 'hermes' && state.agentsChecked) await state.agentsChecked
    // #21 设置页刚改过「模型分工」也要在这次发送生效：发送前重新解析角色，配置变了就重新套用（可能换 Agent）。
    if (state.role) await refreshRole()
    const agent = state.agent
    // 收不到内容块附件的 Agent（ATTACH_AGENTS 之外，现为 dsh）：不静默丢，整条不发，文字与附件都留在输入框，说明原因。
    // #44 只按「会变成内容块」的附件判（attachRefusal → attach.mjs becomesBlock）；只有 ≤1.4MB 办公文档时照常发。Hermes 已能收（#44 复验）。
    const refusal = files.length ? attachRefusal(agent, files) : ''
    if (refusal) { refuseAttachments(refusal, docId); return }
    try {
      // #21 上一轮留下的 pending 只属于上一轮：本轮在赋新值之前失败时，catch 不能拿它去重发上一轮的话。
      state.pending = null
      // Hermes/dsh 不选模型即用各自默认模型（#55 起不再有「必须先选模型」的执行者）。
      if (state.dirty) await save()
      setRunning(true)
      // #21 by：本轮实际用的角色与模型，服务端据此给助手提出的修改记 by。
      const by = state.role ? runBy(state.role.role, agent, state.model) : null
      // #24 query：本轮修改要求，服务端与标题、起稿要求一起作检索词（本稿资料 → 本地文件库 → MCP 知识库）。
      // #38 有引用时，发出去的是「【引用第 n 段】原文…」+ 空行 + 用户要求；检索词也用这一整条。
      const msg = quotes.length ? composeQuoted(quotes, text) : text
      // #45 本稿这个 Agent 已被认定拿不到写作台工具：正文随指令下发、修改按文本格式回传。
      const noTools = Boolean(state.noTools?.active(docId, agent))
      // #45 模式翻转（任一方向）→ 重开该 Agent 在本稿的会话：旧会话的系统提示是另一种模式的（判据见 notools.mjs sessionFlip）。
      // round.reset：用户点了「重开会话并重发本轮」。
      const flip = !state.sessionModes ? { reset: false, to: noTools ? 'notools' : 'tools' } : sessionFlip({ agent, sid: state.doc?.meta?.agent_sessions?.[agent] || '', noTools, modes: state.sessionModes, force: Boolean(round?.reset) })
      const prep = await ctx.rpc.call('chat.prepare', { id: docId, agent, ...(by ? { by } : {}), ...(state.ctxOff?.size ? { context_off: [...state.ctxOff] } : {}), ...(msg ? { query: msg.slice(0, 2000) } : {}), ...(noTools ? { no_tools: true } : {}), ...(flip.reset ? { reset_session: true } : {}) })
      // 新建的会话按这一轮的模式出生；重开了就在对话里明说（不静默清上下文）。
      if (prep.created) state.sessionModes?.set(prep.session_id, flip.to)
      if (flip.reset && prep.replaced_session_id) addMsg('tool', sessionResetText(agentLabel(agent), flip), 'session-reset')
      // #23 「引用内容」里的临时取消只用于这一次运行：指令已按它拼好，随即复位，面板显示这一次实际带入的块。
      if (state.ctxOff) contextUsed(prep)
      if (prep.sources_recorded?.added) ctx.ui.notify(`来源清单新增 ${prep.sources_recorded.added} 条（本稿 sources.yaml）`, 'info')
      else if (prep.sources_recorded?.problem) ctx.ui.notify(`${prep.sources_recorded.problem}（文件未改动；修好 YAML 列表后下次起草再记）`, 'error')
      bindPrepared(prep, agent)
      const live = await connect(prep.session_id)
      // #34 connect 返回 null＝连接途中对话栏被重画（换了执行 Agent 等），这条订阅已作废：说人话，别让 live.run 抛 TypeError。
      if (!live) throw new Error('发送途中对话栏切换了（换了执行 Agent 或稿件），这一轮没有发出，请重发')
      // #18 Hermes 的模型是会话级的：发送前把会话对齐到所选模型（sessions.setModel）；失败整条不发、原文显示。
      if (agent === 'hermes') await syncHermesModel(prep.session_id)
      // #45 无工具这一轮：说明与正文也放进用户消息开头（Hermes 续接会话不认之后各轮的 instructions，见 notools.mjs）；对话里只显示用户自己的话。
      const runText = noTools && prep.no_tools_turn ? wrapNoToolsTurn(prep.no_tools_turn, msg) : msg
      const runInput = files.length ? await attachmentInput(runText, files, target) : runText
      addMsg('user', [msg, files.length ? `📎 ${files.map(f => f.name).join('、')}` : ''].filter(Boolean).join('\n'))
      // #29 途中切了稿：输入框里是别的稿的草稿，不能清（存着的草稿在受理后由 composerSent 清）。
      if (fromComposer && state.id === docId) input.value = ''
      state.bubble = null
      state.fellBack = false
      // #44 round：这一轮原样（重发用）；deskTools：本轮调过的写作台工具数（没拿到工具的判据）。
      // #45 noTools / bodyHash：这一轮是否无工具模式、随指令下发的正文哈希（落修改时作 base_hash）。
      state.pending = { live, runInput, instructions: prep.instructions, agent, sessionId: prep.session_id, tools: 0, deskTools: 0, fellBack: false, round: { text, files: [...files], quotes }, ...(noTools ? { noTools: true, bodyHash: prep.body_hash || '' } : {}) }
      await runWithEffort(live, runInput, prep.instructions, agent)
      // Cleared only once the run is accepted: a failed send keeps the files in the composer.
      if (fromComposer && files.length) clearAttachments(atts)
      if (fromComposer && quotes.length) quotesSent(docId, quotes)
      if (fromComposer) composerSent(docId)
    } catch (e) {
      // #21 主模型直接报错：有备用模型就改用它重试一次（tryFallback 自己报结果）。备用模型接手成功＝这条已发出，清掉附件。
      const fb = state.role && state.pending ? await tryFallback(`报错：${errText(e)}`) : ''
      if (fb) { if (fb === 'retried' && fromComposer) { if (files.length) clearAttachments(atts); if (quotes.length) quotesSent(docId, quotes); composerSent(docId) } return }
      state.pending = null
      addMsg('error', `发送失败：${errText(e)}`)
      setRunning(false)
      if (state.role) afterRun()
    }
  }

  // #44 拦下附件时对话里画一条提示：说清哪些附件、为什么收不到；文字与附件都还在输入框（#55 起不再有可切换的执行者）。
  function refuseAttachments(refusal, docId) {
    const text = `${refusal}这一轮没有发出，文字与附件仍在输入框。`
    addMsg('error', text, 'gd-refusal')
    ctx.ui.notify(text, 'error')
  }
  /** #55 「查看 Hermes 运行时」：拒绝 / 没拿到工具的提示里第二个出口。 */
  const runtimeBtn = () => h('button', { type: 'button', class: 'gd-btn gd-refusal-go', 'data-act': 'open-runtime', title: '打开设置，看宿主 Hermes 运行时的 MCP 状态与自查路径', onclick: () => openRuntime() }, '查看 Hermes 运行时')
  // #44 追加：这一轮没拿到写作台工具（同一进程里原样重发也拿不到）。#45 已把本稿这个 Agent 标成无工具；
  // #55 出路只有两条：「用无工具模式重发本轮」（同一个 Agent、同一个 send()，重发这一轮原样）与「查看 Hermes 运行时」。
  function offerToolMissing(agent, round, docId) {
    const el = addMsg('error', `这一轮执行 Agent「${agentLabel(agent)}」没拿到写作台工具，在它这里原样重发也拿不到。本稿已改用无工具模式：之后的每一轮正文随指令下发、修改按文本格式回传。${runtimeNote(state.hermesRuntime)}`, 'gd-refusal')
    const again = h('button', { class: 'gd-btn primary gd-refusal-go', 'data-act': 'missing-notools-resend', onclick: () => resendNoTools(docId, agent, again, round) }, NO_TOOLS_RESEND_LABEL)
    el.append(again, runtimeBtn())
  }
  // #45 工具模式这一轮回复里出现了修改块：说明不采用，给「重开会话并重发本轮」（强制重开，见 sessionFlip force）。
  function offerUnadopted(agent, round, docId) {
    const el = addMsg('error', UNADOPTED_TEXT, 'gd-refusal')
    const btn = h('button', { class: 'gd-btn primary gd-refusal-go', 'data-act': 'unadopted-reset', onclick: () => resendReset(docId, agent, btn, round) }, UNADOPTED_RESET_LABEL)
    el.append(btn)
  }
  async function resendReset(docId, agent, btn, round) {
    if (btn.disabled || state.running || state.handoff || state.id !== docId || state.agent !== agent) return
    btn.disabled = true
    await send(undefined, { ...round, reset: true })
  }
  // #45 重发本轮（无工具模式）：认发起那篇稿与那个 Agent；换了稿、换了 Agent、正在跑或交接中都不动，按钮不作废。
  // #55 按钮写的是「用无工具模式重发」：标记过期了也先续上，保证这一轮真走无工具模式。
  async function resendNoTools(docId, agent, btn, round) {
    if (btn.disabled || state.running || state.handoff || state.id !== docId || state.agent !== agent) return
    btn.disabled = true
    if (!state.noTools?.active(docId, agent)) state.noTools?.mark(docId, agent)
    await send(undefined, round)
  }
  /**
   * #45 无工具模式一轮结束：抽回复里的 gongwen-changes 代码块交 change.adopt。没有代码块＝普通回答，什么都不做；
   * 格式坏、原文对不上、正文已变、阶段不许等一律不静默：对话里写明原因，附「复制原文」与「用无工具模式重发本轮」。
   * add：画进哪里（当前对话栏 addMsg，或停放稿的节点）。
   */
  async function adoptReply(docId, p, reply, add = addMsg) {
    const parsed = parseChangesReply(reply)
    if (!parsed.found) return
    if (parsed.error) { adoptFailed(docId, p, reply, `没能从助手回复里读出修改：${parsed.error}。这一轮修改一条都没有写入。`, add); return }
    if (!p.bodyHash) { adoptFailed(docId, p, reply, '这一轮没有拿到随指令下发的正文哈希，修改没有写入。', add); return }
    let res, failed = ''
    try { res = await ctx.rpc.call('change.adopt', { id: docId, base_hash: p.bodyHash, items: parsed.items }) } catch (e) { failed = `修改没有写入：${errText(e)}` }
    // #45 审查退回（同 #34）：await 期间可能已切稿——对话栏画的不再是这篇就改画进它停放的节点（停放记录也没了就不画），
    // 绝不 addMsg 到别的稿的对话栏。停放节点的 add（后台那一轮）原样用。
    const draw = add !== addMsg || (state.chatDoc ?? state.id) === docId ? add : parkedAdd(docId)
    if (!failed && !res?.ok) failed = `修改没有写入：${res?.message || '服务端没有说明原因'}${problemsText(res?.problems)}`
    if (failed) { adoptFailed(docId, p, reply, failed, draw); return }
    // #61 空白稿的第一版会被直接写进稿纸：那一行说明按同一判据改写（只认当前打开的就是这篇；停放稿照服务端原话）。
    draw?.('tool', state.doc?.meta?.id === docId ? adoptedNote(res.message, state.doc, state.firstDrafted) : res.message, 'notools-adopted')
    if (state.id === docId) refreshAfterRun()
  }
  /** #45 往停放着的那篇稿的对话节点里画一条（#34 停放记录）；没有停放记录时返回 null（不画）。 */
  function parkedAdd(docId) {
    const pk = state.chats?.find(docId)
    if (!pk) return null
    return (role, text, extra = '') => {
      if (pk.nodes[0]?.classList?.contains('gd-empty')) pk.nodes = []
      const el = msgEl(role, text, extra)
      pk.nodes.push(el)
      return el
    }
  }
  function adoptFailed(docId, p, reply, why, add = addMsg) {
    ctx.ui.notify(why, 'error')
    if (!add) return
    const el = add('error', `${why}助手的原文保留在上面的回复里，可点「复制原文」留存；也可点「${NO_TOOLS_RESEND_LABEL}」让助手按最新正文重提。`, 'gd-refusal')
    const copy = h('button', { type: 'button', class: 'gd-btn gd-refusal-go', 'data-act': 'copy-reply', onclick: () => copyText(reply) }, '复制原文')
    const btn = h('button', { type: 'button', class: 'gd-btn primary gd-refusal-go', 'data-act': 'adopt-resend', onclick: () => resendNoTools(docId, p.agent, btn, p.round) }, NO_TOOLS_RESEND_LABEL)
    el.append(copy, btn)
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(String(text || '')); ctx.ui.notify('已复制助手原文', 'info') } catch { ctx.ui.notify('浏览器不让插件写剪贴板：请在上面的回复里手工选取复制', 'error') }
  }

  // chat.prepare 之后本稿当前绑定会话 = 该 Agent 的会话；本地 meta 同步，免得重开前显示旧绑定。
  function bindPrepared(prep, agent) {
    const meta = state.doc.meta
    meta.session_id = prep.session_id
    meta.agent = agent
    meta.agent_sessions = { ...(meta.agent_sessions || {}), [agent]: prep.session_id }
  }

  // #18 Hermes：所选模型与会话记录不同时调 sessions.setModel（原地切换，session_id 不变、历史保留）。
  // 未选（Hermes 默认）不动会话。宿主报错时抛出带原文的错误，send 显示「发送失败：Hermes 换模型失败：…」。
  async function syncHermesModel(sessionId) {
    if (!state.model) return
    const want = hermesSetModelInput(state.model)
    let cur = null
    try { const got = await ctx.host.sessions.get(sessionId); cur = got?.session || got } catch { cur = null }
    if (cur && cur.provider === want.provider && cur.model === want.model) return
    try { await ctx.host.sessions.setModel(sessionId, want) } catch (e) {
      const msg = `Hermes 换模型失败（宿主 setModel 返回）：${errText(e)}`
      ctx.ui.notify(msg, 'error')
      throw new Error(msg)
    }
  }

  // 选了等级就带 reasoning_effort；宿主拒绝该等级（run 直接抛错且像等级问题）时去掉它重试一次。
  // 已被宿主接受、之后才以 run.failed 事件失败的运行不在这里重试（消息已入会话），按原错误路径显示。
  // Hermes/dsh 都走 agents.mjs 的 agentRunOptions（#55 起没有别的执行者）。
  async function runWithEffort(live, runInput, instructions, agent = 'hermes') {
    const effort = state.effort
    const opts = e => agentRunOptions(agent, { instructions, model: state.model, effort: e, efforts: state.effortInfo?.efforts, ...(state.agentCaps ? { caps: state.agentCaps } : {}) })
    try {
      await live.run(runInput, opts(effort))
    } catch (e) {
      if (!effort || !isEffortRejection(e)) throw e
      await live.run(runInput, opts(''))
      ctx.ui.notify(`宿主不接受思考等级「${effortLabel(effort)}」（${errText(e)}），本条已按默认发送。`, 'info')
    }
  }

  // #15: each agent has its own model key (modelKey). #55: the built-in Ekko's old key gongwen-desk:model is no longer
  // read or written (and not deleted either — user data stays put).
  const readJson = key => { try { return JSON.parse(localStorage.getItem(key) || 'null') } catch { return null } }
  const writeJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage may be unavailable */ } }
  /** 切到某 Agent：读它自己存的模型与等级。 */
  function loadAgentState(agent) {
    state.agent = agent
    state.agentCaps = agentCaps(agent)
    state.model = null
    state.effort = ''
    const saved = readJson(modelKey(agent))
    state.model = savedAgentModel(agent, saved, state.agentCaps)
    state.effort = state.agentCaps.effort && typeof saved?.reasoningEffort === 'string' ? saved.reasoningEffort : ''
  }
  const dshModelName = id => state.agentCatalog.models.find(m => m.id === id)?.name || id
  function showModel() {
    const caps = state.agentCaps
    const host = caps.modelSource === 'host'
    // 模型控件按来源二选一：宿主目录用「换模型」胶囊，Agent 自己的目录（dsh）用本地下拉；开关关着照样显示、置灰。
    pickBtn.style.display = host ? '' : 'none'
    agentModelSel.style.display = host ? 'none' : ''
    pickBtn.disabled = state.running || !caps.pickModel
    if (host) {
      const def = state.agent === 'hermes' ? 'Hermes 默认' : '选模型'
      modelLabel.textContent = state.model?.model || def
      const tip = !caps.pickModel ? caps.offReason
        : state.model && state.agent === 'hermes' ? `模型：${state.model.model}（${state.model.provider}）· 点击换模型（Hermes 原地切换，对话历史保留）`
        : state.model ? `模型：${state.model.model}（${state.model.provider} · ${state.model.apiMode || '接口模式随宿主'}）· 点击换模型`
        : state.agent === 'hermes' ? '未选模型时按 Hermes 自己配置的默认模型运行 · 点击换模型' : '换模型'
      pickBtn.title = tip
      modelSlot.title = tip
    }
    renderRoleBar()
    refreshEfforts()
  }
  // 等级选项：Hermes 来自宿主模型目录（与主聊天选择器同源），拿不到就用宿主默认阶梯；
  // dsh 只来自它自己的目录（agents.models('dsh') 的 reasoningEfforts），目录没列就禁用。来源写在控件 data-source 上。
  async function refreshEfforts() {
    const agent = state.agent
    if (agent === 'dsh') {
      if (state.agentCatalogFor !== 'dsh') {
        let raw = null
        try { raw = await ctx.host.agents.models('dsh') } catch (e) { raw = { status: 'error', message: errText(e) } }
        if (state.agent !== agent) return
        state.agentCatalog = agentModels(raw)
        state.agentCatalogFor = 'dsh'
      }
      if (state.model && !clampAgentModel(state.model.id, state.agentCatalog.models)) state.model = null
      renderAgentModels()
      state.effortInfo = agentEffortsFor(state.agentCatalog.models, state.model?.id || '')
    } else if (agent === 'hermes' && !state.agentCaps.effort) {
      if (!state.agentCaps.pickModel) state.model = null
      state.effortInfo = HERMES_EFFORT_INFO
    } else {
      if (!state.catalog) {
        try { state.catalog = await ctx.host.bots.models.list() } catch { state.catalog = null }
      }
      if (state.agent !== agent) return
      state.effortInfo = effortsFor(state.catalog, state.model)
    }
    state.effort = clampEffort(state.effort, state.effortInfo)
    persistModel() // 选模型只存 {provider, model}，这里把等级补回同一个键
    renderEffort()
  }
  function renderAgentModels() {
    const cat = state.agentCatalog
    const def = defaultAgentModel(cat.models)
    agentModelSel.replaceChildren(h('option', { value: '', text: def ? `模型：默认（${def.name}）` : '模型：默认' }), ...cat.models.map(m => h('option', { value: m.id, text: `模型：${m.name}` })))
    agentModelSel.value = state.model?.id || ''
    agentModelSel.disabled = state.running || !cat.ok
    agentModelSel.dataset.source = 'agent'
    agentModelSel.title = cat.ok ? 'dsh 的模型（按 dsh 自己的模型目录）' : `读不到 dsh 的模型目录（${cat.reason}），按 dsh 默认模型运行`
  }
  function setAgentModel(id) {
    const v = clampAgentModel(id, state.agentCatalog.models)
    state.model = v ? { id: v } : null
    persistModel()
    refreshEfforts()
  }
  function renderEffort() {
    const info = state.effortInfo
    const values = info.supported ? ['', ...info.efforts] : ['']
    effortSel.replaceChildren(...values.map(v => h('option', { value: v, text: v ? `思考：${effortLabel(v)}` : '思考：默认' })))
    effortSel.value = state.effort
    // dsh 不选模型也有确定的默认模型（目录 isDefault），等级按它算；其余 Agent 先选模型再选等级。
    const caps = state.agentCaps
    const needModel = caps.modelSource === 'host' && caps.pickModel && caps.modelRequired !== false
    const name = state.agent === 'dsh' ? dshModelName(state.model?.id || defaultAgentModel(state.agentCatalog.models)?.id || '') : state.model?.model
    effortSel.disabled = !caps.effort || (needModel && !state.model) || !info.supported || state.running || !state.id
    effortSel.dataset.source = info.source
    effortSel.dataset.cap = caps.effort ? 'on' : 'off'
    effortSel.title = !caps.effort ? caps.offReason
      : needModel && !state.model ? '先选模型，再选思考等级'
      : !state.model && info.source === 'default' && state.agent === 'hermes' ? '思考等级（未选模型：按 Hermes 默认模型运行，用默认阶梯；「默认」＝不发，按 Hermes 自身配置）'
      : !info.supported ? (info.source === 'agent' ? `dsh 目录没有给「${name}」列出思考等级，按默认运行` : `「${name}」不支持思考等级，按默认运行`)
      : `思考等级（${info.source === 'agent' ? '按 dsh 模型目录' : info.source === 'catalog' ? '按宿主模型目录' : '目录未列出该模型，用默认阶梯'}）`
    effortSlot.title = effortSel.title
  }
  function setEffort(v) {
    state.effort = clampEffort(v, state.effortInfo)
    persistModel()
    renderEffort()
  }
  function persistModel() {
    if (state.modelFromRole) return // #21 角色配置 / 仅本次 / 备用模型带来的模型不写进本机记忆（那是「跟随对话栏」的值）
    if (!state.agentCaps.pickModel && !state.agentCaps.effort) return // 两项都关着（当前 Hermes）：没有可存的值
    writeJson(modelKey(state.agent), { ...(state.model || {}), ...(state.effort ? { reasoningEffort: state.effort } : {}) })
  }
  async function pickModel() {
    // Host contract (ClientModelPickerOptions): options is { current?: { provider, model } } — both strings,
    // never a bare string. Omit `current` entirely when nothing complete is selected yet.
    const agent = state.agent
    // dsh 用本地下拉（它自己的目录）；能力开关关着（当前 Hermes）不开选择器。
    if (state.agentCaps?.modelSource !== 'host' || !state.agentCaps?.pickModel) return null
    const cur = state.model
    const options = cur?.provider && cur?.model ? { current: { provider: String(cur.provider), model: String(cur.model) } } : {}
    let picked
    try {
      picked = await ctx.ui.selectModel(options)
    } catch (e) {
      ctx.ui.notify(`模型选择器打不开：${errText(e)}。如已打开一个选择器请先关掉它，再点「换模型」重试。`, 'error')
      return null
    }
    if (!picked || state.agent !== agent) return null
    try {
      // #55 用宿主选择器的只有 Hermes：只要 {provider, model}（模型走会话级 setModel，不需要接口模式）。
      const ref = { provider: String(picked.provider || ''), model: String(picked.model || '') }
      if (!ref.provider || !ref.model) { ctx.ui.notify('选择器没有返回完整的模型信息，请换个模型重试。', 'error'); return null }
      return await pickHermesModel(ref)
    } catch (e) { ctx.ui.notify(`换模型失败：${errText(e)}`, 'error'); return null }
  }

  // #18 Hermes 选模型：只存 {provider, model}（等级同键另存，见 persistModel）；本稿已有 Hermes 会话时立刻 setModel，
  // 失败把宿主原文报出来（选择仍保留，下次发送前会再对齐一次）。
  async function pickHermesModel(ref) {
    state.model = hermesSetModelInput(ref)
    persistModel()
    showModel()
    const sid = state.doc?.meta?.agent_sessions?.hermes || ''
    if (sid) {
      try { await syncHermesModel(sid) } catch (e) { addMsg('error', errText(e)) }
    }
    return state.model
  }

  // ---------- execution agent (#15) ----------
  function renderAgents() {
    const shown = AGENTS.filter(a => state.agentIds.includes(a.id))
    agentSel.replaceChildren(...shown.map(a => h('option', { value: a.id, text: `执行：${a.label}`, title: a.title })))
    agentSel.value = state.agent
    agentSel.dataset.agent = state.agent
    // 只有一个执行 Agent 时下拉不是选择，不占对话栏顶部的位置。
    agentSel.style.display = shown.length > 1 ? '' : 'none'
    const removed = state.agentRemoved.map(r => `${agentLabel(r.id)}：${r.reason}`).join('；')
    agentSel.title = `执行 Agent：谁来写这段稿${removed ? `（未列出 ${removed}）` : ''}`
  }
  async function setAgent(id) {
    if (state.running) { agentSel.value = state.agent; return }
    const next = state.agentIds.includes(id) ? id : 'hermes'
    try { localStorage.setItem(AGENT_KEY, next) } catch { /* storage may be unavailable */ }
    loadAgentState(next)
    renderAgents()
    showModel()
    const refusal = state.attachments.length ? attachRefusal(next, state.attachments.files) : ''
    if (refusal) ctx.ui.notify(`${refusal}这些附件发不出去。`, 'info')
    if (state.doc) await openChat()
  }
  let storedAgent = ''
  try { storedAgent = localStorage.getItem(AGENT_KEY) || '' } catch { /* ignore */ }
  // #55 新用户、没有 agent 键的老用户、存着已卸载的 'ekko' 的老用户都落在 Hermes（savedAgent 只改读出值，不改写存储、不弹窗）。
  loadAgentState(savedAgent(storedAgent))
  state.agentIds = [...new Set(['hermes', state.agent])] // 宿主目录与 dsh 预检回来前：Hermes + 存储值；回来后剔除不可用的
  renderAgents()
  showModel()
  state.agentsChecked = (async () => {
    let list = null
    try { list = await ctx.host.agents.list() } catch { list = null }
    // dsh 的运行预检（见 agents.mjs DSH_PREFLIGHT_PATH）：只读 GET，不通过就不列 dsh。
    let probe = { ok: false, error: '未预检' }
    if (DSH_TOOLS_VERIFIED && (list?.agents || []).some(r => r?.id === 'dsh' && r?.status?.installed !== false)) {
      try { await ctx.host.request(DSH_PREFLIGHT_PATH); probe = { ok: true } } catch (error) { probe = { ok: false, error } }
    }
    if (state.disposed) return
    const av = availableAgents(list, probe)
    state.agentIds = av.ids
    state.agentRemoved = av.removed
    if (!av.ids.includes(state.agent)) {
      const why = av.removed.find(r => r.id === state.agent)?.reason || '不可用'
      ctx.ui.notify(`执行 Agent「${agentLabel(state.agent)}」${why}，已改用「${agentLabel('hermes')}」。`, 'info')
      await setAgent('hermes')
    } else renderAgents()
  })().catch(() => { /* openChat reports its own errors; never block send() on this */ })
  // #55 页面打开时探一次宿主 Hermes 运行时的 MCP（只读 GET）：无工具提示条、对话与核实面板的原因说明都用这条结论。
  probeHermesRuntime(ctx).then(diag => setRuntime(diag), () => {})

  // ---------- #21 roles ----------
  /** 解析本稿当前阶段的角色并套用；返回是否因此换了执行 Agent（调用方据此重画对话）。 */
  async function loadRole(fresh = false) {
    if (!state.id) return false
    if (fresh) { state.oneShot = null; state.fellBack = false }
    const id = state.id
    let role = null
    try { role = await ctx.rpc.call('role.resolve', { id }) } catch (e) { if (state.id === id) ctx.ui.notify(`读不到「模型分工」：${errText(e)}，按对话栏所选模型运行`, 'error') }
    // #34 解析期间换了稿：这是原稿的角色，不能套到新稿的对话栏上（新稿的 openDoc 会自己解析）。
    if (state.id !== id) return false
    if (!role) { state.role = null; state.roleSig = ''; renderRoleBar(); return false }
    return applyRole(role)
  }
  /** 发送前：配置变了（设置页刚保存、本稿覆盖变了）就重新套用；「仅本次」期间不动。 */
  async function refreshRole() {
    let role = null
    try { role = await ctx.rpc.call('role.resolve', { id: state.id }) } catch { return }
    if (state.oneShot || (roleSig(role) === state.roleSig && !state.fellBack)) { state.role = role; renderRoleBar(); return }
    const before = state.agent
    await applyRole(role)
    if (state.agent !== before) await openChat()
  }
  /**
   * 把角色的 Agent / 模型 / 思考强度套到对话栏。模型留空的角色不动对话栏的选择（跟随本机记忆，与 #21 之前相同）。
   * 换模型走已证实的路径：Hermes 发送前 syncHermesModel（setModel），dsh 的模型随 run 发。
   */
  async function applyRole(role) {
    state.role = role
    state.roleSig = roleSig(role)
    state.fellBack = false
    let agentChanged = false
    // 模型留空的角色＝Agent 与模型都跟随对话栏（#15 记住的 Agent 不被角色的默认值改掉）；配了模型才按角色换 Agent。
    if (role.model?.model && role.agent && role.agent !== state.agent && state.agentIds.includes(role.agent) && !state.running) {
      loadAgentState(role.agent)
      renderAgents()
      agentChanged = true
    }
    const ref = roleModelFor(state.agent, role.agent === state.agent ? role.model : null)
    if (ref) {
      state.model = ref; state.effort = role.model.reasoning_effort || ''; state.modelFromRole = true
    } else if (state.modelFromRole) {
      // 角色不再指定模型：回到对话栏本机记忆的值。
      state.modelFromRole = false
      loadAgentState(state.agent)
    }
    showModel()
    return agentChanged
  }
  function renderRoleBar() {
    const role = state.role
    roleBtn.disabled = !state.id || state.running || !role
    if (!role) { roleText.textContent = state.id ? '角色读取中…' : '未打开文稿'; roleTag.textContent = ''; roleClear.style.display = 'none'; return }
    const badge = roleBadge(role, { agent: state.agent, model: state.model, oneShot: Boolean(state.oneShot), fellBack: state.fellBack, agentName: agentLabel(state.agent) })
    roleText.textContent = badge.text
    roleTag.textContent = badge.tag
    roleTag.dataset.layer = badge.layer
    roleBtn.title = badge.title
    roleBtn.dataset.role = role.role
    roleClear.style.display = role.sources?.model === 'doc' && !state.oneShot ? '' : 'none'
  }
  /**
   * 换模型：选完就是「本稿这个角色以后都用它」，不再问「仅本次 / 本稿都用 / 取消」——要退回点角色旁的「恢复全局」。
   * 「以后每篇都用（写全局）」在设置页「模型分工」。
   */
  async function pickRoleModel() {
    if (state.running) return
    if (!state.role || !state.id) { await pickModel(); return }
    if (state.agentCaps?.modelSource !== 'host') { ctx.ui.notify('dsh 的模型在输入框下方的模型下拉里选', 'info'); agentModelSel.focus(); return }
    const before = { fromRole: state.modelFromRole }
    state.modelFromRole = false
    const ref = await pickModel()
    if (!ref) { state.modelFromRole = before.fromRole; return }
    try {
      const m = modelOfState(state.agent, state.model)
      const res = await ctx.rpc.call('role.override', { id: state.id, role: state.role.role, agent: state.agent, model: { provider: m.provider, model: m.model, reasoning_effort: state.effort || '' } })
      state.oneShot = null
      await applyRole(res.role)
      ctx.ui.notify(`本稿「${res.role.label}」改用 ${m.model}`, 'success')
    } catch (e) { ctx.ui.notify(`没有写入本稿：${errText(e)}`, 'error'); await applyRole(state.role) }
  }
  async function clearDocOverride() {
    if (!state.role || state.running) return
    try {
      const res = await ctx.rpc.call('role.override', { id: state.id, role: state.role.role, clear: true })
      state.oneShot = null
      const before = state.agent
      await applyRole(res.role)
      if (state.agent !== before) await openChat()
      ctx.ui.notify(`本稿「${res.role.label}」已恢复按全局「模型分工」`, 'success')
    } catch (e) { ctx.ui.notify(`恢复失败：${errText(e)}`, 'error') }
  }
  /**
   * 一轮结束后（成功、run.failed、停止、发送抛错、备用模型也失败都算）：「仅本次」即还原到角色配置，并立刻重画对话栏；
   * 用过备用模型的保留「已改用备用模型」到下次发送，届时重新套用主模型。
   */
  async function afterRun() {
    if (!state.role || !state.oneShot) return
    state.oneShot = null
    state.roleSig = ''
    const before = state.agent
    await loadRole(false)
    if (state.agent !== before) await openChat()
  }
  /**
   * 主模型报错或空回复：改用角色的备用模型重试一次（同一 Agent、同一会话、同一输入）。
   * 返回 'retried'＝备用模型的运行已被宿主接受；'failed'＝备用也失败（已报给用户）；''＝没接手（无备用或已用过）。
   * 先以新的 by 再调一次 chat.prepare，让这一轮提出的修改记成备用模型。
   */
  async function tryFallback(reason) {
    const p = state.pending
    if (!p || p.fellBack || !state.role) return ''
    const ref = fallbackFor(state.role, p.agent, state.model)
    if (!ref) return ''
    p.fellBack = true
    try {
      const model = ref
      state.model = model
      state.modelFromRole = true
      state.fellBack = true
      state.roleSig = '' // 下次发送重新套用主模型
      showModel()
      if (p.agent === 'hermes') await syncHermesModel(p.sessionId)
      // #24 重试沿用第一次拼好的指令（p.instructions），这次只为更新 by：不重新检索、不再写来源清单。
      await ctx.rpc.call('chat.prepare', { id: state.id, agent: p.agent, by: runBy(state.role.role, p.agent, model), skip_materials: true })
      const note = `主模型${reason}，已改用备用模型「${modelOfState(p.agent, model).model}」重试一次`
      addMsg('tool', note, 'fallback')
      ctx.ui.notify(note, 'info')
      state.bubble = null
      setRunning(true)
      // 思考等级沿用主模型的；备用模型不支持时 runWithEffort 去掉等级再发一次（见 docs/CONTRACTS.md）。
      await runWithEffort(p.live, p.runInput, p.instructions, p.agent)
      return 'retried'
    } catch (e) {
      state.pending = null
      addMsg('error', `备用模型也失败了：${errText(e)}`)
      setRunning(false)
      afterRun()
      return 'failed'
    }
  }

  // ---------- page messages ----------
  const offs = []
  const on = (type, fn) => { const off = ctx.messages?.on?.(type, fn); if (typeof off === 'function') offs.push(off) }
  // 别的稿变了才刷新列表：合并 250ms 内的一串消息只刷一次（宿主在页面接上时会补发之前的 doc.updated，批量导入 / 新建
  // 一次能来上百条；每条都全量 doc.list，归档视图还要再取归档稿，真机 210 条消息曾引出 558 次 doc.list）。
  const loadListSoon = () => { clearTimeout(state.listTimer); state.listTimer = setTimeout(() => { state.listTimer = 0; loadList() }, 250) }
  on('changes.added', data => { if (data?.doc_id === state.id) refreshAfterRun(); else loadListSoon() })
  // #54 别的页面（或本页）删了某篇：本页同样忘掉它；正开着就回空态（不再去读一篇已经不在的稿）。
  // 单独挂一个监听、并排在下面那条之前：回空态后 state.id 已清空，下面那条照常 loadListSoon 刷列表。
  on('doc.updated', data => { if (data?.reason === 'delete' && data.doc_id) { forgetDoc(data.doc_id); if (data.doc_id === state.id) resetToEmpty() } })
  on('doc.updated', data => { if (data?.doc_id !== state.id) loadListSoon() })
  on('review.updated', data => { if (data?.doc_id === state.id) loadVerify() })

  // ---------- #26 归档页、稿库检索、设为范文、派生 PPT ----------
  state.leftView = 'docs'
  state.search = null
  state.archFilter = { preset: '', month: '', project: '' }
  // 归档页数据源：doc.list {stage:'archived'} 沿游标取完（listArchived），不从文稿视图的前 200 篇里筛——
  // 归档稿不再更新，最容易被挤出按更新时间排的前 200 篇。null＝还没取过。
  state.archived = null
  state.archivedTruncated = false
  async function loadArchived() {
    const token = (state.archToken = (state.archToken || 0) + 1)
    try {
      const r = await listArchived((name, input) => ctx.rpc.call(name, input))
      if (token !== state.archToken) return
      state.archived = r.items
      state.archivedTruncated = r.truncated
      if (state.leftView === 'archive') renderList()
    } catch (e) { if (token === state.archToken && state.leftView === 'archive' && !state.search) listEl.replaceChildren(h('li', { class: 'gd-empty', text: `读取归档稿失败：${errText(e)}` })) }
  }
  async function setLeftView(v) {
    state.leftView = LEFT_VIEWS.includes(v) ? v : 'docs'
    const arch = state.leftView === 'archive'
    viewDocsBtn.setAttribute('aria-selected', String(!arch))
    viewArchBtn.setAttribute('aria-selected', String(arch))
    groupTitle.textContent = arch ? '归档稿（只读）' : '你的文稿'
    importBtn.style.display = arch ? 'none' : ''
    newBtn.style.display = arch ? 'none' : ''
    left.querySelector('[data-role="preset-row"]').style.display = arch ? 'none' : ''
    archFilters.style.display = arch ? '' : 'none'
    searchBox.placeholder = arch ? '搜索归档稿正文' : '搜索全部稿件正文'
    // 视图换了，检索范围也换了：有检索词就按新范围重搜。
    if (searchBox.value.trim()) runSearch()
    else renderList()
    // 进入归档视图就单独取一遍归档稿（取完后重画）。
    if (arch) await loadArchived()
  }
  const fillSel = (sel, all, opts, cur) => {
    sel.replaceChildren(h('option', { value: '', text: all }), ...opts.map(o => h('option', { value: o.value === '' ? NO_PROJECT : o.value, text: `${o.label}（${o.n}）` })))
    sel.value = [...sel.options].some(o => o.value === cur) ? cur : ''
  }
  function renderArchive() {
    if (!state.archived) { countEl.textContent = ''; listEl.replaceChildren(h('div', { class: 'gd-empty', text: '正在读取归档稿…' })); return }
    const arch = state.archived
    const f = archiveFacets(arch, state.presetNames || {})
    fillSel(archPreset, '全部文体', f.presets, archPreset.value)
    fillSel(archMonth, '全部年月', f.months, archMonth.value)
    fillSel(archProject, '全部项目', f.projects, archProject.value)
    const list = filterArchive(arch, { preset: archPreset.value, month: archMonth.value, project: archProject.value })
    const total = archivedDocs(arch).length
    countEl.textContent = total ? `归档 ${total} 篇${state.archivedTruncated ? '（只列了前这些）' : ''}${list.length !== total ? `，筛出 ${list.length} 篇` : ''}` : ''
    if (!total) { listEl.replaceChildren(h('div', { class: 'gd-empty', text: '还没有归档稿。定稿后在工具条点「归档」。' })); return }
    if (!list.length) { listEl.replaceChildren(h('div', { class: 'gd-empty', text: '没有符合筛选条件的归档稿。' })); return }
    listEl.replaceChildren(...list.map(d => h('li', { class: d.id === state.id ? 'gd-doc gd-arch active' : 'gd-doc gd-arch', role: 'treeitem', tabindex: '0', 'aria-selected': String(d.id === state.id), 'data-id': d.id,
      title: `${d.title}\n${state.presetNames?.[d.preset] || d.preset} · ${d.project || '未填项目'} · 归档于 ${fmtTime(d.archived_at || d.updated_at)}`,
      onclick: () => openDoc(d.id), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDoc(d.id) } } },
    h('span', { class: 'gd-doc-ic' }, ic('doc')),
    h('span', { class: 't', text: docLabel(d, arch) }),
    h('span', { class: 'm' }, h('span', { class: 'gd-tag', text: state.presetNames?.[d.preset] || d.preset }), d.project ? h('span', { class: 'gd-tag', text: d.project }) : null),
    delBtn(d, arch))))
  }
  async function runSearch() {
    const input = searchInput(searchBox.value, state.leftView)
    if (!input) { state.search = null; searchInfo.style.display = 'none'; renderList(); return }
    const token = (state.searchToken = (state.searchToken || 0) + 1)
    searchInfo.style.display = ''
    searchInfo.textContent = '检索中…'
    try {
      const res = await ctx.rpc.call('doc.search', input)
      if (token !== state.searchToken) return
      state.search = { q: input.q, res }
      renderList()
    } catch (e) { if (token === state.searchToken) searchInfo.textContent = `检索失败：${saveError(e)}` }
  }
  function renderSearch() {
    const { q, res } = state.search
    searchInfo.style.display = ''
    searchInfo.replaceChildren(h('span', { text: searchSummary(res, q) }), h('button', { type: 'button', class: 'gd-link', 'data-act': 'search-clear', onclick: () => { searchBox.value = ''; runSearch() } }, '清除'))
    countEl.textContent = ''
    if (!res.hits.length) { listEl.replaceChildren(h('div', { class: 'gd-empty', 'data-role': 'search-empty', text: '没有命中。换个词试试；两个字的词也能搜。' })); return }
    listEl.replaceChildren(...res.hits.map(hit => h('li', { class: 'gd-hit', role: 'treeitem', tabindex: '0', 'data-act': 'search-hit', 'data-id': hit.doc_id, 'data-para': String(hit.para),
      onclick: () => openHit(hit), onkeydown: e => { if (e.key === 'Enter') openHit(hit) } },
    h('div', { class: 'gd-hit-h' }, h('span', { class: 'gd-hit-t', text: `《${hit.title}》` }), h('span', { class: `gd-tag ${hit.stage === 'frozen' ? 'frozen' : hit.stage === 'archived' ? 'archived' : ''}`, text: STAGE_LABEL[hit.stage] || hit.stage })),
    h('div', { class: 'gd-hit-p', text: hitPlace(hit) }),
    h('div', { class: 'gd-hit-s', text: hit.snippet }))))
  }
  async function openHit(hit) {
    await openDoc(hit.doc_id)
    if (state.id === hit.doc_id && hit.para > 0) locatePara({ para: hit.para, quote: '' })
  }
  async function archiveDoc() {
    const m = state.doc?.meta
    // #27 真机：双击「归档」会弹两次输入框（第二次被服务端以「已经归档」拒绝）——弹窗之前就上锁，一次点击只走一遍。
    if (!m || m.stage !== 'frozen' || state.archiving) return
    state.archiving = true
    archiveBtn.disabled = true
    try {
      const project = await ctx.ui.prompt?.(`归档《${m.title}》：归档后只读、没有解档，要再改用「另起新稿」。所属项目（归档页按项目筛选${m.project ? `；现为「${m.project}」，留空保留` : '；可留空'}）：`)
      if (project === null) return
      // 留空＝不改项目（省略 project）；填了才写。
      await ctx.rpc.call('doc.archive', typeof project === 'string' && project.trim() ? { id: m.id, project: project.trim() } : { id: m.id })
      // #47 归档要等提示框与写盘，这期间人可能已切到别的稿：提示里写明是哪一篇，免得以为是眼前这篇被归档了。
      ctx.ui.notify(`已归档《${m.title}》，可在左栏「归档」里找到`, 'success')
      await loadList()
      // 归档稿不在「文稿」树里了：左栏切到「归档」（切换时按 stage=archived 重新取完），刚归档的这篇仍是选中的那一篇。
      // #34 归档要等提示框与写盘：这期间切到了别的稿就既不切左栏视图、也不重开这篇（否则左栏莫名跳走、或跳回原稿）。
      // 切视图本身也要等（setLeftView 里 await loadArchived()），等完再判一次：这期间切走了就不重开 A。
      if (state.id === m.id) await setLeftView('archive')
      if (state.id === m.id) await openDoc(m.id, { keepChat: true })
    } catch (e) { ctx.ui.notify(`《${m.title}》归档失败：${saveError(e)}`, 'error') } finally { state.archiving = false; archiveBtn.disabled = false }
  }
  function openSamplePick() {
    const m = state.doc?.meta
    if (!m) return
    const names = state.presetNames || { blank: '空白' }
    const sel = h('select', { class: 'gd-select', 'data-act': 'sample-preset', 'aria-label': '目标文体' }, ...Object.entries(names).map(([id, name]) => h('option', { value: id, text: name })))
    sel.value = names[m.preset] ? m.preset : Object.keys(names)[0]
    const go = h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'sample-confirm', onclick: () => setSample(sel.value, go) }, '设为范文')
    sampleEl.className = 'gd-export gd-sample'
    sampleEl.replaceChildren(h('div', { class: 'gd-export-head' }, h('span', { class: 'gd-export-t', text: `把《${m.title}》设为范文` }), h('span', { class: 'gd-spacer' }),
      iconBtn('close', '关闭', { 'data-act': 'sample-close', onclick: () => { sampleEl.style.display = 'none' } })),
    h('div', { class: 'gd-row' }, h('span', { class: 'gd-hint', text: '目标文体' }), sel, go),
    h('div', { class: 'gd-export-l', text: '只读定稿正文，存成该文体 samples/ 下的一篇范文并重算统计；同一篇重复设置不会重复入库。' }))
    sampleEl.style.display = ''
  }
  async function setSample(preset, btn) {
    btn.disabled = true
    try {
      const res = await ctx.rpc.call('sample.from_doc', { id: state.id, preset })
      sampleEl.className = `gd-export gd-sample ${res.added.length ? 'good' : ''}`
      // #48 同一篇重复设置时没有新提交，res.commit 为空 → 第二个实参是 null：经 fill() 过滤。
      fill(sampleEl, h('div', { class: 'gd-export-head' }, h('span', { class: 'gd-export-t', 'data-role': 'sample-result', text: res.message }), h('span', { class: 'gd-spacer' }),
        iconBtn('close', '关闭', { 'data-act': 'sample-close', onclick: () => { sampleEl.style.display = 'none' } })),
      res.commit ? h('div', { class: 'gd-export-l', text: `提交 ${res.commit.slice(0, 7)}；在设置页「文体预设」→「${res.preset_name}」可看到这篇范文与重算后的统计。` }) : null)
      ctx.ui.notify(res.message, res.added.length ? 'success' : 'info')
      loadPresets()
    } catch (e) { ctx.ui.notify(`设为范文失败：${saveError(e)}`, 'error'); btn.disabled = false }
  }
  /** 派生 PPT 用哪个模型：outline 角色配了就用它；否则用对话栏当前模型；再没有就用宿主目录第一个。 */
  async function pptModel(role) {
    if (role?.model?.model) return { ref: { provider: role.model.provider, model: role.model.model }, effort: role.model.reasoning_effort || '' }
    const cur = modelOfState(state.agent, state.model)
    if (cur.model) return { ref: cur, effort: state.effort || '' }
    let cat = []
    try { cat = catalogModels(await ctx.host.bots.models.list()) } catch { cat = [] }
    if (cat[0]) return { ref: { provider: cat[0].provider, model: cat[0].model }, effort: '' }
    throw new Error('没有可用的模型：先在对话栏选模型，或在设置页「模型分工」给「PPT 逐页稿」配模型')
  }
  /** #36 派生进行中切稿：切走就收起进度面板并停表（派生照跑，结果只发通知）；切回本稿把面板接回来、续上秒表。 */
  function pptFollowDoc(id) {
    const run = state.pptRun
    if (run.id === id) { pptEl.className = 'gd-export gd-ppt'; pptEl.replaceChildren(run.prog.el); pptEl.style.display = ''; run.prog.resume() }
    else { run.prog.pause(); pptEl.style.display = 'none'; pptEl.replaceChildren() }
  }
  async function derivePpt() {
    const id = state.id
    if (!id || state.pptBusy) return
    state.pptBusy = true
    // #36 进度面板（阶段 / 第 i/N 块 / 已用秒数，每秒刷新）+ 停止。中断只做到「本地不再等」：models.respond 没有取消参数。
    const ac = new AbortController()
    const prog = new PptProgress({ h, onStop: () => ac.abort() })
    state.pptRun = { id, ac, prog }
    renderHeader()
    pptEl.className = 'gd-export gd-ppt'
    pptEl.replaceChildren(prog.el)
    pptEl.style.display = ''
    prog.start()
    const wait = p => untilAborted(p, ac.signal)
    try {
      const prep = await wait(ctx.rpc.call('ppt.prepare', { id }))
      const { ref, effort } = await wait(pptModel(prep.role))
      let list = null
      try { list = await wait(ctx.host.models.list()) } catch (e) { if (isAborted(e)) throw e; list = null }
      prog.set({ model: ref.model, n: prep.chunks.length })
      const outputs = await runOutline({ respond: input => ctx.host.models.respond(input), modelId: respondModelId(ref, list), chunks: prep.chunks, effort, signal: ac.signal,
        onProgress: (i, n) => prog.chunk(i, n) })
      // 停止在最后一块返回的同一刻按下：仍按中断处理，不写 out/。ppt.save 是唯一写入点，发出后就不再给停止。
      if (ac.signal.aborted) throw new PptAborted()
      prog.set({ phase: 'save' })
      const res = await ctx.rpc.call('ppt.save', { id, body_hash: prep.body_hash, outputs, model: ref })
      prog.finish('done')
      if (state.id === id) { state.ppt = { id, res, model: ref }; renderPpt() }
      const sum = pptSummary(res)
      ctx.ui.notify(`${sum.head}；${sum.facts}`, sum.level)
    } catch (e) {
      if (isAborted(e)) {
        const at = prog.st.phase === 'generate' ? `停在第 ${prog.st.i}/${prog.st.n} 块` : '停在准备阶段'
        prog.finish('stopped')
        const detail = `${at}，用时 ${prog.elapsed} 秒；${PPT_INFLIGHT_NOTE}。`
        if (state.id === id) {
          pptEl.className = 'gd-export gd-ppt warn'
          pptEl.replaceChildren(h('div', { class: 'gd-export-head' }, h('span', { class: 'gd-export-t', 'data-role': 'ppt-stopped', text: PPT_STOPPED_TEXT }), h('span', { class: 'gd-spacer' }),
            iconBtn('close', '关闭', { 'data-act': 'ppt-close', onclick: () => { pptEl.style.display = 'none' } })),
          h('div', { class: 'gd-export-l', text: detail }))
        }
        // 对话栏里也留一句（只画进本稿的对话栏；切走了就不画，通知照发）。
        if (state.chatDoc === id) addMsg('note', `派生 PPT ${PPT_STOPPED_TEXT}（${detail}）`)
        ctx.ui.notify(`派生 PPT ${PPT_STOPPED_TEXT}`, 'info')
      } else {
        prog.finish('failed')
        if (state.id === id) { pptEl.className = 'gd-export gd-ppt bad'; pptEl.replaceChildren(h('div', { class: 'gd-export-t', text: `派生失败：${saveError(e)}` }), iconBtn('close', '关闭', { onclick: () => { pptEl.style.display = 'none' } })) }
        ctx.ui.notify(`派生 PPT 失败：${saveError(e)}`, 'error')
      }
    } finally {
      prog.dispose()
      if (state.pptRun?.prog === prog) state.pptRun = null
      state.pptBusy = false
      if (state.id !== id) { pptEl.style.display = 'none'; pptEl.replaceChildren() }
      renderHeader()
    }
  }
  async function pptDownload(which) {
    try { const f = await ctx.rpc.call('ppt.download', { id: state.ppt.id, which }); saveBlob(root.ownerDocument || document, f.name, base64Bytes(f.data_base64)) } catch (e) { ctx.ui.notify(`下载失败：${saveError(e)}`, 'error') }
  }
  async function copyHandoff() {
    const text = handoffText(state.ppt.res.paths)
    try { await navigator.clipboard.writeText(text); ctx.ui.notify('已复制逐页稿路径，交给 PPT Master 即可', 'success') } catch { await ctx.ui.prompt?.(`剪贴板不可用，请手动复制下面这行交给 PPT Master：\n${text}`) }
  }
  function renderPpt() {
    const { res, model } = state.ppt
    const sum = pptSummary(res)
    pptEl.className = `gd-export gd-ppt ${sum.level === 'success' ? 'good' : 'warn'}`
    pptEl.replaceChildren(
      h('div', { class: 'gd-export-head' }, h('span', { class: 'gd-export-t', text: `${sum.head}（${model.model}）` }), h('span', { class: 'gd-spacer' }),
        h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'ppt-export', title: '下载 逐页稿.md（交 PPT Master 的源材料）', onclick: () => pptDownload('md') }, ic('download'), '导出逐页稿'),
        h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'ppt-copy-path', title: res.paths.md, onclick: () => copyHandoff() }, '复制目标路径'),
        h('button', { type: 'button', class: 'gd-link', 'data-act': 'ppt-yaml', onclick: () => pptDownload('yaml') }, 'pages.yaml'),
        iconBtn('close', '关闭', { 'data-act': 'ppt-close', onclick: () => { pptEl.style.display = 'none' } })),
      h('div', { class: 'gd-export-l', 'data-role': 'ppt-path', text: `已写入 ${res.paths.md}（及 pages.yaml）${res.commit ? `，提交 ${res.commit.slice(0, 7)}` : ''}；正文未改动` }),
      h('div', { class: `gd-export-l ${res.removed.length ? 'bad' : ''}`, text: sum.facts }),
      ...res.removed.slice(0, 8).map(r => h('div', { class: 'gd-export-l bad', text: `第 ${r.page} 页${FIELD_LABEL[r.field]}：「${r.text.slice(0, 60)}」——${r.reason}` })),
      h('div', { class: 'gd-export-l', text: sum.rules }),
      h('ul', { class: 'gd-ppt-checks', 'data-role': 'ppt-checks' }, ...res.checks.map(c => h('li', { class: c.status, text: `【${CHECK_LABEL[c.status]}】${c.rule}${c.source === 'builtin' ? '（内置）' : ''}：${c.detail}` }))),
      h('ol', { class: 'gd-ppt-pages', 'data-role': 'ppt-pages' }, ...res.pages.map(p => h('li', {},
        h('div', { class: 'gd-ppt-pt', text: `第 ${p.no} 页 · ${p.title}` }),
        h('ul', {}, ...p.bullets.map(b => h('li', { text: b }))),
        p.notes ? h('div', { class: 'gd-ppt-notes', text: `讲稿：${p.notes}` }) : null,
        h('div', { class: 'gd-ppt-src', text: `出处：${p.paras.length ? `第 ${p.paras.join('、')} 段` : '—'}${p.facts.length ? `；事实：${factsLine(p)}` : ''}` })))))
    pptEl.style.display = ''
  }

  // ---------- #25 核实台（核实清单、三种对照视图、自动校验、闸门、数据台账、领导意见） ----------
  state.verifyView = { seg: 'issues' }
  state.verifyToken = 0
  /** 读核实台数据（清单、闸门、最近校验）；工具条闸门随之重画，核实页签开着时重画面板。 */
  async function loadVerify() {
    if (!state.id) { gatesEl.style.display = 'none'; verifySide.replaceChildren(h('div', { class: 'gd-empty', text: '打开文稿后在这里核实：核实清单、对照来源、对比上一版、自动校验。' })); return }
    const token = ++state.verifyToken
    const id = state.id
    try {
      const v = await ctx.rpc.call('verify.get', { id })
      if (token !== state.verifyToken || id !== state.id) return
      state.verify = v
      renderGates()
      if (verifySide.style.display !== 'none') { renderVerify(); loadSegment() }
    } catch (e) { if (token === state.verifyToken) verifySide.replaceChildren(h('div', { class: 'gd-empty', text: `读取失败：${errText(e)}` })) }
  }
  const gateRow = (v, attrs = {}, pick = p => p) => h('span', { class: 'gd-gates-in', ...attrs }, ...pick(gatePills(v.gates, v.required)).map(p => h('span', { class: `gd-gate ${p.state}${p.required ? ' req' : ''}`, 'data-gate': p.gate, 'data-state': p.state, title: p.title, text: p.text })))
  function renderGates() {
    const v = state.verify
    const frozen = ['frozen', 'archived'].includes(state.doc?.meta?.stage)
    // 可选又从没过过的闸门不上工具条（给标题让位）；一道都没有就整组收起，右栏「核实」里三道照常全列。
    // 一个对话框：核实页签撤了，工具条上的闸门只在文体把某道设成必过时才出现（它会拦定稿，得让人看得见）。
    if (!v || frozen || !toolbarGates(gatePills(v.gates, v.required)).some(p => p.required)) { gatesEl.style.display = 'none'; gatesEl.replaceChildren(); return }
    gatesEl.style.display = ''
    gatesEl.replaceChildren(h('button', { type: 'button', class: 'gd-gates-btn', 'data-act': 'open-verify', title: '本文体要求必过的闸门：点一下，没过的逐道过（校验自动跑；核实 / 润色由你确认通过）', onclick: () => passRequired(v) }, gateRow(v, {}, ps => toolbarGates(ps).filter(p => p.required))))
  }
  /** 稿纸顶层块（Milkdown 渲染出的段落、标题、列表、表格）。 */
  // #26 真机实测：ProseMirror 第一个子节点是虚拟光标装饰（div.prosemirror-virtual-cursor），不是正文块；
  // 算进去会让「按段号定位」整体往上偏一块（检索命中点第 2 段却框住第 1 段）。装饰与组件节点一律不算块。
  const paperBlocks = () => [...(paperHost.querySelector('.ProseMirror')?.children || [])].filter(el => !el.matches('.prosemirror-virtual-cursor, .ProseMirror-widget, .ProseMirror-gapcursor, [class*="virtual-cursor"]'))
  /** 点清单 / 对照条目：在稿纸上定位到那一段并闪一下（先按原文片段，再按段号）。 */
  function locatePara(at) {
    const els = paperBlocks()
    const i = paraTarget(els.map(el => ({ heading: /^H[1-6]$/.test(el.tagName), text: el.textContent || '' })), at)
    if (i < 0) { ctx.ui.notify(`稿纸上找不到第 ${at.para} 段（正文可能已改过）`, 'error'); return false }
    const el = els[i]
    el.scrollIntoView?.({ block: 'center' })
    // ProseMirror 会把加在它自己节点上的 class 改回去：高亮框是稿纸容器里另叠的一层，按块的位置摆放。
    const box = paperHost.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    if (!state.flashEl) state.flashEl = h('div', { class: 'gd-flash-ov', 'data-role': 'paper-flash', 'aria-hidden': 'true' })
    const ov = state.flashEl
    Object.assign(ov.style, { top: `${r.top - box.top - 4}px`, left: `${r.left - box.left - 8}px`, width: `${r.width + 16}px`, height: `${r.height + 8}px`, display: '' })
    ov.dataset.para = String(at.para)
    if (ov.parentNode !== paperHost) paperHost.append(ov)
    clearTimeout(state.flashTimer)
    state.flashTimer = setTimeout(() => { ov.style.display = 'none' }, 2400)
    return true
  }
  // #37 稿纸右侧页边距的批注层（与上面的闪框是两层）：块列表同 paperBlocks，气泡画修改卡片。
  // 批注栏（Word 式）：稿纸滚动区够宽就让出右侧一列放批注卡片（.has-rail 给稿纸让位）；不够宽退回圆标 + 气泡。
  const RAIL_MIN_WRAP = 800
  const railFits = on => {
    const wrap = center.querySelector('.gd-paper-wrap')
    const fits = Boolean(on && wrap && wrap.clientWidth >= RAIL_MIN_WRAP)
    wrap?.classList?.toggle?.('has-rail', fits)
    // 对话栏同时让一点宽度给稿纸（只会让稿纸区更宽，判定不会来回跳）。
    shell.classList?.toggle?.('rail-on', fits)
    return fits
  }
  state.anno = new Annotations({ h, host: paperHost, blocks: paperBlocks, renderPop: annoPop, renderThread: annoThread, rail: railFits, wrap: () => center.querySelector('.gd-paper-wrap') })
  const locBtn = (para, quote) => h('button', { type: 'button', class: 'gd-link gd-loc', 'data-act': 'locate', title: '在稿纸上定位到这一段', onclick: e => { e.stopPropagation(); locatePara({ para, quote }) } }, para > 0 ? `第 ${para} 段` : '标题')
  function setSeg(seg) { state.verifyView = { ...state.verifyView, seg }; renderVerify(); loadSegment() }
  /**
   * #53 「核实运行」一栏：三种终态（交了清单＝核实完成 / 没拿到写作台工具 / 跑完了没交清单）各有文案、样式与出口；
   * 定稿后留着的旧记录注明「定稿前的核实」并带结束时间，不再像刚跑完。
   */
  function verifyRunEl(run, v, frozen) {
    const view = verifyRunView(run, v, { frozen, agent: agentLabel(run.agent || 'hermes'), ended: fmtTime(run.endedAt), runtime: runtimeNote(state.hermesRuntime) })
    // #55 没拿到工具的出口：「用无工具模式重开核实」（同一个 startVerify，强制无工具）。
    const act = { 'restart-notools': ['verify-restart-notools', '用无工具模式重开核实', () => startVerify({ noTools: true })], restart: ['verify-restart', '重开核实', () => startVerify()] }
    const busy = Boolean(state.verifyRun?.running)
    return h('div', { class: view.cls, 'data-role': 'verify-run', 'data-outcome': view.kind },
      h('div', { class: 'gd-vf-run-t', text: view.title }),
      view.note ? h('div', { class: 'gd-vf-run-n', 'data-role': 'verify-run-note', text: view.note }) : null,
      view.actions.length ? h('div', { class: 'gd-row gd-vf-run-acts' }, ...view.actions.map(a => h('button', { type: 'button', class: 'gd-btn small', 'data-act': act[a][0], disabled: busy, onclick: act[a][2] }, act[a][1]))) : null,
      // #55 无工具核实：助手原话里的清单代码块（JSON 与核实令牌）换成一句说明，条目在下方「原文对清单」里显示。
      run.text ? h('div', { class: 'gd-vf-run-x', text: run.running ? stripReviewFence(run.text).slice(-600) : runSummary(stripReviewFence(run.text)) }) : null)
  }
  /** 面板：闸门 + 操作 + 核实运行状态 + 分段切换 + 当前分段。 */
  function renderVerify() {
    const v = state.verify
    if (!state.id || !v) return
    const stage = state.doc?.meta?.stage
    const frozen = ['frozen', 'archived'].includes(stage)
    const busy = Boolean(state.verifyRun?.running)
    const btn = (act, label, title, onclick, extra = {}) => h('button', { type: 'button', class: `gd-btn small ${extra.primary ? 'primary' : ''}`, 'data-act': act, title, disabled: frozen || busy || extra.disabled, onclick }, label)
    const run = state.verifyRun?.id === state.id ? state.verifyRun : null
    const head = h('div', { class: 'gd-vf-head' },
      h('div', { class: 'gd-row gd-vf-gates' }, h('span', { class: 'gd-vf-k', text: '闸门' }), gateRow(v, { 'data-role': 'panel-gates' })),
      h('div', { class: 'gd-row gd-vf-acts' },
        btn('verify-start', '开核实', '另起一条独立核实会话（只给正文、来源清单、台账与硬规则），只出问题清单、不改稿', () => startVerify(), { primary: true }),
        btn('gate-verify', '核实通过', '按当前正文的核实清单里「严重」问题都处理后，记下核实闸门', () => passGateUi('verify')),
        btn('check-run', '运行校验', '程序校验（不经模型）：数字对台账与来源、专名口径、文体规则', () => runCheck()),
        btn('gate-polish', '润色完成', '润色阶段、无待处理修改、校验已过时记下润色闸门', () => passGateUi('polish'), { disabled: stage !== 'polish' })),
      run ? verifyRunEl(run, v, frozen) : null,
      frozen ? h('div', { class: 'gd-hint', text: '本稿已定稿：清单与校验只读；领导意见仍可记录。' }) : null)
    const segs = h('div', { class: 'gd-vf-segs', role: 'tablist', 'aria-label': '核实视图' }, ...VERIFY_SEGMENTS.map(sg => h('button', { type: 'button', class: 'gd-vf-seg', role: 'tab', 'data-seg': sg.id, 'aria-selected': String(state.verifyView.seg === sg.id), onclick: () => setSeg(sg.id) }, sg.label)))
    const body = h('div', { class: 'gd-vf-body', 'data-role': `verify-${state.verifyView.seg}` })
    state.verifyBody = body
    verifySide.replaceChildren(head, segs, body)
    drawSegment()
  }
  /** 当前分段需要的数据：清单与校验随 verify.get 已有；对来源、对上一版、台账、意见各取一次。 */
  async function loadSegment() {
    const seg = state.verifyView.seg
    const id = state.id
    const rpcFor = { sources: ['verify.sources', { id }], diff: ['doc.diff', { id, ...(state.verifyView.diffFrom ? { from: state.verifyView.diffFrom } : {}) }], ledger: ['ledger.get', { id }], opinions: ['opinion.list', { id }] }[seg]
    if (!rpcFor) return
    try {
      const data = await ctx.rpc.call(rpcFor[0], rpcFor[1])
      if (id !== state.id || seg !== state.verifyView.seg) return
      state.verifyView = { ...state.verifyView, [seg]: data, ...(seg === 'ledger' ? { ledgerRows: data.items.map(x => ({ ...x })) } : {}) }
      drawSegment()
    } catch (e) { if (id === state.id) state.verifyBody?.replaceChildren(h('div', { class: 'gd-empty', text: `读取失败：${errText(e)}` })) }
  }
  function drawSegment() {
    const body = state.verifyBody
    if (!body) return
    const seg = state.verifyView.seg
    const draw = { issues: drawIssues, sources: drawSources, diff: drawDiff, check: drawCheck, ledger: drawLedger, opinions: drawOpinions }[seg]
    body.replaceChildren(...draw())
  }
  const loading = () => [h('div', { class: 'gd-empty', text: '读取中…' })]
  // 视图一：原文对核实清单（左边稿纸，右边清单；点条目定位到稿纸那一段）
  function drawIssues() {
    const v = state.verify
    const frozen = ['frozen', 'archived'].includes(state.doc?.meta?.stage)
    // #53 空态跟着上方那次运行的终态走：「没拿到工具 / 没交清单」时不再写成像是还没核过。
    const run = state.verifyRun?.id === state.id ? state.verifyRun : null
    if (!v.rounds.length) return [h('div', { class: 'gd-empty', 'data-role': 'issues-empty', text: issuesEmptyText(verifyOutcome(run, v)?.kind, { frozen }) })]
    // 最新一份清单：还没标「已解决」的超过一条时，给一个「全部已解决」（一次交上，不必逐条点）。
    const rest = r => frozen ? [] : r.issues.filter(i => i.status !== 'resolved').map(i => i.id)
    return [...v.rounds].reverse().map((r, k) => h('div', { class: 'gd-vf-round', 'data-review': String(r.round) },
      h('div', { class: 'gd-row gd-vf-round-top' }, h('div', { class: 'gd-vf-round-h', text: reviewSummary(r, v.body_hash) }),
        k === 0 && rest(r).length > 1 ? h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'issues-resolve-all', title: `把这份清单里还没解决的 ${rest(r).length} 条一次标为「已解决」`, onclick: () => ackIssue(r.round, rest(r), 'resolved') }, '全部已解决') : null),
      r.summary ? h('div', { class: 'gd-hint', text: r.summary }) : null,
      ...(k === 0 || r.body_hash === v.body_hash ? r.issues : []).map(i => h('div', { class: `gd-vf-item sev-${i.severity} st-${i.status}`, 'data-issue': i.id, tabindex: '0', onclick: () => locatePara(i), onkeydown: e => { if (e.key === 'Enter') locatePara(i) } },
        h('div', { class: 'gd-row gd-vf-item-h' }, h('span', { class: `gd-tag ${i.severity === 'high' ? 'bad' : ''}`, text: SEVERITY_LABEL[i.severity] }), locBtn(i.para, i.quote), h('span', { class: 'gd-vf-st', text: ISSUE_STATUS_LABEL[i.status] }), i.via === 'no_tools' ? h('span', { class: 'gd-tag gd-vf-via', 'data-via': 'no_tools', title: '这条来自无工具核实：模型没有工具，只核了随指令下发的正文与来源清单', text: '无工具' }) : null, h('span', { class: 'gd-spacer' }),
          frozen ? null : h('button', { type: 'button', class: 'gd-link', 'data-act': 'issue-ack', onclick: e => { e.stopPropagation(); ackIssue(r.round, i.id, i.status === 'open' ? 'ack' : 'open') } }, i.status === 'open' ? '知悉' : '重开'),
          frozen || i.status === 'resolved' ? null : h('button', { type: 'button', class: 'gd-link', 'data-act': 'issue-resolve', onclick: e => { e.stopPropagation(); ackIssue(r.round, i.id, 'resolved') } }, '已解决')),
        i.quote ? h('div', { class: 'gd-vf-quote', text: `「${i.quote}」${i.located ? '' : '（原文在当时的正文里没找到）'}` }) : null,
        h('div', { class: 'gd-vf-issue', text: i.issue }),
        i.basis ? h('div', { class: 'gd-vf-basis', text: `依据：${i.basis}` }) : null))))
  }
  // 视图二：本稿对来源（正文引用处 ↔ sources.yaml 条目）
  function drawSources() {
    const d = state.verifyView.sources
    if (!d) return loading()
    if (d.problem) return [h('div', { class: 'gd-hint bad', text: d.problem })]
    if (!d.count) return [h('div', { class: 'gd-empty', text: '本稿还没有来源清单：起草或润色时实际带入的资料会自动记进 sources.yaml。' })]
    return [h('div', { class: 'gd-hint', text: `来源 ${d.count} 条，对上 ${d.rows.length} 处${d.unmatched.length ? `；正文里找不到对应的：${d.unmatched.join('、')}` : ''}` }),
      ...d.rows.map(r => h('div', { class: `gd-vf-pair m-${r.match}`, 'data-source': r.source_id, tabindex: '0', onclick: () => locatePara(r) },
        h('div', { class: 'gd-vf-l' }, locBtn(r.para, r.quote), h('div', { class: 'gd-vf-quote', text: r.quote })),
        h('div', { class: 'gd-vf-r' }, h('div', { class: 'gd-row' }, h('span', { class: `gd-tag ${r.match === 'conflict' ? 'bad' : r.match === 'number' ? 'ok' : ''}`, text: MATCH_LABEL[r.match] }), h('span', { class: 'gd-vf-sid', text: r.source_id })), h('div', { class: 'gd-vf-ref', text: r.ref }), h('div', { class: 'gd-vf-quote', text: r.source_quote }), h('div', { class: 'gd-vf-basis', text: r.detail }))))]
  }
  // 视图三：本轮修改对上一版（段内逐字红删绿增）
  const diffNodes = (a, b) => charDiff(a, b).map(x => (x.op === '=' ? document.createTextNode(x.text) : h(x.op === '-' ? 'del' : 'ins', { text: x.text })))
  function drawDiff() {
    const d = state.verifyView.diff
    if (!d) return loading()
    if (!d.from) return [h('div', { class: 'gd-empty', text: '正文还没有更早的版本可比。' })]
    const sel = h('select', { class: 'gd-select', 'data-act': 'diff-from', 'aria-label': '对比的旧版', onchange: e => { state.verifyView = { ...state.verifyView, diffFrom: e.target.value, diff: null }; drawSegment(); loadSegment() } },
      ...d.versions.map(x => h('option', { value: x.commit, text: `${fmtTime(x.at)} · ${x.note.slice(0, 30)}` })))
    sel.value = d.from
    return [h('div', { class: 'gd-row gd-vf-diff-h' }, h('span', { text: '对比' }), sel, h('span', { class: 'gd-hint', text: `→ 当前正文：改 ${d.stats.changed} · 增 ${d.stats.added} · 删 ${d.stats.removed}${d.truncated ? '（只列前 300 段）' : ''}` })),
      ...(d.blocks.length ? d.blocks.map(b => h('div', { class: `gd-vf-dblock k-${b.kind}`, tabindex: '0', onclick: () => locatePara({ para: b.para, quote: b.after.slice(0, 24) }) },
        h('div', { class: 'gd-row' }, h('span', { class: 'gd-tag', text: DIFF_KIND_LABEL[b.kind] }), locBtn(b.para, b.after.slice(0, 24))),
        h('div', { class: 'gd-vf-dtext' }, ...diffNodes(b.before, b.after)))) : [h('div', { class: 'gd-empty', text: '两版正文相同。' })])]
  }
  // 自动校验结果（程序判定，不经模型）
  function drawCheck() {
    const c = state.verify?.check
    const fresh = c && c.body_hash === state.verify.body_hash
    const head = h('div', { class: `gd-vf-check-h ${c ? (c.passed ? 'ok' : 'bad') : ''}`, 'data-role': 'check-summary', text: `${checkSummary(c)}${c && !fresh ? '（正文在校验之后改过，需重新运行）' : ''}` })
    if (!c) return [head, h('div', { class: 'gd-empty', text: '点「运行校验」：数字对台账与来源、专名口径、文体规则里 check: program 的项，结果带段号与依据。' })]
    return [head,
      ...(c.problems?.length ? [h('div', { class: 'gd-hint bad', text: c.problems.join('；') })] : []),
      ...checkItems(c).map(i => h('div', { class: `gd-vf-item lv-${i.level}`, 'data-check': i.id, tabindex: '0', onclick: () => locatePara(i) },
        h('div', { class: 'gd-row gd-vf-item-h' }, h('span', { class: `gd-tag ${i.level === 'error' ? 'bad' : i.level === 'info' ? '' : 'warn'}`, text: i.levelLabel }), h('span', { class: 'gd-vf-kind', text: i.kindLabel }), locBtn(i.para, i.quote)),
        h('div', { class: 'gd-vf-quote', text: `「${i.quote}」` }), h('div', { class: 'gd-vf-issue', text: i.message }), h('div', { class: 'gd-vf-basis', text: `依据：${i.basis}` }))),
      ...(c.skipped?.length ? [h('div', { class: 'gd-vf-skip' }, h('div', { class: 'gd-hint', text: '程序判不了、已跳过的规则：' }), ...c.skipped.map(x => h('div', { class: 'gd-hint', text: `${x.rule_id}「${x.text}」：${x.reason}` })))] : [])]
  }
  // 数据台账（ledger/<项目>.yaml）
  function drawLedger() {
    const d = state.verifyView.ledger
    if (!d) return loading()
    const rows = state.verifyView.ledgerRows || []
    const field = (r, k, ph, w) => { const el = h('input', { class: 'gd-input', 'data-field': k, placeholder: ph, style: `width:${w}`, oninput: e => { r[k] = e.target.value } }); el.value = r[k] || ''; return el }
    return [h('div', { class: 'gd-hint', text: `${d.file}（同项目的稿共用；核实与自动校验据此对账）${d.problem ? ` · ${d.problem}` : ''}` }),
      h('div', { class: 'gd-vf-ledger' }, h('div', { class: 'gd-vf-lrow head' }, ...['名目', '数值', '单位', '出处', '说明', ''].map(t => h('span', { text: t }))),
        ...rows.map((r, k) => h('div', { class: 'gd-vf-lrow', 'data-row': String(k) }, field(r, 'key', '观展人次', '22%'), field(r, 'value', '118', '14%'), field(r, 'unit', '万人次', '14%'), field(r, 'source_ref', '年度总结第 3 段', '24%'), field(r, 'note', '口径', '16%'),
          h('button', { type: 'button', class: 'gd-link', 'data-act': 'ledger-del', title: '删除这一项', onclick: () => { rows.splice(k, 1); drawSegment() } }, '删')))),
      h('div', { class: 'gd-row' }, h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'ledger-add', onclick: () => { rows.push(emptyLedgerRow()); drawSegment() } }, '新增一项'),
        h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'ledger-save', onclick: () => saveLedgerUi() }, '保存台账'))]
  }
  // 领导意见回流（§13 建议二）：记意见 → 规则候选（只提案）→ 人点「加入文体规则」
  function drawOpinions() {
    const d = state.verifyView.opinions
    if (!d) return loading()
    const sel = String(document.getSelection?.()?.toString() || '').trim().slice(0, 2000)
    const before = h('textarea', { class: 'gd-textarea small', 'data-field': 'before', placeholder: '原文（可先在稿纸上划选再点「带入划选」）', rows: '2' })
    const after = h('textarea', { class: 'gd-textarea small', 'data-field': 'after', placeholder: '领导改后（删去留空）', rows: '2' })
    const note = h('input', { class: 'gd-input', 'data-field': 'note', placeholder: '领导的说明（可省略；写了就作为规则候选）' })
    const frozen = ['frozen', 'archived'].includes(state.doc?.meta?.stage)
    return [h('div', { class: 'gd-vf-op-form' }, before, after, note,
      h('div', { class: 'gd-row' }, h('button', { type: 'button', class: 'gd-link', 'data-act': 'opinion-pick', title: sel ? `带入：${sel.slice(0, 40)}` : '先在稿纸上划选一段', onclick: () => { before.value = String(document.getSelection?.()?.toString() || '').trim().slice(0, 2000) || before.value } }, '带入划选'),
        h('span', { class: 'gd-spacer' }), h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'opinion-add', onclick: () => addOpinion(before.value, after.value, note.value) }, '记为意见'))),
      h('div', { class: 'gd-hint', text: `规则候选只是提案；点「加入文体规则」才写进文体「${d.preset.name}」（presets/${d.preset.id}/preset.yaml）。${frozen ? '定稿后批回的意见同样可以记。' : ''}` }),
      ...(d.problem ? [h('div', { class: 'gd-hint bad', text: d.problem })] : []),
      ...[...d.items].reverse().map(o => {
        const text = h('input', { class: 'gd-input', 'data-field': 'candidate', disabled: o.status !== 'open' })
        text.value = o.candidate.text
        const level = h('select', { class: 'gd-select', 'data-field': 'level', disabled: o.status !== 'open' }, h('option', { value: 'should', text: '建议' }), h('option', { value: 'must', text: '必须' }))
        level.value = o.candidate.level
        return h('div', { class: `gd-vf-op st-${o.status}`, 'data-opinion': o.id },
          h('div', { class: 'gd-row gd-vf-item-h' }, h('span', { class: 'gd-vf-sid', text: o.id }), h('span', { class: `gd-tag ${o.status === 'adopted' ? 'ok' : ''}`, text: { open: '待定', adopted: `已加入文体规则 ${o.adopted?.rule_id || ''}`, dismissed: '不采纳' }[o.status] })),
          h('div', { class: 'gd-vf-dtext' }, ...diffNodes(o.before, o.after)),
          o.note ? h('div', { class: 'gd-vf-basis', text: `说明：${o.note}` }) : null,
          h('div', { class: 'gd-row' }, h('span', { class: 'gd-vf-k', text: '规则候选' }), text, level),
          ...(o.dup.length ? [h('div', { class: 'gd-hint warn', 'data-role': 'dup-hint', text: `可能重复：${o.dup.map(x => `${x.rule_id}「${x.text}」（相似 ${Math.round(x.score * 100)}%）`).join('；')}` })] : []),
          o.status === 'open' ? h('div', { class: 'gd-row' }, h('span', { class: 'gd-spacer' }),
            h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'opinion-dismiss', onclick: () => opinionAct('opinion.dismiss', { id: state.id, opinion_id: o.id }) }, '不采纳'),
            h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'opinion-adopt', onclick: () => opinionAct('opinion.adopt', { id: state.id, opinion_id: o.id, text: text.value, level: level.value }) }, '加入文体规则')) : null)
      })]
  }
  async function ackIssue(round, issueId, status) {
    try { await ctx.rpc.call('verify.ack', { id: state.id, round, issue_ids: [].concat(issueId), status }); await loadVerify() } catch (e) { ctx.ui.notify(`处理失败：${errText(e)}`, 'error') }
  }
  async function passGateUi(gate) {
    try { if (state.dirty) await save(); await ctx.rpc.call('gate.pass', { id: state.id, gate }); ctx.ui.notify(gate === 'verify' ? '核实闸门已通过' : '润色闸门已通过', 'success'); await loadVerify() } catch (e) { ctx.ui.notify(saveError(e), 'error') }
  }
  /** 自动校验：后台任务，轮询 task.get（程序校验很快，60 秒封顶）。 */
  async function runCheck() {
    const id = state.id
    try {
      if (state.dirty) await save()
      const { task } = await ctx.rpc.call('check.run', { id })
      for (let i = 0; i < 120 && !state.disposed; i++) {
        const t = await ctx.rpc.call('task.get', { task })
        if (t.state === 'done') { state.verifyView = { ...state.verifyView, seg: 'check' }; await loadVerify(); if (id === state.id) { setTab('verify') } ctx.ui.notify(checkSummary(t.check), t.check.passed ? 'success' : 'error'); return }
        if (t.state !== 'running') throw new Error(t.error || '校验任务丢失')
        await new Promise(r => setTimeout(r, 500))
      }
      throw new Error('校验超时')
    } catch (e) { ctx.ui.notify(`校验失败：${errText(e)}`, 'error') }
  }
  async function saveLedgerUi() {
    try {
      const out = await ctx.rpc.call('ledger.save', { id: state.id, items: ledgerItems(state.verifyView.ledgerRows || []) })
      ctx.ui.notify(`台账已保存（${out.items.length} 项，${out.file}）`, 'success')
      state.verifyView = { ...state.verifyView, ledger: null }
      loadSegment()
    } catch (e) { ctx.ui.notify(saveError(e), 'error') }
  }
  async function addOpinion(before, after, note) {
    try {
      await ctx.rpc.call('opinion.add', { id: state.id, before: before.trim(), after: after.trim(), ...(note.trim() ? { note: note.trim() } : {}) })
      state.verifyView = { ...state.verifyView, opinions: null }
      loadSegment()
    } catch (e) { ctx.ui.notify(saveError(e), 'error') }
  }
  async function opinionAct(name, input) {
    try {
      const out = await ctx.rpc.call(name, input)
      if (out.rule_id) ctx.ui.notify(`已加入文体规则 ${out.rule_id}`, 'success')
      state.verifyView = { ...state.verifyView, opinions: null }
      loadSegment()
    } catch (e) { ctx.ui.notify(saveError(e), 'error') }
  }
  /**
   * 开核实：verify.start 另起独立会话（不复用起草会话），页面用它跑一次核实指令；清单由会话里的 submit_review 写，
   * 页面收到 review.updated 或运行结束后重读。模型：核实角色配了就用它的思考等级，否则跟随对话栏所选。
   * #55 无工具核实：这个 Agent 在本稿已被认定拿不到写作台工具（或点了「用无工具模式重开核实」）时，verify.start 带 no_tools——
   * 正文随指令下发，清单写在回复里的 gongwen-review 代码块，运行结束后由 finishVerify 解析、经 verify.submit_text 代交。
   */
  async function startVerify({ noTools: wantNoTools = false } = {}) {
    if (!state.id || state.verifyRun?.running) return
    const id = state.id
    try {
      if (state.dirty) await save()
      const role = await ctx.rpc.call('role.resolve', { id, role: 'verify' })
      // #55 核实跑在对话栏所选的执行 Agent 上（唯一执行者 Hermes），verify.start 显式带上。
      // 模型：核实角色给这个 Agent 配了模型就用它，否则跟随对话栏所选；Hermes 在新开的核实会话上 setModel（#18 已证实的路径），
      // 让清单 by 记的模型就是真正跑的模型。
      const agent = state.agent
      const model = (role.model?.model && role.agent === agent && roleModelFor(agent, role.model)) || state.model
      const noTools = Boolean(wantNoTools || state.noTools?.active(id, agent))
      if (noTools) {
        if (!state.noTools?.active(id, agent)) state.noTools?.mark(id, agent)
        ctx.ui.notify(`执行 Agent「${agentLabel(agent)}」在本稿拿不到写作台工具，这次用无工具模式核实：正文随指令下发，清单写在回复里由写作台代交。`, 'info')
      }
      const by = runBy('verify', agent, model)
      const v = await ctx.rpc.call('verify.start', { id, agent, by, ...(noTools ? { no_tools: true } : {}) })
      // #53 agent / deskTools / reply：结束时判「没拿到写作台工具」（与对话同一判据 toolMissingRound）。
      // #55 noTools / bodyHash：这次是否无工具核实、下发正文的哈希（代交清单时作 base_hash）；fenceError / submitError 结束时填。
      state.verifyRun = { id, sessionId: v.session_id, running: true, text: '', model: by?.model || '', failed: '', agent: v.agent || agent, deskTools: 0, reviewCalls: 0, reply: '', endedAt: '', ...(noTools ? { noTools: true, bodyHash: v.body_hash || '' } : {}) }
      // #34 开核实要等几秒（role.resolve / verify.start）：这期间用户已切到别的稿就不再把原稿打开（否则跳回原稿），核实照常在后台跑。
      if (state.id === id) {
        await openDoc(id, { keepChat: true })
        setTab('verify')
        renderVerify()
      }
      if (agent === 'hermes' && model?.provider && model?.model) {
        try { await ctx.host.sessions.setModel(v.session_id, hermesSetModelInput(model)) } catch (e) { throw new Error(`Hermes 换模型失败（宿主 setModel 返回）：${errText(e)}`) }
      }
      const live = await ctx.host.sessions.connect(v.session_id, event => onVerifyEvent(event, id))
      state.verifyLive = live
      const effort = role.model?.model ? role.model.reasoning_effort || '' : state.effort
      const opts = agentRunOptions(agent, { instructions: v.instructions, model, effort, efforts: state.effortInfo?.efforts, ...(state.agentCaps ? { caps: state.agentCaps } : {}) })
      await live.run(noTools ? VERIFY_PROMPT_NO_TOOLS : VERIFY_PROMPT, opts)
      clearTimeout(state.verifyTimer)
      state.verifyTimer = setTimeout(() => { if (state.verifyRun?.running) finishVerify('等了 10 分钟仍没有结束，已停止等待（宿主会话照常保留）') }, VERIFY_WAIT_MS)
    } catch (e) {
      if (state.verifyRun?.id === id && state.verifyRun.running) finishVerify(saveError(e))
      else ctx.ui.notify(`开核实失败：${saveError(e)}`, 'error')
    }
  }
  function onVerifyEvent(event, docId) {
    const run = state.verifyRun
    if (!run || run.id !== docId) return
    const type = String(event.event || '')
    if (type === 'message.delta' && typeof event.delta === 'string') { run.text += event.delta; if (state.id === docId && verifySide.style.display !== 'none') { const x = verifySide.querySelector('.gd-vf-run-x'); if (x) x.textContent = stripReviewFence(run.text).slice(-600); else renderVerify() } } else if (type === 'tool.started' || type === 'tool.start') { const name = event.name || event.tool_name || event.tool || event.toolName || ''; if (isDeskTool(name)) run.deskTools = (run.deskTools || 0) + 1; if (isReviewTool(name)) run.reviewCalls = (run.reviewCalls || 0) + 1; run.text += `\n〔调用 ${toolLabel(name)}〕\n` } else if (type === 'run.completed') { const out = textOf(event.output); run.reply = out; if (out.trim() && !run.text.trim()) run.text = out; finishVerify('') } else if (type === 'run.failed') finishVerify(String(event.error || '运行失败').slice(0, 300))
    else if (type === 'abort.completed' || type === 'abort.timeout' || type === 'run.stopped' || type === 'run.cancelled') finishVerify('已停止')
  }
  async function finishVerify(failed) {
    const run = state.verifyRun
    if (!run) return
    run.running = false
    run.failed = failed
    clearTimeout(state.verifyTimer)
    const live = state.verifyLive
    state.verifyLive = null
    if (live) Promise.resolve(live.close()).catch(() => {})
    run.endedAt = new Date().toISOString()
    if (failed) ctx.ui.notify(`核实：${failed}`, 'error')
    // #55 无工具核实：先从回复里抽 gongwen-review 清单代交（verify.submit_text → 与工具同一个 submitReview），再按 #53 判终态。
    // 这一轮真调到了写作台工具＝工具回来了，清掉标记（下一次回工具模式）。
    if (!failed && run.noTools) {
      if (run.deskTools) state.noTools?.clear(run.id, run.agent)
      await submitVerifyText(run)
    }
    // #53 终态按清单是否真由这次核实会话交上来判（verify.get 的 rounds[].session_id），不是「没报错就算完成」。
    let v = null
    if (state.id === run.id) { state.verifyView = { ...state.verifyView, seg: 'issues' }; await loadVerify(); v = state.verify }
    else { try { v = await ctx.rpc.call('verify.get', { id: run.id }) } catch { v = null } }
    const o = verifyOutcome(run, v)
    if (o?.kind === 'no_tools') {
      // 与对话同口径标记「本稿这个 Agent 没拿到工具」：下一次开核实（startVerify）随之走无工具模式。
      state.noTools?.mark(run.id, run.agent)
      ctx.ui.notify(`核实没做成：执行 Agent「${agentLabel(run.agent)}」这一轮没拿到写作台工具，没有交清单。${runtimeNote(state.hermesRuntime)}可在核实页点「用无工具模式重开核实」。`, 'error')
    } else if (o?.kind === 'bad_review') ctx.ui.notify(`核实给了清单但格式不对，没有交上：${o.error}。可在核实页点「重开核实」。`, 'error')
    else if (o?.kind === 'no_review') ctx.ui.notify(`核实跑完了，但没有交清单：${run.noTools ? (run.submitError ? `清单被写作台拒绝（${run.submitError}）` : '模型只回了文字、没有写清单代码块') : run.reviewCalls ? '交清单被写作台拒绝' : '模型只回了文字'}。可在核实页点「重开核实」。`, 'error')
    if (state.id === run.id) renderVerify()
  }

  /**
   * #55 无工具核实一轮结束：解析回复里的 gongwen-review 代码块（parseReviewReply），合格就经 verify.submit_text 交给服务端
   * （闸门与 submit_review 工具同一个 submitReview）。没写代码块＝只回了文字（no_review）；写了但读不出＝fenceError（bad_review）；
   * 交了被拒＝submitError（no_review，说明原因）。base_hash 用 verify.start 回的下发正文哈希，令牌用模型抄回的。
   */
  async function submitVerifyText(run) {
    const parsed = parseReviewReply(run.reply?.trim() ? run.reply : run.text)
    if (!parsed.found) return
    if (parsed.error) { run.fenceError = parsed.error; return }
    if (!run.bodyHash) { run.submitError = '这次核实没有拿到下发正文的哈希'; return }
    try {
      const r = await ctx.rpc.call('verify.submit_text', { id: run.id, session_id: run.sessionId, base_hash: run.bodyHash, verify_token: parsed.review.verify_token, issues: parsed.review.issues, ...(parsed.review.summary ? { summary: parsed.review.summary } : {}) })
      if (!r?.ok) run.submitError = String(r?.message || '服务端没有说明原因')
    } catch (e) { run.submitError = saveError(e) }
  }

  // ---------- #23 文体与「引用内容」 ----------
  state.ctxOff = new Set()
  state.ctxToken = 0
  /** 文体下拉：preset.list（首次会建出厂空白并提交一次）；记住上次选的。 */
  async function loadPresets() {
    try {
      const out = await ctx.rpc.call('preset.list')
      let saved = 'blank'
      try { saved = localStorage.getItem(PRESET_KEY) || 'blank' } catch { /* storage may be unavailable */ }
      presetSel.replaceChildren(...out.items.map(p => h('option', { value: p.id, text: p.name })))
      presetSel.value = out.items.some(p => p.id === saved) ? saved : 'blank'
      state.presetNames = Object.fromEntries(out.items.map(p => [p.id, p.name]))
      state.syncPrompts?.()
    } catch (e) { presetSel.title = `读不到文体预设：${errText(e)}` }
  }
  /** 拼「引用内容」（context.preview，与 chat.prepare 同一份拼装），按当前的临时取消。 */
  async function loadContext() {
    if (!state.id) { contextSide.replaceChildren(h('div', { class: 'gd-empty', text: '打开文稿后显示本稿的引用内容。' })); return }
    const token = ++state.ctxToken
    const id = state.id
    try {
      // #24 与发送时同一个 query（输入框里的修改要求），预览带的资料才与真正运行时一致。
      const query = String(input.value || '').trim().slice(0, 2000)
      const out = await ctx.rpc.call('context.preview', { id, ...(state.ctxOff.size ? { off: [...state.ctxOff] } : {}), ...(query ? { query } : {}), ...(state.noTools?.active(id, state.agent) ? { no_tools: true } : {}) })
      if (token !== state.ctxToken || id !== state.id) return
      renderContext(out.items, { chars: out.chars, preset: out.preset, used: false })
    } catch (e) { if (token === state.ctxToken) contextSide.replaceChildren(h('div', { class: 'gd-empty', text: `读取失败：${errText(e)}` })) }
  }
  /** 发送时：显示这一次实际带入的块，临时取消随即复位（下一次又是完整的上下文包）。 */
  function contextUsed(prep) {
    const had = state.ctxOff.size
    state.ctxOff = new Set()
    state.ctxToken++
    if (Array.isArray(prep?.context_items)) renderContext(prep.context_items, { chars: prep.instructions?.length || 0, preset: prep.preset, used: true, had })
  }
  /** #24 勾选防抖：连续勾选只在停手 CONTEXT_DEBOUNCE_MS 后重拼一次（每次重拼都会重查本地索引与 MCP 知识库）。 */
  function toggleContext(id, on) {
    if (on) state.ctxOff.delete(id)
    else state.ctxOff.add(id)
    clearTimeout(state.ctxTimer)
    state.ctxTimer = setTimeout(() => { state.ctxTimer = 0; if (!state.disposed) loadContext() }, CONTEXT_DEBOUNCE_MS)
  }
  function renderContext(items, { chars = 0, preset = null, used = false, had = 0 } = {}) {
    const rows = items.map(it => {
      const box = h('input', { type: 'checkbox', 'data-act': 'context-toggle', 'aria-label': `带入 ${it.label}`, disabled: Boolean(it.locked || it.placeholder || used || state.running), onchange: e => toggleContext(it.id, e.target.checked) })
      box.checked = it.enabled
      const full = h('pre', { class: 'gd-ctx-full', style: 'display:none', text: it.text })
      const more = it.text ? h('button', { type: 'button', class: 'gd-link', 'data-act': 'context-expand', onclick: () => { const open = full.style.display === 'none'; full.style.display = open ? '' : 'none'; more.textContent = open ? '收起' : '全文' } }, '全文') : null
      // #24 资料块：状态（已命中 / 没有命中 / 不可用）+ 每条来源（类型分色：本稿 / 本地 / 知识库 / 知识库 wiki），点「全文」看拼进指令的原文。
      const status = it.status ? h('span', { class: `gd-tag ${it.status === 'ok' ? 'ok' : it.status === 'unavailable' ? 'bad' : ''}`, 'data-role': 'material-status', text: { ok: '已命中', empty: '没有命中', unavailable: '不可用' }[it.status] }) : null
      const entries = it.entries?.length ? h('div', { class: 'gd-ctx-entries', 'data-role': 'material-entries' },
        ...it.entries.map(e => h('div', { class: 'gd-src-hit', 'data-kind': entryKind(e) }, h('span', { class: `gd-src-tag ${entryKind(e)}`, text: entryLabel(e) }), h('span', { text: e.quote })))) : null
      return h('div', { class: `gd-ctx-item${it.enabled ? '' : ' off'}${it.placeholder ? ' placeholder' : ''}`, 'data-ctx': it.id, 'data-kind': it.kind },
        h('div', { class: 'gd-row gd-ctx-head' }, box, h('span', { class: 'gd-ctx-label', text: it.label }), status, h('span', { class: 'gd-ctx-n', text: `${it.chars} 字` }), h('span', { class: 'gd-spacer' }), more),
        h('div', { class: 'gd-ctx-src', text: it.source }),
        it.note ? h('div', { class: `gd-ctx-note${it.status === 'unavailable' ? ' bad' : ''}`, text: it.note }) : null,
        entries || (it.preview ? h('div', { class: 'gd-ctx-pre', text: it.preview }) : null),
        full)
    })
    const name = preset?.name || state.presetNames?.[state.doc?.meta?.preset] || state.doc?.meta?.preset || '空白'
    contextSide.replaceChildren(
      h('div', { class: 'gd-ctx-top' }, h('div', { class: 'gd-ctx-title', 'data-role': 'context-preset', text: `文体：${name} · 运行指令 ${chars} 字` }),
        h('div', { class: 'gd-hint', text: used ? `这是刚才那一次运行实际带入的内容${had ? '（含临时取消）' : ''}；下一次发送恢复完整。` : '取消勾选只对下一次发送生效，不改文件。' }),
        used ? h('button', { type: 'button', class: 'gd-link', 'data-act': 'context-refresh', onclick: () => loadContext() }, '查看下一次') : null),
      ...(preset?.problems?.length ? [h('div', { class: 'gd-hint bad', 'data-role': 'context-problems', text: preset.problems.join('；') })] : []),
      ...rows)
  }

  // ---------- #22 换模型重写（设计文档 §5.4 划线工具条） ----------
  // 稿纸里划选一段 → 选区下方浮出工具条「换模型重写」→ 选另一个模型（宿主目录，与设置页同源）→ 页面用 ctx.host.models.respond
  // 一次性非流式调用重写这一段（100 秒超时，失败按角色备用模型重试一次或如实提示）→ 段落下方「原文 / 新版（模型名）」两栏并排 →
  // 选新版才调 change.rewrite_with 落成一条 pending 修改（不写正文，R1）。闸门（已定稿 / 核实 / 只读角色）在服务端，页面不藏按钮。
  const rwBtn = h('button', { type: 'button', class: 'gd-rw-act', 'data-act': 'rewrite', title: '同一段让另一个模型再出一版，两版并排，选一版', onmousedown: e => e.preventDefault(), onclick: () => startRewrite() }, ic('spark'), '换模型重写')
  // #38 「引用到对话」：选区所在的那一段带段号进输入区引用条，发送时随消息带上（见 quoteSelection）。
  const quoteBtn = h('button', { type: 'button', class: 'gd-rw-act', 'data-act': 'quote-to-chat', title: '把这一段（带段号）引用到对话输入区，发送时随消息带上', onmousedown: e => e.preventDefault(), onclick: () => quoteSelection() }, ic('chat'), '引用到对话')
  const rwBar = h('div', { class: 'gd-rw-bar', 'data-role': 'rewrite-bar', role: 'toolbar', 'aria-label': '选段工具', style: 'display:none' }, rwBtn, quoteBtn)
  shell.append(rwBar)
  pageCol.append(rwPanel)
  const pageDoc = root.ownerDocument
  /** 选区所在的稿纸顶层块（.ProseMirror 的直接子元素）；不在稿纸里返回 null。 */
  const blockOf = node => {
    let el = node?.nodeType === 1 ? node : node?.parentElement
    while (el && el.parentElement && !el.parentElement.classList?.contains('ProseMirror')) el = el.parentElement
    return el?.parentElement?.classList?.contains('ProseMirror') && paperHost.contains(el) ? el : null
  }
  function hideRwBar() { rwBar.style.display = 'none' }
  function placeRwBar() {
    const sel = pageDoc.getSelection?.()
    if (!state.doc || !sel || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) { hideRwBar(); return }
    const range = sel.getRangeAt(0)
    if (!blockOf(range.startContainer)) { hideRwBar(); return }
    const rect = range.getBoundingClientRect()
    const vw = pageDoc.documentElement.clientWidth || 800
    rwBar.style.display = ''
    const w = rwBar.offsetWidth || 120
    rwBar.style.left = `${Math.max(8, Math.min(vw - w - 8, rect.left + rect.width / 2 - w / 2))}px`
    rwBar.style.top = `${Math.min((pageDoc.documentElement.clientHeight || 600) - 44, rect.bottom + 8)}px`
  }
  let rwRaf = 0
  const onSel = () => { cancelAnimationFrame(rwRaf); rwRaf = requestAnimationFrame(placeRwBar) }
  pageDoc.addEventListener('selectionchange', onSel)
  const paperWrap = center.querySelector('.gd-paper-wrap')
  paperWrap?.addEventListener('scroll', hideRwBar, { passive: true })

  // #38 选区 → 引用：段号按 paperBlocks()（已剔除虚拟光标装饰）+ paraOfBlock（paraTarget 同口径，标题 = 0）算。
  // 选区跨段时只引用起始那一段在选区里的部分，并提示；引用不碰换模型重写（state.rewrite）。
  function quoteSelection() {
    hideRwBar()
    const sel = pageDoc.getSelection?.()
    if (!state.doc || !sel || sel.isCollapsed || !sel.rangeCount) return
    const range = sel.getRangeAt(0)
    const block = blockOf(range.startContainer)
    if (!block) return
    const els = paperBlocks()
    const para = paraOfBlock(els.map(el => ({ heading: /^H[1-6]$/.test(el.tagName), text: el.textContent || '' })), els.indexOf(block))
    if (para < 0) { ctx.ui.notify('这一块对不上段号，没有引用', 'error'); return }
    let text = sel.toString()
    let cross = false
    if (blockOf(range.endContainer) !== block) {
      const head = pageDoc.createRange()
      head.setStart(range.startContainer, range.startOffset)
      head.setEnd(block, block.childNodes.length)
      const rest = range.cloneRange()
      rest.setStart(block, block.childNodes.length)
      text = head.toString()
      cross = !!rest.toString().trim()
    }
    // 标题块 para 都是 0；只在文字上区分一级标题（「标题」）与二级及以下（「小标题」）。
    const q = { para, text, ...(para === 0 && block.tagName !== 'H1' ? { sub: true } : {}) }
    if (addQuoteToComposer(q) && cross) ctx.ui.notify(`选区跨了几段，只引用了起始的${quoteWhere(q)}；其余段请分别划选引用`, 'info')
  }

  function closeRewrite() {
    if (state.rewrite) state.rewrite.token++
    state.rewrite = null
    rwPanel.style.display = 'none'
    rwPanel.replaceChildren()
  }
  /** 面板贴在该段下方（稿纸列内绝对定位，随稿纸一起滚动）；段落本身原样不动。 */
  function placeRwPanel(block) {
    rwPanel.style.display = ''
    const top = block && pageCol.contains(block) ? block.getBoundingClientRect().bottom - pageCol.getBoundingClientRect().top + 8 : 0
    rwPanel.style.top = `${Math.max(0, top)}px`
    rwPanel.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }
  const rwModelName = ref => ref?.model || '未选模型'
  /** 当前角色正在用的模型：角色配了就是它，否则是对话栏所选（默认不选中它，免得「换模型」变成原样重跑）。 */
  const currentModelRef = () => (state.role?.model?.model ? { provider: state.role.model.provider, model: state.role.model.model } : modelOfState(state.agent, state.model))

  async function startRewrite() {
    hideRwBar()
    const sel = pageDoc.getSelection?.()
    if (!state.doc || !sel || sel.isCollapsed || !sel.rangeCount) return
    const range = sel.getRangeAt(0)
    const block = blockOf(range.startContainer)
    const endBlock = blockOf(range.endContainer)
    if (!block) return
    if (endBlock && endBlock !== block) { ctx.ui.notify('换模型重写一次只改一段：请在同一段之内划选', 'error'); return }
    const selected = sel.toString()
    const blockText = block.textContent || ''
    const pm = block.parentElement
    const ordinal = [...pm.children].filter(b => norm(b.textContent) === norm(blockText)).indexOf(block)
    if (state.dirty) await save()
    if (state.dirty) { ctx.ui.notify('正文未能保存，先保存再换模型重写', 'error'); return }
    const anchor = anchorForSelection(state.doc.body, { blockText, ordinal, selected, heading: /^H[1-6]$/.test(block.tagName) })
    closeRewrite()
    const rw = { id: state.id, para: anchor.para, quote: anchor.quote, block, token: 0, model: null, effort: '' }
    state.rewrite = rw
    if (anchor.error) { renderRwMessage(rw, 'bad', anchor.error); return }
    let check
    try { check = await ctx.rpc.call('change.rewrite_with', { id: rw.id, para: rw.para, quote: rw.quote, check: true }) } catch (e) { renderRwMessage(rw, 'bad', `检查失败：${errText(e)}`); return }
    if (state.rewrite !== rw) return
    // 服务端闸门：已定稿 / 核实阶段 / 只读角色 → status=refused，文案以 REFUSAL_MARK 开头，原样给人看。
    if (check.status !== 'ok') { renderRwMessage(rw, 'bad', check.message); ctx.ui.notify(check.message, 'error'); return }
    rw.para = check.para
    if (!state.rwCatalog) {
      try { state.rwCatalog = catalogModels(await ctx.host.bots.models.list()) } catch (e) { state.rwCatalog = null; renderRwMessage(rw, 'bad', `读不到宿主模型目录：${errText(e)}`); return }
    }
    if (state.rewrite !== rw) return
    rw.model = defaultRewriteModel(state.rwCatalog, currentModelRef())
    renderRwChoose(rw)
  }
  function rwHead(rw, extra = null) {
    return h('div', { class: 'gd-rw-head' }, h('span', { class: 'gd-rw-t', text: `换模型重写 · 第 ${rw.para || '?'} 段` }), extra, h('span', { class: 'gd-spacer' }),
      iconBtn('close', '关闭换模型重写', { 'data-act': 'rewrite-close', onclick: () => closeRewrite() }))
  }
  function renderRwMessage(rw, kind, text) {
    if (state.rewrite !== rw) return
    rwPanel.className = `gd-rw ${kind}`
    rwPanel.replaceChildren(rwHead(rw), h('div', { class: 'gd-rw-msg', 'data-role': 'rewrite-msg', role: 'status', text }))
    placeRwPanel(rw.block)
  }
  function renderRwChoose(rw, note = '') {
    if (state.rewrite !== rw) return
    const cat = state.rwCatalog || []
    const cur = currentModelRef()
    const modelSel = h('select', { class: 'gd-select', 'data-act': 'rewrite-model', 'aria-label': '换用的模型', onchange: e => { rw.model = cat.find(m => modelValue(m) === e.target.value) || null; rw.effort = ''; renderRwChoose(rw, note) } },
      ...cat.map(m => h('option', { value: modelValue(m), text: `${m.label}${isSameModel(m, cur) ? ' · 当前角色在用' : ''}` })))
    modelSel.value = modelValue(rw.model)
    const efforts = rw.model?.reasoning === false ? [] : rw.model?.efforts || []
    const effortSel = h('select', { class: 'gd-select', 'data-act': 'rewrite-effort', 'aria-label': '思考强度', disabled: !efforts.length, title: efforts.length ? '思考强度（按宿主模型目录）；默认＝不指定' : '这个模型不支持思考强度', onchange: e => { rw.effort = e.target.value } },
      h('option', { value: '', text: '思考：默认' }), ...efforts.map(v => h('option', { value: v, text: `思考：${effortLabel(v)}` })))
    effortSel.value = rw.effort
    const same = isSameModel(rw.model, cur)
    rwPanel.className = 'gd-rw'
    // #48 same / note 为假时是 null：经 fill() 过滤（原生 replaceChildren 会画出「nullnull」）。
    fill(rwPanel, rwHead(rw),
      h('div', { class: 'gd-rw-quote', title: '原文（稿纸里原样不动）', text: cardText(rw.quote) }),
      h('div', { class: 'gd-row gd-rw-ctl' }, modelSel, effortSel,
        h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'rewrite-run', disabled: !rw.model, onclick: () => runRewrite(rw) }, '开始重写')),
      same ? h('div', { class: 'gd-rw-msg', text: '选的就是当前角色在用的模型，出的会和原来同一个模型的写法；要对比请换一个。' }) : null,
      note ? h('div', { class: 'gd-rw-msg bad', 'data-role': 'rewrite-msg', role: 'status', text: note }) : null,
      h('div', { class: 'gd-rw-msg', text: `只改这一段的写法，事实、数字、专名不变；最长等 ${REWRITE_TIMEOUT_MS / 1000} 秒。新版要你选了才进修改条，正文不动。` }))
    placeRwPanel(rw.block)
  }
  async function runRewrite(rw) {
    if (state.rewrite !== rw || !rw.model) return
    const token = ++rw.token
    const tried = []
    let ref = rw.model
    let effort = rw.effort
    let list = null
    try { list = await ctx.host.models.list() } catch { list = null }
    const prompt = rewritePrompt(rw.quote, { title: state.doc?.meta?.title || '' })
    for (;;) {
      if (state.rewrite !== rw || rw.token !== token) return
      rwPanel.className = 'gd-rw busy'
      rwPanel.replaceChildren(rwHead(rw), h('div', { class: 'gd-rw-msg', 'data-role': 'rewrite-msg', role: 'status', text: `「${rwModelName(ref)}」正在重写第 ${rw.para} 段…${tried.length ? `（${tried.join('；')}）` : ''}` }),
        h('div', { class: 'gd-row' }, h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'rewrite-cancel', onclick: () => { rw.token++; renderRwChoose(rw) } }, '取消')))
      try {
        const text = await rewriteOnce({ respond: input => ctx.host.models.respond(input), modelId: respondModelId(ref, list), prompt, quote: rw.quote, effort })
        if (state.rewrite !== rw || rw.token !== token) return
        rw.result = { text, model: ref, note: tried.join('；') }
        renderRwResult(rw)
        return
      } catch (e) {
        if (state.rewrite !== rw || rw.token !== token) return
        tried.push(`${rwModelName(ref)}：${errText(e)}`)
        // 失败：角色配了备用模型、且还没试过它，就改用备用模型重试一次；否则如实提示，回到选模型。
        const fb = state.role?.fallback?.model ? { provider: state.role.fallback.provider, model: state.role.fallback.model } : null
        if (fb && !isSameModel(fb, ref) && tried.length === 1) {
          ctx.ui.notify(`「${rwModelName(ref)}」重写失败（${errText(e)}），改用角色的备用模型「${fb.model}」重试一次`, 'info')
          ref = (state.rwCatalog || []).find(m => isSameModel(m, fb)) || fb
          effort = ''
          continue
        }
        ctx.ui.notify(`换模型重写失败：${tried.join('；')}`, 'error')
        renderRwChoose(rw, `重写失败：${tried.join('；')}`)
        return
      }
    }
  }
  function renderRwResult(rw) {
    if (state.rewrite !== rw || !rw.result) return
    const r = rw.result
    rwPanel.className = 'gd-rw'
    rwPanel.replaceChildren(rwHead(rw, r.note ? h('span', { class: 'gd-rw-note', title: r.note, text: '已改用备用模型' }) : null),
      h('div', { class: 'gd-rw-cols', 'data-role': 'rewrite-cols' },
        h('div', { class: 'gd-rw-col', 'data-col': 'before' }, h('div', { class: 'gd-rw-k', text: '原文' }), h('div', { class: 'gd-rw-v', text: rw.quote }),
          h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'rewrite-keep', title: '保留原文：什么都不写，关掉', onclick: () => closeRewrite() }, '选这一版（保留原文）')),
        h('div', { class: 'gd-rw-col new', 'data-col': 'after' }, h('div', { class: 'gd-rw-k', 'data-role': 'rewrite-model-name', text: `新版（${rwModelName(r.model)}）` }), h('div', { class: 'gd-rw-v', text: r.text }),
          h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'rewrite-pick', title: '选新版：生成一条待处理修改，在修改条上接受后才写入正文', onclick: () => pickRewrite(rw) }, '选这一版'))),
      h('div', { class: 'gd-row gd-rw-foot' }, h('button', { type: 'button', class: 'gd-link', 'data-act': 'rewrite-again', onclick: () => { rw.result = null; renderRwChoose(rw) } }, '换个模型再写')))
    placeRwPanel(rw.block)
  }
  async function pickRewrite(rw) {
    if (state.rewrite !== rw || !rw.result || rw.landing) return
    rw.landing = true
    rwPanel.querySelectorAll('button').forEach(b => { b.disabled = true })
    try {
      const m = rw.result.model
      const res = await ctx.rpc.call('change.rewrite_with', { id: rw.id, para: rw.para, quote: rw.quote, after: rw.result.text, model: { provider: String(m.provider || ''), model: String(m.model) } })
      if (res.status === 'proposed') {
        ctx.ui.notify(res.message, 'success')
        closeRewrite()
      } else {
        ctx.ui.notify(res.message, 'error')
        renderRwMessage(rw, 'bad', res.message)
      }
      if (state.id === rw.id) { await openDoc(state.id, { keepChat: true }); setTab('changes') }
      loadList()
    } catch (e) {
      rw.landing = false
      ctx.ui.notify(`没有落成修改：${errText(e)}`, 'error')
      renderRwResult(rw)
    }
  }

  renderChanges()
  await loadPresets()
  await loadList()
  if (state.docs[0]) await openDoc(state.docs[0].id)
  else renderEmptyPaper()

  return async () => {
    state.disposed = true
    await closeSettings() // #39 抽屉开着时卸掉其中的四分区
    clearTimeout(state.ctxTimer)
    clearTimeout(state.statsTimer)
    narrowMq?.removeEventListener?.('change', onMq)
    pageDoc.removeEventListener('selectionchange', onSel)
    paperWrap?.removeEventListener('scroll', hideRwBar)
    closeRewrite()
    window.removeEventListener('keydown', onKey)
    clearAttachments()
    window.removeEventListener('pointerup', onPointerUp, true)
    window.removeEventListener('pointercancel', onPointerUp, true)
    state.composers.clearAll() // #29 其他稿存着的附件也 revokeObjectURL
    offs.forEach(off => { try { off() } catch { /* ignore */ } })
    if (state.dirty) await save().catch(() => {})
    state.paper?.destroy()
    clearTimeout(state.verifyTimer)
    clearTimeout(state.flashTimer)
    clearTimeout(state.listTimer)
    if (state.verifyLive) await Promise.resolve(state.verifyLive.close()).catch(() => {})
    state.chats.clear().forEach(closeParked) // #34 停放着的稿在后台跑的订阅
    state.status?.dispose() // #35 运行态条的计时器
    assetUrls.clear()
    state.anno?.dispose() // #37 批注层的观察器
    if (state.pptRun) { state.pptRun.ac.abort(); state.pptRun.prog.dispose() } // #36 派生 PPT：不再等、不写 out/，秒表清掉
    await closeLive()
  }
}
