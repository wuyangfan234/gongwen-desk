// #66 界面颜值与写作交互升级：文档统计、公文快捷指令、左栏折叠与专注模式、#65 留存提示修正。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { CHARS_PER_LINE, LINES_PER_PAGE, CHARS_PER_PAGE, CHARS_PER_MIN, stripMarkdown, countDocStats, formatStatsText, formatStatsTitle } from '../src/client/docstats.mjs'
import { PRESET_PROMPTS, quickPrompts, applyPromptText } from '../src/client/prompts.mjs'
import { SOURCE_PARAM_GUIDE, mountSources } from '../src/client/settings-sources.mjs'
import { ICONS } from '../src/client/ui/icons.mjs'
import { paragraphs as serverParagraphs } from '../src/server/text.mjs'
import { BUILTIN_PRESETS } from '../src/server/preset-builtin.mjs'

const indexSrc = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const cssSrc = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')

const slice = (from, to) => {
  const s = indexSrc.indexOf(from)
  const e = indexSrc.indexOf(to, s + from.length)
  assert.ok(s >= 0 && e > s, `未找到源码片段标记：${from} … ${to}`)
  return indexSrc.slice(s, e)
}

function fakeEl(tag = 'div', attrs = {}) {
  const cls = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean))
  const e = {
    tag,
    attrs: { ...attrs },
    dataset: {},
    style: {},
    children: [],
    textContent: attrs.text || '',
    innerHTML: '',
    title: attrs.title || '',
    value: attrs.value ?? '',
    disabled: Boolean(attrs.disabled),
    focused: 0,
    selRange: null,
    listeners: {},
    classList: {
      contains: c => cls.has(c),
      add: c => cls.add(c),
      remove: c => cls.delete(c),
      toggle: (c, on) => (on === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (on ? cls.add(c) : cls.delete(c))),
    },
    setAttribute(k, v) { e.attrs[k] = String(v) },
    getAttribute(k) { return e.attrs[k] ?? null },
    append(...kids) { e.children.push(...kids.flat().filter(x => x !== null && x !== undefined && x !== false)) },
    replaceChildren(...kids) { e.children = kids.flat().filter(x => x !== null && x !== undefined && x !== false) },
    addEventListener(t, f) { (e.listeners[t] ||= []).push(f) },
    removeEventListener() {},
    focus() { e.focused++ },
    setSelectionRange(a, b) { e.selRange = [a, b] },
    click() {
      if (e.disabled) return
      for (const f of e.listeners.click || []) f({ target: e, preventDefault() {}, stopPropagation() {} })
    },
    querySelectorAll(sel) {
      const m = /^\.([a-z0-9_-]+)$/i.exec(sel)
      if (!m) return []
      const out = []
      const walk = n => {
        if (!n || typeof n !== 'object') return
        if (n.classList?.contains(m[1])) out.push(n)
        for (const c of n.children || []) walk(c)
      }
      walk(e)
      return out
    },
    querySelector(sel) { return e.querySelectorAll(sel)[0] || null },
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('data-')) e.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v)
    if (k === 'style' && typeof v === 'string') {
      for (const part of v.split(';')) {
        const [pk, pv] = part.split(':')
        if (pk?.trim()) e.style[pk.trim()] = (pv || '').trim()
      }
    }
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v)
  }
  return e
}
const h = (tag, attrs = {}, ...kids) => { const e = fakeEl(tag, attrs); e.append(...kids); return e }
const textOf = n => (typeof n === 'string' ? n : `${n.textContent || ''}${(n.children || []).map(textOf).join('')}`)

// =====================================================================
// 1. docstats.mjs 纯函数
// =====================================================================
test('#66 docstats: GB/T 9704 基准常量、空稿统计与格式化', () => {
  assert.deepEqual([CHARS_PER_LINE, LINES_PER_PAGE, CHARS_PER_PAGE, CHARS_PER_MIN], [28, 22, 616, 350])
  for (const raw of ['', '   \n\t\n  ', null, undefined]) {
    const s = countDocStats(raw)
    assert.deepEqual(s, { chars: 0, cjk: 0, words: 0, paragraphs: 0, headings: 0, lines: 0, pages: 0, minutes: 0, empty: true })
    assert.equal(formatStatsText(s), '0 字 · 0 段 · 空白稿')
    assert.match(formatStatsTitle(s), /22 行 × 28 字/)
  }
})

