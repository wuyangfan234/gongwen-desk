// #55 「Hermes 运行时」诊断：写作台唯一的执行者是 Hermes，它拿不拿得到写作台工具取决于宿主 Hermes 运行时的 MCP 子系统。
// 页面用只读 GET 探宿主 /api/hermes/mcp/tools（插件已有 api.read），把结果分成三态，给设置页一栏与无工具提示共用。
//
// - ok：200 { ok: true, results: [{ server, tools: [...] }] }——列出 server 数、工具总数与写作台（gongwen-desk）的工具数。
// - mcp_unavailable：宿主回 503 { error: 'Hermes Runtime MCP module is unavailable; update Hermes Runtime' }。
//   #56 查明的根因：hermes-agent 升级把 MCP 客户端搬进 tools/mcp/，宿主桥 bridge_server.py 首选
//   `from tools.mcp_tool_loop import _run_on_mcp_loop`，而 hermes_agent/compat/moves.py 漏登记这个旧名、本地也没有这个文件，
//   import 失败整个 MCP 管理接口就 503。修法是补回转发文件 tools/mcp_tool_loop.py（#56 的可重放垫片
//   scripts/mcp-shim/apply.sh，#61 起随插件分发；不改 moves.py），补上即生效、不必重启；重启宿主救不回来。
// - unknown：探不到（网络错、宿主不让插件读、返回形状不认识）——不猜原因，原文照写。
//
// 只报告，不修：宿主侧文件（~/.hermes/**、宿主安装目录）插件一概不碰。
export const HERMES_MCP_TOOLS_PATH = '/api/hermes/mcp/tools'
export const MCP_UNAVAILABLE_MARK = 'Hermes Runtime MCP module is unavailable'
/** 写作台在宿主 MCP 里的服务名（宿主插件 MCP 服务按插件 ID 注册）。 */
export const DESK_SERVER = 'gongwen-desk'
/** 模块不可用时的自查路径（#56 实证）。 */
export const MCP_SELF_CHECK = [
  '~/.hermes/hermes-agent/tools/mcp_tool_loop.py 在不在：不在就是 #56 的情形（hermes-agent 升级后丢了这个转发文件，宿主桥首选从它导入）——在写作台插件目录 scripts/mcp-shim/ 里跑 apply.sh 补回、verify.sh 验证，补上即生效、不必重启',
  '这个文件在、仍不可用：看 ~/.hermes/hermes-agent/hermes_agent/compat/moves.py 是否已登记 tools.mcp_tool_loop（上游自己修好时会登记或自带同名文件，apply.sh 会跳过），再跑 verify.sh 看是哪一步 import 失败',
]
export const RUNTIME_STATE_LABEL = { ok: '可用', mcp_unavailable: 'MCP 模块不可用', unknown: '探不到' }

/** 错误对象 → 能检索的一段文字（宿主 request 抛的错可能把响应体放在 message、body 或 data 里）。 */
function errorText(error) {
  if (!error) return ''
  if (typeof error === 'string') return error
  const parts = [error.message, error.status, error.code]
  for (const k of ['body', 'data', 'response']) {
    const v = error[k]
    if (v === undefined || v === null) continue
    try { parts.push(typeof v === 'string' ? v : JSON.stringify(v)) } catch { /* ignore */ }
  }
  return parts.filter(v => v !== undefined && v !== null && v !== '').map(String).join(' ')
}

/**
 * 探测结果 → 三态。probe：{ ok: true, value }（请求成功，value 是响应体）| { ok: false, error }（请求抛错）。
 * @returns {{ state: 'ok', servers: number, tools: number, deskTools: number }
 *   | { state: 'mcp_unavailable', raw: string }
 *   | { state: 'unknown', reason: string }}
 */
