import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import contractJson from '../../contracts/plugin.json' with { type: 'json' }
import { assertContracts, registerRpc, validateModel } from '../../sdk/harness/contracts.mjs'
import { readFile as readText } from 'node:fs/promises'
import { DraftRepo, DeskError, resolveRoot, FROZEN_WAY_ON, REFUSAL_MARK, PROPOSE_STAGES, normalizeBy, agentSessions } from './repo.mjs'
import { loadRoles, saveRoles, resolveRole, rolesTable, roleForStage, docRoleOverrides, ROLES_FILE, ROLE_LABEL } from './roles.mjs'
import { numbered, sha256, paragraphs, noToolsBody, NO_TOOLS_PACK_ROOM, NO_TOOLS_FULL_HINT } from './text.mjs'
import { exportDocx, exportNotes, readExport, checkFontsForEnv, pythonCandidates, probePython, pythonInstallHint, triedText, pyEnv, findPluginRoot, findCommand } from './export.mjs'
import { convertToMarkdown, converterStatus } from './convert.mjs'
import { loadPresetLib, readPresetLib, presetForDoc, resolveIn, presetSamples, readBaseline, sampleTexts, savePreset, removePreset, addSamples, extractChunks, readSample, removeSample, PresetError, checkId, PRESET_FILE } from './presets.mjs'
import { buildContextPack, BLANK_ID, PRESETS_DIR, INSTRUCTIONS_MAX } from './preset-core.mjs'
import { loadSources, saveSources, SecretStore, gatherMaterials, recordDocSources, humanError, filterExcluded, addExcludeRule, browseDirs } from './sources.mjs'
import { LocalIndex, countRoots, expandHome } from './fts.mjs'
import { McpReadClient, GenericMcpClient, discoverTools, ZZK_TIMEOUT_MS } from './zzk.mjs'
import { HttpKbClient, HTTP_TIMEOUT_MS } from './http-kb.mjs'
import { SOURCES_FILE, excludeRuleFor, excludedBy, SECRET_TYPES, HTTP_PROVIDER_LABEL } from './sources-core.mjs'
import { DocIndex, docIndexFile, DOC_SEARCH_MAX } from './docindex.mjs'
import { pptSections, chunkSections, outlinePrompt, parseOutline, factCheck, normalizePptRules, pptRuleChecks, pagesDoc, outlineMarkdown, PPT_FILES } from './ppt.mjs'
import { slugify } from './text.mjs'
import { mkdir as mkdirP, writeFile as writeRawFile, rename as renameFile } from 'node:fs/promises'
import { PRESETS_DIR as PRESET_ROOT } from './preset-core.mjs'
import { runChecks, polishGuard, matchSources, diffBlocks, ruleCandidate, duplicateHints, ledgerNumber } from './check-core.mjs'
import { tokenHash, gateView, requiredGates, missingGates, missingText, readReviews, submitReview, ackIssues, passGate, readLedger, saveLedger, readLexicon, writeCheck, readCheck, readOpinions, updateOpinions, appendPresetRule, verifyInstructions, opinionDupes, normalizeOpinion } from './review.mjs'
import { readFile as readRaw } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import YAML from 'yaml'
// #42 TOOL_NAMES 是注册名（不改）；指令里只用 toolRef / toolNameRule 生成的「功能 + 片段 + 原名与编码名」，不直接拼原名。
import { TOOL_NAMES, toolRef, toolNameRule, CHANGES_FENCE } from './toolnames.mjs'

export const contract = assertContracts(contractJson)

/** How long a finished import task stays queryable through task.get. */
export const TASK_TTL_MS = 10 * 60 * 1000
const TASK_MAX = 50

/** #22 换模型重写走宿主模型服务（models.respond），不经执行 Agent 的会话；by.agent 记 ekko（宿主自带的模型服务）。 */
export const REWRITE_AGENT = 'ekko' // 宿主模型服务的历史记法（#22 起 by.agent 的口径，统计按它认；不是执行者，#55 不动）
/** #25 各 RPC 的中文名（非 DeskError 换中文时用）。 */
const RPC25_LABEL = { 'verify.start': '开核实', 'verify.submit_text': '交核实清单', 'verify.get': '读取核实台', 'verify.ack': '处理清单', 'gate.pass': '过闸', 'check.run': '校验', 'doc.diff': '对比上一版', 'verify.sources': '对照来源', 'ledger.get': '读取台账', 'ledger.save': '保存台账', 'opinion.list': '读取领导意见', 'opinion.add': '记录领导意见', 'opinion.adopt': '加入文体规则', 'opinion.dismiss': '不采纳' }
/**
 * Host-injected session bookkeeping tools that must not run inside a writing-desk conversation
 * (#5 acceptance: the model called list_session_tasks and once wrote a goal with update_session_tasks).
 * The host run API has no per-run tool allow-list, so the run instructions carry the restriction.
 */
export const HOST_BOOKKEEPING_TOOLS = ['list_session_tasks', 'update_session_tasks', 'update_plan']
/**
 * #11: the host inlines image attachments for the model but passes other files only as a path, so reading
 * an attached file needs the host's read-only file tool (the one exception to rule 7). Office documents are
 * converted to .md by doc.attach first, since read_file returns text only. Image tools are banned outright:
 * a view_image call on an upload path is refused by the host ("outside workspaceRoot") and shows the user
 * a failed-tool card although the image already came with the message.
 */
export const ATTACHMENT_RULE = '图片附件已随消息直接给你，不要再调用 view_image 或任何图片读取工具。随消息附带的 file 附件，以及「附件已存入稿件目录」提示给出的路径（Word、PDF 等已转成 .md，读 .md 那个），用 read_file 读；这是第 7 条的唯一例外，除此之外不读任何文件，也不改任何文件。提示说某个文件暂时读不了时，照实告诉用户，不要设法去读原件。'

/**
 * Instructions attached to every chat run; the doc id is explicit (design §9.3).
 * #21 role（可省略）：{ label, permission, note }——当前角色名、权限与 roles/<id>.md 的说明，写在开头几行。
 */
/** #45 无工具模式开头几行里两处用户内容的上限（工具模式不截，输出与 #45 之前逐字相同）。 */
export const NO_TOOLS_HEAD_LIMITS = { brief: 4000, note: 2000 }
/** #45 兜底截短时写在指令末尾的说明。 */
export const NO_TOOLS_CUT_NOTE = `（运行指令超出 20000 字，已截短；${NO_TOOLS_FULL_HINT}）`
const clipField = (text, n, what) => (n && text.length > n ? `${text.slice(0, n)}…（${what}过长，只给了前 ${n} 字）` : text)
// 开头几行（本稿 ID、标题、阶段、起稿要求、角色、派生、冻结）：工具模式与 #45 无工具模式共用。
// #45 limits（只有无工具模式传）：起稿要求与角色说明的字数上限，超了截短并注明；省略时不截（工具模式）。
function instructionHead(meta, role, frozen, limits = null) {
  return [
    '你在「公文写作台」里协助修改一篇公文稿。本次运行只为这一篇稿服务。',
    `本稿 ID：${meta.id}`,
    `标题：${meta.title}`,
    `当前阶段：${meta.stage}`,
    meta.brief ? `起稿要求：${clipField(String(meta.brief), limits?.brief, '起稿要求')}` : '',
    role ? `当前角色：${role.label}${role.permission === 'propose' ? '' : '（只读：本角色不提交修改，只给意见和问题清单）'}` : '',
    role?.note ? `角色说明：${clipField(String(role.note), limits?.note, '角色说明')}` : '',
    meta.forked_from ? `本稿是以定稿 ${meta.forked_from} 为底另起的新稿，正文是那份定稿的全文；按用户这次的要求在本稿上改。` : '',
    frozen ? `本稿已定稿冻结：正文锁定，不能再提修改。${FROZEN_WAY_ON}。用户要改稿时，直接这样告诉用户；不要提「解冻」，不要建议改阶段或绕过。` : '',
  ]
}

/**
 * #45 opts.noTools（可省略）：{ body }——执行 Agent 拿不到写作台工具时，正文随指令下发、修改按文本格式回传
 * （noToolsInstructions）。省略时（工具模式）输出与 #45 之前逐字相同。
 */
/**
 * 插图规则：正文里的图片必须是本稿 assets/ 里的文件（出件脚本只认稿件目录内的相对路径）。
 * images 是本稿现有图片的相对路径；只在 chat.prepare 传入时才有这一条（不传时两种指令与之前逐字相同）。
 */
export function imageRule(images) {
  const have = (images || []).slice(0, 40)
  return `插图：正文可以带图片，图片文件必须先在本稿的 assets/ 里。本稿现有图片：${have.length ? have.join('、') : '还没有'}。要插图，就在修改的 after 里让图片单独占一行，写成 ![图片说明](assets/文件名)，前后各空一行；需要图注（如「图1 门票售罄情况」）就在图片下面另起一段写。只能引用上面列出的、或本轮消息里写明「图片已存入本稿」的路径，不要编文件名，不要写网址或别的目录。用户想放的图不在其中时，请他把图片直接附在对话里发来（会自动存进 assets/ 并告诉你路径），或点稿纸工具条上的「插图」；不要说写作台插不了图。`
}

export function chatInstructions(meta, role = null, opts = {}) {
  if (opts?.noTools) return noToolsInstructions(meta, role, opts.noTools.body ?? '', opts.images)
  const frozen = meta.stage === 'frozen' || meta.stage === 'archived'
  const get = toolRef(TOOL_NAMES.get), propose = toolRef(TOOL_NAMES.propose), search = toolRef(TOOL_NAMES.search)
  return [
    ...instructionHead(meta, role, frozen),
    '',
    '规则：',
    `0. 认工具：${toolNameRule([TOOL_NAMES.get, TOOL_NAMES.propose, TOOL_NAMES.search])}`,
    `1. 正文只有一份。先调用写作台的${get}（doc_id 填本稿 ID）读取带段号的正文和 body_hash。`,
    `2. 任何对正文的改动都必须通过${propose}提交为「修改」：每条给 para（段号，即读稿工具返回里的 [n]；标题行标为 [标题]、不计段号，引用标题里的原文时 para 填 0）、quote（要替换的原文，逐字照抄正文）、after（修改后文本）、reason（一句话理由）。正文为空或要新增段落时，quote 填空字符串表示在文末追加。`,
    '3. 不要在回复里输出整篇改写稿；提交修改后用一两句话说明改了什么，由用户在修改条上逐条接受或拒绝。',
    // #8: the host passes the model only the tool's text, never `error`/`data`, so recognise refusals by their marker.
    `4. ${propose}返回的文字以【…修改未提交】开头时，这轮修改没有提交，按开头标记处理：${REFUSAL_MARK.frozen} → 不再提修改，告诉用户本稿已定稿、没有解冻，要再改请点「另起新稿」，不要建议解冻、改阶段或绕过；${REFUSAL_MARK.verify} → 不再提修改，告诉用户核实阶段只出问题清单，要改稿请把阶段切回「起草」或「润色」；${REFUSAL_MARK.role} → 不再提修改，告诉用户当前角色在设置页「模型分工」里是只读，要改稿请把该角色的权限改成「可提修改」；${REFUSAL_MARK.stale} → 重新调用读稿工具，按最新正文重新提交；${REFUSAL_MARK.anchor} → 重新调用读稿工具，逐字照抄原文后重新提交。用户在界面上已经看到这段工具文字，向用户说明时用一两句自己的话，不要整段复述，也不要把这些规则讲给用户。`,
    `5. 需要查已有稿件里的说法时可调用${search}。`,
    '6. 向用户说明位置时用同一套段号：「第 n 段」就是 [n]，标题不算一段。',
    `7. 本次运行只用写作台的三个工具：${get}、${propose}、${search}。宿主关于会话任务、任务账本、任务计划的要求在写作台里不适用：不要调用 ${HOST_BOOKKEEPING_TOOLS.join('、')} 等工具，不要为本稿建任务、记目标或写计划。`,
    `8. ${ATTACHMENT_RULE}`,
    // #28 起草角色（新建 / 起草阶段）才有：出件取第一个 # 为文件标题（少了校验 FAIL「标题段数」），段落靠空行分开（单换行接受后整篇只算第 1 段）。
    !frozen && roleForStage(meta.stage) === 'draft' ? `9. ${DRAFT_FORMAT_RULE}` : '',
    !frozen && opts?.images ? `10. ${imageRule(opts.images)}` : '',
  ].filter(line => line !== '').join('\n')
}

/**
 * #28 起草格式（只进起草角色的运行指令）：真机 qwen4-max 首次起草把标题写成普通段落，导出校验 FAIL「标题段数：期望 1，实际 0」；
 * 两次把全文作为一条追加修改、段落之间只用单换行，接受后整篇算「第 1 段」。导出规则见 layout.yaml 文首：# → 文件标题（只取第一个），
 * ## / ### / #### → 一级 / 二级 / 三级标题。
 */
export const DRAFT_FORMAT_RULE = '起草格式：正文第一行写成一级标题「# 标题」（全文只有这一行用一个 #，标题写完整、不要写「标题」二字）；文中的「一、」「（一）」等小标题分别写成「## 一、……」「### （一）……」；段落之间空一行（after 里两段之间用两个换行，单换行会被当成同一段），一段只写一个意思。'

/** #45 无工具模式的正文截短（#55 挪到 text.mjs，这里原名再导出，用例与旧调用方不变）。 */
export { NO_TOOLS_PACK_ROOM, noToolsBody } from './text.mjs'
/** #45 告诉模型「本轮没有工具、正文已随指令下发」的那句（用例与文档按它认）。 */
export const NO_TOOLS_LEAD = '本轮宿主没有给你写作台工具，正文已随本指令下发（见文末【正文】）：不要去找工具，不要说你做不到，直接按下面的规则读稿、提修改。'

/**
 * #45 无工具模式的运行指令：开头几行与工具模式相同；规则里去掉「先调用读稿工具」，提修改改成回复里的
 * ```gongwen-changes 代码块（页面解析后经 change.adopt 落库，闸门同 propose_changes）；文末带正文。
 * 正文占「INSTRUCTIONS_MAX − 开头与规则 − NO_TOOLS_PACK_ROOM」，放不下按整段截短并注明（noToolsBody）。
 */