test('#66 docstats: 段数与服务端 paragraphs() 同口径（不含 Markdown 标题行）', () => {
  const onlyTitle = '# 关于开展安全生产检查的通知\n\n## 一、检查范围'
  const t = countDocStats(onlyTitle)
  assert.equal(t.headings, 2)
  assert.equal(t.paragraphs, 0, '标题行不计入正文段数')
  assert.equal(t.pages, 1)

  const doc = '# 关于季度工作的报告\n\n一、总体情况。今年以来，各项任务稳步推进。\n\n## 二、重点举措\n\n第一项举措是**压实责任**，完成率达 98%。\n\n第二项举措是强化督导，详见[附件说明](https://example.com/very/long/url)。\n\n![现场示意图](assets/2026-photo-long-name.png)\n\n特此报告。'
  const s = countDocStats(doc)
  const expectedParas = serverParagraphs(doc).filter(b => !b.heading).length
  assert.equal(s.paragraphs, expectedParas, '正文段数严格对齐 src/server/text.mjs')
  assert.equal(s.headings, 2)
  assert.equal(stripMarkdown(doc).includes('assets/2026-photo-long-name.png'), false, '图片路径不计入字数')
  assert.equal(stripMarkdown(doc).includes('https://example.com'), false, '链接 URL 不计入字数')
  assert.equal(stripMarkdown(doc).includes('附件说明'), true, '保留链接可见文字')
  assert.match(formatStatsText(s), /字 · 5 段 · 约 1 页 · 读约 1 分钟/)
  assert.match(formatStatsTitle(s), /段号不含标题/)
})

test('#66 docstats: 长稿跨页折行与审读时长向上取整', () => {
  const longPara = '各有关单位要认真贯彻落实会议精神，细化分解目标任务，确保按期完成。'.repeat(25)
  const s = countDocStats(`# 关于推进重点工作的通知\n\n${longPara}`)
  assert.ok(s.chars > CHARS_PER_PAGE, '长稿字数超过单页基准')
  assert.ok(s.pages >= 2, '长稿估算页数不少于 2 页')
  assert.equal(s.minutes, Math.ceil(s.chars / CHARS_PER_MIN))
})

// =====================================================================
// 2. prompts.mjs 纯函数
// =====================================================================
test('#66 prompts: 覆盖出厂五文种与各阶段场景，遵循核实不改稿、定稿不改冻结正文约束', () => {
  for (const b of BUILTIN_PRESETS) {
    assert.ok(PRESET_PROMPTS[b.id], `内置文种 ${b.id} 应有专属首稿指令`)
    const list = quickPrompts({ stage: 'new', preset: b.id, presetName: b.name, empty: true, surface: 'greet' })
    assert.equal(list.length, 4)
    assert.equal(list[0].id, PRESET_PROMPTS[b.id].id)
  }
  const custom = quickPrompts({ stage: 'draft', preset: 'custom-memo', presetName: '调研报告', empty: true })
  assert.match(custom[0].label, /调研报告/)
  const blank = quickPrompts({ stage: 'draft', preset: 'blank', presetName: '空白', empty: true })
  assert.equal(blank[0].id, 'draft-first-blank')

  const drafting = quickPrompts({ stage: 'draft', empty: false, surface: 'bar' })
  assert.equal(drafting.length, 4)
  assert.ok(drafting.every(x => x.label.length <= 6), '输入区快捷条使用精简短标签')
  assert.match(drafting[3].prompt, /不要修改正文/)

  for (const it of quickPrompts({ stage: 'verify', empty: false })) {
    assert.match(it.prompt, /清单/, `核实指令 ${it.id} 应强调输出清单`)
    assert.match(it.prompt, /不要修改正文/, `核实指令 ${it.id} 不得要求改稿`)
  }
  for (const st of ['frozen', 'archived']) {
    for (const it of quickPrompts({ stage: st, empty: false })) {
      assert.match(it.prompt, /不要修改正文/, `${st} 指令 ${it.id} 不得要求改冻结正文`)
    }
  }
  const polish = quickPrompts({ stage: 'polish', empty: false })
  assert.equal(polish.length, 4)
  for (const it of [...blank, ...drafting, ...polish]) {
    assert.match(it.label + it.desc + it.prompt, /[\u4e00-\u9fa5]/, '全部指令为中文')
  }
})

