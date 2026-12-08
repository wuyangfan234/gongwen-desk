// #55 设置页「Hermes 运行时」：只读探宿主 Hermes 运行时的 MCP 状态（hermes-runtime.mjs），三态各有人话、影响与自查路径。
// 放在「模型分工」下面：执行者是谁在上面那栏定，它现在能不能拿到工具在这一栏看。
import { probeHermesRuntime, runtimeView, HERMES_MCP_TOOLS_PATH } from './hermes-runtime.mjs'

/**
 * 挂进 box；onResult(diag) 把探测结论交给工作台（无工具提示条、核实面板用同一条结论）。返回 { refresh }。
 */
export async function mountRuntime(box, ctx, { h, onResult = () => {} }) {
  const body = h('div', { class: 'gd-runtime-body', 'data-role': 'runtime-body' })
  const btn = h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'runtime-probe', title: `只读探一次宿主 ${HERMES_MCP_TOOLS_PATH}（GET，不重载、不改宿主任何东西）`, onclick: () => refresh() }, '重新探测')
  box.replaceChildren(h('div', { class: 'gd-row gd-runtime-head' }, h('h3', { text: 'Hermes 运行时' }), btn), body)
  const draw = diag => {
    const view = runtimeView(diag)
    box.dataset.state = view.state
    const kids = [
      h('p', { class: `gd-runtime-t st-${view.state}`, 'data-role': 'runtime-title', text: view.title }),
      ...view.lines.map(t => h('p', { class: 'gd-hint', text: t })),
    ]
    if (view.checks.length) kids.push(h('ol', { class: 'gd-runtime-checks', 'data-role': 'runtime-checks' }, ...view.checks.map(t => h('li', { text: t }))))
    body.replaceChildren(...kids)
  }
  let seq = 0
  async function refresh() {
    const my = ++seq
    btn.disabled = true
    draw(null)
    const diag = await probeHermesRuntime(ctx)
    if (my !== seq) return diag
    btn.disabled = false
    draw(diag)
    try { onResult(diag) } catch { /* 工作台已卸载 */ }
    return diag
  }
  await refresh()
  return { refresh }
}
