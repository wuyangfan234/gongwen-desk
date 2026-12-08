// #48 条件渲染的 null 不许变成文字节点「null」。
// 根因：原生 Element.replaceChildren 不过滤 null，会 String(null) 成文字节点；页面 h() 过滤，replaceChildren 绕过了它。
// 修法：src/client/ui/dom.mjs 的 fill()（与 h() 共用 keepChild 判据）。这里的假 DOM 故意照原生行为实现
// replaceChildren / append —— 非节点值一律转成文字（#46 的假 DOM 会顺手滤掉 null，正是旧用例没发现这个 bug 的原因）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { fill, keepChild } from '../src/client/ui/dom.mjs'
import { mountPresets } from '../src/client/settings-presets.mjs'

const TEXT = Symbol('text')
// 原生口径：非节点参数 → 文字节点（null → "null"，undefined → "undefined"，false → "false"）
const asNode = x => (x && typeof x === 'object' && x.tag ? x : { [TEXT]: true, data: String(x) })
function fakeEl(tag) {
  const e = { tag, attrs: {}, style: {}, children: [], listeners: {}, value: '', disabled: false, textContent: '', className: '', dataset: {} }
  e.setAttribute = (k, v) => { e.attrs[k] = v }
  e.getAttribute = k => e.attrs[k]
  e.append = (...k) => { e.children.push(...k.map(asNode)) }
  e.replaceChildren = (...k) => { e.children = k.map(asNode) }
  e.addEventListener = (t, f) => { (e.listeners[t] ||= []).push(f) }
  e.removeEventListener = () => {}
  e.click = () => { for (const f of e.listeners.click || []) f({ target: e, preventDefault() {} }) }
  e.focus = () => {}
  e.querySelector = () => null
  e.querySelectorAll = () => []
  Object.defineProperty(e, 'lastChild', { get: () => e.children[e.children.length - 1] || fakeEl('x') })
  return e
}
// 与页面 h() 同口径：子节点经 keepChild 过滤后 append，字符串成文字节点。
function h(tag, attrs = {}, ...kids) {
  const e = fakeEl(tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue
    if (k === 'text') e.textContent = v
    else if (k === 'class') e.className = v
    else if (k === 'style') { if (typeof v === 'string') for (const d of v.split(';')) { const [a, b] = d.split(':'); if (a && a.trim()) e.style[a.trim()] = (b || '').trim() } }
    else if (k === 'value' || k === 'disabled') e[k] = v
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else e.attrs[k] = v
  }
  for (const c of kids.flat()) if (keepChild(c)) e.append(c)
  return e
}
function walk(root, out = []) {
  if (!root || typeof root !== 'object') return out
  out.push(root)
  for (const k of root.children || []) walk(k, out)
  return out
}
const find = (root, pred) => walk(root).find(pred) || null
const badText = root => walk(root).filter(n => n[TEXT] && ['null', 'undefined', 'false'].includes(n.data)).map(n => n.data)
const tick = () => new Promise(r => setTimeout(r, 0))

test('#48 fill: null / undefined / false are dropped, real nodes kept in order, arrays flattened one level, "" and 0 kept like h()', () => {
  const el = fakeEl('div')
  const a = h('p'), b = h('span')
  assert.equal(fill(el, a, null, undefined, false, [b, null], '', 0), el, 'returns the element')
  assert.deepEqual(el.children.map(c => c.tag || c.data), ['p', 'span', '', '0'])
  assert.equal(el.children[0], a)
  assert.equal(el.children[1], b)
  fill(el)
  assert.deepEqual(el.children, [], 'no args → cleared')
  // 对照：原生 replaceChildren（假 DOM 照原生实现）会画出「null」——这正是 #48 的 bug。
  el.replaceChildren(a, null)
  assert.deepEqual(badText(el), ['null'])
  assert.deepEqual([null, undefined, false, '', 0, a].map(keepChild), [false, false, false, true, true, true])
})

function presetsCtx({ problems = [], layers = [{ name: '空白' }] } = {}) {
  const preset = { id: 'blank', name: '空白', extends: '', skeleton: [], rules: [], title_patterns: [], style: {}, measured: null }
  return {
    rpc: { call: async m => {
      if (m === 'preset.list') return { items: [{ id: 'blank', name: '空白', extends: '', samples: 0, skeleton: 0, rules: 0, problems: [] }] }
      if (m === 'preset.get') return { preset, resolved: { layers, skeleton: [{ title: '一、背景', from: '通用' }], rules: [], roles: {} }, baseline: { skeleton: [], rules: [], title_patterns: [] }, path: 'presets/blank/preset.yaml', problems, samples: [] }
      throw new Error(`unexpected ${m}`)
    } },
    host: { bots: { models: { list: async () => ({ bots: [] }) } }, models: { list: async () => ({ models: [] }) } },
    ui: { notify() {} },
  }
}
async function openBlank(ctx) {
  const box = h('section')
  await mountPresets(box, ctx, { h, errText: e => String(e?.message || e) })
  find(box, e => e.attrs?.['data-act'] === 'preset-open').click()
  await tick(); await tick()
  const detail = find(box, e => e.attrs?.['data-role'] === 'preset-detail')
  return { box, detail }
}
const kidsOf = detail => detail.children.map(c => (c[TEXT] ? `#text:${c.data}` : c.attrs['data-role'] || c.className))

test('#48 presets: the 空白 single page (no problems, no diff, one layer) has no "null" text nodes and nothing else is lost', async () => {
  const { box, detail } = await openBlank(presetsCtx())
  assert.ok(detail, 'detail drawn')
  assert.deepEqual(badText(box), [], 'no literal null/undefined/false anywhere in the presets section')
  assert.deepEqual(kidsOf(detail), ['gd-row gd-preset-head', 'gd-hint', 'gd-row gd-preset-meta', 'preset-samples', 'preset-extract', 'edit-skeleton', 'edit-rules', 'edit-title_patterns', 'gd-row gd-roles-foot'])
  assert.equal(detail.children[1].textContent, '文件：presets/blank/preset.yaml')
})

