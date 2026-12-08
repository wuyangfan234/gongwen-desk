// #46 设置分区上报「已改未保存」：文体预设与数据源的返回值带 dirty()，设置抽屉据此两步关（抽屉接线的用例在 todo39.test.mjs 的 settings/#39 组）。
// 这里用最小假 DOM 把真模块整个挂一遍，按 data-act / data-field 找控件触发事件，断言 dirty() 随编辑、保存翻转。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { mountPresets } from '../src/client/settings-presets.mjs'
import { mountSources } from '../src/client/settings-sources.mjs'
import { ICONS } from '../src/client/ui/icons.mjs'

function fakeEl(tag) {
  const e = { tag, attrs: {}, style: {}, children: [], listeners: {}, value: '', disabled: false, textContent: '', className: '', dataset: {} }
  e.setAttribute = (k, v) => { e.attrs[k] = v }
  e.getAttribute = k => e.attrs[k]
  e.append = (...k) => { e.children.push(...k.filter(x => x != null && x !== false)) }
  e.replaceChildren = (...k) => { e.children = k.filter(x => x != null && x !== false) }
  e.addEventListener = (t, f) => { (e.listeners[t] ||= []).push(f) }
  e.removeEventListener = () => {}
  e.click = () => { for (const f of e.listeners.click || []) f({ target: e, preventDefault() {} }) }
  e.focus = () => {}
  e.querySelector = () => null
  e.querySelectorAll = () => []
  Object.defineProperty(e, 'lastChild', { get: () => e.children[e.children.length - 1] || fakeEl('x') })
  return e
}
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
  e.append(...kids.flat())
  return e
}
function find(root, pred) {
  if (!root || typeof root !== 'object') return null
  if (pred(root)) return root
  for (const k of root.children || []) { const r = find(k, pred); if (r) return r }
  return null
}
const fire = (el, type, value) => { if (value !== undefined) el.value = value; for (const f of el.listeners[type] || []) f({ target: el, preventDefault() {} }) }
const tick = () => new Promise(r => setTimeout(r, 0))

test('#46 presets: dirty() false after open, true after an edit, false again after save', async () => {
  const preset = { id: 'tz', name: '通知', extends: '', skeleton: [{ title: '一、背景' }], rules: [{ text: '不用感叹号' }], title_patterns: [], style: {}, measured: null }
  const calls = []
  const ctx = {
    rpc: { call: async (m, p) => {
      calls.push(m)
      if (m === 'preset.list') return { items: [{ id: 'blank', name: '空白', extends: '', samples: 0, skeleton: 0, rules: 0, problems: [] }, { id: 'tz', name: '通知', extends: '', samples: 0, skeleton: 1, rules: 1, problems: [] }] }
      if (m === 'preset.get') return { preset, resolved: { layers: [{ name: '通知' }], skeleton: [], rules: [], roles: {} }, baseline: { skeleton: [], rules: [], title_patterns: [] }, path: 'presets/tz/preset.yaml', problems: [], samples: [] }
      if (m === 'preset.save') { preset.name = p.name; return { commit: 'abcdef1234' } }
      throw new Error(`unexpected ${m}`)
    } },
    host: { bots: { models: { list: async () => ({ bots: [] }) } }, models: { list: async () => ({ models: [] }) } },
    ui: { notify() {} },
  }
  const box = h('section')
  const ret = await mountPresets(box, ctx, { h, errText: e => String(e?.message || e) })
  assert.equal(typeof ret?.dirty, 'function', 'mountPresets returns { dirty }: ' + JSON.stringify(box.children.map(c => c.textContent)))
  assert.equal(ret.dirty(), false, 'nothing opened yet')
  find(box, e => e.attrs['data-act'] === 'preset-open' && e.children.includes('通知')).click()
  await tick(); await tick()
  assert.equal(ret.dirty(), false, 'freshly opened preset is clean')
  const name = find(box, e => e.attrs['data-field'] === 'name')
  assert.ok(name, 'name field drawn')
  fire(name, 'input', '通知（改）')
  assert.equal(ret.dirty(), true, 'edited → dirty')
  find(box, e => e.attrs['data-act'] === 'preset-save').click()
  await tick(); await tick(); await tick()
  assert.ok(calls.includes('preset.save'))
  assert.equal(ret.dirty(), false, 'saved → clean')
})

test('#46 sources: stop function keeps working and carries dirty(); add a source → dirty, save → clean', async () => {
  const ctx = {
    rpc: { call: async m => {
      if (m === 'source.list') return { path: 'sources.yaml', exists: true, problems: [], data_dir: '/x', sources: [], index: {} }
      if (m === 'source.save') return { commit: 'abcdef1234', sources: [], index: {} }
      throw new Error(`unexpected ${m}`)
    } },
  }
  const box = h('section')
  const stop = await mountSources(box, ctx, { h, errText: e => String(e?.message || e) })
  assert.equal(typeof stop, 'function', 'still returns the unmount function')
  assert.equal(typeof stop.dirty, 'function')
  assert.equal(stop.dirty(), false)
  find(box, e => e.attrs['data-act'] === 'source-add-fts').click()
  assert.equal(stop.dirty(), true)
  stop()
})

test('#46 gear icon: a cog (8-tooth outline + centre hole), not the old circle-and-rays sun', async () => {
  const g = ICONS.gear
  assert.match(g, /viewBox="0 0 24 24"/)
  assert.match(g, /fill="none" stroke="currentColor" stroke-width="1.5"/, 'same stroke style as the other icons')
  assert.match(g, /<circle cx="12" cy="12" r="3"\/>/, 'centre hole')
  const d = g.match(/<path d="([^"]+)"\/>/)[1]
  assert.match(d, /^M[^MZ]+Z$/, 'one closed outline (teeth joined to the body), not separate ray strokes')
  assert.equal((d.match(/A7\.4 7\.4 0 0 1/g) || []).length, 8, '8 body arcs between 8 teeth')
  const pts = [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(m => Math.hypot(+m[1] - 12, +m[2] - 12))
  const tips = pts.filter(r => r > 9.5).length
  assert.equal(tips, 16, '2 tip corners per tooth (trapezoid teeth)')
  assert.doesNotMatch(g, /M12 2\.8v2\.4/, 'old sun rays gone')
  const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\.gd-drawer-hint \{ flex: none;/, '#46 hint style next to the drawer styles')
})