test('#66 prompts: applyPromptText 空框直填、已有草稿换行追加、重复点击幂等', () => {
  assert.deepEqual(applyPromptText('', '精简全文'), { value: '精简全文', appended: false, changed: true })
  assert.deepEqual(applyPromptText('   \n ', '精简全文'), { value: '精简全文', appended: false, changed: true })
  assert.deepEqual(applyPromptText('重点看第二段  ', '精简全文'), { value: '重点看第二段\n精简全文', appended: true, changed: true })
  assert.deepEqual(applyPromptText('精简全文', '精简全文'), { value: '精简全文', appended: false, changed: false })
  assert.deepEqual(applyPromptText('重点看第二段\n精简全文', '精简全文'), { value: '重点看第二段\n精简全文', appended: false, changed: false })
  assert.deepEqual(applyPromptText('原内容', ''), { value: '原内容', appended: false, changed: false })
})

// =====================================================================
// 3. 页面接线：左栏折叠 / 专注模式、实时底栏、快捷指令与快捷键守卫
// =====================================================================
test('#66 layout wiring: 左栏折叠持久化、专注模式快照还原及手动展开解除专注', () => {
  const store = new Map()
  const storage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) }
  const shell = fakeEl('div', { class: 'gd-root' })
  const leftToggleBtn = fakeEl('button')
  const leftEdgeBtn = fakeEl('button')
  const footExpandBtn = fakeEl('button')
  const focusBtn = fakeEl('button')
  const focusBtnIc = fakeEl('span')
  const focusBtnTx = fakeEl('span')
  const panelBtn = fakeEl('button')
  let relayouts = 0
  const state = { disposed: false, anno: { relayout: () => { relayouts++ } } }
  const block = slice('  // ---------- panel & tabs ----------', '  // ---------- #39 settings drawer ----------')
  const env = {
    window: { matchMedia: () => ({ matches: false }) },
    localStorage: storage,
    LEFT_COLLAPSED_KEY: 'gongwen-desk:left-collapsed',
    requestAnimationFrame: fn => fn(),
    state, shell, leftToggleBtn, leftEdgeBtn, footExpandBtn, focusBtn, focusBtnIc, focusBtnTx, panelBtn, ICONS,
  }
  const fns = new Function(...Object.keys(env), `${block}\nreturn { toggleLeft, togglePanel, toggleFocus, syncLayoutControls, panelShown }`)(...Object.values(env))
  fns.syncLayoutControls()
  assert.equal(shell.classList.contains('left-hidden'), false)

  fns.toggleLeft(true)
  assert.equal(shell.classList.contains('left-hidden'), true)
  assert.equal(store.get('gongwen-desk:left-collapsed'), '1', '手动折叠写入持久化')
  assert.equal(leftToggleBtn.getAttribute('aria-expanded'), 'false')
  assert.equal(footExpandBtn.style.display, '')

  fns.toggleLeft(false)
  assert.equal(store.get('gongwen-desk:left-collapsed'), '0')
  assert.equal(footExpandBtn.style.display, 'none')

  // 进入专注：收起左右栏，但不覆盖持久化左栏偏好
  fns.toggleFocus(true)
  assert.equal(state.focusMode, true)
  assert.equal(shell.classList.contains('left-hidden'), true)
  assert.equal(shell.classList.contains('panel-hidden'), true)
  assert.equal(store.get('gongwen-desk:left-collapsed'), '0', '专注模式不覆盖左栏偏好')
  assert.equal(focusBtn.getAttribute('aria-pressed'), 'true')
  assert.equal(focusBtnTx.textContent, '退出专注')

  // 退出专注：按进入前快照恢复双栏展开
  fns.toggleFocus(false)
  assert.equal(state.focusMode, false)
  assert.equal(shell.classList.contains('left-hidden'), false)
  assert.equal(shell.classList.contains('panel-hidden'), false)
  assert.equal(focusBtnTx.textContent, '专注')

  // 专注时手动展开左栏：自动解除专注状态
  fns.toggleFocus(true)
  fns.toggleLeft(false)
  assert.equal(state.focusMode, false)
  assert.equal(shell.classList.contains('focus-mode'), false)
  assert.ok(relayouts > 0, '切换栏位后触发布局重排')

  // 进入前已双栏全收起：退出专注恢复双栏展开（避免按钮无反馈）
  fns.toggleLeft(true)
  fns.togglePanel(false)
  fns.toggleFocus(true)
  fns.toggleFocus(false)
  assert.equal(shell.classList.contains('left-hidden'), false)
  assert.equal(shell.classList.contains('panel-hidden'), false)
})