test('#48 presets: when the conditional blocks do exist (problems, ≥2 layers) they are still drawn in place', async () => {
  const { box, detail } = await openBlank(presetsCtx({ problems: ['skeleton 第 3 条缺 title'], layers: [{ name: '通用' }, { name: '空白' }] }))
  assert.deepEqual(badText(box), [])
  assert.deepEqual(kidsOf(detail), ['gd-row gd-preset-head', 'gd-hint', 'preset-problems', 'gd-row gd-preset-meta', 'preset-samples', 'preset-extract', 'edit-skeleton', 'edit-rules', 'edit-title_patterns', 'preset-resolved', 'gd-row gd-roles-foot'])
})

// ---------- 源码排查：原生 replaceChildren 的参数里不许出现会是 null 的条件渲染 ----------
// 简单扫描器：跳过字符串、模板串（含 ${} 嵌套）与注释，取每个 `.replaceChildren(` 的顶层实参。
function calls(src) {
  const out = []
  const re = /\.replaceChildren\(/g
  let m
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 0, cur = '', args = []
    const stack = []
    for (; i < src.length; i++) {
      const c = src[i]
      if (stack.length && stack[stack.length - 1] === '`') {
        if (c === '\\') { i++; continue }
        if (c === '`') { stack.pop(); cur += '``'; continue }
        if (c === '$' && src[i + 1] === '{') { stack.push('${'); i++; continue }
        continue
      }
      if (c === "'" || c === '"') { const q = c; i++; while (i < src.length && src[i] !== q) { if (src[i] === '\\') i++; i++ } cur += q + q; continue }
      if (c === '`') { stack.push('`'); continue }
      if (stack.length && stack[stack.length - 1] === '${') {
        if (c === '{') stack.push('{')
        else if (c === '}') stack.pop()
        continue
      }
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue }
      if (c === '(' || c === '[' || c === '{') { depth++; cur += c; continue }
      if (c === ')' || c === ']' || c === '}') {
        if (depth === 0) { if (cur.trim()) args.push(cur.trim()); break }
        depth--; cur += c; continue
      }
      if (c === ',' && depth === 0) { args.push(cur.trim()); cur = ''; continue }
      cur += depth === 0 ? c : (c === '?' || c === ':' || c === '&' ? ' ' : c)
    }
    out.push({ at: src.slice(0, m.index).split('\n').length, args })
  }
  return out
}
// 顶层（括号外）是三元且某一支是 null/undefined/false，或是 `a && b`，或干脆就是 null —— 这类实参可能为 null。
const mayBeNull = a => /^(null|undefined|false)$/.test(a) || /\?[\s\S]*:\s*(null|undefined|false)\s*$/.test(a) || /\?\s*(null|undefined|false)\s*:/.test(a) || /&&/.test(a)

test('#48 scanner sanity: catches the shapes that bit us, ignores nested h(...) and strings', () => {
  const hit = s => calls(s).flatMap(c => c.args.filter(mayBeNull))
  assert.equal(hit("x.replaceChildren(a, cond ? h('p') : null, b)").length, 1)
  assert.equal(hit('x.replaceChildren(ok && h(1))').length, 1)
  assert.equal(hit('x.replaceChildren(null)').length, 1)
  assert.equal(hit("x.replaceChildren(h('div', {}, c ? h('a') : null), `a ? b : ${y ? 1 : null}`, 'p ? q : null')").length, 0, 'conditions inside h(...), template strings or quotes are fine')
  assert.equal(hit('x.replaceChildren(...(c ? [h(1)] : []))').length, 0, 'spread of a possibly-empty array is fine')
})

test('#48 no native replaceChildren in src/client gets a possibly-null top-level argument; settings-presets uses fill() only', async () => {
  const dir = new URL('../src/client/', import.meta.url)
  const files = [...(await readdir(dir)).filter(f => f.endsWith('.mjs')), ...(await readdir(new URL('ui/', dir))).filter(f => f.endsWith('.mjs')).map(f => `ui/${f}`)]
  const bad = []
  let total = 0
  for (const f of files) {
    const src = await readFile(new URL(f, dir), 'utf8')
    for (const c of calls(src)) {
      total++
      if (f === 'ui/dom.mjs') continue
      for (const a of c.args) if (mayBeNull(a)) bad.push(`${f}:${c.at} ${a.slice(0, 80)}`)
    }
  }
  assert.ok(total > 50, `scanner found the call sites (${total})`)
  assert.deepEqual(bad, [], 'route these through fill() from ui/dom.mjs')
  const presets = await readFile(new URL('settings-presets.mjs', dir), 'utf8')
  assert.equal(calls(presets).length, 0, 'settings-presets.mjs: every replaceChildren goes through fill()')
  const index = await readFile(new URL('index.mjs', dir), 'utf8')
  assert.match(index, /fill\(rwPanel, rwHead\(rw\),\n\s+h\('div', \{ class: 'gd-rw-quote'/, 'rewrite choose panel goes through fill()')
  assert.match(index, /fill\(sampleEl, h\('div', \{ class: 'gd-export-head' \}, h\('span', \{ class: 'gd-export-t', 'data-role': 'sample-result'/, '「设为范文」result goes through fill()')
  assert.match(index, /for \(const c of children\.flat\(\)\) if \(c !== null && c !== undefined && c !== false\)/, 'h() itself untouched: its own null filter stays as is')
})
