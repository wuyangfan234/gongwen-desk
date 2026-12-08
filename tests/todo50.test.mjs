// #50 极窄屏（插件 iframe 760）中栏工具条溢出：「另起新稿」与齿轮被挤出视口。
// 修法只在 styles.css 的两档窄屏媒体查询里：状态文字（闸门胶囊 / 阶段标签 / 保存状态）让位，标题截断，
// ≤959 再收紧间距与文字按钮。真机逐按钮矩形 + elementFromPoint 见 docs/evidence/todo50_e2e.py。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')

/** 取某个 @media 头后面整块（按花括号配对），返回块内文字；同头出现多次时拼起来。 */
function mediaBodies(head) {
  const out = []
  let from = 0
  for (;;) {
    const at = css.indexOf(head, from)
    if (at < 0) return out
    const open = css.indexOf('{', at)
    let depth = 0, i = open
    for (; i < css.length; i++) {
      if (css[i] === '{') depth++
      else if (css[i] === '}' && --depth === 0) break
    }
    out.push(css.slice(open + 1, i))
    from = i
  }
}
/** 块内的规则表：[[选择器, 声明], …]（声明已去首尾空白）。 */
const rules = body => [...body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2].trim()])
/** 去掉全部 @media 块之后剩下的（宽屏也生效的）样式。 */
function outsideMedia() {
  let s = css, at
  while ((at = s.indexOf('@media')) >= 0) {
    const open = s.indexOf('{', at)
    let depth = 0, i = open
    for (; i < s.length; i++) {
      if (s[i] === '{') depth++
      else if (s[i] === '}' && --depth === 0) break
    }
    s = s.slice(0, at) + s.slice(i + 1)
  }
  return s
}
const narrow = rules(mediaBodies('@media (max-width: 1199px)').join('\n'))
const tighter = rules(mediaBodies('@media (max-width: 959px)').join('\n'))
const decl = (list, sel) => list.find(([s]) => s === sel)?.[1]

test('#50 ≤1199: gate pills become three state dots + a ⚠N summary (not hidden), title area clips, status shrinks first, title keeps 3em', () => {
  assert.equal(decl(narrow, '.gd-toolbar .gd-gates'), undefined, 'the gates group itself is not hidden')
  assert.equal(decl(narrow, '.gd-toolbar .gd-gates-in'), 'flex-wrap: nowrap; align-items: center; gap: 3px; counter-reset: gd-open;')
  assert.equal(decl(narrow, '.gd-toolbar .gd-gate'), 'font-size: 0; line-height: 0; width: 8px; height: 8px; padding: 0; border-radius: 50%; background: color-mix(in srgb, var(--gd-text-3) 45%, transparent);', 'pill → 8px dot, text kept for the a11y tree')
  assert.equal(decl(narrow, '.gd-toolbar .gd-gate.valid'), 'background: var(--gd-add);')
  assert.equal(decl(narrow, '.gd-toolbar .gd-gate.stale'), 'background: var(--gd-del);')
  assert.equal(decl(narrow, '.gd-toolbar .gd-gate:not(.valid)'), 'counter-increment: gd-open;', 'N counts the gates that are not passed')
  assert.equal(decl(narrow, '.gd-toolbar .gd-gates-in:has(.gd-gate:not(.valid))::after'), 'content: "⚠" counter(gd-open); font-size: 11px; line-height: 18px; color: var(--gd-text-3); white-space: nowrap;', 'no ⚠ when all three passed')
  assert.equal(decl(narrow, '.gd-toolbar .gd-gates-in:has(.gd-gate.stale)::after'), 'color: var(--gd-del); font-weight: 600;', 'red ⚠ when a passed gate went stale')
  assert.equal(decl(narrow, '.gd-toolbar .gd-doc-id'), 'overflow: hidden;', 'title area clips instead of bleeding under the buttons')
  assert.equal(decl(narrow, '.gd-toolbar .gd-status'), 'flex: 0 1000 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;')
  assert.equal(decl(narrow, '.gd-toolbar .gd-doc-title'), 'min-width: 3em;')
  assert.equal(decl(narrow, '.gd-toolbar .gd-doc-id > .gd-tag'), 'flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;')
})

test('#50 ≤959: tighter toolbar, smaller text buttons, export icon dropped, stage tag + save status not drawn', () => {
  assert.equal(tighter.length, 7, 'exactly the seven #50 rules live in the ≤959 block')
  assert.equal(decl(tighter, '.gd-toolbar'), 'gap: 8px; padding: 0 8px;')
  assert.equal(decl(tighter, '.gd-toolbar .gd-doc-title'), 'min-width: 0;')
  assert.equal(decl(tighter, '.gd-toolbar .gd-tools'), 'gap: 2px;')
  assert.equal(decl(tighter, '.gd-toolbar .gd-tools + .gd-doc-id'), 'padding-left: 8px;')
  assert.equal(decl(tighter, '.gd-toolbar .gd-doc-id > .gd-tag, .gd-toolbar .gd-status'), 'display: none;')
  assert.equal(decl(tighter, '.gd-toolbar .gd-tools .gd-btn'), 'padding: 0 7px; font-size: 12px;')
  assert.equal(decl(tighter, '.gd-toolbar .gd-tools .gd-btn > .gd-ic'), 'display: none;', 'only the icon inside the button, not the button')
  assert.doesNotMatch(tighter.map(r => r.join('{')).join('\n'), /z-index|position/, 'no stacking / positioning games')
})