export function classifyMcpProbe(probe) {
  if (!probe || typeof probe !== 'object') return { state: 'unknown', reason: '没有探测结果' }
  if (!probe.ok) {
    const text = errorText(probe.error)
    if (text.includes(MCP_UNAVAILABLE_MARK)) return { state: 'mcp_unavailable', raw: MCP_UNAVAILABLE_MARK }
    return { state: 'unknown', reason: text.replace(/^Error:\s*/, '').slice(0, 200) || '请求失败，宿主没有给原因' }
  }
  const body = probe.value
  // 宿主也可能以 200 回 { ok: false, error }：同样按原文分。
  if (body && typeof body === 'object' && body.ok === false) {
    const text = errorText({ message: body.error, body: body.message })
    if (text.includes(MCP_UNAVAILABLE_MARK)) return { state: 'mcp_unavailable', raw: MCP_UNAVAILABLE_MARK }
    return { state: 'unknown', reason: text.slice(0, 200) || '宿主回了 ok:false，没有给原因' }
  }
  const rows = Array.isArray(body?.results) ? body.results : null
  if (!rows) return { state: 'unknown', reason: '宿主返回的形状不认识（没有 results 列表）' }
  const count = r => (Array.isArray(r?.tools) ? r.tools.length : 0)
  const desk = rows.find(r => r?.server === DESK_SERVER)
  return { state: 'ok', servers: rows.length, tools: rows.reduce((n, r) => n + count(r), 0), deskTools: desk ? count(desk) : 0 }
}

/** 只读探一次（GET，不 reload、不改宿主任何东西）。 */
export async function probeHermesRuntime(ctx) {
  try { return classifyMcpProbe({ ok: true, value: await ctx.host.request(HERMES_MCP_TOOLS_PATH) }) } catch (error) { return classifyMcpProbe({ ok: false, error }) }
}

/** 设置页「Hermes 运行时」一栏：标题、正文几段与自查清单（纯数据，页面只负责画）。 */
export function runtimeView(diag) {
  if (!diag) return { state: 'pending', title: '正在探测宿主的 Hermes 运行时…', lines: [], checks: [] }
  if (diag.state === 'ok') {
    const lines = [`宿主 Hermes 运行时的 MCP 可用：${diag.servers} 个服务、共 ${diag.tools} 个工具，其中写作台工具 ${diag.deskTools} 个。`]
    lines.push(diag.deskTools
      ? '起草、核实、润色都走工具模式（读稿、提修改、交清单、检索都经写作台工具）；某一轮仍没拿到工具时，写作台会改用无工具模式。'
      : '但写作台的工具一个都没注册上（多半是 Hermes 启动时插件工具发现超时）：这时写作台会改用无工具模式，起草与核实仍可用，检索工具用不了。')
    return { state: 'ok', title: `Hermes 运行时：${RUNTIME_STATE_LABEL.ok}`, lines, checks: [] }
  }
  if (diag.state === 'mcp_unavailable') {
    return {
      state: 'mcp_unavailable',
      title: `Hermes 运行时：${RUNTIME_STATE_LABEL.mcp_unavailable}`,
      lines: [
        `宿主的 Hermes 运行时 MCP 模块不可用（宿主接口原文：${diag.raw}）。`,
        '影响：Hermes 拿不到任何 MCP 工具（不只写作台）。写作台会改用无工具模式，起草、核实、润色仍可用，但无法调用检索工具。',
        '这是宿主侧问题，插件不改上游。重启宿主不能解决；按下面两条自查，补齐后点「重新探测」即可（不必重启）。',
      ],
      checks: [...MCP_SELF_CHECK],
    }
  }
  return {
    state: 'unknown',
    title: `Hermes 运行时：${RUNTIME_STATE_LABEL.unknown}`,
    lines: [`探不到宿主 Hermes 运行时的 MCP 状态：${diag.reason}。`, '写作台照常按每一轮实际有没有拿到工具来判断，拿不到时改用无工具模式。'],
    checks: [],
  }
}

/**
 * 无工具提示条、对话里「没拿到工具」与核实面板共用的一句原因（不再猜「重启执行进程」这类出路：缺文件时重启救不回来）。
 * 没探到时只指去设置页看。
 */
export function runtimeNote(diag) {
  if (diag?.state === 'mcp_unavailable') return '原因：宿主 Hermes 运行时的 MCP 模块不可用（宿主侧问题，插件不改上游；自查路径见设置页「Hermes 运行时」）。'
  if (diag?.state === 'ok' && !diag.deskTools) return '原因：宿主 MCP 可用，但写作台工具没注册上（多半是 Hermes 启动时插件工具发现超时），详见设置页「Hermes 运行时」。'
  if (diag?.state === 'ok') return '宿主 MCP 当前可用，这一轮仍没拿到写作台工具；详见设置页「Hermes 运行时」。'
  return '原因见设置页「Hermes 运行时」。'
}
