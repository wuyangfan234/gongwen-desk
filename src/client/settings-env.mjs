// #58/#64 设置页「运行环境」：读 env.info，显示内置纯 Node Word 出件引擎、各格式文档转换（含内置 PDF/.doc）、
// 纯 Node 本机公文字体检测，以及可选的 Python / anydoc 增强工具。只读：不安装、不改任何东西。

/** env.info → 表格行 [[名称, 内容, 状态]]；状态 ok / warn / bad / ''（不标色）。纯函数，便于单测。 */
export function envRows(env) {
  const eng = env.export_engine
  const py = env.export_python
  const rows = [['稿件仓库', env.root, ''], ['Node', env.node, ''], ['node:sqlite', env.sqlite, /^ok:/.test(env.sqlite) ? 'ok' : 'bad']]
  if (eng) {
    rows.push(['Word 出件引擎', eng.ok ? eng.mode : `不可用（${eng.mode || '缺少 layout.yaml'}）`, eng.ok ? 'ok' : 'bad'])
  }
  for (const c of env.converters || []) rows.push([`文档转换 ${c.formats}`, c.ok ? c.via : '不可用（见下方指引）', c.ok ? 'ok' : 'bad'])
  const f = env.fonts
  if (f) {
    if (!f.checked) rows.push(['公文字体', f.note || '未检查', 'warn'])
    else {
      const miss = (f.missing || []).map(m => m.preview ? `${m.name}（本机预览用 ${m.preview}）` : `${m.name}（无可用替代）`)
      rows.push(['公文字体', `已装 ${(f.installed || []).length}/${(f.installed || []).length + (f.missing || []).length}${(f.installed || []).length ? `：${f.installed.join('、')}` : ''}${miss.length ? `；缺：${miss.join('、')}` : ''}（检测方式：${f.method}）`, miss.length ? 'warn' : 'ok'])
    }
  }
  if (py) {
    rows.push([
      'Python（可选增强）',
      py.ok
        ? `${py.path}（Python ${py.version}，来源：${py.source}；python-docx ${py.docx}，PyYAML ${py.yaml}）`
        : '未安装（可选：已内置纯 Node 出件引擎，不影响导出 Word）',
      py.ok ? 'ok' : '',
    ])
    const others = (py.candidates || []).filter(c => !(py.ok && c.path === py.path))
    if (others.length) rows.push(['已检查的其他 Python 候选', others.map(c => `${c.path}（${c.source}）：${c.note}`).join('\n'), ''])
  } else if (!eng) {
    rows.push(['python3', env.python3, ''], ['python-docx', env.python_docx, ''])
  }
  rows.push(['anydoc（可选增强）', String(env.anydoc || '').replace(/^error:/, ''), ''], ['git', env.git, /^git version/.test(env.git) ? 'ok' : 'bad'])
  return rows
}

/** 安装指引里能直接粘进终端的命令行（以常见命令开头的那几行，去掉「① 」这类序号与说明前缀）。 */
export function hintCommands(hint) {
  const out = []
  const re = /(?:^|[\s：（①②③④])((?:python3|py|uv|brew|sudo|xcode-select)\s[^（）；。\n]+)/g
  for (const line of String(hint || '').split('\n')) {
    for (const m of line.matchAll(re)) out.push(m[1].trim())
  }
  return [...new Set(out)]
}

/** 挂进 box（设置页顶部）。返回 { refresh }。 */
export async function mountEnv(box, ctx, { h, errText }) {
  const body = h('div', { 'data-role': 'env-body' }, h('div', { class: 'gd-empty', text: '读取中…' }))
  const btn = h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'env-refresh', title: '重新检查一次（只读，不安装任何东西）', onclick: () => refresh() }, '重新检查')
  box.replaceChildren(h('div', { class: 'gd-row gd-env-head' }, h('h3', { text: '运行环境' }), btn), body)
  async function refresh() {
    btn.disabled = true
    try {
      const env = await ctx.rpc.call('env.info')
      const table = h('table', { class: 'gd-env-table', 'data-role': 'env-table' }, ...envRows(env).map(([k, v, st]) => h('tr', { ...(st ? { 'data-state': st } : {}) }, h('td', { text: k }), h('td', { class: st ? `gd-env-${st}` : '', text: String(v ?? '') }))))
      const kids = [table, h('p', { class: 'gd-hint', text: '稿件仓库位置在插件中心的插件配置 draftsRoot 中修改；留空为 ~/Documents/gongwen-desk-drafts。' })]
      if (env.install_hint) {
        const cmds = hintCommands(env.install_hint)
        const copy = h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'env-copy', disabled: !cmds.length, title: cmds.length ? `把下面指引里的 ${cmds.length} 条命令复制到剪贴板（一行一条，任选一种装法运行即可）` : '这里没有可以直接在终端运行的命令', onclick: async () => {
          try { await navigator.clipboard.writeText(cmds.join('\n')); ctx.ui?.notify?.('已复制安装命令，粘到终端运行后点「重新检查」', 'info') } catch { ctx.ui?.notify?.('浏览器不让插件写剪贴板：请在下面的指引里手工选取复制', 'error') }
        } }, '复制安装命令')
        const hintTitle = env.export_engine?.ok === false ? '要补装的东西' : '可选说明（不阻塞使用）'
        kids.push(h('div', { class: 'gd-env-hint', 'data-role': 'env-hint' }, h('div', { class: 'gd-row' }, h('strong', { text: hintTitle }), copy), h('pre', { class: 'gd-env-pre', text: env.install_hint })))
      } else kids.push(h('p', { class: 'gd-hint', 'data-role': 'env-all-ok', text: '内置 Word 出件、文档转换（含 PDF/.doc）与公文字体都已就绪。' }))
      body.replaceChildren(...kids)
      return env
    } catch (e) {
      body.replaceChildren(h('p', { class: 'gd-hint bad', text: `读取失败：${errText(e)}` }))
      return null
    } finally { btn.disabled = false }
  }
  await refresh()
  return { refresh }
}