test('#50 no narrow rule hides or shrinks away a control: display:none only on status text and button icons', () => {
  const allowed = new Set(['.gd-toolbar .gd-doc-id > .gd-tag', '.gd-toolbar .gd-status', '.gd-toolbar .gd-tools .gd-btn > .gd-ic'])
  for (const [sel, body] of [...narrow, ...tighter]) {
    if (!sel.includes('.gd-toolbar')) continue
    for (const one of sel.split(',').map(s => s.trim())) {
      assert.doesNotMatch(one, /data-act|\.gd-ibtn|\bselect\b|\bbutton\b|\.gd-ctl-slot|\.gd-rename/, `${one}: #50 rules never target a control`)
      if (/display:\s*none/.test(body)) assert.ok(allowed.has(one), `${one} hides something that is not status text / an icon`)
    }
    // 闸门圆点的 8px 宽是「胶囊 → 圆点」本身（圆点不是控件，外面那个闸门按钮不被任何规则选中）
    assert.doesNotMatch(body, sel === '.gd-toolbar .gd-gate' ? /visibility|opacity|transform|clip/ : /visibility|opacity|(^|;)\s*(max-)?width:|transform|clip/, `${sel}: no other way of making a control vanish`)
  }
})

test('#50 wide (≥1200) untouched: base toolbar rules are the pre-#50 text and nothing #50 leaks outside a media query', () => {
  const wide = outsideMedia()
  for (const line of [
    '.gd-toolbar { flex: none; height: var(--gd-head-h); display: flex; align-items: center; gap: 12px; padding: 0 14px; border-bottom: 1px solid var(--gd-line); }',
    '.gd-tools { display: flex; align-items: center; gap: 4px; flex: none; }',
    '.gd-tools + .gd-doc-id { border-left: 1px solid var(--gd-line); padding-left: 12px; }',
    '.gd-doc-id { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; }',
    '.gd-doc-title { margin: 0; font-size: 14px; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.gd-status { font-size: 12px; color: var(--gd-text-3); white-space: nowrap; flex: none; }',
    '.gd-tools .gd-btn { height: 30px; }',
    '.gd-gates { display: inline-flex; flex: none; }',
  ]) assert.ok(wide.includes(line), `wide rule changed: ${line}`)
  assert.doesNotMatch(wide, /\.gd-toolbar \.gd-/, 'every .gd-toolbar-scoped #50 rule sits inside a narrow media query')
})

test('#50 toolbar markup and button show/hide conditions are the same as before (CSS-only fix)', () => {
  assert.ok(src.includes("h('div', { class: 'gd-tools' }, stageSel, saveBtn, histBtn, imgBtn, imgInput),")) // 正文配图：多了「插图」按钮
  assert.ok(src.includes("h('div', { class: 'gd-doc-id' }, titleEl, renameBtn, stageTag, statusEl, gatesEl),"))
  assert.ok(src.includes("h('div', { class: 'gd-tools' }, panelBtn, exportSlot, freezeBtn, archiveBtn, sampleBtn, pptBtn, forkBtn, settingsBtn)),"))
  for (const line of [
    "stageSel.style.display = 'none'", // 一个对话框：阶段下拉不再显示
    "freezeBtn.style.display = frozen ? 'none' : ''",
    "forkBtn.style.display = frozen ? '' : 'none'",
    "archiveBtn.style.display = m.stage === 'frozen' ? '' : 'none'",
    "sampleBtn.style.display = frozen ? '' : 'none'",
    "pptBtn.style.display = frozen ? '' : 'none'",
  ]) assert.ok(src.includes(line), `show/hide condition changed: ${line}`)
  assert.equal((src.match(/role: 'toolbar'/g) || []).length, 2, 'still only the centre toolbar and the rewrite bar: no extra toolbar / overflow menu')
  assert.equal((src.match(/class: 'gd-head gd-center-head gd-toolbar'/g) || []).length, 1)
  assert.doesNotMatch(src, /gd-more|更多操作|overflow-menu/, 'no fold-away menu')
})

test('#50 gates keep an on-toolbar path in narrow: nothing hides the gates group, its button or the dots', () => {
  for (const [sel, body] of [...narrow, ...tighter]) {
    if (!/\.gd-gate/.test(sel)) continue
    assert.doesNotMatch(body, /display:\s*none|visibility|opacity:\s*0/, `${sel}: gates must stay visible on the narrow toolbar`)
  }
  assert.ok(src.includes("gatesEl.replaceChildren(h('button', { type: 'button', class: 'gd-gates-btn', 'data-act': 'open-verify'"), 'gates are still the button that opens the 核实 tab')
  assert.ok(src.includes("title: p.title, text: p.text"), 'each dot is the original pill element and keeps its own full title')
})
