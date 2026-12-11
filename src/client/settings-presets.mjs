// #23 设置页「文体预设」（设计文档 §6、§10.1 第一个分区）：列表、新建 / 重命名 / 删除；单页上传范文、看统计、
// 提取（页面调 ctx.host.models.respond）→ 差异与草稿 → 删改骨架与规则 → 保存（preset.save 落盘并提交）。
// 用词按 §10.2：控件用名词或动宾短语，不用人称，不拿解释句当标签。
import { catalogModels, modelValue, parseModelValue } from './roles.mjs'
import { respondModelId } from './rewrite.mjs'
import { saveError } from './settings-roles.mjs'
import { fill } from './ui/dom.mjs'
import {
  SAMPLE_ACCEPT, uploadBatches, runExtraction, diffExtraction, applyExtraction, KINDS, KIND_LABEL, RULE_LEVEL_LABEL,
  basisText, statsRow, suggestId, suggestNameFromFile, uniquePresetId, EXTRACT_TIMEOUT_MS, overLimit, MERGED_LIMIT,
} from './presets.mjs'

const toBase64 = async file => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const CHANGE_LABEL = { added: '新增', modified: '修改', unchanged: '未变' }
const FLAG_LABEL = { edited: '已手改，默认保留', deleted_before: '曾删除，默认不加回' }
const NO_MODEL_GUIDE = '当前未检测到可用模型，无法自动提取；请先在 Studio 模型设置中添加模型，或到下方「模型分工」为「提取预设」指定模型。范文统计已计算，仍可手工维护骨架与规则。'