export function noToolsInstructions(meta, role, body, images = null) {
  const frozen = meta.stage === 'frozen' || meta.stage === 'archived'
  const readOnlyRole = role && role.permission !== 'propose'
  const canPropose = !frozen && PROPOSE_STAGES.includes(meta.stage) && !readOnlyRole
  const fence = '```'
  const propose = canPropose
    ? `2. 任何对正文的改动都写成「修改」，放进回复里的一个围栏代码块：第一行单独写 ${fence}${CHANGES_FENCE}，最后一行单独写 ${fence}，中间是一个 JSON 数组，每项是 {"para": 段号, "quote": "要替换的原文", "after": "修改后文本", "reason": "一句话理由"}。para 用【正文】里的 [n]；标题行标为 [标题]、不计段号，引用标题里的原文时 para 填 0。quote 必须从【正文】逐字照抄（不带前面的 [n] 或 [标题]），并且在正文里只出现一次；正文为空或要在文末追加时 quote 填空字符串、para 填 0；删除一段文字时 after 填空字符串。写作台会把这个代码块落成修改条，由用户逐条接受或拒绝；代码块写错或 quote 对不上，这一轮修改一条都不会写入。`
    : frozen ? `2. 本稿已定稿冻结，不提修改，不要输出 ${CHANGES_FENCE} 代码块；用户要改稿时告诉用户：${FROZEN_WAY_ON}。`
      : !PROPOSE_STAGES.includes(meta.stage) ? `2. 当前是核实阶段：只出问题清单、不改稿，不要输出 ${CHANGES_FENCE} 代码块。要改稿，请用户把阶段切回「起草」或「润色」。`
        : `2. 当前角色在设置页「模型分工」里是只读：只给意见和问题清单，不要输出 ${CHANGES_FENCE} 代码块。`
  const head = [
    // #45 审查退回：起稿要求（契约允许 20000 字）与角色说明在这里截上限，否则开头本身就超 INSTRUCTIONS_MAX、正文一段都放不进。
    ...instructionHead(meta, role, frozen, NO_TOOLS_HEAD_LIMITS),
    '',
    NO_TOOLS_LEAD,
    '',
    '规则：',
    '1. 正文只有一份，就是文末的【正文】：[n] 是段号，[标题] 是标题行、不计段号。',
    propose,
    `3. 不要在回复里输出整篇改写稿；一轮的全部修改放进同一个代码块，代码块之外用一两句话说明改了什么。`,
    '4. 向用户说明位置时用同一套段号：「第 n 段」就是 [n]，标题不算一段。',
    `5. 本轮不要调用写作台的工具（读稿、提修改、检索都没有下发，下文上下文包里提到的检索工具本轮也用不了，资料块里没有的就说没查到，不要编）。宿主关于会话任务、任务账本、任务计划的要求在写作台里不适用：不要调用 ${HOST_BOOKKEEPING_TOOLS.join('、')} 等工具，不要为本稿建任务、记目标或写计划。`,
    // 附件规则原文写的是「第 7 条的唯一例外」（工具模式的编号）；这里不调工具那条是第 5 条。
    `6. ${ATTACHMENT_RULE.replace('第 7 条', '第 5 条')}`,
    canPropose && roleForStage(meta.stage) === 'draft' ? `7. ${DRAFT_FORMAT_RULE}` : '',
    canPropose && images ? `8. ${imageRule(images)}` : '',
  ].filter(line => line !== '').join('\n')
  const room = Math.max(0, INSTRUCTIONS_MAX - head.length - 2 - NO_TOOLS_PACK_ROOM)
  const out = `${head}\n\n${noToolsBody(String(body || ''), room).text}`
  // 兜底（标题等仍可能很长）：整段仍超就截到上限并在末尾注明，保证 no_tools_turn / instructions 不越契约 20000。
  return out.length > INSTRUCTIONS_MAX ? `${out.slice(0, INSTRUCTIONS_MAX - NO_TOOLS_CUT_NOTE.length - 2)}…\n${NO_TOOLS_CUT_NOTE}` : out
}

/**
 * #15 host session create input per agent. dsh is created in global mode because the page uses its native model
 * catalogue (/api/studio/agents/dsh/models, scope=configured); hermes has no mode (host stores agent_mode '').
 * #55 the built-in Ekko is no longer offered: every session names its agent explicitly (default hermes), never the
 * host's implicit default runtime.
 */
export function sessionCreateInput(title, agent = 'hermes') {
  const base = { title: `公文写作台 · ${title}`.slice(0, 200) }
  if (agent === 'dsh') return { ...base, agent: 'dsh', mode: 'global' }
  return { ...base, agent: 'hermes' }
}

function sniffTool(fn) {
  return async (input, run) => {
    try { return await fn(input, run) } catch (error) {
      const code = error instanceof DeskError ? error.code : 'internal_error'
      return { ok: false, content: String(error.message || error).slice(0, 2000), error: code }
    }
  }
}

function runCmd(cmd, args, timeout = 15000) {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve(error ? { ok: false, out: `error:${String(stderr || error.message).trim().slice(0, 300)}` } : { ok: true, out: String(stdout || stderr).trim().slice(0, 300) })
    })
  })
}

/** 跑一个打印一行 JSON 的脚本（fonts.py）：{ok, data} 或 {ok:false, error}。 */
function runCmdJson(cmd, args, timeout = 60000) {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024, env: pyEnv() }, (error, stdout, stderr) => {
      if (error) return resolve({ ok: false, error: String(stderr || error.message).trim().split('\n').pop().slice(0, 200) })
      try { resolve({ ok: true, data: JSON.parse(String(stdout).trim().split('\n').pop()) }) } catch { resolve({ ok: false, error: '输出看不懂' }) }
    })
  })
}

async function sqliteProbe() {
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(':memory:')
    const version = db.prepare('select sqlite_version() as v').get().v
    db.exec("create virtual table t using fts5(body, tokenize='trigram'); insert into t values('关于年度工作总结的报告')")
    const hit = db.prepare("select count(*) as n from t where t match '工作总结'").get().n
    db.close()
    return `ok:${version}/fts5-trigram hits=${hit}`
  } catch (error) { return `error:${String(error.message || error).slice(0, 300)}` }
}