test('#66 stats & prompts & shortcuts wiring: 空态隐藏底栏、快捷指令点击仅填入不发送、运行中禁用、快捷键不冲突', () => {
  const paperFoot = fakeEl('div', { style: 'display:none' })
  const docStatsEl = fakeEl('span')
  const readonlyBadge = fakeEl('span', { style: 'display:none' })
  const promptBar = fakeEl('div')
  const greetSlot = fakeEl('div', { class: 'gd-greet-prompts' })
  const chatEl = fakeEl('div')
  chatEl.append(greetSlot)
  const input = fakeEl('textarea', { disabled: true })
  const presetSel = { options: [{ value: 'qing-shi', textContent: '请示' }] }
  const settings = { open: false }
  const root = { modal: false, querySelector: sel => (sel === '.gd-modal-mask' && root.modal ? {} : null) }
  const calls = { record: 0, save: 0, left: 0, focus: 0, closeSettings: 0, send: 0 }
  const state = { id: '', doc: null, running: false, disposed: false, presetNames: { 'qing-shi': '请示' } }
  const block = slice('  // ---------- #66 实时稿件统计与公文快捷指令 ----------', '  window.addEventListener(\'keydown\', onKey)')
  const env = {
    state, paperFoot, docStatsEl, readonlyBadge, promptBar, chatEl, input, presetSel, settings, root, h,
    countDocStats, formatStatsText, formatStatsTitle, quickPrompts, applyPromptText, STATS_DEBOUNCE_MS: 50,
    recordComposer: () => { calls.record++ },
    save: () => { calls.save++ },
    toggleLeft: () => { calls.left++ },
    toggleFocus: () => { calls.focus++ },
    requestCloseSettings: () => { calls.closeSettings++ },
    send: () => { calls.send++ },
  }
  const fns = new Function(...Object.keys(env), `${block}\nreturn { renderStatsNow, syncPrompts, onKey }`)(...Object.values(env))

  // 未开稿：底栏隐藏，输入区胶囊全部禁用，空态欢迎指令区隐藏
  assert.equal(paperFoot.style.display, 'none')
  assert.equal(promptBar.children.length, 4)
  assert.equal(promptBar.children.every(b => b.disabled), true)
  assert.equal(greetSlot.style.display, 'none')

  // 打开请示空白稿：底栏显示空白稿统计，欢迎区与输入区出现请示首稿指令
  state.id = '2026-12-09-qs'
  state.doc = { body: '', meta: { id: '2026-12-09-qs', title: '未命名稿', stage: 'new', preset: 'qing-shi' } }
  input.disabled = false
  state.renderStats('')
  fns.syncPrompts()
  assert.equal(paperFoot.style.display, '')
  assert.equal(docStatsEl.textContent, '0 字 · 0 段 · 空白稿')
  assert.equal(promptBar.children.every(b => !b.disabled), true)
  assert.equal(greetSlot.children[0].dataset.promptId, 'draft-first-qing-shi')

  // 点击快捷指令：填入输入框、记录草稿并聚焦，不自动发送
  greetSlot.children[0].click()
  assert.match(input.value, /请示/)
  assert.equal(calls.record, 1)
  assert.equal(input.focused, 1)
  assert.equal(calls.send, 0)

  // 运行中：全部胶囊自动禁用
  state.running = true
  fns.syncPrompts()
  assert.equal(promptBar.children.every(b => b.disabled), true)
  assert.equal(greetSlot.children.every(b => b.disabled), true)

  // 写入正文（空稿 → 非空）：自动刷新统计并切到编辑类指令
  state.running = false
  state.renderStats('# 关于采购设备的请示\n\n因业务需要，拟采购办公设备一批。')
  assert.match(docStatsEl.textContent, /1 段 · 约 1 页/)
  assert.equal(promptBar.children[0].dataset.promptId, 'edit-trim')

  // 定稿态：显示只读徽标，切回定稿指令
  state.doc.meta.stage = 'frozen'
  state.renderStats()
  fns.syncPrompts()
  assert.equal(readonlyBadge.style.display, '')
  assert.equal(readonlyBadge.textContent, '只读 · 已定稿')
  assert.equal(promptBar.children[0].dataset.promptId, 'frozen-summary')

  // 切回空态：底栏自动隐藏
  state.id = ''
  state.doc = null
  input.disabled = true
  state.renderStats(null)
  fns.syncPrompts()
  assert.equal(paperFoot.style.display, 'none')
  assert.equal(promptBar.children.every(b => b.disabled), true)

  // 快捷键不与保存 / Esc 冲突，抽屉、弹窗与 IME 组词期间不拦截
  const key = opts => { let prevented = false; fns.onKey({ key: '', code: '', preventDefault: () => { prevented = true }, ...opts }); return prevented }
  assert.equal(key({ metaKey: true, key: '\\', code: 'Backslash' }), true)
  assert.equal(calls.left, 1)
  assert.equal(key({ ctrlKey: true, shiftKey: true, key: '\\', code: 'Backslash' }), true)
  assert.equal(calls.focus, 1)
  assert.equal(key({ metaKey: true, key: '\\', isComposing: true }), false)
  settings.open = true
  assert.equal(key({ metaKey: true, key: '\\' }), false)
  assert.equal(key({ key: 'Escape' }), true)
  assert.equal(calls.closeSettings, 1)
  settings.open = false
  root.modal = true
  assert.equal(key({ metaKey: true, key: '\\' }), false)
  root.modal = false
  assert.equal(key({ metaKey: true, key: 's' }), true)
  assert.equal(calls.save, 1)
})