export async function mountPresets(box, ctx, { h, errText }) {
  const st = { list: [], open: '', data: null, edit: null, diff: null, fresh: null, extracting: null, catalog: null, model: '', busy: false, justUploaded: null, preview: null, previewSeq: 0 }
  const msg = h('div', { class: 'gd-roles-msg', role: 'status', 'data-role': 'presets-msg' })
  const listBox = h('div', { class: 'gd-roles-wrap' })
  const detail = h('div', { class: 'gd-preset-detail', 'data-role': 'preset-detail' })
  // #65 范文只读预览浮层挂在 detail 之外（兄弟节点），不改变 detail 正常态直接子元素结构。
  const previewHost = h('div', { 'data-role': 'sample-preview-host', style: 'display:none' })
  // 两处消息：列表区（新建、删除）与单页底部（保存旁边）；同一条消息两处都写，免得滚到哪都看不到。
  const dmsg = h('div', { class: 'gd-roles-msg', role: 'status', 'data-role': 'preset-msg' })
  const show = (kind, text) => { for (const el of [msg, dmsg]) { el.className = `gd-roles-msg ${kind}`; el.textContent = text } }
  fill(box, h('h3', { text: '文体预设' }), h('div', { class: 'gd-empty', text: '读取文体预设…' }))

  async function loadList() {
    const out = await ctx.rpc.call('preset.list')
    st.list = out.items
    drawList()
    return out
  }
  function drawList() {
    const rows = st.list.map(p => h('tr', { 'data-preset-row': p.id, class: p.id === st.open ? 'active' : '' },
      h('td', {}, h('button', { type: 'button', class: 'gd-link', 'data-act': 'preset-open', onclick: () => openPreset(p.id) }, p.name), h('span', { class: 'gd-role-id', text: p.id })),
      h('td', { text: p.extends ? (st.list.find(x => x.id === p.extends)?.name || p.extends) : '—' }),
      h('td', { 'data-col': 'samples', text: String(p.samples) }), h('td', { 'data-col': 'skeleton', text: String(p.skeleton) }), h('td', { 'data-col': 'rules', text: String(p.rules) }),
      h('td', { class: p.problems.length ? 'bad' : '', title: p.problems.join('\n'), text: p.problems.length ? `${p.problems.length} 个问题` : '' })))
    fill(listBox, h('table', { class: 'gd-roles-table gd-presets-table' },
      h('thead', {}, h('tr', {}, ...['名称 / ID', '继承', '范文', '骨架', '规则', ''].map(t => h('th', { text: t })))), h('tbody', {}, ...rows)))
  }

  // ---------- 新建 ----------
  const newName = h('input', { class: 'gd-input', 'data-field': 'new-name', placeholder: '名称，如 汇报', 'aria-label': '新文体名称', maxlength: '60' })
  const newId = h('input', { class: 'gd-input', 'data-field': 'new-id', placeholder: 'ID（可省略）', 'aria-label': '新文体 ID', maxlength: '40' })
  const newExt = h('select', { class: 'gd-select', 'data-field': 'new-extends', 'aria-label': '继承' })
  const newBtn = h('button', { type: 'button', class: 'gd-btn primary', 'data-act': 'preset-create', onclick: () => create() }, '新建文体')
  const newSampleInput = h('input', { type: 'file', multiple: true, accept: SAMPLE_ACCEPT, style: 'display:none', 'data-role': 'new-sample-input', onchange: ev => { const files = [...(ev.target.files || [])]; ev.target.value = ''; if (files.length) createWithSamples(files) } })
  const newSampleBtn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'preset-create-with-samples', onclick: () => newSampleInput.click() }, '上传范文建文体')
  async function create() {
    const name = newName.value.trim()
    if (!name) { show('bad', '没有新建：名称为空'); newName.focus(); return }
    const id = newId.value.trim() || suggestId(name)
    newBtn.disabled = true
    newSampleBtn.disabled = true
    try {
      const out = await ctx.rpc.call('preset.save', { id, create: true, name, ...(newExt.value ? { extends: newExt.value } : {}) })
      show('good', `已新建「${name}」（${id}），提交 ${out.commit.slice(0, 7)}`)
      newName.value = ''; newId.value = ''
      await loadList()
      await openPreset(id)
    } catch (e) { show('bad', saveError(e)) } finally { newBtn.disabled = false; newSampleBtn.disabled = false }
  }
  async function createWithSamples(files) {
    const name = newName.value.trim() || suggestNameFromFile(files[0]?.name)
    const id = newId.value.trim() || uniquePresetId(name, st.list.map(p => p.id))
    newBtn.disabled = true
    newSampleBtn.disabled = true
    try {
      const out = await ctx.rpc.call('preset.save', { id, create: true, name, ...(newExt.value ? { extends: newExt.value } : {}) })
      show('good', `已新建「${name}」（${id}），提交 ${out.commit.slice(0, 7)}，正在上传范文…`)
      newName.value = ''; newId.value = ''
      await loadList()
      await openPreset(id)
      if (st.open === id) await upload(files)
    } catch (e) { show('bad', saveError(e)) } finally { newBtn.disabled = false; newSampleBtn.disabled = false }
  }
  const fillExtends = (sel, self = '', cur = '') => {
    fill(sel, h('option', { value: '', text: '不继承' }), ...st.list.filter(p => p.id !== self).map(p => h('option', { value: p.id, text: `${p.name}（${p.id}）` })))
    sel.value = cur
  }

  // ---------- 单页 ----------
  async function openPreset(id, { keepEdit = false } = {}) {
    const same = st.open === id && st.data
    st.open = id
    drawList()
    // 同一个文体重读（保存、入库之后）不清空单页，免得消息与编辑区闪一下；换文体才显示「读取中」。
    if (!same) {
      closePreview()
      st.justUploaded = null
      fill(detail, h('div', { class: 'gd-empty', text: '读取中…' }))
    }
    try { st.data = await ctx.rpc.call('preset.get', { id }) } catch (e) { fill(detail, h('p', { class: 'gd-hint bad', text: `读取失败：${saveError(e)}` })); return }
    const p = st.data.preset
    if (!keepEdit || !st.edit) {
      st.edit = { skeleton: p.skeleton.map(x => ({ ...x })), rules: p.rules.map(x => ({ ...x })), title_patterns: p.title_patterns.map(x => ({ ...x })), name: p.name, extends: p.extends, dirty: false }
      st.diff = null; st.fresh = null
    }
    drawDetail()
  }
  const markDirty = () => { st.edit.dirty = true; saveBtn.disabled = false; dirtyTag.style.display = '' }
  const saveBtn = h('button', { type: 'button', class: 'gd-btn primary', 'data-act': 'preset-save', onclick: () => save() }, '保存')
  const dirtyTag = h('span', { class: 'gd-tag pending', 'data-role': 'preset-dirty', text: '草稿，未生效', style: 'display:none' })

  function drawDetail() {
    const d = st.data
    const p = d.preset
    const e = st.edit
    const nameIn = h('input', { class: 'gd-input', 'data-field': 'name', 'aria-label': '名称', value: e.name, maxlength: '60', oninput: ev => { e.name = ev.target.value; markDirty() } })
    const extSel = h('select', { class: 'gd-select', 'data-field': 'extends', 'aria-label': '继承', disabled: p.id === 'blank', onchange: ev => { e.extends = ev.target.value; markDirty() } })
    fillExtends(extSel, p.id, e.extends)
    const delBtn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'preset-remove', disabled: p.id === 'blank', title: p.id === 'blank' ? '出厂预设不能删除' : '删除文体', onclick: () => remove() }, '删除文体')
    // #48 下面三处会是 null（无问题、无提取差异、无继承层）：一律经 fill() 过滤，原生 replaceChildren 会把 null 画成文字「null」。
    fill(detail,
      h('div', { class: 'gd-row gd-preset-head' }, h('h4', { text: `${p.name}` }), h('span', { class: 'gd-role-id', text: p.id }), dirtyTag, h('span', { class: 'gd-spacer' }), delBtn),
      h('p', { class: 'gd-hint', text: `文件：${d.path}` }),
      d.problems.length ? h('p', { class: 'gd-hint bad', 'data-role': 'preset-problems', text: `问题：${d.problems.join('；')}` }) : null,
      h('div', { class: 'gd-row gd-preset-meta' }, h('label', {}, '名称 ', nameIn), h('label', {}, '继承 ', extSel)),
      samplesBlock(),
      extractBlock(),
      st.diff ? diffBlock() : null,
      listEditor('skeleton'), listEditor('rules'), listEditor('title_patterns'),
      resolvedBlock(),
      h('div', { class: 'gd-row gd-roles-foot' }, saveBtn, dmsg))
    saveBtn.disabled = !e.dirty
    dirtyTag.style.display = e.dirty ? '' : 'none'
  }

  // 范文：上传 + 统计表 + 预览 / 删除 + 上传后一键提取提示
  function samplesBlock() {
    const d = st.data
    const cat = st.catalog || []
    const input = h('input', { type: 'file', multiple: true, accept: SAMPLE_ACCEPT, style: 'display:none', 'data-role': 'sample-input', onchange: ev => { const files = [...(ev.target.files || [])]; ev.target.value = ''; if (files.length) upload(files) } })
    const up = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'sample-upload', disabled: st.busy, onclick: () => input.click() }, '上传范文')
    const rows = d.samples.map(smp => {
      const r = statsRow(smp.stats)
      const label = smp.path.replace(/^samples\//, '')
      const viewBtn = h('button', { type: 'button', class: 'gd-link', 'data-act': 'sample-preview', 'aria-label': `预览 ${label}`, disabled: st.busy || Boolean(smp.missing), title: smp.missing ? '范文文件缺失，无法预览' : '只读预览正文', onclick: () => previewSample(smp) }, '预览')
      const rmBtn = h('button', { type: 'button', class: 'gd-link', 'data-act': 'sample-remove', 'aria-label': `删除 ${label}`, disabled: st.busy, title: smp.missing ? '清理缺失范文登记' : '删除这篇范文并重算统计', onclick: () => removeSampleItem(smp) }, '删除')
      return h('tr', { 'data-sample': smp.path }, h('td', { title: smp.origin ? `原件：${smp.origin}` : '', text: label + (smp.missing ? '（文件缺失）' : '') }),
        ...['chars', 'sentence_len', 'headings', 'outline', 'table', 'list', 'numbers', 'openers'].map(k => h('td', { 'data-col': k, text: r[k] })),
        h('td', { class: 'gd-sample-ops' }, viewBtn, ' ', rmBtn))
    })
    const m = d.preset.measured
    const uploaded = st.justUploaded && st.justUploaded.presetId === d.preset.id && d.samples.length ? st.justUploaded : null
    const postBar = uploaded ? h('div', { class: 'gd-row gd-preset-next', 'data-role': 'post-upload-bar' },
      h('span', { text: cat.length ? `已入库 ${uploaded.count} 篇范文，可直接提取骨架、硬规则与标题句式。` : `已入库 ${uploaded.count} 篇范文。${NO_MODEL_GUIDE}` }),
      cat.length ? h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'sample-quick-extract', disabled: st.busy, onclick: () => extract() }, '立即提取写法') : null,
      h('button', { type: 'button', class: 'gd-link', 'data-act': 'post-upload-close', onclick: () => { st.justUploaded = null; drawDetail() } }, '知道了')) : null
    return h('section', { class: 'gd-preset-sec', 'data-role': 'preset-samples' },
      h('div', { class: 'gd-row' }, h('h5', { text: `范文（${d.samples.length}）` }), up, input),
      h('p', { class: 'gd-hint', text: '支持 .md / .txt 直接入库；Word、Excel、PPT、PDF、.doc、ODT、RTF 等内置转为 Markdown（无需安装外部工具，纯扫描件需先 OCR），原件与 .md 同一次提交。统计由程序计算，不经模型。' }),
      postBar,
      d.samples.length ? h('div', { class: 'gd-roles-wrap' }, h('table', { class: 'gd-roles-table gd-stats-table', 'data-role': 'sample-stats' },
        h('thead', {}, h('tr', {}, ...['范文', '字数', '平均句长', '# 标题 一/二/三级', '序号标题 一、/（一）', '表格', '列表', '数字写法（阿拉伯/汉字）', '常用起句', '操作'].map(t => h('th', { text: t })))), h('tbody', {}, ...rows))) : h('p', { class: 'gd-empty', text: '还没有范文。' }),
      m?.samples ? h('p', { class: 'gd-hint', 'data-role': 'measured', text: `合计 ${m.samples} 篇：字数 ${m.chars.join('–')}，平均句长 ${m.sentence_len.join('–')}；写入 style.measured。` }) : null)
  }
  function closePreview() {
    st.previewSeq++
    st.preview = null
    previewHost.style.display = 'none'
    fill(previewHost)
  }
  function drawPreview() {
    const pv = st.preview
    if (!pv) { previewHost.style.display = 'none'; fill(previewHost); return }
    const label = pv.path.replace(/^samples\//, '')
    const closeBtn = h('button', { type: 'button', class: 'gd-link', 'data-act': 'sample-preview-close', 'aria-label': '关闭预览', onclick: () => closePreview() }, '关闭')
    const rmBtn = h('button', { type: 'button', class: 'gd-btn small', 'data-act': 'sample-preview-remove', disabled: st.busy || pv.loading, onclick: () => removeSampleItem({ path: pv.path, origin: pv.origin || '' }) }, '删除范文')
    const metaParts = []
    if (pv.origin) metaParts.push(`原件：${pv.origin.replace(/^samples\//, '')}`)
    if (typeof pv.chars === 'number') metaParts.push(`原文共 ${pv.chars} 字符`)
    if (pv.stats && typeof pv.stats.chars === 'number') metaParts.push(`去标记 ${pv.stats.chars} 字`)
    const dialog = h('div', {
      class: 'gd-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': `预览范文 ${label}`,
      'data-role': 'sample-preview',
      'data-sample': pv.path,
      tabindex: '-1',
      onkeydown: ev => { if (ev?.key === 'Escape') { ev.stopPropagation?.(); closePreview() } },
    },
    h('div', { class: 'gd-modal-head' }, h('strong', { text: label }), closeBtn),
    metaParts.length ? h('div', { class: 'gd-hint gd-modal-meta', text: metaParts.join(' · ') }) : null,
    pv.truncated ? h('div', { class: 'gd-hint gd-modal-warn', 'data-role': 'sample-preview-truncated', text: `正文较长，仅展示前 ${pv.content.length} 字符（全文共 ${pv.chars} 字符）。` }) : null,
    h('div', { class: 'gd-modal-body' },
      pv.loading ? h('div', { class: 'gd-empty', text: '正在读取范文正文…' })
        : pv.error ? h('p', { class: 'gd-hint bad', text: `读取失败：${pv.error}` })
          : h('pre', { class: 'gd-modal-pre', 'data-role': 'sample-preview-content', text: pv.content })),
    h('div', { class: 'gd-row gd-modal-foot' }, rmBtn, h('span', { class: 'gd-spacer' }), h('button', { type: 'button', class: 'gd-btn small primary', 'data-act': 'sample-preview-ok', onclick: () => closePreview() }, '关闭')))
    const mask = h('div', { class: 'gd-modal-mask', 'data-role': 'sample-preview-mask', onclick: ev => { if (ev?.target === mask) closePreview() } }, dialog)
    previewHost.style.display = ''
    fill(previewHost, mask)
    dialog.focus?.()
  }
  async function previewSample(smp) {
    const id = st.open
    const seq = ++st.previewSeq
    st.preview = { id, path: smp.path, origin: smp.origin || '', loading: true, content: '', chars: undefined, truncated: false, stats: smp.stats, error: '' }
    drawPreview()
    try {
      const out = await ctx.rpc.call('preset.sample_read', { id, path: smp.path })
      if (st.previewSeq !== seq || st.open !== id) return
      st.preview = { id, path: out.path, origin: out.origin, loading: false, content: out.content, chars: out.chars, truncated: out.truncated, stats: out.stats, error: '' }
      drawPreview()
    } catch (e) {
      if (st.previewSeq !== seq || st.open !== id) return
      st.preview = { id, path: smp.path, origin: smp.origin || '', loading: false, content: '', error: saveError(e) }
      drawPreview()
    }
  }
  async function removeSampleItem(smp) {
    const id = st.open
    const label = smp.path.replace(/^samples\//, '')
    const ok = await ctx.ui.confirm?.(`删除范文「${label}」？将同步移除统计文件${smp.origin ? `与原件（${smp.origin.replace(/^samples\//, '')}）` : ''}并重算 style.measured（不改动已保存的骨架与规则，可从 Git 历史找回）。`)
    if (!ok) return
    st.busy = true
    drawDetail()
    if (st.preview) drawPreview()
    try {
      const out = await ctx.rpc.call('preset.sample_remove', { id, path: smp.path })
      if (st.preview?.path === smp.path) closePreview()
      if (!out.samples?.length && st.justUploaded?.presetId === id) st.justUploaded = null
      const summary = out.measured?.samples ? `剩余 ${out.measured.samples} 篇，统计已重算` : '已无范文，style.measured 已清空'
      show('good', `已删除范文「${label}」（${summary}${out.commit ? `，提交 ${out.commit.slice(0, 7)}` : ''}）`)
    } catch (e) { show('bad', `删除范文失败：${saveError(e)}`) } finally {
      st.busy = false
      await loadList()
      if (st.open === id) await openPreset(id, { keepEdit: true })
    }
  }
  async function upload(files) {
    const id = st.open
    const { batches, rejected } = uploadBatches(files)
    for (const r of rejected) ctx.ui.notify(`${r.name} 未上传：${r.error}`, 'error')
    if (!batches.length) {
      if (rejected.length) show('bad', rejected.map(r => `${r.name} 未上传：${r.error}`).join('；'))
      return
    }
    st.busy = true
    drawDetail()
    const notes = []
    let addedCount = 0
    try {
      for (const batch of batches) {
        show('', `正在入库 ${batch.map(f => f.name).join('、')}…`)
        const { task } = await ctx.rpc.call('preset.add_samples', { id, files: await Promise.all(batch.map(async f => ({ name: f.name, data_base64: await toBase64(f) }))) })
        let t = null
        for (let i = 0; i < 240; i++) {
          t = await ctx.rpc.call('task.get', { task })
          if (t.state !== 'running') break
          await new Promise(r => setTimeout(r, 1000))
        }
        if (!t || t.state === 'running') throw new Error('范文入库超时')
        if (t.state === 'unknown') throw new Error('入库任务丢失')
        for (const e of t.samples?.errors || []) notes.push(`${e.name} 未入库：${e.error}`)
        if (t.state === 'failed' && !t.samples?.added?.length) notes.push(t.error)
        else {
          addedCount += t.samples.added.length
          notes.push(`已入库 ${t.samples.added.map(a => a.path.replace(/^samples\//, '')).join('、')}（提交 ${t.samples.commit.slice(0, 7)}）`)
        }
      }
      if (addedCount > 0) st.justUploaded = { presetId: id, count: addedCount }
      show(notes.some(n => /未入库|失败/.test(n)) ? 'bad' : 'good', notes.join('；'))
    } catch (e) { show('bad', `范文入库失败：${saveError(e)}`) } finally {
      st.busy = false
      await loadList()
      if (st.open === id) await openPreset(id, { keepEdit: true })
    }
  }

  // 提取：选模型 → 逐块 models.respond → 依据核对 → 与现值、上次提取结果比出差异
  function extractBlock() {
    const d = st.data
    const sel = h('select', { class: 'gd-select', 'data-act': 'extract-model', 'aria-label': '提取用模型', onchange: ev => { st.model = ev.target.value } })
    const cat = st.catalog || []
    fill(sel, ...cat.map(m => h('option', { value: modelValue(m), text: m.label })))
    if (!st.model && cat.length) st.model = modelValue(cat[0])
    sel.value = st.model
    const hasBaseline = KINDS.some(k => d.baseline[k].length)
    const btn = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'preset-extract', disabled: st.busy || !d.samples.length || !cat.length, onclick: () => extract() }, hasBaseline ? '重新提取' : '提取')
    const cancel = h('button', { type: 'button', class: 'gd-link', 'data-act': 'extract-cancel', style: st.extracting && st.busy ? '' : 'display:none', onclick: () => { if (st.extracting) st.extracting.cancelled = true } }, '取消')
    return h('section', { class: 'gd-preset-sec', 'data-role': 'preset-extract' },
      h('div', { class: 'gd-row' }, h('h5', { text: '提取' }), sel, btn, cancel),
      h('p', { class: 'gd-hint', text: `由「提取预设」角色从范文提取骨架、硬规则候选与标题句式，每条带依据；结果先呈差异表，可点「一键并入并保存」直接生效，或先「并入草稿」微调后再保存。每块最长等 ${EXTRACT_TIMEOUT_MS / 1000} 秒。` }),
      cat.length ? null : h('p', { class: 'gd-hint bad', 'data-role': 'extract-no-model', text: NO_MODEL_GUIDE }),
      h('div', { class: 'gd-hint', 'data-role': 'extract-progress', text: st.extracting?.note || '' }))
  }
  async function extract() {
    const id = st.open
    const run = { cancelled: false, note: '准备范文…' }
    st.justUploaded = null
    st.extracting = run
    st.busy = true
    drawDetail()
    const progress = text => { run.note = text; const el = detail.querySelector('[data-role="extract-progress"]'); if (el) el.textContent = text }
    try {
      const prep = await ctx.rpc.call('preset.extract', { id })
      if (!prep.chunks.length) throw new Error('没有可提取的范文')
      // 模型：extract 角色配了就用角色的（含备用模型），否则用这里选的。
      const pick = parseModelValue(st.model)
      const model = prep.role.model.model ? { provider: prep.role.model.provider, model: prep.role.model.model } : pick
      if (!model.model) throw new Error(NO_MODEL_GUIDE)
      const fallback = prep.role.fallback.model ? { provider: prep.role.fallback.provider, model: prep.role.fallback.model } : null
      let list = null
      try { list = await ctx.host.models.list() } catch { list = null }
      const out = await runExtraction({
        chunks: prep.chunks, respond: input => ctx.host.models.respond(input), modelIdOf: ref => respondModelId(ref, list),
        model, fallback, effort: prep.role.model.model ? prep.role.model.reasoning_effort : '', presetName: prep.name,
        onProgress: (i, n, note) => progress(`第 ${i + 1}/${n} 块：${note}`), cancelled: () => run.cancelled || st.open !== id,
      })
      if (st.open !== id) return
      const current = { skeleton: st.edit.skeleton, rules: st.edit.rules, title_patterns: st.edit.title_patterns }
      st.fresh = out.candidates
      st.diff = diffExtraction(current, st.data.baseline, out.candidates).map(x => ({ ...x }))
      const skipped = [...prep.skipped.map(s => `${s.sample}：${s.reason}`), ...out.failed.map(f => `${f.sample}（第 ${f.part} 块）：${f.error}`)]
      const merge = out.consolidated ? `已把 ${prep.chunks.length} 块的结果合并成一套通用结构${out.dropped ? `（${out.dropped} 条指不回候选，已丢弃）` : ''}。` : out.consolidateError ? `合并失败（${out.consolidateError}），以下按标题去重列出。` : ''
      run.note = `提取完成（${out.used.join('、')}）：${counts(st.diff)}。${merge}${skipped.length ? `部分范文未参与提取：${skipped.join('；')}` : ''}`
      show(skipped.length ? 'bad' : 'good', run.note)
    } catch (e) { run.note = `提取失败：${errText(e)}`; show('bad', run.note) } finally {
      st.busy = false
      if (st.extracting === run) st.extracting = { note: run.note }
      if (st.open === id) drawDetail()
    }
  }
  const counts = diff => ['added', 'modified', 'unchanged'].map(c => `${CHANGE_LABEL[c]} ${diff.filter(x => x.change === c).length}`).join('，')

  function diffBlock() {
    const rows = []
    for (const kind of KINDS) for (const dd of st.diff.filter(x => x.kind === kind)) {
      const box = h('input', { type: 'checkbox', 'data-act': 'diff-take', 'aria-label': '采用', disabled: dd.change === 'unchanged', onchange: ev => { dd.take = ev.target.checked } })
      box.checked = dd.take
      const text = kind === 'skeleton' ? `${'　'.repeat((dd.item.level || 1) - 1)}${dd.item.title}` : kind === 'rules' ? `[${RULE_LEVEL_LABEL[dd.item.level]}·${dd.item.check === 'program' ? '程序' : '模型'}] ${dd.item.text}` : `${dd.item.text}${dd.item.example ? `（例：${dd.item.example}）` : ''}`
      const cur = dd.current ? (kind === 'rules' ? `[${RULE_LEVEL_LABEL[dd.current.level]}·${dd.current.check === 'program' ? '程序' : '模型'}] ${dd.current.text}` : kind === 'skeleton' ? dd.current.title : dd.current.text) : ''
      rows.push(h('tr', { 'data-diff': dd.change, 'data-kind': kind }, h('td', {}, box), h('td', { text: KIND_LABEL[kind] }),
        h('td', { class: `gd-diff-${dd.change}`, text: CHANGE_LABEL[dd.change] + (dd.flag ? `（${FLAG_LABEL[dd.flag]}）` : '') }),
        h('td', {}, h('div', { text }), dd.change === 'modified' ? h('div', { class: 'gd-hint', text: `现值：${cur}` }) : null),
        h('td', { class: 'gd-basis' }, ...(dd.item.basis || []).map(b => h('div', { class: b.verified === false ? 'bad' : '', text: basisText(b) })))))
    }
    const applySave = h('button', { type: 'button', class: 'gd-btn primary', 'data-act': 'diff-apply-save', disabled: st.busy, onclick: () => applyAndSave() }, '一键并入并保存')
    const apply = h('button', { type: 'button', class: 'gd-btn', 'data-act': 'diff-apply', disabled: st.busy, onclick: () => applyDiff() }, '并入草稿')
    const drop = h('button', { type: 'button', class: 'gd-link', 'data-act': 'diff-drop', disabled: st.busy, onclick: () => { st.diff = null; st.fresh = null; drawDetail() } }, '放弃')
    return h('section', { class: 'gd-preset-sec', 'data-role': 'preset-diff' },
      h('div', { class: 'gd-row' }, h('h5', { text: `提取结果（${counts(st.diff)}）` }), applySave, apply, drop),
      h('p', { class: 'gd-hint', text: '已手改过的条目默认不覆盖。核对勾选后可直接「一键并入并保存」写入 preset.yaml，或先「并入草稿」在下方微调。' }),
      h('div', { class: 'gd-roles-wrap' }, h('table', { class: 'gd-roles-table gd-diff-table' }, h('thead', {}, h('tr', {}, ...['采用', '类别', '差异', '内容', '依据（范文 · 位置 · 原文）'].map(t => h('th', { text: t })))), h('tbody', {}, ...rows))))
  }
  function applyDiff() {
    const keys = new Set(st.diff.filter(x => x.take).map(x => `${x.kind}\u0001${x.key}`))
    const merged = applyExtraction({ skeleton: st.edit.skeleton, rules: st.edit.rules, title_patterns: st.edit.title_patterns }, st.diff, keys)
    Object.assign(st.edit, merged)
    st.edit.baseline = st.fresh
    st.diff = null
    markDirty()
    drawDetail()
    show('', `已并入草稿（${keys.size} 条），检查后点「保存」生效。`)
    return keys.size
  }
  async function applyAndSave() {
    if (!st.diff?.length) return
    const selected = st.diff.filter(x => x.take)
    if (!selected.length) { show('bad', '未勾选任何提取条目，请先勾选或点「放弃」。'); return }
    applyDiff()
    await save()
  }

  // 骨架 / 规则 / 标题句式编辑
  function listEditor(kind) {
    const list = st.edit[kind]
    const rows = list.map((item, i) => {
      const del = h('button', { type: 'button', class: 'gd-link', 'data-act': 'row-remove', 'aria-label': '删除', onclick: () => { list.splice(i, 1); markDirty(); drawDetail() } }, '删除')
      const basis = h('td', { class: 'gd-basis' }, ...(item.basis || []).map(b => h('div', { class: b.verified === false ? 'bad' : '', text: basisText(b) })))
      if (kind === 'skeleton') {
        const lv = h('select', { class: 'gd-select', 'data-field': 'level', 'aria-label': '层级', onchange: e => { item.level = Number(e.target.value); markDirty() } }, ...[1, 2, 3].map(n => h('option', { value: String(n), text: `${n} 级` })))
        lv.value = String(item.level || 1)
        return h('tr', { 'data-row': kind }, h('td', {}, h('input', { class: 'gd-input', 'data-field': 'title', 'aria-label': '标题', value: item.title, oninput: e => { item.title = e.target.value; markDirty() } })), h('td', {}, lv), basis, h('td', {}, del))
      }
      if (kind === 'rules') {
        const lv = h('select', { class: 'gd-select', 'data-field': 'level', 'aria-label': '级别', onchange: e => { item.level = e.target.value; markDirty() } }, h('option', { value: 'must', text: '必须' }), h('option', { value: 'should', text: '建议' }))
        lv.value = item.level || 'should'
        const ck = h('select', { class: 'gd-select', 'data-field': 'check', 'aria-label': '检查方式', onchange: e => { item.check = e.target.value; markDirty() } }, h('option', { value: 'program', text: '程序判定' }), h('option', { value: 'model', text: '模型判定' }))
        ck.value = item.check || 'model'
        return h('tr', { 'data-row': kind }, h('td', {}, h('input', { class: 'gd-input wide', 'data-field': 'text', 'aria-label': '规则', value: item.text, oninput: e => { item.text = e.target.value; markDirty() } })), h('td', {}, lv, ck), basis, h('td', {}, del))
      }
      return h('tr', { 'data-row': kind }, h('td', {}, h('input', { class: 'gd-input', 'data-field': 'text', 'aria-label': '句式', value: item.text, oninput: e => { item.text = e.target.value; markDirty() } }),
        h('input', { class: 'gd-input', 'data-field': 'example', 'aria-label': '实例', placeholder: '实例', value: item.example || '', oninput: e => { item.example = e.target.value; markDirty() } })), h('td', {}), basis, h('td', {}, del))
    })
    const add = h('button', { type: 'button', class: 'gd-link', 'data-act': `add-${kind}`, onclick: () => { list.push(kind === 'skeleton' ? { title: '', level: 1 } : kind === 'rules' ? { text: '', level: 'must', check: 'model' } : { text: '' }); markDirty(); drawDetail() } }, `添加${KIND_LABEL[kind]}`)
    const head = { skeleton: ['标题', '层级', '依据', ''], rules: ['规则', '级别 / 检查方式', '依据', ''], title_patterns: ['句式 / 实例', '', '依据', ''] }[kind]
    return h('section', { class: 'gd-preset-sec', 'data-role': `edit-${kind}` },
      h('div', { class: 'gd-row' }, h('h5', { text: `${KIND_LABEL[kind]}（${list.length}）` }), add),
      list.length ? h('div', { class: 'gd-roles-wrap' }, h('table', { class: 'gd-roles-table gd-edit-table' }, h('thead', {}, h('tr', {}, ...head.map(t => h('th', { text: t })))), h('tbody', {}, ...rows))) : null)
  }

  function resolvedBlock() {
    const r = st.data.resolved
    if (r.layers.length < 2) return null
    return h('section', { class: 'gd-preset-sec', 'data-role': 'preset-resolved' },
      h('h5', { text: `继承后生效（${r.layers.map(l => l.name).join(' → ')}）` }),
      h('p', { class: 'gd-hint', text: `骨架：${r.skeleton.map(k => `${k.title}〔${k.from}〕`).join('、') || '—'}` }),
      h('p', { class: 'gd-hint', text: `规则：${r.rules.map(x => `${x.id} ${x.text}〔${x.from}〕`).join('；') || '—'}` }),
      Object.keys(r.roles).length ? h('p', { class: 'gd-hint', text: `角色覆盖：${JSON.stringify(r.roles)}` }) : null)
  }

  async function save() {
    const e = st.edit
    const id = st.open
    const clean = list => list.map(({ from, ...rest }) => rest)
    const body = { id, name: e.name.trim(), skeleton: clean(e.skeleton.filter(k => k.title.trim())), rules: clean(e.rules.filter(r => r.text.trim())), title_patterns: clean(e.title_patterns.filter(p => p.text.trim())) }
    if (id !== 'blank') body.extends = e.extends || ''
    const over = overLimit(body)
    if (over.length) { show('bad', `没有保存：${over.join('；')}`); return false }
    if (e.baseline) body.baseline = Object.fromEntries(KINDS.map(k => [k, (e.baseline[k] || []).slice(0, MERGED_LIMIT[k])]))
    saveBtn.disabled = true
    try {
      const out = await ctx.rpc.call('preset.save', body)
      show('good', out.commit ? `已保存到 preset.yaml 并提交（${out.commit.slice(0, 7)}）；新建稿选这个文体即按它拼上下文。` : '没有变化，preset.yaml 未改动。')
      await loadList()
      await openPreset(id)
      return true
    } catch (err) { show('bad', saveError(err)); saveBtn.disabled = false; return false }
  }
  async function remove() {
    const p = st.data.preset
    const ok = await ctx.ui.confirm?.(`删除文体「${p.name}」？范文与配置一起删除（仓库里留有提交历史）。`)
    if (!ok) return
    try {
      const out = await ctx.rpc.call('preset.remove', { id: p.id })
      show('good', `已删除「${p.name}」（提交 ${out.commit.slice(0, 7)}）`)
      st.open = ''; st.data = null; st.edit = null
      fill(detail)
      await loadList()
    } catch (err) { show('bad', saveError(err)) }
  }

  try {
    const [, person] = await Promise.all([loadList(), ctx.host.bots.models.list().catch(err => ({ error: err }))])
    st.catalog = person?.error ? [] : catalogModels(person)
  } catch (e) { box.lastChild.textContent = `读取失败：${errText(e)}`; return }
  fillExtends(newExt)
  fill(box,
    h('h3', { text: '文体预设' }),
    h('p', { class: 'gd-hint', text: '一类材料怎么写：骨架、硬规则、文风、范文。新建稿时选文体，起草时按它拼「引用内容」。' }),
    listBox,
    h('div', { class: 'gd-row gd-preset-new' }, newName, newId, newExt, newBtn, newSampleBtn, newSampleInput),
    msg, detail, previewHost)
  // #46 已改未保存（「草稿，未生效」）：设置抽屉据此拦 Esc / 点遮罩，不静默丢编辑（见 index.mjs mountSettingSections）。
  return { dirty: () => !!st.edit?.dirty }
}