/** @param {import('@ekko-studio/plugin-sdk').PluginContext} ctx */
export function apply(ctx, options = {}) {
  /**
   * #58 文档转换（导入 / 附件 / 范文共用 convert.mjs）的参数：中止信号、插件数据目录（PDF 的 Python 兜底认 venv）；
   * 单测经 options.convertPath（找外部工具用的 PATH）与 options.pythonProbe（Python 候选的 env / searchPath / common，
   * 与出件探测同一份）模拟「什么都没装」。
   */
  const pythonProbe = options.pythonProbe || {}
  const convertOpts = signal => ({
    signal, dataDir: options.dataDir ?? ctx.paths?.dataDir ?? '', python: pythonProbe,
    ...(options.convertPath !== undefined ? { searchPath: options.convertPath } : {}),
  })
  const convert = signal => (buf, name) => convertToMarkdown(buf, name, convertOpts(signal))
  const repos = new Map()
  const repoFor = () => {
    const root = resolveRoot(options.root ?? ctx.config?.draftsRoot)
    if (!repos.has(root)) repos.set(root, new DraftRepo(root))
    return repos.get(root)
  }
  /** Background import tasks: task → {state, finishedAt}. Finished ones expire after TASK_TTL_MS. */
  const tasks = new Map()
  const sweepTasks = (now = Date.now()) => {
    for (const [id, entry] of tasks) if (entry.finishedAt && now - entry.finishedAt > TASK_TTL_MS) tasks.delete(id)
    // Hard cap: drop the oldest finished entries if a burst of imports piles up.
    const finished = [...tasks].filter(([, e]) => e.finishedAt).sort((x, y) => x[1].finishedAt - y[1].finishedAt)
    while (tasks.size > TASK_MAX && finished.length) tasks.delete(finished.shift()[0])
  }
  ctx.lifecycle?.add?.(() => tasks.clear())
  /**
   * #24 本地索引库连接（每个 fts 数据源一个）。关闭钩子登记在后台任务钩子之前：宿主按登记逆序执行清理，
   * 先中止并等完重建索引任务，再关库。
   */
  const indexes = new Map()
  /** #26 稿库索引（按稿件仓库根各一份，与数据源索引分开）。 */
  const docIndexes = new Map()
  ctx.lifecycle?.add?.(() => { for (const idx of indexes.values()) idx.close(); indexes.clear(); for (const idx of docIndexes.values()) idx.close(); docIndexes.clear() })
  /** #24 MCP 知识库客户端缓存（按数据源 ID，见 zzkFor）。 */
  const zzkClients = new Map()
  ctx.lifecycle?.add?.(() => zzkClients.clear())
  /**
   * Background imports outlive the RPC that started them. Inside an RPC, `ctx.signal` and `ctx.lifecycle`
   * resolve to that call (docs/STUDIO_CTX.md: callbacks inherit the call's async context), and the host aborts
   * the call signal and runs call-scoped disposers the moment the RPC returns — measured on the real host, a
   * .docx import was aborted ~0 ms after doc.import_file returned. So the plugin-lifetime signal and the one
   * cleanup hook are taken here, while apply() runs, and every import job hangs off them.
   */
  const pluginSignal = ctx.signal
  const importAbort = new AbortController()
  const importJobs = new Set()
  const stopImports = () => { if (!importAbort.signal.aborted) importAbort.abort(new Error('插件已卸载')) }
  if (pluginSignal?.aborted) stopImports()
  else pluginSignal?.addEventListener?.('abort', stopImports, { once: true })
  // Dispose aborts running conversions and lets the host wait for their temp-dir cleanup.
  ctx.lifecycle?.add?.(() => {
    pluginSignal?.removeEventListener?.('abort', stopImports)
    stopImports()
    return importJobs.size ? Promise.allSettled([...importJobs]).then(() => undefined) : undefined
  })
  const emit = (run, type, data) => {
    try { validateModel(contract, contract.events[type].model, data); run.messages?.emit(type, data, { audience: 'plugin' }) } catch (error) { ctx.log?.warn?.(`emit ${type} failed: ${error.message}`) }
  }
  const metaOut = value => validateModel(contract, 'docMeta', value)
  /**
   * #21 每篇稿本轮实际使用的角色与模型（chat.prepare 的 by；改用备用模型时页面再报一次）。只在内存里：
   * propose_changes 用它给修改记 by；宿主重载后丢失，此时退回助手自报的 model（proposeChangesInput.model）。
   */
  const activeBy = new Map()
  /** #25 核实会话本次运行的角色与模型（verify.start 时页面报的；submit_review 据此给清单记 by）。只在内存里。 */
  const verifyBy = new Map()
  /** 某稿某角色的生效值（全局 roles.yaml → 文体预设 preset.yaml 的 roles（#23，含继承）→ 本稿 overrides.roles → 仅本次）。 */
  const roleOf = async (repo, rawMeta, roleId, oneShot = null) => {
    const roles = await loadRoles(repo)
    const preset = await presetForDoc(repo, String(rawMeta?.preset || BLANK_ID))
    const out = resolveRole(roleId, { rolesFile: roles.roles, presetRoles: preset.roles, docOverrides: docRoleOverrides(rawMeta), oneShot })
    out.problems = [...roles.problems.filter(p => p.includes(`「${ROLE_LABEL[roleId]}」`) || p.startsWith('roles.yaml')), ...out.problems].slice(0, 50)
    return validateModel(contract, 'roleResolved', out)
  }
  const roleNote = async (repo, role) => {
    try { return (await readText(`${repo.root}/${role.instructions}`, 'utf8')).replace(/^#.*\n+/, '').trim().slice(0, 2000) } catch { return '' }
  }
  const rolesOut = (repo, roles, extra = {}) => validateModel(contract, 'rolesOutput', { roles: rolesTable(roles), problems: roles.problems.slice(0, 50), path: `${repo.root}/${ROLES_FILE}`, created: Boolean(extra.created), commit: extra.commit || '' })
  /**
   * #14: does the host still have this session? `gone` only on an HTTP 404 from sessions.get (the host
   * rejects with `status`); any other failure is `unknown` and the binding is left alone.
   */
  const probeSession = async (run, sessionId) => {
    const sessions = run?.host?.sessions
    if (typeof sessions?.get !== 'function') return { state: 'unknown' }
    try {
      const res = await sessions.get(sessionId)
      const session = res?.session || res
      return { state: 'alive', archived: Number(session?.is_archived) === 1 || session?.is_archived === true || session?.archived === true }
    } catch (error) {
      if (error?.status === 404) return { state: 'gone' }
      ctx.log?.warn?.(`session probe ${sessionId} failed: ${String(error?.message || error).slice(0, 300)}`)
      return { state: 'unknown' }
    }
  }
  const archiveSession = async (run, sessionId, docId) => {
    try {
      await run.host.sessions.archive(sessionId, true)
      return true
    } catch (error) {
      ctx.log?.warn?.(`archive session ${sessionId} for ${docId} failed: ${String(error?.message || error).slice(0, 300)}`)
      return false
    }
  }
  const rpc = (name, handler) => registerRpc(ctx, contract, name, async (input, run) => {
    try { return await handler(input, run) } catch (error) {
      if (error instanceof DeskError) throw error
      if (error instanceof PresetError) throw new DeskError(error.code, error.message)
      throw new Error(String(error.message || error).slice(0, 2000))
    }
  })

  rpc('doc.list', input => repoFor().list(input))
  rpc('doc.create', async (input, run) => {
    if (input.start_mode === 'import' && !input.import_markdown) throw new DeskError('invalid_input', '导入需要 import_markdown')
    const result = await repoFor().create(input)
    const doc = await repoFor().get(result.id)
    touchDoc(repoFor(), result.id)
    emit(run, 'doc.updated', { doc_id: result.id, body_hash: doc.body_hash, reason: 'create' })
    return result
  })
  rpc('doc.get', async (input, run) => {
    const doc = await repoFor().get(input.id)
    // #14: a binding to a session deleted in Studio is cleared here, so the chat column opens empty instead
    // of failing to read the history; the next chat.prepare creates a new (archived) session.
    if (doc.meta.session_id && (await probeSession(run, doc.meta.session_id)).state === 'gone') {
      doc.meta = await repoFor().unbindSession(input.id, doc.meta.session_id)
    }
    doc.meta = metaOut(doc.meta)
    doc.pending_changes.forEach(r => validateModel(contract, 'changeRound', r))
    return doc
  })
  rpc('doc.save', async (input, run) => {
    const out = await repoFor().save(input.id, input.body, input.base_hash)
    if (out.status === 'saved') touchDoc(repoFor(), input.id)
    if (out.status === 'saved') emit(run, 'doc.updated', { doc_id: input.id, body_hash: out.body_hash, reason: 'save' })
    return out
  })
  rpc('doc.history', input => repoFor().history(input.id))
  // #28 改标题：只改 meta.yaml 的 title（ID / 目录不变）；改了才提交、才通知页面并排队更新稿库索引（检索结果显示新标题）。
  rpc('doc.rename', async (input, run) => {
    const repo = repoFor()
    const out = await repo.rename(input.id, input.title)
    out.meta = metaOut(out.meta)
    if (out.status === 'renamed') {
      touchDoc(repo, input.id)
      emit(run, 'doc.updated', { doc_id: input.id, body_hash: out.meta.body_hash, reason: 'rename' })
    }
    return out
  })
  /**
   * #25 闸门（设计 §8、§9.2 doc.set_stage「不满足闸门时返回缺哪一道」）：在写锁里按当前正文哈希判定，
   * 文体预设标为 required 的闸作废或没过就拒绝跳转，文案写明缺哪一道。
   */
  const gateCheck = repo => async (meta, body, to) => {
    const missing = missingGates(to, gateView(meta, sha256(body)), await requiredGates(repo, meta.preset))
    return missing.length ? missingText(to, missing) : ''
  }
  rpc('doc.set_stage', async (input, run) => {
    const repo = repoFor()
    const out = await repo.setStage(input.id, input.to, { gateCheck: gateCheck(repo) })
    out.meta = metaOut(out.meta)
    emit(run, 'doc.updated', { doc_id: input.id, body_hash: out.meta.body_hash, reason: 'stage' })
    return out
  })
  rpc('doc.freeze', async (input, run) => {
    const repo = repoFor()
    const out = await repo.freeze(input.id, { gateCheck: gateCheck(repo) })
    touchDoc(repo, input.id)
    out.meta = metaOut(out.meta)
    emit(run, 'doc.updated', { doc_id: input.id, body_hash: out.meta.body_hash, reason: 'freeze' })
    return out
  })
  rpc('doc.fork', async (input, run) => {
    const out = await repoFor().fork(input.id, input.title)
    const doc = await repoFor().get(out.id)
    touchDoc(repoFor(), out.id)
    emit(run, 'doc.updated', { doc_id: out.id, body_hash: doc.body_hash, reason: 'fork' })
    return out
  })
  rpc('doc.attach', async input => {
    const buffer = Buffer.from(input.media_base64, 'base64')
    return repoFor().attach(input.id, input.name, buffer, { convert: convert(ctx.signal) })
  })
  // 正文配图：存进该稿 assets/、列出、读回给稿纸显示（出件脚本本来就认 assets/ 下的图片）。
  rpc('asset.add', async input => repoFor().addAsset(input.id, input.name, Buffer.from(input.media_base64, 'base64')))
  rpc('asset.list', async input => ({ assets: await repoFor().listAssets(input.id) }))
  rpc('asset.get', input => repoFor().readAsset(input.id, input.path))
  rpc('change.list', async input => {
    const rounds = await repoFor().rounds(input.id)
    return { rounds: input.round ? rounds.filter(r => r.round === input.round) : rounds }
  })
  rpc('change.decide', async (input, run) => {
    if (!input.item_ids.length) throw new DeskError('invalid_input', '至少选择一条修改')
    const out = await repoFor().decide(input.id, input.round, input.item_ids, input.decision)
    if (out.items.some(i => i.status === 'accepted')) touchDoc(repoFor(), input.id)
    out.items.forEach(i => validateModel(contract, 'changeItem', i))
    emit(run, 'doc.updated', { doc_id: input.id, body_hash: out.body_hash, reason: input.decision === 'reject' ? 'reject' : 'accept' })
    return out
  })
  /**
   * #45 无工具模式：页面把助手回复里 ```gongwen-changes 代码块解析出的条目交上来，落成一轮 pending 修改（R1：不写正文）。
   * 只走 gatedPropose（= propose_changes 工具同一段闸门与 repo.propose）：冻结 / 核实 → stage_forbidden，角色只读 → role_forbidden，
   * base_hash（chat.prepare 回的 body_hash）不符 → stale_base，原文找不到 / 不唯一 → anchor_not_found / anchor_ambiguous，润色拦截照旧。
   * 被拒不抛错，返回 ok=false + 给人看的 message（以 REFUSAL_MARK 开头），页面原样显示。
   */
  rpc('change.adopt', async (input, run) => {
    const repo = repoFor()
    const { meta } = await repo.get(input.id)
    if (!input.items.length) return { ok: false, error: 'invalid_input', message: '没有收到任何修改条目，未提交。' }
    const r = await gatedPropose(repo, input.id, meta, { base_hash: input.base_hash, items: input.items, via: 'no_tools' })
    if (r.error) {
      const out = { ok: false, error: r.error, message: r.message }
      if (r.stage) out.stage = r.stage
      if (r.body_hash) out.body_hash = r.body_hash
      if (r.problems) out.problems = r.problems
      return out
    }
    emit(run, 'changes.added', { doc_id: input.id, round: r.round, count: r.count })
    const round = (await repo.rounds(input.id)).find(x => x.round === r.round)
    const items = (round?.items || []).map(i => validateModel(contract, 'changeItem', i))
    const note = r.blocked.length ? `其中 ${r.blocked.length} 条被自动校验拦截、不能接受。` : ''
    return { ok: true, round: r.round, count: r.count, commit: r.commit, blocked: r.blocked, items, message: `已按无工具模式落成第 ${r.round} 轮修改，共 ${r.count} 条，在修改条上逐条接受或拒绝。正文尚未改变。${note}` }
  })
  // ---------- #22 换模型重写 + 用量与采纳 ----------
  /**
   * 页面已用另一个模型（宿主 models.respond，一次性非流式）把一段重写好；这里只做闸门与落库（R1：不写正文）。
   * check=true 时只问「能不能重写、这段还对得上吗」，页面在调模型之前先问一次。闸门按服务端稿件阶段 + 当前角色权限判定。
   */
  /**
   * #25 润色拦截函数的唯一出处：propose_changes 与 change.rewrite_with 都从这里取（设计 §8.3 第 1 条）。
   * 只在润色阶段读口径库；polishGuard 本身还带内置「本单位自称」组（check-core.mjs nameGroups）。
   */
  const polishGuardFor = async (repo, stage) => {
    const lexicon = stage === 'polish' ? (await readLexicon(repo)).names : []
    return (quote, after) => polishGuard(quote, after, { lexicon })
  }
  rpc('change.rewrite_with', async (input, run) => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    const doc = repo.view(raw, input.id)
    const roleId = roleForStage(doc.stage)
    // 冻结/核实由阶段闸门给出；只有阶段允许提修改时角色权限才有意义（与 propose_changes 同口径）。
    const role = PROPOSE_STAGES.includes(doc.stage) ? await roleOf(repo, raw, roleId) : null
    const check = Boolean(input.check)
    if (!check && !input.model?.model) throw new DeskError('invalid_input', '落成修改要写明新版出自哪个模型')
    const byModel = check ? null : { role: roleId, agent: REWRITE_AGENT, provider: String(input.model.provider || ''), model: String(input.model.model) }
    const out = await repo.proposeRewrite(input.id, {
      para: input.para, quote: input.quote, after: input.after ?? '', byModel, check,
      permission: role ? role.permission : 'propose', roleLabel: role?.label || '',
      guard: check ? null : await polishGuardFor(repo, doc.stage),
    })
    if (out.round) emit(run, 'changes.added', { doc_id: input.id, round: out.round, count: 1 })
    return { ...out, role: roleId }
  })
  rpc('usage.stats', () => repoFor().usage())
  // ---------- #21 角色与模型分工 ----------
  rpc('roles.get', async () => {
    const repo = repoFor()
    const roles = await loadRoles(repo)
    return rolesOut(repo, roles, { created: roles.created, commit: roles.commit })
  })
  rpc('roles.save', async input => {
    if (!input.roles.length) throw new DeskError('invalid_input', '没有要保存的角色')
    const repo = repoFor()
    const saved = await saveRoles(repo, input.roles, { DeskError })
    return rolesOut(repo, saved, { commit: saved.commit })
  })
  rpc('role.resolve', async input => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    const doc = repo.view(raw, input.id)
    return roleOf(repo, raw, input.role || roleForStage(doc.stage), input.oneshot || null)
  })
  rpc('role.override', async input => {
    const repo = repoFor()
    let value = null
    if (!input.clear) {
      value = {}
      if (input.agent) value.agent = input.agent
      if (input.model) {
        if (!input.model.provider || !input.model.model) throw new DeskError('invalid_input', '「本稿都用」要给出完整的模型（提供商与模型名）')
        value.model = { provider: input.model.provider, model: input.model.model, reasoning_effort: input.model.reasoning_effort }
      }
      if (input.fallback && input.fallback.provider && input.fallback.model) value.fallback = { ...input.fallback }
      if (!Object.keys(value).length) throw new DeskError('invalid_input', '没有要写入本稿的角色设置')
    }
    const { commit } = await repo.setRoleOverride(input.id, input.role, value)
    const role = await roleOf(repo, await repo.readMeta(input.id), input.role)
    return { role, commit }
  })

  // ---------- #24 知识底座：数据源、本地索引、MCP 知识库 ----------
  /** 插件私有目录（索引库与令牌放这里，不放稿件仓库）；单测经 options.dataDir 注入。没有时本地索引与令牌不可用，如实报。 */
  const dataDir = options.dataDir ?? ctx.paths?.dataDir ?? ''
  const secrets = new SecretStore(dataDir)
  const indexFor = src => {
    if (!dataDir) return null
    if (!indexes.has(src.id)) indexes.set(src.id, new LocalIndex(join(dataDir, 'index', `${src.id}.sqlite`)))
    return indexes.get(src.id)
  }
  /**
   * MCP 知识库客户端：端点在 sources.yaml，令牌在插件私有目录；任何一样缺都抛「未配置」。令牌只进请求头。
   * 按数据源 ID 缓存（握手只做一次）；端点或令牌变了（键是端点 + 令牌的 SHA-256，不存令牌原文）就换新客户端，source.save 后整体清空。
   */
  const zzkFor = async src => {
    if (!src.url) throw new DeskError('unavailable', '没有填端点地址（设置页「数据源」）')
    const generic = src.mcp_preset === 'generic'
    const token = await secrets.get(src.id)
    // #59 通用 MCP 端点可以不要令牌（本机 / 内网自部署常见）；weknora 接法照旧必须有令牌。
    if (!token && !generic) throw new DeskError('unavailable', '没有配置令牌（设置页「数据源」）')
    if (generic && !src.tool_name) throw new DeskError('unavailable', '还没有绑定检索工具（设置页「数据源」先探测工具，再选一个只读检索工具）')
    const bind = generic ? JSON.stringify([src.tool_name, src.query_param, src.limit_param, src.extra_args]) : ''
    const key = createHash('sha256').update(`${src.url}\u0000${token}\u0000${bind}`).digest('hex')
    const hit = zzkClients.get(src.id)
    if (hit?.key === key) return hit.client
    const base = { url: src.url, token, timeoutMs: ZZK_TIMEOUT_MS, ...(options.fetch ? { fetch: options.fetch } : {}) }
    const client = generic ? new GenericMcpClient({ ...base, toolName: src.tool_name, queryParam: src.query_param, limitParam: src.limit_param, extraArgs: src.extra_args }) : new McpReadClient(base)
    zzkClients.set(src.id, { key, client })
    return client
  }
  /**
   * #59 HTTP 知识库客户端：服务地址在 sources.yaml，API Key 在插件私有目录（SecretStore）。三家模板必须有 Key；通用 REST 可以不要。
   * 无状态，每次现建（不缓存，Key 不进任何键）。
   */
  const httpFor = async src => {
    if (!src.url) throw new DeskError('unavailable', '没有填服务地址（设置页「数据源」）')
    const apiKey = await secrets.get(src.id)
    if (!apiKey && src.provider !== 'custom') throw new DeskError('unavailable', `没有配置 ${HTTP_PROVIDER_LABEL[src.provider] || ''} API Key（设置页「数据源」）`)
    if (src.provider !== 'custom' && !(src.dataset_ids || []).length) throw new DeskError('unavailable', '没有填知识库 ID（dataset_ids）')
    return new HttpKbClient({ src, apiKey, timeoutMs: HTTP_TIMEOUT_MS, ...(options.fetch ? { fetch: options.fetch } : {}) })
  }
  const entryOut = e => validateModel(contract, 'materialEntry', {
    type: e.type, ...(e.title ? { title: String(e.title).slice(0, 300) } : {}), ...(e.path ? { path: String(e.path).slice(0, 1000) } : {}),
    locator: String(e.locator || '').slice(0, 200), quote: String(e.quote || '').slice(0, 300), mode: String(e.mode || '').slice(0, 40),
    ...(e.heading ? { heading: String(e.heading).slice(0, 120) } : {}), ...(e.source_id ? { source_id: e.source_id } : {}),
  })

  // ---------- #23 文体预设与上下文包 ----------
  /**
   * 上下文包：chat.prepare 与 context.preview 同出这一个函数（面板与运行指令不会是两套）。
   * #24 起草 / 润色（可提修改的阶段）运行前按数据源顺序检索资料；record=true（chat.prepare）时把实际带入的条目写进本稿 sources.yaml。
   */
  const contextPack = async (repo, raw, meta, role, off = [], { query = '', record = false, skip = false, signal, noTools = false } = {}) => {
    const preset = await presetForDoc(repo, meta.preset)
    // #45 无工具模式：正文随指令下发（读稿工具同一口径），body_hash 回给页面，change.adopt 时原样带回比对。
    const body = noTools ? await repo.readBody(meta.id) : ''
    // 插图规则带上本稿 assets/ 里现有的图片（读不到目录就当没有，不耽误发送）。
    const images = (await repo.listAssets(meta.id).catch(() => [])).map(a => a.path)
    const base = chatInstructions(meta, { label: role.label, permission: role.permission, note: await roleNote(repo, role) }, noTools ? { noTools: { body }, images } : { images })
    let materials = null
    let materialsNote = ''
    let terms = []
    if (skip) materialsNote = '备用模型重试只更新本轮模型：沿用第一次拼好的指令，不重新检索资料'
    else if (PROPOSE_STAGES.includes(meta.stage)) {
      const { sources } = await loadSources(repo)
      const got = await gatherMaterials({ repo, docId: meta.id, sources, queryText: [query, meta.title, meta.project, meta.brief].filter(Boolean).join(' '), indexFor, zzkFor, httpFor, signal, log: ctx.log,
        ...(options.materialsDeadlineMs ? { deadlineMs: options.materialsDeadlineMs } : {}), ...(options.prefetchMs ? { prefetchMs: options.prefetchMs } : {}) })
      materials = got.blocks
      terms = got.terms
    } else materialsNote = `当前阶段（${meta.stage}）不自动检索资料：只在起草、润色运行前按数据源检索`
    // #45 无工具模式下「可用检索工具」块与「本轮没有工具」矛盾：本次不带入（面板里显示为未带入）。
    const offNow = noTools ? [...off, 'tools'] : off
    const pack = buildContextPack({ base, preset, sampleTexts: await sampleTexts(repo, preset), doc: { title: meta.title, project: meta.project, brief: meta.brief }, off: offNow, materials, materialsNote })
    const items = pack.items.map(i => validateModel(contract, 'contextItem', {
      id: i.id, kind: i.kind, label: i.label, source: i.source.slice(0, 300), chars: i.chars, preview: i.preview, enabled: i.enabled,
      ...(i.locked ? { locked: true } : {}), ...(i.placeholder ? { placeholder: true } : {}), ...(i.note ? { note: i.note.slice(0, 300) } : {}), text: i.text,
      ...(i.status ? { status: i.status } : {}), ...(i.entries ? { entries: i.entries.map(entryOut) } : {}),
    }))
    let recorded = null
    if (record) {
      // 只记这一次真的拼进运行指令的条目（被临时取消、被截掉的不记）。
      const used = pack.items.filter(i => i.kind === 'materials' && i.enabled && i.entries?.length).flatMap(i => i.entries)
      recorded = await recordDocSources(repo, meta.id, used, { validate: r => validateModel(contract, 'sourceRecord', r) })
      if (recorded.problem) ctx.log?.warn?.(`${recorded.problem}：${meta.id}`)
    }
    return { instructions: pack.instructions, items, terms, recorded, preset: { id: preset.id, name: preset.name, problems: preset.problems.slice(0, 20) }, ...(noTools ? { bodyHash: sha256(body), noToolsTurn: base } : {}) }
  }
  const presetView = async (repo, lib, id) => {
    const own = lib.all.get(id)
    if (!own) throw new DeskError('not_found', `找不到文体预设「${id}」`)
    let resolved
    try { resolved = resolveIn(lib, id) } catch (error) { throw new DeskError(error.code, error.message) }
    const strip = list => list.map(({ from, ...rest }) => (from ? { ...rest, from } : rest))
    return validateModel(contract, 'presetGetOutput', {
      preset: { id, name: own.name, extends: own.extends, skeleton: own.skeleton, rules: own.rules, title_patterns: own.title_patterns, measured: own.style.measured, params_ref: own.style.params_ref, samples: own.samples, sample_policy: own.sample_policy, roles: own.roles },
      resolved: { layers: resolved.layers, skeleton: strip(resolved.skeleton), rules: strip(resolved.rules), title_patterns: strip(resolved.title_patterns), measured: resolved.style.measured, roles: resolved.roles, fields: resolved.fields, samples: resolved.samples },
      samples: await presetSamples(repo, id, own),
      baseline: await readBaseline(repo, id),
      problems: [...(lib.problems.get(id) || []), ...resolved.problems].slice(0, 50),
      path: `${repo.root}/${PRESETS_DIR}/${id}/${PRESET_FILE}`,
    })
  }
  rpc('preset.list', async () => {
    const repo = repoFor()
    const lib = await loadPresetLib(repo)
    const items = [...lib.all.values()].sort((a, b) => Number(b.id === BLANK_ID) - Number(a.id === BLANK_ID) || a.name.localeCompare(b.name, 'zh-CN')).map(p => {
      let problems = [...(lib.problems.get(p.id) || [])]
      try { problems.push(...resolveIn(lib, p.id).problems) } catch (error) { problems.push(error.message) }
      return { id: p.id, name: p.name, extends: p.extends, samples: p.samples.length, skeleton: p.skeleton.length, rules: p.rules.length, problems: problems.slice(0, 20) }
    })
    return { items, root: repo.root, created: lib.created, commit: lib.commit || '' }
  })
  rpc('preset.get', async input => {
    const repo = repoFor()
    return presetView(repo, await loadPresetLib(repo), input.id)
  })
  rpc('preset.save', async input => {
    const repo = repoFor()
    return savePreset(repo, input)
  })
  rpc('preset.remove', input => removePreset(repoFor(), input.id))
  /** 范文入库：办公文档转换慢，走后台任务（task.get / task.done，kind=samples），挂插件级 importAbort，不挂调用级 ctx.signal。 */
  rpc('preset.add_samples', async (input, run) => {
    const repo = repoFor()
    checkId(input.id)
    const lib = await loadPresetLib(repo)
    if (!lib.all.has(input.id)) throw new DeskError('not_found', `找不到文体预设「${input.id}」`)
    const files = input.files.map(f => ({ name: f.name, buffer: Buffer.from(f.data_base64, 'base64') }))
    sweepTasks()
    const task = randomBytes(8).toString('hex')
    const state = { task, state: 'running', doc_id: '', error: '', kind: 'samples' }
    tasks.set(task, { state, finishedAt: 0 })
    const signal = importAbort.signal
    const job = (async () => {
      try {
        if (signal.aborted) throw new Error('范文入库已中止')
        const out = await addSamples(repo, input.id, files, { signal, convert: convert(signal) })
        const result = { preset_id: input.id, commit: out.commit, added: out.added.map(a => ({ name: a.name.slice(0, 200), path: a.path, origin: a.origin, stats: a.stats })), errors: out.errors.map(e => ({ name: String(e.name).slice(0, 200), error: String(e.error).slice(0, 500) })) }
        if (!out.added.length) Object.assign(state, { state: 'failed', error: `没有范文入库：${result.errors.map(e => `${e.name}：${e.error}`).join('；')}`.slice(0, 2000), samples: validateModel(contract, 'samplesResult', result) })
        else Object.assign(state, { state: 'done', samples: validateModel(contract, 'samplesResult', result) })
      } catch (error) {
        const message = signal.aborted ? '范文入库已中止' : String(error?.message || error)
        Object.assign(state, { state: 'failed', error: message.slice(0, 2000) })
      } finally {
        const entry = tasks.get(task)
        if (entry) entry.finishedAt = Date.now()
      }
      if (!signal.aborted) emit(run, 'task.done', { task, state: state.state, doc_id: '', error: state.error, kind: 'samples' })
    })()
    importJobs.add(job)
    job.finally(() => importJobs.delete(job))
    return { task }
  })
  /**
   * 提取准备：后端没有宿主 host，模型调用在页面（ctx.host.models.respond）。这里给出分好块、按段编号的范文与 extract 角色的生效模型，
   * 页面逐块调模型、按依据核对原文、与 preset.yaml 现值和上次提取结果比出差异，人确认后用 preset.save 落盘。
   */
  rpc('preset.extract', async input => {
    const repo = repoFor()
    const lib = await loadPresetLib(repo)
    if (!lib.all.has(input.id)) throw new DeskError('not_found', `找不到文体预设「${input.id}」`)
    const resolved = resolveIn(lib, input.id)
    const { chunks, skipped } = await extractChunks(repo, input.id, resolved)
    const roles = await loadRoles(repo)
    const role = resolveRole('extract', { rolesFile: roles.roles, presetRoles: resolved.roles })
    role.problems = role.problems.slice(0, 50)
    return { id: input.id, name: resolved.name, chunks, skipped, role: validateModel(contract, 'roleResolved', role) }
  })
  /** #65 只读预览单篇已入库范文正文与统计。 */
  rpc('preset.sample_read', async input => {
    try { return await readSample(repoFor(), input.id, input.path) } catch (error) {
      if (error instanceof DeskError || error instanceof PresetError) throw error
      throw new DeskError('internal_error', humanError(error, '读取范文失败（出错原因已记入插件日志）', ctx.log))
    }
  })
  /** #65 删除单篇已入库范文并同步清理统计与关联原件、重算 style.measured、一次 Git 提交。 */
  rpc('preset.sample_remove', async input => {
    try { return await removeSample(repoFor(), input.id, input.path) } catch (error) {
      if (error instanceof DeskError || error instanceof PresetError) throw error
      throw new DeskError('internal_error', humanError(error, '删除范文失败（出错原因已记入插件日志）', ctx.log))
    }
  })
  /** 「引用内容」面板：本稿当前角色的上下文包（与 chat.prepare 拼进运行指令的是同一份）；off = 临时取消的块，不写文件。 */
  rpc('context.preview', async input => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    const meta = repo.view(raw, input.id)
    const role = await roleOf(repo, raw, input.role || roleForStage(meta.stage))
    // #45 no_tools：面板与这一轮无工具模式的运行指令同一份（角色块里带正文）。
    const pack = await contextPack(repo, raw, meta, role, input.off || [], { query: input.query || '', signal: ctx.signal, noTools: Boolean(input.no_tools) })
    return { items: pack.items, chars: pack.instructions.length, preset: pack.preset, role: role.role }
  })

  // ---------- #24 数据源 RPC（设计 §9.2 source.list / save / test / reindex） ----------
  const sourceView = async src => {
    const out = { id: src.id, type: src.type, name: src.name, enabled: src.enabled }
    if (src.type === 'fts') {
      Object.assign(out, { roots: src.roots, include: src.include, exclude: src.exclude, roots_status: await countRoots(src.roots, src.include, { signal: ctx.signal, exclude: src.exclude }) })
      const idx = indexFor(src)
      if (idx) {
        try { const st = await idx.status(); out.index = { files: st.files, segs: st.segs, built_at: st.built_at, running: idx.busy } }
        catch (error) { out.index = { files: 0, segs: 0, built_at: '', running: idx.busy, error: humanError(error, '索引库读取出错（可能已损坏，点「重建索引」；详情见插件日志）', ctx.log) } }
      }
    }
    if (src.type === 'mcp') {
      Object.assign(out, { url: src.url, mode: src.mode, wiki: src.wiki, exclude: src.exclude, token_set: await secrets.has(src.id), mcp_preset: src.mcp_preset || 'weknora' })
      if (src.mcp_preset === 'generic') Object.assign(out, { tool_name: src.tool_name, query_param: src.query_param, limit_param: src.limit_param, extra_args: src.extra_args })
    }
    if (src.type === 'http-kb') {
      Object.assign(out, { provider: src.provider, url: src.url, dataset_ids: src.dataset_ids, top_k: src.top_k, exclude: src.exclude, token_set: await secrets.has(src.id) })
      if (src.provider === 'custom') Object.assign(out, { method: src.method, headers: src.headers, body_template: src.body_template, result_path: src.result_path, title_field: src.title_field, content_field: src.content_field, score_field: src.score_field })
    }
    return out
  }
  const sourcesOut = async (repo, loaded, commit = '') => validateModel(contract, 'sourceListOutput', {
    sources: await Promise.all(loaded.sources.map(sourceView)), problems: loaded.problems.slice(0, 50), path: `${repo.root}/${SOURCES_FILE}`,
    exists: loaded.exists, data_dir: Boolean(dataDir), commit,
  })
  rpc('source.list', async () => { const repo = repoFor(); return sourcesOut(repo, await loadSources(repo)) })
  rpc('source.save', async input => {
    const repo = repoFor()
    // 令牌先校验再写：只接受登记里存在的 MCP 数据源与 HTTP 知识库（#59）；写进插件私有目录，不进 sources.yaml。
    const mcpIds = input.sources.filter(s => SECRET_TYPES.includes(s.type)).map(s => s.id)
    for (const t of input.tokens || []) if (!mcpIds.includes(t.id)) throw new DeskError('invalid_input', `令牌只能配给 MCP 数据源或 HTTP 知识库，「${t.id}」不是`)
    if ((input.tokens || []).length && !dataDir) throw new DeskError('unavailable', '插件没有私有数据目录，令牌无处保存')
    const saved = await saveSources(repo, input.sources)
    for (const t of input.tokens || []) await secrets.set(t.id, t.token)
    for (const id of input.clear_tokens || []) await secrets.set(id, '')
    await secrets.prune(mcpIds)
    zzkClients.clear()
    return sourcesOut(repo, saved, saved.commit)
  })
  /** 「测试」：本地库真查一次、MCP 知识库真调 list_knowledge_bases + search_knowledge；失败如实返回 ok:false 与中文原因，不抛。 */
  rpc('source.test', async input => {
    const repo = repoFor()
    const { sources } = await loadSources(repo)
    const src = sources.find(s => s.id === input.id)
    if (!src) throw new DeskError('not_found', `数据源「${input.id}」没有登记（先保存再测试）`)
    const q = String(input.q || '').trim() || '工作'
    const t0 = Date.now()
    const fail = message => ({ ok: false, ms: Date.now() - t0, message: String(message).slice(0, 500), hits: [] })
    try {
      if (src.type === 'fts') {
        const idx = indexFor(src)
        if (!idx) return fail('插件没有私有数据目录，无法建索引')
        const st = await idx.status()
        if (!st.files) return fail('还没有建索引：先点「重建索引」')
        const r = await idx.search(q.split(/\s+/).filter(Boolean), { limit: 5, exclude: src.exclude })
        const hits = r.hits.map(h => entryOut({ type: 'local', path: h.path, locator: `第 ${h.line} 行${h.para ? `（第 ${h.para} 段）` : ''}`, heading: h.heading, quote: h.snippet, mode: r.mode, source_id: src.id }))
        return { ok: true, ms: Date.now() - t0, message: `索引 ${st.files} 个文件 / ${st.segs} 段；「${q}」按 ${r.mode === 'like' ? 'LIKE（两字词）' : r.mode === 'fts' ? 'FTS5 trigram' : 'FTS5 trigram + LIKE'} 命中 ${hits.length} 条（最多列 5 条）${r.excluded ? `；按排除规则略去 ${r.excluded} 条` : ''}`, mode: r.mode, hits }
      }
      if (src.type === 'mcp' && src.mcp_preset === 'generic') {
        // #59 通用 MCP：tools/list 核对绑定的工具过只读判定，再用它真查一次。
        const client = await zzkFor(src)
        const tools = await client.listTools({ signal: ctx.signal })
        const ms = Date.now() - t0
        const kept = filterExcluded(await client.search(q, { limit: src.exclude.length ? 6 : 3, signal: ctx.signal }), src.exclude)
        const hits = kept.list.slice(0, 3).map(e => entryOut({ type: 'zzk', title: e.title, locator: e.locator, quote: e.quote, mode: e.mode, source_id: src.id }))
        return { ok: true, ms, message: `已连通：端点提供 ${tools.length} 个工具，绑定的只读检索工具 ${src.tool_name}，tools/list 用时 ${ms} 毫秒；「${q}」命中 ${hits.length} 条${kept.excluded ? `；按排除规则略去 ${kept.excluded} 条` : ''}`, mode: 'mcp', hits }
      }
      if (src.type === 'http-kb') {
        const client = await httpFor(src)
        const kept = filterExcluded(await client.search(q, { limit: src.exclude.length ? 6 : 3, signal: ctx.signal }), src.exclude)
        const ms = Date.now() - t0
        const hits = kept.list.slice(0, 3).map(e => entryOut({ type: 'http', title: e.title, locator: e.locator, quote: e.quote, mode: e.mode, source_id: src.id }))
        return { ok: true, ms, message: `已连通 ${HTTP_PROVIDER_LABEL[src.provider]}：「${q}」命中 ${hits.length} 条，用时 ${ms} 毫秒${kept.excluded ? `；按排除规则略去 ${kept.excluded} 条` : ''}${hits.length ? '' : '（连通正常但没有命中：换个检索词，或核对知识库 ID）'}`, mode: src.provider, hits }
      }
      if (src.type === 'mcp') {
        const client = await zzkFor(src)
        const kbs = await client.listKnowledgeBases({ signal: ctx.signal })
        const ms = Date.now() - t0
        const kept = filterExcluded(await client.searchKnowledge(q, { mode: src.mode, limit: src.exclude.length ? 6 : 3, signal: ctx.signal }), src.exclude)
        const found = kept.list.slice(0, 3)
        const hits = found.map(e => entryOut({ type: 'zzk', title: e.title, locator: e.locator, quote: e.quote, mode: e.mode, source_id: src.id }))
        return { ok: true, ms, message: `已连通：${kbs.length} 个知识库（${kbs.map(k => k.name).join('、') || '无'}），list_knowledge_bases 用时 ${ms} 毫秒；「${q}」${src.mode} 检索命中 ${hits.length} 条${kept.excluded ? `；按排除规则略去 ${kept.excluded} 条` : ''}`, mode: src.mode, kbs: kbs.map(k => ({ id: k.id.slice(0, 100), name: k.name.slice(0, 200) })), hits }
      }
      return { ok: true, ms: 0, message: src.type === 'folder-of-doc' ? '本稿资料随每篇稿件（origin/、assets/），起草时逐行检索，无需测试' : src.type === 'preset-samples' ? '范文由文体预设管理（设置页「文体预设」）' : '联网检索本期只登记、不启用', hits: [] }
    } catch (error) { return fail(humanError(error, src.type === 'fts' ? '本地索引读取出错（索引库可能已损坏，点「重建索引」；详情见插件日志）' : '测试出错（详情见插件日志）', ctx.log)) }
  })
  /** 重建本地索引：后台任务（task.get / task.done，kind=reindex），挂插件级 importAbort，不挂调用级 ctx.signal。 */
  rpc('source.reindex', async (input, run) => {
    const repo = repoFor()
    const { sources } = await loadSources(repo)
    const src = sources.find(s => s.id === input.id)
    if (!src) throw new DeskError('not_found', `数据源「${input.id}」没有登记（先保存再建索引）`)
    if (src.type !== 'fts') throw new DeskError('invalid_input', `「${src.name}」不是本地文件库，不用建索引`)
    const idx = indexFor(src)
    if (!idx) throw new DeskError('unavailable', '插件没有私有数据目录，无法建索引')
    if (idx.busy) throw new DeskError('busy', '这个数据源正在重建索引，等它结束再试')
    sweepTasks()
    const task = randomBytes(8).toString('hex')
    const state = { task, state: 'running', doc_id: '', error: '', kind: 'reindex', progress: { done: 0, total: 0 } }
    tasks.set(task, { state, finishedAt: 0 })
    const signal = importAbort.signal
    const job = (async () => {
      try {
        const r = await idx.reindex({ roots: src.roots, include: src.include, exclude: src.exclude }, { signal, onProgress: p => { state.progress = { done: p.done, total: p.total } } })
        Object.assign(state, { state: 'done', reindex: validateModel(contract, 'reindexResult', { source_id: src.id, ...r, missing: r.missing.slice(0, 10), failures: r.failures.slice(0, 20) }) })
      } catch (error) {
        Object.assign(state, { state: 'failed', error: (signal.aborted ? '重建索引已中止' : humanError(error, '重建索引失败：索引库或文件读写出错（详情见插件日志）', ctx.log)).slice(0, 2000) })
      } finally {
        const entry = tasks.get(task)
        if (entry) entry.finishedAt = Date.now()
      }
      if (!signal.aborted) emit(run, 'task.done', { task, state: state.state, doc_id: '', error: state.error, kind: 'reindex' })
    })()
    importJobs.add(job)
    job.finally(() => importJobs.delete(job))
    return { task }
  })

  /**
   * #59 通用 MCP 探测：只发 initialize + tools/list（不调任何工具），列出每个工具能不能绑定（只读判定）与参数摘要，并给出建议绑定。
   * 入参给 id：用已保存的端点与令牌（input.url / input.token 给了就覆盖，便于保存前试新地址）；不给 id：必须给 url，token 可省。
   * 令牌只进请求头，不写盘、不回传；失败返回 ok:false 与中文原因，不抛。
   */
  rpc('source.mcp_discover', async input => {
    const t0 = Date.now()
    const fail = message => validateModel(contract, 'sourceMcpDiscoverOutput', { ok: false, ms: Date.now() - t0, message: String(message).slice(0, 500), tools: [] })
    let url = String(input.url || '').trim()
    let token = String(input.token || '').trim()
    if (input.id) {
      const { sources } = await loadSources(repoFor())
      const src = sources.find(s => s.id === input.id)
      if (!src) throw new DeskError('not_found', `数据源「${input.id}」没有登记（先保存，或直接给端点地址探测）`)
      if (src.type !== 'mcp') throw new DeskError('invalid_input', `「${src.name}」不是 MCP 数据源，不能探测工具`)
      url = url || src.url
      token = token || await secrets.get(src.id)
    }
    if (!url) return fail('没有端点地址：先填 MCP 端点地址再探测')
    if (!/^https?:\/\/[^\s]+$/i.test(url)) return fail('端点地址要以 http:// 或 https:// 开头')
    try {
      const client = new McpReadClient({ url, token, timeoutMs: ZZK_TIMEOUT_MS, ...(options.fetch ? { fetch: options.fetch } : {}) })
      const got = await discoverTools(client, { signal: ctx.signal })
      const ms = Date.now() - t0
      const usable = got.tools.filter(t => t.readonly).length
      return validateModel(contract, 'sourceMcpDiscoverOutput', {
        ok: true, ms, message: `已连通：端点提供 ${got.tools.length} 个工具，其中 ${usable} 个可作只读检索绑定、${got.tools.length - usable} 个已拦截；用时 ${ms} 毫秒${got.preset_hint === 'weknora' ? '。这是 WeKnora 端点，可直接用 weknora 接法' : ''}`,
        tools: got.tools.slice(0, 100), ...(got.suggested ? { suggested: got.suggested } : {}), preset_hint: got.preset_hint,
      })
    } catch (error) { return fail(humanError(error, '探测出错（详情见插件日志）', ctx.log)) }
  })

  /** #65 只读浏览本机可见文件夹与浅层匹配文档数预览，供本地文件库卡片点选路径。 */
  rpc('source.browse_dirs', async input => {
    try { return await browseDirs(input || {}, { signal: ctx.signal, ...(options.homeDir ? { home: options.homeDir } : {}) }) } catch (error) {
      if (error instanceof DeskError) throw error
      throw new DeskError('internal_error', humanError(error, '读取目录失败（出错原因已记入插件日志）', ctx.log))
    }
  })

  // ---------- #26 第 7/8 期：归档、稿库检索、设为范文、派生 PPT、排除规则 ----------
  /** #26 的 RPC：非 DeskError 一律换中文，原文进插件日志。 */
  const RPC26_LABEL = { 'doc.archive': '归档', 'doc.delete': '删除稿件', 'doc.search': '检索稿库', 'doc.reindex': '重建稿库索引', 'sample.from_doc': '设为范文', 'ppt.prepare': '准备逐页稿', 'ppt.save': '保存逐页稿', 'ppt.download': '取逐页稿', 'source.exclude': '加排除规则' }
  const rpc26 = (name, handler) => rpc(name, async (input, run) => {
    try { return await handler(input, run) } catch (error) {
      if (error instanceof DeskError) throw error
      if (error instanceof PresetError) throw new DeskError(error.code, error.message)
      throw new DeskError('internal_error', humanError(error, `${RPC26_LABEL[name] || '操作'}失败（出错原因已记入插件日志）`, ctx.log))
    }
  })
  /** 稿库索引：有插件私有目录时落盘（dataDir/docindex/<仓库根哈希>.sqlite），没有时只在内存里（仍能搜，重载后重建）。 */
  const docIndexFor = repo => {
    if (!docIndexes.has(repo.root)) docIndexes.set(repo.root, new DocIndex(dataDir ? docIndexFile(dataDir, repo.root) : ':memory:'))
    return docIndexes.get(repo.root)
  }
  /** 正文或阶段变了之后立即排队更新那一篇（失败只记日志，不影响保存本身；检索前的增量同步会补上）。 */
  // 不等结果：索引与全量同步共用一条队列，「重建索引」在大仓库上跑时（真机 4136 个文件 / 32 万段要两分多钟）
  // 若在这里 await，保存、定稿、归档都要排在它后面才返回。检索前还会增量同步一次，漏了也会补上。
  const touchDoc = (repo, id) => {
    const warn = error => ctx.log?.warn?.(`稿库索引更新失败 ${id}：${String(error?.message || error).slice(0, 300)}`)
    try { docIndexFor(repo).update(repo, id).catch(warn) } catch (error) { warn(error) }
  }
  rpc26('doc.archive', async (input, run) => {
    const repo = repoFor()
    const out = await repo.archive(input.id, { project: input.project })
    touchDoc(repo, input.id)
    out.meta = metaOut(out.meta)
    emit(run, 'doc.updated', { doc_id: input.id, body_hash: out.meta.body_hash, reason: 'archive' })
    return out
  })
  /**
   * #54 删除稿件：任何阶段都能删（只删该稿目录、一次提交，见 repo.remove）。删前把本稿绑过的宿主会话
   * （session_id、agent_sessions 各值、核实会话 verify_session_id）尽力归档，失败只记日志、不影响删除；
   * 删后立即排队把它从稿库索引里拿掉（检索前的增量同步也会兜底），并广播 doc.updated（reason=delete）让开着它的页面回空态。
   */
  const DELETE_ARCHIVE_WAIT_MS = 5000
  rpc26('doc.delete', async (input, run) => {
    const repo = repoFor()
    await repo.ensure()
    let raw
    try { raw = await repo.readMeta(input.id) } catch (error) {
      if (error instanceof DeskError && error.code === 'not_found') throw new DeskError('not_found', '这篇稿已经不在文稿库里')
      throw error
    }
    const sids = [...new Set([String(raw.session_id || ''), ...Object.values(agentSessions(raw)), String(raw.verify_session_id || '')].filter(Boolean))]
    if (typeof run?.host?.sessions?.archive === 'function') {
      await Promise.all(sids.map(sid => {
        let timer
        const wait = new Promise(resolve => { timer = setTimeout(() => { ctx.log?.warn?.(`archive session ${sid} for ${input.id} timed out`); resolve(false) }, DELETE_ARCHIVE_WAIT_MS) })
        return Promise.race([archiveSession(run, sid, input.id), wait]).finally(() => clearTimeout(timer))
      }))
    }
    const out = await repo.remove(input.id)
    touchDoc(repo, input.id)
    verifyBy.delete(input.id)
    emit(run, 'doc.updated', { doc_id: input.id, body_hash: '', reason: 'delete' })
    return { ok: true, id: out.id, title: out.title.slice(0, 200), commit: out.commit }
  })
  rpc26('doc.search', async input => {
    const repo = repoFor()
    await repo.ensure()
    const idx = docIndexFor(repo)
    const synced = await idx.sync(repo, { signal: importAbort.signal })
    const r = await idx.search(input.q, { limit: input.limit || 20, ...(input.stages?.length ? { stages: input.stages } : {}) })
    return { mode: r.mode, terms: r.terms, hits: r.hits.map(h => ({ ...h, title: h.title.slice(0, 200), project: h.project.slice(0, 200) })), docs: r.docs, indexed: { docs: (await idx.status()).docs, updated: synced.indexed, removed: synced.removed } }
  })
  rpc26('doc.reindex', async () => {
    const repo = repoFor()
    await repo.ensure()
    const r = await docIndexFor(repo).sync(repo, { full: true, signal: importAbort.signal })
    return { ...r, root: repo.root }
  })
  /** 设为范文：只读定稿正文（R1），作为 <稿名>.md 交给 addSamples；内容逐字相同的已在范文里就不重复入库。 */
  rpc26('sample.from_doc', async input => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    if (!isFrozenMeta(raw)) throw new DeskError('not_frozen', '只有已定稿（或已归档）的稿件才能设为范文：先定稿')
    const body = await repo.readBody(input.id)
    if (!body.trim()) throw new DeskError('invalid_input', '正文为空，不能设为范文')
    checkId(input.preset)
    const lib = await loadPresetLib(repo)
    if (!lib.all.has(input.preset)) throw new DeskError('not_found', `找不到文体预设「${input.preset}」`)
    const name = `${slugify(String(raw.title || input.id))}.md`
    const out = await addSamples(repo, input.preset, [{ name, buffer: Buffer.from(body, 'utf8') }], { dedupe: true, message: `设为范文（${input.id}）` })
    if (out.errors.length && !out.added.length && !out.duplicates.length) throw new DeskError('invalid_input', `没有设为范文：${out.errors.map(e => e.error).join('；')}`)
    return {
      preset_id: input.preset, preset_name: lib.all.get(input.preset).name, commit: out.commit,
      added: out.added.map(a => ({ path: a.path, chars: a.stats.chars })), already: out.duplicates.map(d => d.path).filter(Boolean),
      message: out.added.length ? `已设为「${lib.all.get(input.preset).name}」的范文：${out.added[0].path}，统计已重算` : `这篇已经在「${lib.all.get(input.preset).name}」的范文里（${out.duplicates[0]?.path || '内容相同'}），没有重复入库`,
    }
  })
  /** 文体的 PPT 规则：沿 extends 往上，第一层写了非空 ppt_rules 的为准（与其他列表字段不合并：PPT 规则是整套的）。 */
  const pptRulesFor = async (repo, presetId) => {
    let id = presetId || BLANK_ID
    const seen = new Set()
    while (id && !seen.has(id)) {
      seen.add(id)
      let raw = null
      try { raw = YAML.parse(await readRaw(join(repo.root, PRESET_ROOT, id, PRESET_FILE), 'utf8')) } catch { raw = null }
      if (!raw || typeof raw !== 'object') break
      const rules = normalizePptRules(raw.ppt_rules)
      if (rules.length) return { rules, from: id }
      id = typeof raw.extends === 'string' ? raw.extends : ''
    }
    return { rules: [], from: '' }
  }
  const frozenDoc = async (repo, id) => {
    const raw = await repo.readMeta(id)
    if (!isFrozenMeta(raw)) throw new DeskError('not_frozen', '逐页稿只从定稿派生：先定稿，再派生 PPT')
    const body = await repo.readBody(id)
    if (raw.body_hash && sha256(body) !== raw.body_hash) throw new DeskError('conflict', '定稿正文与冻结时的记录不一致，已拒绝派生；请检查稿件仓库')
    if (!body.trim()) throw new DeskError('invalid_input', '正文为空，没有可派生的内容')
    return { raw, body, meta: repo.view(raw, id) }
  }
  /** 派生 PPT 第一步：给页面分好块的提示词与 outline 角色的生效模型（模型调用只能在页面，ctx.host.models.respond）。 */
  rpc26('ppt.prepare', async input => {
    const repo = repoFor()
    const { raw, body, meta } = await frozenDoc(repo, input.id)
    const role = await roleOf(repo, raw, 'outline')
    const note = await roleNote(repo, role)
    const { rules, from } = await pptRulesFor(repo, meta.preset)
    const chunks = chunkSections(pptSections(body, meta.title))
    return {
      id: input.id, title: meta.title, body_hash: sha256(body), role, rules: rules.map(r => r.text), rules_from: from,
      chunks: chunks.map((secs, i) => ({ part: i + 1, sections: secs.map(s => s.title.slice(0, 100)), prompt: outlinePrompt({ title: meta.title, sections: secs, rules, roleNote: note, part: i + 1, parts: chunks.length }) })),
    }
  })
  /**
   * 派生 PPT 第二步：页面把各块的模型原文交回来；这里解析、逐页对回冻结稿事实（对不上的删掉并记明）、跑文体 PPT 规则，
   * 写 out/pages.yaml 与 out/逐页稿.md，只提交 out/（R1：正文不动；R5：冻结稿只读）。
   */
  rpc26('ppt.save', async input => {
    const repo = repoFor()
    const { body, meta } = await frozenDoc(repo, input.id)
    if (input.body_hash !== sha256(body)) throw new DeskError('stale_base', '定稿正文与准备逐页稿时不一致，请重新派生')
    let pages = []
    for (const text of input.outputs) {
      try { pages.push(...parseOutline(text)) } catch (error) { throw new DeskError('bad_output', `${error.message}（第 ${pages.length ? '后面' : '一'} 块）；请重新派生`) }
    }
    if (!pages.length) throw new DeskError('bad_output', '模型没有给出任何一页；请重新派生')
    const checked = factCheck(pages, body, { lexicon: (await readLexicon(repo)).names })
    if (!checked.pages.length) throw new DeskError('bad_output', `每一页都含正文里没有的事实，已全部删去（${checked.removed.slice(0, 3).map(r => r.reason).join('；')}）；请重新派生`)
    const { rules, from } = await pptRulesFor(repo, meta.preset)
    const checks = pptRuleChecks(checked.pages, rules)
    const generatedAt = new Date().toISOString()
    const model = { provider: String(input.model?.provider || ''), model: String(input.model?.model || '') }
    const doc = { id: input.id, title: meta.title, stage: meta.stage, frozen_commit: meta.frozen_commit }
    const outDir = join(repo.dirOf(input.id), 'out')
    const commit = await repo.exclusive(async () => {
      // #54 frozenDoc 是锁外读的：派生期间稿被删了，这里 readMeta 报 not_found，不用 mkdir 把已删的目录建回来。
      await repo.readMeta(input.id)
      await mkdirP(outDir, { recursive: true })
      const put = async (rel, text) => { const f = join(repo.dirOf(input.id), rel); const tmp = `${f}.tmp-${process.pid}-${Date.now()}`; await writeRawFile(tmp, text, 'utf8'); await renameFile(tmp, f) }
      await put(PPT_FILES.yaml, `# 公文写作台 · 逐页稿（由冻结稿派生，交 PPT Master）。不要手改：重新派生会覆盖。\n${YAML.stringify(pagesDoc({ doc, bodyHash: sha256(body), model, generatedAt, pages: checked.pages, removed: checked.removed, checks }))}`)
      await put(PPT_FILES.md, outlineMarkdown({ doc, pages: checked.pages, checks }))
      return repo.commit([`${repo.relOf(input.id)}/out`], `派生逐页稿：${meta.title}（${checked.pages.length} 页${checked.removed.some(r => r.field !== 'overflow') ? `，删去 ${checked.removed.filter(r => r.field !== 'overflow').length} 处正文外事实` : ''}${checked.removed.some(r => r.field === 'overflow') ? `，${checked.removed.find(r => r.field === 'overflow').reason}` : ''}）`)
    })
    return {
      pages: checked.pages, removed: checked.removed.slice(0, 100), checks, rules_from: from, commit, generated_at: generatedAt,
      files: { yaml: PPT_FILES.yaml, md: PPT_FILES.md }, paths: { yaml: join(repo.dirOf(input.id), PPT_FILES.yaml), md: join(repo.dirOf(input.id), PPT_FILES.md), dir: outDir },
    }
  })
  rpc26('ppt.download', async input => {
    const repo = repoFor()
    await repo.readMeta(input.id)
    const rel = input.which === 'yaml' ? PPT_FILES.yaml : PPT_FILES.md
    let data
    try { data = await readRaw(join(repo.dirOf(input.id), rel)) } catch { throw new DeskError('not_found', `${rel} 不存在，请先派生逐页稿`) }
    if (data.length > 1300000) throw new DeskError('too_large', `${rel} 超过下载上限，请到稿件目录取：${join(repo.dirOf(input.id), rel)}`)
    return { name: rel.slice(4), bytes: data.length, data_base64: data.toString('base64'), path: join(repo.dirOf(input.id), rel) }
  })
  /** 「不再从这个文件取」：给本地文件库 / MCP 知识库数据源加一条排除规则（已被现有规则命中的不重复加），写 sources.yaml 并提交。 */
  rpc26('source.exclude', async input => {
    const repo = repoFor()
    // 读登记、判重、写、提交全在 addExcludeRule 的写锁里：设置页同时保存的改动不会被锁外读到的旧副本盖掉；只改这一个数据源的 exclude 键。
    const r = await addExcludeRule(repo, input.id, src => {
      // 本地文件库的命中路径是绝对路径（家目录写作 ~）：换成相对所在根目录的路径再成规则。
      let path = String(input.path || '')
      if (src.type === 'fts' && path) {
        const abs = expandHome(path)
        for (const root of src.roots) { const rt = expandHome(root).replace(/\/+$/, ''); if (abs.startsWith(`${rt}/`)) { path = abs.slice(rt.length + 1); break } }
      }
      const rule = String(input.pattern || '').trim() || excludeRuleFor(path)
      return { rule, already: rule ? excludedBy(path || rule, src.exclude) : '' }
    })
    return { ...(await sourcesOut(repo, r.loaded, r.commit)), rule: r.rule, added: r.added }
  })

  // ---------- #25 核实与润色（设计 §5.2、§8、§13 建议一与二） ----------
  /** #25 的 RPC：非 DeskError（文件系统、Git、YAML 的英文原文）一律换成中文，原文进插件日志（#24 立的规矩）。 */
  const rpc25 = (name, handler) => rpc(name, async (input, run) => {
    try { return await handler(input, run) } catch (error) {
      if (error instanceof DeskError || error instanceof PresetError) throw error
      throw new DeskError('internal_error', humanError(error, `${RPC25_LABEL[name] || '操作'}失败（出错原因已记入插件日志）`, ctx.log))
    }
  })
  const isFrozenMeta = m => m.stage === 'frozen' || m.stage === 'archived'
  const clipIssue = x => ({ ...x, quote: String(x.quote).slice(0, 300), message: String(x.message).slice(0, 600), basis: String(x.basis).slice(0, 400) })
  /** 本稿 sources.yaml：{list, problem?}（读不出不当空表，如实报）。 */
  const docSources = async (repo, id) => {
    const file = join(repo.dirOf(id), 'sources.yaml')
    if (!existsSync(file)) return { list: [] }
    try { const v = YAML.parse(await readRaw(file, 'utf8')); if (v === null || v === undefined) return { list: [] }; return Array.isArray(v) ? { list: v.filter(x => x && typeof x === 'object' && !Array.isArray(x)) } : { list: [], problem: '本稿 sources.yaml 不是列表，没有用来源清单' } } catch { return { list: [], problem: '本稿 sources.yaml 无法解析，没有用来源清单' } }
  }
  const gatesOut = async (repo, raw, hash) => ({ gates: gateView(raw, hash), required: await requiredGates(repo, raw.preset) })
  rpc25('verify.start', async (input, run) => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    const meta = repo.view(raw, input.id)
    if (isFrozenMeta(meta)) throw new DeskError('frozen', `本稿已定稿，不再核实。${FROZEN_WAY_ON}`)
    const body = await repo.readBody(input.id)
    if (!body.trim()) throw new DeskError('invalid_input', '正文为空，没有可核实的内容')
    const role = await roleOf(repo, raw, 'verify')
    const agent = input.agent || role.agent
    // 独立会话：每次开核实都新建一条（不复用起草会话，也不复用上一次的核实会话）。
    const res = await run.host.sessions.create(sessionCreateInput(`${meta.title} · 核实`, agent))
    const sid = res?.session?.id || res?.id || res?.session_id || res?.data?.id
    if (!sid || typeof sid !== 'string') throw new DeskError('host_error', '宿主没有返回核实会话 ID')
    const archived = await archiveSession(run, sid, input.id)
    const token = randomBytes(16).toString('hex')
    const started = await repo.startVerify(input.id, sid, tokenHash(token))
    const by = normalizeBy(input.by)
    if (by) verifyBy.set(input.id, { ...by, role: 'verify', agent: by.agent || agent })
    else verifyBy.set(input.id, { role: 'verify', agent, provider: role.model.provider, model: role.model.model })
    const preset = await presetForDoc(repo, meta.preset)
    // #55 no_tools：页面已认定这个 Agent 拿不到写作台工具——正文随指令下发，清单写进回复的 gongwen-review 代码块（verify.submit_text）。
    const instructions = verifyInstructions({ meta, body, bodyHash: sha256(body), token, sources: (await docSources(repo, input.id)).list, ledger: await readLedger(repo, raw), rules: preset.rules,
      getTool: TOOL_NAMES.get, submitTool: TOOL_NAMES.review, searchTool: TOOL_NAMES.search, bookkeeping: HOST_BOOKKEEPING_TOOLS, ...(input.no_tools ? { noTools: true } : {}) })
    return { session_id: sid, agent, instructions, role: { ...role, permission: 'read' }, archived, stage: started.meta.stage, commit: started.commit, body_hash: sha256(body) }
  })
  /**
   * #55 无工具核实交清单：页面从核实会话的回复里抽出 gongwen-review 代码块（notools.mjs parseReviewReply）交到这里。
   * 只调与 submit_review 工具同一个 submitReview——同一份闸门（定稿 / 阶段 / 核实会话 / 核实令牌 / base_hash）与同一份落库，
   * 不另写判定；唯一差别是每条记 via: 'no_tools'。被拒时 ok=false、什么都不写（文案同工具，以 REVIEW_MARK 开头）。
   */
  rpc25('verify.submit_text', async (input, run) => {
    const repo = repoFor()
    const r = await submitReview(repo, input.id, { base_hash: input.base_hash, issues: input.issues, summary: input.summary || '', sessionId: input.session_id, by: verifyBy.get(input.id) || null, token: input.verify_token, via: 'no_tools' })
    if (r.error) return { ok: false, error: r.error, message: r.message, ...(r.body_hash ? { body_hash: r.body_hash } : {}) }
    emit(run, 'review.updated', { doc_id: input.id, round: r.round, count: r.count })
    return { ok: true, round: r.round, count: r.count, message: `已按无工具模式交上第 ${r.round} 份核实清单，共 ${r.count} 条问题，在「核实」里逐条处理。正文没有改动。` }
  })
  rpc25('verify.get', async input => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    const hash = sha256(await repo.readBody(input.id))
    const out = { rounds: (await readReviews(repo, input.id)).slice(-50), verify_session_id: String(raw.verify_session_id || ''), body_hash: hash, stage: String(raw.stage || 'draft'), ...(await gatesOut(repo, raw, hash)) }
    const last = await readCheck(repo, input.id)
    if (last) { try { out.check = validateModel(contract, 'verifyGetOutput', { ...out, check: last }).check } catch (error) { ctx.log?.warn?.(`review/check.yaml 不合契约，已忽略：${error.message}`) } }
    return out
  })
  rpc25('verify.ack', async input => {
    if (!input.issue_ids.length) throw new DeskError('invalid_input', '至少选一条')
    const status = input.status === 'open' ? 'open' : input.status
    return ackIssues(repoFor(), input.id, input.round, input.issue_ids, status)
  })
  rpc25('gate.pass', async input => {
    const repo = repoFor()
    const out = await passGate(repo, input.id, input.gate, { rounds: await repo.rounds(input.id) })
    return out
  })
  /** 自动校验：不经模型，后台任务（task.get，kind=check），挂插件级 importAbort。 */
  rpc25('check.run', async (input, run) => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    sweepTasks()
    const task = randomBytes(8).toString('hex')
    const state = { task, state: 'running', doc_id: input.id, error: '', kind: 'check' }
    tasks.set(task, { state, finishedAt: 0 })
    const signal = importAbort.signal
    const job = (async () => {
      try {
        if (signal.aborted) throw new Error('校验已中止')
        const body = await repo.readBody(input.id)
        const hash = sha256(body)
        const preset = await presetForDoc(repo, raw.preset)
        const ledger = await readLedger(repo, raw)
        const lex = await readLexicon(repo)
        const src = await docSources(repo, input.id)
        const r = runChecks(body, { ledger: ledger.items, ledgerFile: ledger.file, sources: src.list, lexicon: lex.names, rules: preset.rules })
        if (signal.aborted) throw new Error('校验已中止')
        const frozen = isFrozenMeta(raw)
        const result = {
          doc_id: input.id, body_hash: hash, checked_at: new Date().toISOString(), passed: r.passed, counts: r.counts,
          numbers: r.numbers.slice(0, 200).map(clipIssue), names: r.names.slice(0, 200).map(clipIssue), style: r.style.slice(0, 200).map(clipIssue), skipped: r.skipped.slice(0, 80),
          ledger_file: ledger.file, problems: [ledger.problem, src.problem, ...lex.problems].filter(Boolean).slice(0, 20), gate_written: !frozen, commit: '',
        }
        validateModel(contract, 'verifyGetOutput', { rounds: [], verify_session_id: '', body_hash: hash, stage: 'draft', gates: gateView({}, hash), required: { verify: false, polish: false, check: false }, check: result })
        // 冻结稿只算不写（R5）；否则结果写 review/check.yaml，并按结果写校验闸（与 check.yaml 同一次提交）。
        if (!frozen) {
          const g = await passGate(repo, input.id, 'check', { passed: r.passed, bodyHash: hash, beforeCommit: () => writeCheck(repo, input.id, { ...result, gate_written: true }) })
          result.commit = g.commit
        }
        Object.assign(state, { state: 'done', check: result })
      } catch (error) {
        Object.assign(state, { state: 'failed', error: (signal.aborted ? '校验已中止' : error instanceof DeskError ? String(error.message).replace(/^[a-z_]+: /, '') : humanError(error, '校验失败：读写稿件出错（详情见插件日志）', ctx.log)).slice(0, 2000) })
      } finally {
        const entry = tasks.get(task)
        if (entry) entry.finishedAt = Date.now()
      }
      if (!signal.aborted) emit(run, 'task.done', { task, state: state.state, doc_id: input.id, error: state.error, kind: 'check' })
    })()
    importJobs.add(job)
    job.finally(() => importJobs.delete(job))
    return { task }
  })
  /** 本轮修改对上一版：正文有变化的历史版本（新的在前，去重），默认取最近一个与当前不同的。 */
  rpc25('doc.diff', async input => {
    const repo = repoFor()
    const body = await repo.readBody(input.id)
    const rel = `${repo.relOf(input.id)}/draft.md`.split('\\').join('/')
    const log = (await repo.git(['log', '-n', '200', '--format=%H%x1f%cI%x1f%s', '--', rel])).split('\n').filter(Boolean)
    const versions = []
    const seen = new Set([sha256(body)])
    for (const line of log) {
      if (versions.length >= 30) break
      const [commit, at, note] = line.split('\x1f')
      let text
      try { text = await repo.git(['show', `${commit}:${rel}`]) } catch { continue }
      const h = sha256(text)
      if (seen.has(h)) continue
      seen.add(h)
      versions.push({ commit, at, note: String(note || '').slice(0, 500), text })
    }
    const pick = input.from ? versions.find(v => v.commit.startsWith(input.from)) : versions[0]
    if (input.from && !pick) throw new DeskError('not_found', `找不到旧版 ${String(input.from).slice(0, 12)}（只能选正文有变化的版本）`)
    const list = versions.map(({ text, ...v }) => v)
    if (!pick) return { from: '', from_at: '', from_note: '', to: 'working', blocks: [], stats: { changed: 0, added: 0, removed: 0 }, truncated: false, versions: list }
    const d = diffBlocks(pick.text, body)
    return { from: pick.commit, from_at: pick.at, from_note: pick.note, to: 'working', blocks: d.blocks.slice(0, 300).map(b => ({ ...b, before: b.before.slice(0, 20000), after: b.after.slice(0, 20000) })), stats: d.stats, truncated: d.blocks.length > 300, versions: list }
  })
  rpc25('verify.sources', async input => {
    const repo = repoFor()
    const body = await repo.readBody(input.id)
    const src = await docSources(repo, input.id)
    const m = matchSources(body, src.list)
    return { rows: m.rows.slice(0, 300).map(r => ({ ...r, quote: r.quote.slice(0, 300), detail: r.detail.slice(0, 300), source_id: r.source_id.slice(0, 20) })), unmatched: m.unmatched.slice(0, 300).map(x => x.slice(0, 20)), count: src.list.length, ...(src.problem ? { problem: src.problem } : {}) }
  })
  rpc25('ledger.get', async input => {
    const repo = repoFor()
    const l = await readLedger(repo, await repo.readMeta(input.id))
    return { file: l.file, path: join(repo.root, l.file), items: l.items, exists: l.exists, ...(l.problem ? { problem: l.problem } : {}) }
  })
  rpc25('ledger.save', async input => {
    const repo = repoFor()
    return saveLedger(repo, await repo.readMeta(input.id), input.items, { numberOf: ledgerNumber })
  })
  const opinionsOut = (items, extra = {}) => ({ items: items.map((o, k) => normalizeOpinion(o, k + 1)), ...extra })
  rpc25('opinion.list', async input => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    const preset = await presetForDoc(repo, String(raw.preset || BLANK_ID))
    const got = await readOpinions(repo, input.id)
    return { items: got.items, preset: { id: preset.id, name: preset.name }, ...(got.problem ? { problem: got.problem } : {}) }
  })
  rpc25('opinion.add', async input => {
    const before = String(input.before || '').trim()
    const after = String(input.after || '').trim()
    if (!before && !after) throw new DeskError('invalid_input', '原文和领导改后至少填一项')
    if (before && before === after) throw new DeskError('invalid_input', '原文与领导改后一字不差，没有可记的意见')
    const repo = repoFor()
    const out = await updateOpinions(repo, input.id, '领导意见', async (items, meta) => {
      const preset = await presetForDoc(repo, String(meta.preset || BLANK_ID))
      const text = ruleCandidate({ before, after, note: input.note })
      const n = items.reduce((m, o) => Math.max(m, Number(String(o.id).replace(/^o/, '')) || 0), 0) + 1
      const op = normalizeOpinion({ id: `o${n}`, para: input.para || 0, before, after, note: input.note || '', created_at: new Date().toISOString(), status: 'open', candidate: { text, level: 'should', check: 'model' }, dup: opinionDupes(text, preset.rules, items, duplicateHints) }, n)
      return [...items, op]
    })
    return opinionsOut(out.items, { commit: out.commit })
  })
  rpc25('opinion.adopt', async input => {
    const repo = repoFor()
    const raw = await repo.readMeta(input.id)
    const cur = await readOpinions(repo, input.id)
    if (cur.problem) throw new DeskError('invalid_input', cur.problem)
    const op = cur.items.find(o => o.id === input.opinion_id)
    if (!op) throw new DeskError('not_found', `意见 ${input.opinion_id} 不存在`)
    if (op.status !== 'open') throw new DeskError('invalid_input', `意见 ${op.id} 已${op.status === 'adopted' ? '加入文体规则' : '不采纳'}，不能重复处理`)
    const text = String(input.text ?? op.candidate.text).trim()
    if (!text) throw new DeskError('invalid_input', '规则文字不能为空')
    const presetId = String(raw.preset || BLANK_ID)
    await loadPresetLib(repo) // 出厂「空白」还没落盘时先建出来
    const added = await appendPresetRule(repo, presetId, { text, level: input.level || op.candidate.level, check: input.check || op.candidate.check })
    const out = await updateOpinions(repo, input.id, `领导意见加入文体规则（${presetId} · ${added.rule_id}）`, items => items.map(o => (o.id === op.id ? { ...o, status: 'adopted', candidate: { ...o.candidate, text, level: input.level || o.candidate.level, check: input.check || o.candidate.check }, adopted: { preset: presetId, rule_id: added.rule_id, commit: added.commit, at: new Date().toISOString() } } : o)))
    return opinionsOut(out.items, { commit: out.commit, rule_id: added.rule_id, preset_commit: added.commit })
  })
  rpc25('opinion.dismiss', async input => {
    const repo = repoFor()
    const out = await updateOpinions(repo, input.id, '领导意见不采纳', items => {
      const op = items.find(o => o.id === input.opinion_id)
      if (!op) throw new DeskError('not_found', `意见 ${input.opinion_id} 不存在`)
      if (op.status !== 'open') throw new DeskError('invalid_input', `意见 ${op.id} 已处理过`)
      return items.map(o => (o.id === op.id ? { ...o, status: 'dismissed' } : o))
    })
    return opinionsOut(out.items, { commit: out.commit })
  })

  // #15: one host session per (draft, agent) — a host session's agent is fixed when it is created.
  // The prepared agent's session becomes meta.session_id, the only session the tools accept (checkBinding).
  rpc('chat.prepare', async (input, run) => {
    // #55 唯一执行者是 Hermes：省略 agent 时按 Hermes（原先省略＝内置 Ekko，已卸载）。
    const agent = input.agent || 'hermes'
    const repo = repoFor()
    let { meta } = await repo.get(input.id)
    let created = false
    let archived = false
    const out = {}
    let sessionId = meta.agent_sessions[agent] || ''
    // #45 reset_session：页面认定这个 Agent 在本稿的工具 / 无工具模式翻转了（Hermes 续接会话只认第一轮的运行指令，
    // 旧会话里是另一种模式的系统提示）——解绑旧会话，下面按「没有会话」新建；被换掉的会话 ID 回在 replaced_session_id。
    if (sessionId && input.reset_session) {
      out.replaced_session_id = sessionId
      meta = await repo.unbindSession(input.id, sessionId, '模式切换重开会话')
      sessionId = ''
    }
    if (sessionId) {
      // #14: this agent's session may have been deleted in Studio; probe it and rebuild instead of handing
      // the page a dead id. Old bindings made before #14 are archived here too (once; skipped if already).
      const probe = await probeSession(run, sessionId)
      if (probe.state === 'gone') {
        out.replaced_session_id = sessionId
        meta = await repo.unbindSession(input.id, sessionId)
        sessionId = ''
      } else if (probe.state === 'alive') {
        archived = probe.archived || await archiveSession(run, sessionId, input.id)
      }
    }
    if (!sessionId) {
      const res = await run.host.sessions.create(sessionCreateInput(meta.title, agent))
      sessionId = res?.session?.id || res?.id || res?.session_id || res?.data?.id
      if (!sessionId || typeof sessionId !== 'string') throw new Error(`宿主未返回会话 ID：${JSON.stringify(res).slice(0, 300)}`)
      created = true
    }
    if (created || meta.session_id !== sessionId || meta.agent !== agent) meta = await repo.bindSession(input.id, sessionId, agent)
    // #14: keep the desk's session out of the user's Studio session list. Best effort: a failed archive
    // never blocks the chat, it is logged and reported as archived:false.
    if (created) archived = await archiveSession(run, sessionId, input.id)
    // #21 当前阶段的角色：生效值返回给页面（对话栏「角色 · 模型」），说明随指令发给助手；by 记下本轮实际模型。
    const raw = await repo.readMeta(input.id)
    const role = await roleOf(repo, raw, roleForStage(meta.stage))
    const by = normalizeBy(input.by)
    if (by) activeBy.set(input.id, { ...by, agent: by.agent || agent, role: by.role || role.role })
    else if (role.model.model) activeBy.set(input.id, { role: role.role, agent, provider: role.model.provider, model: role.model.model })
    else activeBy.delete(input.id)
    // #23 上下文包（§7.4）：角色指令（chatInstructions）在前，再按文体拼骨架、规则、文风、范文节选……；context_off 是本次临时取消的块。
    // #24 起草 / 润色运行前按数据源检索（query = 本轮修改要求），实际带入的条目写进本稿 sources.yaml（去重，有新增才提交）。
    // #45 no_tools：页面已认定这个 Agent 拿不到写作台工具——正文随指令下发，修改按文本格式回传（change.adopt）。
    const pack = await contextPack(repo, raw, meta, role, input.context_off || [], { query: input.query || '', record: !input.skip_materials, skip: Boolean(input.skip_materials), signal: ctx.signal, noTools: Boolean(input.no_tools) })
    if (pack.bodyHash) out.body_hash = pack.bodyHash
    // #45 真机查明：Hermes 续接会话时沿用第一轮存下的系统提示，之后各轮的 instructions 不生效。无工具说明与正文（角色块，
    // 不含上下文包）另回一份，页面放进这一轮用户消息的开头（notools.mjs wrapNoToolsTurn），保证模型这一轮一定看得到。
    if (pack.noToolsTurn) out.no_tools_turn = pack.noToolsTurn
    if (pack.recorded?.added) out.sources_recorded = { added: pack.recorded.added, commit: pack.recorded.commit }
    else if (pack.recorded?.problem) out.sources_recorded = { added: 0, commit: '', problem: pack.recorded.problem }
    return { session_id: sessionId, agent, instructions: pack.instructions, created, archived, ...out, role, context_items: pack.items, preset: pack.preset }
  })

  rpc('doc.import_file', async (input, run) => {
    const buffer = Buffer.from(input.data_base64, 'base64')
    if (!buffer.length) throw new DeskError('invalid_input', '原件为空')
    sweepTasks()
    const task = randomBytes(8).toString('hex')
    const state = { task, state: 'running', doc_id: '', error: '' }
    tasks.set(task, { state, finishedAt: 0 })
    const title = (input.title || input.name.replace(/\.[^.]+$/, '')).slice(0, 200)
    // Never ctx.signal / ctx.lifecycle here: both belong to this RPC call and end when it returns.
    const signal = importAbort.signal
    const job = (async () => {
      try {
        if (signal.aborted) throw new Error('导入已中止')
        // #58 一律经 convert.mjs：.md/.txt 解码（含 GBK）、.docx/.xlsx/.pptx/.odt/.rtf/.csv 内置解析，.pdf/.doc 找本机工具
        const markdown = await convertToMarkdown(buffer, input.name, convertOpts(signal))
        if (signal.aborted) throw new Error('导入已中止')
        if (!markdown.trim()) throw new Error('转换结果为空（扫描件或纯图片文档需要先 OCR）')
        const created = await repoFor().create({ title, preset: input.preset, start_mode: 'import', import_markdown: markdown, import_name: input.name, origin: buffer })
        touchDoc(repoFor(), created.id)
        Object.assign(state, { state: 'done', doc_id: created.id })
      } catch (error) {
        // 「导入已中止」 only when the plugin really was disabled/unloaded; anything else is reported as is.
        const message = signal.aborted ? '导入已中止' : String(error?.message || error)
        Object.assign(state, { state: 'failed', error: message.slice(0, 2000) })
      } finally {
        const entry = tasks.get(task)
        if (entry) entry.finishedAt = Date.now()
      }
      if (!signal.aborted) emit(run, 'task.done', { task, state: state.state, doc_id: state.doc_id, error: state.error })
    })()
    importJobs.add(job)
    job.finally(() => importJobs.delete(job))
    return { task }
  })
  /**
   * #20 出件：排版 + XML 校验 + 写作说明三个子进程可能要几秒，与导入同样走后台任务（task.get / task.done），
   * 挂插件级 importAbort，不挂调用级 ctx.signal。冻结稿照常允许（R5：产物可随时从冻结稿重新生成），只写 out/。
   */
  rpc('export.docx', async (input, run) => {
    const repo = repoFor()
    const { meta } = await repo.get(input.id)
    sweepTasks()
    const task = randomBytes(8).toString('hex')
    const state = { task, state: 'running', doc_id: input.id, error: '', kind: 'export' }
    tasks.set(task, { state, finishedAt: 0 })
    const signal = importAbort.signal
    const job = (async () => {
      try {
        if (signal.aborted) throw new Error('出件已中止')
        const result = await exportDocx(repo, input.id, {
          preset: input.preset, previewFonts: Boolean(input.preview_fonts), signal,
          ...(options.pluginRoot ? { pluginRoot: options.pluginRoot } : {}),
          ...(options.python ? { python: options.python } : {}),
          ...(options.haveFonts !== undefined ? { haveFonts: options.haveFonts } : {}),
          ...(options.beforeExport ? { beforeExport: options.beforeExport } : {}),
          dataDir, pythonProbe,
        })
        Object.assign(state, { state: 'done', export: validateModel(contract, 'exportResult', result) })
      } catch (error) {
        const message = signal.aborted ? '出件已中止' : String(error?.message || error)
        Object.assign(state, { state: 'failed', error: message.slice(0, 2000) })
      } finally {
        const entry = tasks.get(task)
        if (entry) entry.finishedAt = Date.now()
      }
      if (!signal.aborted) emit(run, 'task.done', { task, state: state.state, doc_id: state.doc_id, error: state.error, kind: 'export' })
    })()
    importJobs.add(job)
    job.finally(() => importJobs.delete(job))
    return { task, stage: meta.stage, draft: !(meta.stage === 'frozen' || meta.stage === 'archived') }
  })
  rpc('export.notes', input => exportNotes(repoFor(), input.id, { signal: importAbort.signal, dataDir, pythonProbe, ...(options.pluginRoot ? { pluginRoot: options.pluginRoot } : {}), ...(options.python ? { python: options.python } : {}) }))
  rpc('export.download', input => readExport(repoFor(), input.id, input.name))
  rpc('task.get', input => {
    sweepTasks()
    return tasks.get(input.task)?.state || { task: input.task, state: 'unknown', doc_id: '', error: '' }
  })
  /**
   * #58/#64 运行环境自检：内置纯 Node Word 出件引擎、内置多格式转换（含 PDF/.doc）、纯 Node 本机公文字体检测，
   * 以及可选的 Python / anydoc 增强工具探测。原有字段保留兼容；只读，不写任何文件。
   */
  rpc('env.info', async () => {
    const platform = process.platform
    const searchPath = options.convertPath
    const cands = pythonCandidates({ ...pythonProbe, explicit: options.python || '', dataDir })
    const anydocBin = findCommand('anydoc', { searchPath })
    const root = options.pluginRoot || findPluginRoot()
    const layoutPath = root ? join(root, 'layout.yaml') : ''
    const hasLayout = Boolean(layoutPath && existsSync(layoutPath))
    const [probes, anydoc, git, fontRes] = await Promise.all([
      Promise.all(cands.map(c => c.path ? probePython(c.path) : Promise.resolve({ ok: false, missing: [], error: '没有这个解释器' }))),
      anydocBin ? runCmd(anydocBin, ['--version']) : Promise.resolve({ ok: false, out: '未安装（可选：已内置 docx/xlsx/pptx/odt/rtf/pdf/doc/md/txt/csv 解析）' }),
      runCmd('git', ['--version']),
      hasLayout
        ? checkFontsForEnv(layoutPath, { platform, ...(options.fontDetection ? { detection: options.fontDetection } : {}) })
        : Promise.resolve({ checked: false, method: '', installed: [], missing: [], hint: '', note: '找不到 layout.yaml，未检查字体' }),
    ])
    const tried = cands.map((c, i) => ({ path: c.path, want: c.want, source: c.source, ok: probes[i].ok, missing: probes[i].missing || [], error: probes[i].error || '', version: probes[i].version || '' }))
    const ci = probes.findIndex(p => p.ok)
    const chosen = ci >= 0 ? { ...probes[ci], source: cands[ci].source } : null
    const exportPython = {
      ok: Boolean(chosen), path: chosen?.path || '', source: chosen?.source || '', version: chosen?.version || '',
      docx: chosen?.docx || '', yaml: chosen?.yaml || '',
      candidates: tried.slice(0, 12).map(t => ({ path: (t.path || t.want || '').slice(0, 500), source: t.source, ok: t.ok, note: (t.ok ? `Python ${t.version}` : t.missing.length ? `缺 ${t.missing.join('、')}` : t.error || '不可用').slice(0, 200) })),
    }
    const exportEngine = {
      ok: hasLayout,
      mode: hasLayout ? '内置纯 Node（无需安装 Python）' : '缺少 layout.yaml',
      layout_ok: hasLayout,
    }
    const converters = converterStatus({ searchPath, platform, pythonHasPdf: probes.some(p => p.pdf) })
    const fonts = fontRes.checked
      ? { checked: true, method: fontRes.method, installed: fontRes.installed, missing: fontRes.missing }
      : { checked: false, method: '', installed: [], missing: [], note: fontRes.note || '未检查字体' }
    const hints = []
    if (!hasLayout) hints.push('【出件引擎】插件目录缺少 layout.yaml，无法按统一版式导出 Word。')
    if (fontRes.hint) hints.push(`【公文字体】缺 ${fonts.missing.map(m => m.name).join('、')}。${fontRes.hint}`)
    return {
      node: process.version, sqlite: await sqliteProbe(),
      python3: (chosen ? `${chosen.path}（Python ${chosen.version}，${chosen.source}）` : '未安装（可选：已内置纯 Node 出件引擎）').slice(0, 500),
      python_docx: (chosen ? `ok:python-docx ${chosen.docx}；PyYAML ${chosen.yaml}` : '未安装（可选：已内置纯 Node 出件引擎）').slice(0, 500),
      anydoc: anydoc.out, git: git.out, root: repoFor().root,
      platform, export_engine: exportEngine, export_python: exportPython,
      converters: converters.map(r => ({ formats: r.formats, via: r.via, ok: r.ok })),
      fonts,
      ...(hints.length ? { install_hint: hints.join('\n\n').slice(0, 4000) } : {}),
    }
  })

  const tool = (name, readOnly, execute) => {
    const def = contract.tools[name]
    ctx.extensions.tools.register({
      name, readOnly, description: def.description, inputSchema: contract.models[def.input],
      execute: sniffTool(async (input, run) => {
        // Identity fields only (no content): shows which session/run the host attributes the call to.
        ctx.log?.info?.(`tool ${name} doc=${String(input?.doc_id || '').slice(0, 120)} caller=${JSON.stringify(caller(run))}`)
        try { validateModel(contract, def.input, input) } catch (error) { return { ok: false, content: `参数不合法：${error.message}`, error: 'invalid_input' } }
        return validateModel(contract, def.output, await execute(input, run))
      }),
    })
  }
  const caller = run => {
    const id = run?.identity || {}
    const out = {}
    for (const key of ['sessionId', 'runId', 'runtime', 'surface']) if (typeof id[key] === 'string') out[key] = id[key]
    return out
  }
  // TODO(第 2 期)：surface=ui 一路拿不到 sessionId 时这里直接放行；改为 chat.prepare 签发「稿 ID + 会话 ID」一次性令牌，工具调用必须带回（见 docs/CONTRACTS.md）。
  // #25 读类工具（get_document / search_local）也接受本稿的独立核实会话（raw.verify_session_id）。
  const checkBinding = (meta, run, verifySession = '') => {
    const sid = run?.identity?.sessionId
    if (sid && verifySession && sid === verifySession) return null
    if (sid && meta.session_id && sid !== meta.session_id) return { ok: false, content: `本稿绑定的会话是 ${meta.session_id}，调用会话 ${sid} 不一致，拒绝执行。`, error: 'session_mismatch', data: { caller: caller(run) } }
    return null
  }

  tool(TOOL_NAMES.get, true, async (input, run) => {
    const doc = await repoFor().get(input.doc_id)
    const mismatch = checkBinding(doc.meta, run, String((await repoFor().readMeta(input.doc_id)).verify_session_id || ''))
    if (mismatch) return mismatch
    const pending = doc.pending_changes.reduce((n, r) => n + r.items.filter(i => i.status === 'pending').length, 0)
    const text = [
      `稿件：${doc.meta.title}（${doc.meta.id}）`, `阶段：${doc.meta.stage}`, `body_hash：${doc.body_hash}`, `待处理修改：${pending} 条`, '',
      doc.body.trim() ? numbered(doc.body) : '（正文为空：请用 quote 为空字符串的修改在文末追加初稿）',
    ].join('\n')
    return { ok: true, content: text, data: { doc_id: doc.meta.id, stage: doc.meta.stage, body_hash: doc.body_hash, pending, caller: caller(run) } }
  })
  /**
   * 提修改的闸门与落库：propose_changes 工具与 #45 change.adopt（无工具模式，页面把助手回复里的 gongwen-changes 代码块交上来）
   * 共用这一段——角色权限（role_forbidden）在这里，阶段（stage_forbidden）、base_hash（stale_base）、原文唯一命中（anchor_*）
   * 与润色拦截都在 repo.propose 里；两条入口一条都不少。via：#45 记在每条修改上的来源（no_tools），工具路径不传。
   */
  const gatedPropose = async (repo, docId, meta, { base_hash, items, model = '', via = '' }) => {
    // #21 角色权限：阶段允许提修改时，再看当前角色是不是「可提修改」（核实/定稿的拒绝仍由阶段闸门给出，文案不变）。
    const roleId = roleForStage(meta.stage)
    if (PROPOSE_STAGES.includes(meta.stage)) {
      const role = await roleOf(repo, await repo.readMeta(docId), roleId)
      if (role.permission !== 'propose') return { error: 'role_forbidden', message: `${REFUSAL_MARK.role}当前角色「${role.label}」在模型分工里是只读，不提交修改。要改稿，请在设置页「模型分工」把它的权限改成「可提修改」。`, role: role.role, permission: role.permission }
    }
    const active = activeBy.get(docId)
    const byModel = active ? { ...active, role: active.role || roleId } : model ? { role: roleId, agent: meta.agent, provider: '', model } : null
    const label = byModel?.model || model || ''
    // #25 润色阶段逐条过自动校验（§8.3）：数字或专名有变的条目记为 blocked、不能接受。
    const guard = await polishGuardFor(repo, meta.stage)
    return repo.propose(docId, { base_hash, items, by: label ? `assistant:${label}` : 'assistant', byModel, guard, ...(via ? { via } : {}) })
  }
  tool(TOOL_NAMES.propose, false, async (input, run) => {
    const repo = repoFor()
    const { meta } = await repo.get(input.doc_id)
    // #25 核实会话只读（设计 §5.2、R2）：不论稿件此刻在哪个阶段，本稿独立核实会话提的修改一律不收。
    const verifySid = String((await repo.readMeta(input.doc_id)).verify_session_id || '')
    if (verifySid && run?.identity?.sessionId === verifySid) return { ok: false, content: `${REFUSAL_MARK.verify}这是本稿的独立核实会话：核实只出问题清单、不改稿。`, error: 'stage_forbidden', data: { stage: meta.stage, caller: caller(run) } }
    const mismatch = checkBinding(meta, run)
    if (mismatch) return mismatch
    if (!input.items.length) return { ok: false, content: '没有收到任何修改条目，未提交。', error: 'invalid_input' }
    const result = await gatedPropose(repo, input.doc_id, meta, { base_hash: input.base_hash, items: input.items, model: input.model || '' })
    if (result.error === 'role_forbidden') return { ok: false, content: result.message, error: 'role_forbidden', data: { role: result.role, permission: result.permission, caller: caller(run) } }
    if (result.error) {
      const data = { caller: caller(run) }
      if (result.stage) data.stage = result.stage
      // A frozen draft's only way on is a new draft; say so in data too, never "unfreeze".
      if (result.error === 'stage_forbidden' && ['frozen', 'archived'].includes(result.stage)) data.next = 'fork'
      if (result.body_hash) data.body_hash = result.body_hash
      if (result.problems) data.problems = result.problems
      return { ok: false, content: result.message, error: result.error, data }
    }
    emit(run, 'changes.added', { doc_id: input.doc_id, round: result.round, count: result.count })
    const blocked = result.blocked || []
    const note = blocked.length ? `其中 ${blocked.length} 条被自动校验拦截、不会写入正文：${blocked.map(b => `${b.id}（第 ${b.para} 段，${b.reason}）`).join('；')}。` : ''
    return { ok: true, content: `已提交第 ${result.round} 轮修改，共 ${result.count} 条，等待用户在修改条上逐条接受或拒绝。正文尚未改变。${note}`, data: { round: result.round, count: result.count, blocked: blocked.length, caller: caller(run) } }
  })
  // #25 核实清单：只由本稿独立核实会话在核实阶段提交，只写 review/（R2）。
  tool(TOOL_NAMES.review, false, async (input, run) => {
    const repo = repoFor()
    const byModel = verifyBy.get(input.doc_id) || (input.model ? { role: 'verify', agent: '', provider: '', model: input.model } : null)
    const r = await submitReview(repo, input.doc_id, { base_hash: input.base_hash, issues: input.issues, summary: input.summary || '', sessionId: run?.identity?.sessionId || '', by: byModel, token: input.verify_token })
    if (r.error) return { ok: false, content: r.message, error: r.error, data: { caller: caller(run), ...(r.body_hash ? { body_hash: r.body_hash } : {}) } }
    emit(run, 'review.updated', { doc_id: input.doc_id, round: r.round, count: r.count })
    return { ok: true, content: `已提交第 ${r.round} 份核实清单，共 ${r.count} 条问题，用户会在写作台「核实」里逐条处理。正文没有改动。`, data: { round: r.round, count: r.count, caller: caller(run) } }
  })
  // #26 改走稿库索引（段落级、含冻结与归档稿、带段号）；索引出错时退回逐篇扫正文（#7 的旧实现），不让工具失败。
  tool(TOOL_NAMES.search, true, async input => {
    const repo = repoFor()
    let hits
    try {
      const idx = docIndexFor(repo)
      await repo.ensure()
      await idx.sync(repo, { signal: importAbort.signal })
      hits = (await idx.search(input.query, { limit: Math.min(input.limit || 10, DOC_SEARCH_MAX) })).hits.map(h => ({ doc_id: h.doc_id, title: h.title, para: h.para, stage: h.stage, snippet: h.snippet }))
    } catch (error) {
      ctx.log?.warn?.(`稿库索引检索失败，改为逐篇查找：${String(error?.message || error).slice(0, 300)}`)
      hits = await repo.search(input.query, input.limit || 10)
    }
    if (!hits.length) return { ok: true, content: `没有找到「${input.query}」。`, data: { hits: [] } }
    return { ok: true, content: hits.map((h, i) => `${i + 1}. 《${h.title}》(${h.doc_id})${h.para ? ` 第 ${h.para} 段` : ''}：…${h.snippet}…`).join('\n'), data: { hits } }
  })
}