// =====================================================================
// 4. #65 独立审查留存的 3 处提示修正（保持既有按钮文字不变）
// =====================================================================
test('#66 fixes #65 source hints: custom API Key 指向下方、目录弹窗提示手动输入符号链接、保存并测试提示保存全部修改', async () => {
  const customGuide = SOURCE_PARAM_GUIDE.custom.join('\n')
  assert.match(customGuide, /下方「API Key」输入框/)
  assert.doesNotMatch(customGuide, /上方「API Key」/)

  const box = fakeEl('section')
  const ctx = {
    rpc: {
      call: async m => {
        if (m === 'source.list') {
          return {
            path: '/repo/sources.yaml', exists: true, problems: [], data_dir: true,
            sources: [{ id: 'local', type: 'fts', name: '本地库', enabled: false, roots: [], include: ['**/*.md'], exclude: [], index: { files: 0, segs: 0, built_at: '', running: false } }],
          }
        }
        if (m === 'source.browse_dirs') {
          return { path: '/home/demo', display_path: '~', parent: '', doc_count: 0, doc_capped: false, entries: [], total_dirs: 0, truncated: false, shortcuts: [] }
        }
        throw new Error(`unexpected ${m}`)
      },
    },
  }
  const stop = await mountSources(box, ctx, { h, errText: String })
  const findAct = (node, act) => {
    if (!node || typeof node !== 'object') return null
    if (node.attrs?.['data-act'] === act) return node
    for (const c of node.children || []) { const r = findAct(c, act); if (r) return r }
    return null
  }
  const findRole = (node, role) => {
    if (!node || typeof node !== 'object') return null
    if (node.attrs?.['data-role'] === role) return node
    for (const c of node.children || []) { const r = findRole(c, role); if (r) return r }
    return null
  }
  findAct(box, 'source-add-dify').click()
  assert.match(textOf(findRole(box, 'sources-msg')), /全部数据源/)
  assert.match(textOf(findRole(box, 'source-fresh')), /全部数据源/)
  const testBtn = findAct(box, 'source-test')
  assert.equal(textOf(testBtn), '保存并测试')
  assert.match(testBtn.title, /全部数据源/)
  const reBtn = findAct(box, 'source-reindex')
  assert.equal(textOf(reBtn), '保存并重建索引')
  assert.match(reBtn.title, /全部数据源/)

  findAct(box, 'source-browse-dir').click()
  await new Promise(r => setTimeout(r, 0))
  assert.match(textOf(findRole(box, 'dir-summary')), /符号链接.*手动输入/)
  stop()
})

// =====================================================================
// 5. 图标安全与深浅色样式token齐备
// =====================================================================
test('#66 icons & styles: 新增图标安全且浅/深色核心变量与状态类齐备', () => {
  for (const name of ['sidebar', 'focus', 'unfocus']) {
    assert.match(ICONS[name], /^<svg [^>]*aria-hidden="true"/, name)
    assert.doesNotMatch(ICONS[name], /on[a-z]+=|<script|href=/i, name)
  }
  for (const sel of ['.gd-root.left-hidden', '.gd-root.left-hidden.panel-hidden', '.gd-left-edge', '.gd-paper-foot', '.gd-paper.frozen::after', '.gd-greet-prompts', '.gd-prompt-bar', '.gd-composer:focus-within']) {
    assert.ok(cssSrc.includes(sel), `styles.css 缺少选择器：${sel}`)
  }
  assert.match(cssSrc, /--gd-paper-shadow:/)
  assert.match(cssSrc, /--gd-focus-ring:/)
  assert.match(indexSrc, /clearTimeout\(state\.statsTimer\)/, '卸载时清理统计防抖定时器')
})
