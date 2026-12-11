// #65 范文与数据源零门槛接入：范文预览删除、上传建文体、一键提取与一键并入并保存、
// 只读目录浏览 source.browse_dirs（安全边界）、出厂 local 默认 COMMON_DOC_INCLUDES、
// 数据源保存即测 / 保存并重建索引、平台参数指引与脱敏错误排查、开箱引导直达入口与 #64 状态同步。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir, symlink, chmod } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { assertContracts, validateModel } from '../sdk/harness/contracts.mjs'
import { DraftRepo } from '../src/server/repo.mjs'
import { savePreset, addSamples, readSample, removeSample, SAMPLE_READ_MAX_CHARS } from '../src/server/presets.mjs'
import { defaultSources, normalizeSources, DEFAULT_INCLUDE, COMMON_DOC_INCLUDES } from '../src/server/sources-core.mjs'
import { browseDirs, BROWSE_MAX_LIMIT } from '../src/server/sources.mjs'
import { suggestNameFromFile, uniquePresetId } from '../src/client/presets.mjs'
import { mountPresets } from '../src/client/settings-presets.mjs'
import { mountSources, SOURCE_PARAM_GUIDE, redactSecret, troubleshootHint, appendRoot } from '../src/client/settings-sources.mjs'
import { guideSteps, mountGuide } from '../src/client/onboarding.mjs'
import { sampleStats } from '../src/server/preset-core.mjs'

const contract = assertContracts(JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8')))
const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)

const tick = () => new Promise(r => setTimeout(r, 0))

async function setupServer({ homeDir } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd65-repo-'))
  const dataDir = await mkdtemp(join(tmpdir(), 'gd65-data-'))
  const rpcs = new Map()
  const cleanups = []
  const ac = new AbortController()
  const ctx = {
    config: { draftsRoot: root },
    paths: { dataDir },
    signal: ac.signal,
    log: { info() {}, warn() {} },
    lifecycle: { add: fn => cleanups.push(fn) },
    extensions: {
      rpc: { register: (name, fn) => rpcs.set(name, fn) },
      tools: { register() {} },
      commands: { register() {} },
      actions: { register() {} },
    },
  }
  apply(ctx, { root, dataDir, ...(homeDir ? { homeDir } : {}) })
  const call = (name, input = null) => {
    const fn = rpcs.get(name)
    assert.ok(fn, `RPC registered: ${name}`)
    return fn(input, { identity: { sessionId: 's1', surface: 'ui' }, messages: { emit() {} } })
  }
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  const done = async () => {
    ac.abort()
    for (const fn of cleanups.reverse()) await fn()
    await rm(root, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
  return { root, dataDir, call, git, rpcs, done }
}

// ---------- 最小假 DOM（支持 fill / replaceChildren / 事件冒泡 / querySelector） ----------
function h(tag, attrs = {}, ...kids) {
  const el = {
    tag,
    attrs: {},
    className: '',
    style: { display: '' },
    children: [],
    listeners: {},
    disabled: false,
    checked: false,
    value: '',
    textContent: '',
    focused: 0,
    scrolled: 0,
    parent: null,
    dataset: {},
    focus() { this.focused++ },
    scrollIntoView() { this.scrolled++ },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v) },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn) },
    replaceChildren(...next) {
      this.children = []
      for (const c of next.flat()) {
        if (typeof c === 'string' || typeof c === 'number') this.children.push({ text: String(c) })
        else if (c && typeof c === 'object') { c.parent = this; this.children.push(c) }
      }
    },
    append(...next) {
      for (const c of next.flat()) {
        if (typeof c === 'string' || typeof c === 'number') this.children.push({ text: String(c) })
        else if (c && typeof c === 'object') { c.parent = this; this.children.push(c) }
      }
    },
    click() {
      if (this.disabled) return
      const ev = { target: this, currentTarget: this, stopped: false, stopPropagation() { this.stopped = true } }
      this.attrs.onclick?.(ev)
      if (!ev.stopped && this.parent) this.parent.attrs?.onclick?.(ev)
    },
    querySelector(sel) { return matchSelector(this, sel)[0] || null },
    querySelectorAll(sel) { return matchSelector(this, sel) },
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined) continue
    if (k === 'class') { el.className = v; el.attrs.class = v }
    else if (k === 'text') el.textContent = String(v)
    else if (k === 'value') { el.value = String(v); el.attrs.value = String(v) }
    else if (k === 'disabled') el.disabled = Boolean(v)
    else if (k === 'style' && typeof v === 'string') {
      const m = v.match(/display\s*:\s*([^;]+)/)
      el.style = { display: m ? m[1].trim() : '', cssText: v }
    } else el.attrs[k] = v
  }
  for (const c of kids.flat()) {
    if (c === null || c === undefined || c === false) continue
    if (typeof c === 'string' || typeof c === 'number') el.children.push({ text: String(c) })
    else { c.parent = el; el.children.push(c) }
  }
  Object.defineProperty(el, 'lastElementChild', { get: () => [...el.children].reverse().find(c => c.tag) || null })
  return el
}
function matchOne(el, part) {
  if (!el?.tag) return false
  const tagM = part.match(/^([a-z0-9]+)/i)
  if (tagM && el.tag !== tagM[1]) return false
  for (const m of part.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)) {
    if (!(m[1] in el.attrs)) return false
    if (m[2] !== undefined && String(el.attrs[m[1]]) !== m[2]) return false
  }
  return true
}
function matchSelector(root, sel) {
  const parts = sel.split(',').map(s => s.trim()).filter(Boolean)
  const out = []
  const walk = node => {
    for (const c of node.children || []) {
      if (!c.tag) continue
      if (parts.some(p => matchOne(c, p))) out.push(c)
      walk(c)
    }
  }
  walk(root)
  return out
}
const find = (root, pred) => {
  for (const c of root?.children || []) {
    if (c.tag && pred(c)) return c
    const hit = find(c, pred)
    if (hit) return hit
  }
  return null
}
const findAll = (root, pred, out = []) => {
  for (const c of root?.children || []) {
    if (c.tag && pred(c)) out.push(c)
    findAll(c, pred, out)
  }
  return out
}
const byAct = (root, act) => find(root, e => e.attrs['data-act'] === act)
const byRole = (root, role) => find(root, e => e.attrs['data-role'] === role)
const fieldIn = (root, name) => find(root, e => e.attrs['data-field'] === name)
const textOf = el => {
  if (!el) return ''
  if (typeof el.text === 'string') return el.text
  return [el.textContent || '', ...(el.children || []).map(textOf)].filter(Boolean).join(' ')
}
const fire = (el, type, val, prop = 'value') => {
  el[prop] = val
  const ev = { target: el, key: val, stopped: false, stopPropagation() { this.stopped = true } }
  el.attrs[`on${type}`]?.(ev)
  return ev
}
const fakeFile = (name, content) => {
  const buf = Buffer.from(content, 'utf8')
  return { name, size: buf.length, async arrayBuffer() { return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) } }
}

// =====================================================================
// 1. 契约登记与校验
// =====================================================================
test('#65 contracts: preset.sample_read, preset.sample_remove and source.browse_dirs are declared and bounded', () => {
  assert.deepEqual(contract.rpc['preset.sample_read'], { description: contract.rpc['preset.sample_read'].description, input: 'presetSampleRef', output: 'presetSampleReadOutput' })
  assert.deepEqual(contract.rpc['preset.sample_remove'], { description: contract.rpc['preset.sample_remove'].description, input: 'presetSampleRef', output: 'presetSampleRemoveOutput' })
  assert.deepEqual(contract.rpc['source.browse_dirs'], { description: contract.rpc['source.browse_dirs'].description, input: 'sourceBrowseDirsInput', output: 'sourceBrowseDirsOutput' })
  assert.equal(contract.models.presetSampleReadOutput.properties.content.maxLength, SAMPLE_READ_MAX_CHARS)
  assert.ok(SAMPLE_READ_MAX_CHARS * 3 < 2000000, 'preview payload fits well below host 2MB RPC limit')
  assert.equal(contract.models.sourceBrowseDirsInput.properties.limit.maximum, BROWSE_MAX_LIMIT)
  assert.throws(() => validateModel(contract, 'presetSampleRef', { id: 'a', path: 'samples/x.md', extra: 1 }), /unknown property/)
  assert.throws(() => validateModel(contract, 'sourceBrowseDirsInput', { limit: 201 }), /outside range/)
  assert.deepEqual(validateModel(contract, 'sourceBrowseDirsInput', {}), {})
})

// =====================================================================
// 2. preset.sample_read & preset.sample_remove 后端 + 安全 + 回滚 + sample.from_doc
// =====================================================================
test('#65 preset.sample_read & preset.sample_remove: read, truncate, delete origin/stats/md, recompute measured, keep YAML comments, single commit, reject bad paths & symlinks', async () => {
  const s = await setupServer()
  const outside = await mkdtemp(join(tmpdir(), 'gd65-outside-'))
  try {
    const repo = new DraftRepo(s.root)
    await savePreset(repo, { id: 'huibao', create: true, name: '汇报' })
    const presetFile = join(s.root, 'presets/huibao/preset.yaml')
    await writeFile(presetFile, `# 用户自定义注释\n${await readFile(presetFile, 'utf8')}custom_note: 保留我\n`, 'utf8')
    const convert = async buf => `# 标题\n\n${buf.toString('utf8')}\n`
    const added = await addSamples(repo, 'huibao', [
      { name: '第一篇.md', buffer: Buffer.from('# 一、情况\n\n今年完成投资12亿元。今年推进顺利。\n') },
      { name: '第二篇.docx', buffer: Buffer.from('这是办公文档转换正文。') },
    ], { convert })
    assert.equal(added.added.length, 2)

    // 正常只读预览
    const r1 = await s.call('preset.sample_read', { id: 'huibao', path: 'samples/第二篇.docx.md' })
    assert.equal(r1.origin, 'samples/第二篇.docx')
    assert.match(r1.content, /这是办公文档转换正文/)
    assert.equal(r1.truncated, false)
    assert.equal(typeof r1.stats.chars, 'number')
    assert.ok(r1.chars > 0)

    // 超长截断（通过 readSample 注入小上限验证截断语义）
    const trunc = await readSample(repo, 'huibao', 'samples/第一篇.md', { maxChars: 6 })
    assert.equal(trunc.truncated, true)
    assert.equal(trunc.content.length, 6)
    assert.ok(trunc.chars > 6)

    // 非法路径、未登记文件、符号链接均被拒绝
    for (const bad of ['../preset.yaml', 'samples/../preset.yaml', 'samples/sub/a.md', 'samples/.hide.md', 'samples/a.txt', '/etc/passwd', 'samples/unregistered.md']) {
      await writeFile(join(s.root, 'presets/huibao/samples/unregistered.md'), 'secret')
      await assert.rejects(s.call('preset.sample_read', { id: 'huibao', path: bad }), /invalid_input|not_found/, bad)
    }
    const secretFile = join(outside, 'secret.txt')
    await writeFile(secretFile, 'TOP_SECRET_VALUE')
    await symlink(secretFile, join(s.root, 'presets/huibao/samples/evil.md'))
    const rawWithEvil = YAML.parse(await readFile(presetFile, 'utf8'))
    rawWithEvil.samples.push('samples/evil.md')
    await writeFile(presetFile, `# 用户自定义注释\n${YAML.stringify(rawWithEvil)}`, 'utf8')
    await assert.rejects(s.call('preset.sample_read', { id: 'huibao', path: 'samples/evil.md' }), /invalid_input: .*符号链接/)
    // 删除软链接条目只移除链接本身，绝不删外部目标文件
    const rmEvil = await s.call('preset.sample_remove', { id: 'huibao', path: 'samples/evil.md' })
    assert.deepEqual(rmEvil.removed_files, ['samples/evil.md'])
    assert.equal(await readFile(secretFile, 'utf8'), 'TOP_SECRET_VALUE')

    // 删除办公文档范文：.md / .stats.json / 原件同步删除，style.measured 重算，单次提交，保留注释与 custom_note
    const headBefore = s.git('rev-parse', 'HEAD')
    const rmDocx = await s.call('preset.sample_remove', { id: 'huibao', path: 'samples/第二篇.docx.md' })
    assert.deepEqual(rmDocx.removed_files.sort(), ['samples/第二篇.docx', 'samples/第二篇.docx.md', 'samples/第二篇.docx.md.stats.json'])
    assert.deepEqual(rmDocx.samples, ['samples/第一篇.md'])
    assert.equal(rmDocx.measured.samples, 1)
    assert.ok(rmDocx.commit)
    assert.equal(existsSync(join(s.root, 'presets/huibao/samples/第二篇.docx')), false)
    assert.equal(existsSync(join(s.root, 'presets/huibao/samples/第二篇.docx.md')), false)
    assert.equal(existsSync(join(s.root, 'presets/huibao/samples/第二篇.docx.md.stats.json')), false)
    assert.deepEqual(s.git('log', '--format=%s', `${headBefore}..HEAD`).split('\n'), ['删除文体范文：汇报（huibao）× 第二篇.docx.md'])
    const yamlAfter = await readFile(presetFile, 'utf8')
    assert.match(yamlAfter, /# 用户自定义注释/)
    assert.match(yamlAfter, /custom_note: 保留我/)

    // 悬空缺失范文允许清理，删空最后一篇后 style.measured 归 {}
    await rm(join(s.root, 'presets/huibao/samples/第一篇.md'))
    await assert.rejects(s.call('preset.sample_read', { id: 'huibao', path: 'samples/第一篇.md' }), /not_found: 范文文件缺失/)
    const rmLast = await s.call('preset.sample_remove', { id: 'huibao', path: 'samples/第一篇.md' })
    assert.deepEqual(rmLast.samples, [])
    assert.deepEqual(rmLast.measured, {})
    assert.equal(existsSync(join(s.root, 'presets/huibao/samples/第一篇.md.stats.json')), false)

    // 重复删除报 not_found
    await assert.rejects(s.call('preset.sample_remove', { id: 'huibao', path: 'samples/第一篇.md' }), /not_found/)

    // sample.from_doc 对未定稿草稿仍拒 not_frozen
    const { id: draftId } = await s.call('doc.create', { title: '草稿不可设范文', preset: 'huibao', start_mode: 'brief', brief: '' })
    await assert.rejects(s.call('sample.from_doc', { id: draftId, preset: 'huibao' }), /not_frozen/)
  } finally {
    await s.done()
    await rm(outside, { recursive: true, force: true })
  }
})

test('#65 removeSample: restores moved sample files and preset.yaml cleanly when git commit fails', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd65-rollback-'))
  try {
    const repo = new DraftRepo(root)
    await savePreset(repo, { id: 'tongzhi', create: true, name: '通知' })
    await addSamples(repo, 'tongzhi', [{ name: '示例.md', buffer: Buffer.from('# 示例\n\n正文内容。\n') }])
    const hook = join(root, '.git/hooks/pre-commit')
    await writeFile(hook, '#!/bin/sh\nexit 1\n', 'utf8')
    await chmod(hook, 0o755)
    const beforeYaml = await readFile(join(root, 'presets/tongzhi/preset.yaml'), 'utf8')
    const beforeHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
    await assert.rejects(removeSample(repo, 'tongzhi', 'samples/示例.md'))
    assert.equal(await readFile(join(root, 'presets/tongzhi/preset.yaml'), 'utf8'), beforeYaml)
    assert.equal(existsSync(join(root, 'presets/tongzhi/samples/示例.md')), true)
    assert.equal(existsSync(join(root, 'presets/tongzhi/samples/示例.md.stats.json')), true)
    assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), beforeHead)
    assert.equal(execFileSync('git', ['status', '--short'], { cwd: root, encoding: 'utf8' }).trim(), '')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// =====================================================================
// 3. source.browse_dirs 只读安全边界与目录预览
// =====================================================================
test('#65 source.browse_dirs: default home, shortcuts, doc counts, limit truncation, hidden/node_modules/symlink/traversal blocking', async () => {
  const home = await mkdtemp(join(tmpdir(), 'gd65-home-'))
  const outside = await mkdtemp(join(tmpdir(), 'gd65-ext-'))
  const s = await setupServer({ homeDir: home })
  try {
    await mkdir(join(home, 'Documents', '制度汇编'), { recursive: true })
    await mkdir(join(home, 'Desktop'), { recursive: true })
    await mkdir(join(home, '.secret-dir'), { recursive: true })
    await mkdir(join(home, 'node_modules', 'pkg'), { recursive: true })
    await writeFile(join(home, '说明.md'), '# hi')
    await writeFile(join(home, '忽略.png'), 'bin')
    await writeFile(join(home, '.dotfile.md'), 'hidden')
    await writeFile(join(home, 'Documents', 'a.docx'), 'docx')
    await writeFile(join(home, 'Documents', 'b.pdf'), 'pdf')
    await writeFile(join(home, 'Documents', 'c.jpg'), 'img')
    await mkdir(join(outside, 'nested'), { recursive: true })
    await symlink(outside, join(home, 'link-out'))
    await symlink(join(home, 'Documents'), join(home, 'link-in'))

    // 默认进入 home
    const top = await s.call('source.browse_dirs', {})
    assert.equal(top.display_path, '~')
    assert.equal(top.doc_count, 1)
    assert.equal(top.doc_capped, false)
    assert.deepEqual(top.entries.map(e => e.name), ['Desktop', 'Documents'])
    const docsEntry = top.entries.find(e => e.name === 'Documents')
    assert.equal(docsEntry.doc_count, 2)
    assert.equal(docsEntry.display_path, '~/Documents')
    assert.deepEqual(top.shortcuts.map(x => x.label), ['主目录', '文稿', '桌面'])

    // include 过滤只看 .md
    const mdOnly = await s.call('source.browse_dirs', { path: '~/Documents', include: ['**/*.md'] })
    assert.equal(mdOnly.doc_count, 0)
    assert.equal(mdOnly.entries.map(e => e.name).join(','), '制度汇编')

    // limit 截断
    const limited = await s.call('source.browse_dirs', { path: '~', limit: 1 })
    assert.equal(limited.entries.length, 1)
    assert.equal(limited.total_dirs, 2)
    assert.equal(limited.truncated, true)

    // 越界、相对路径、空字节、隐藏目录、node_modules、符号链接（末端与中间段）一律拒绝
    await assert.rejects(browseDirs({ path: '~/../etc' }, { home }), /不能包含「\.\.」/)
    await assert.rejects(browseDirs({ path: 'relative/dir' }, { home }), /绝对路径/)
    await assert.rejects(browseDirs({ path: `${home}\0bad` }, { home }), /非法字符/)
    await assert.rejects(browseDirs({ path: join(home, '.secret-dir') }, { home }), /隐藏目录/)
    await assert.rejects(browseDirs({ path: join(home, 'node_modules') }, { home }), /隐藏目录/)
    await assert.rejects(browseDirs({ path: join(home, 'link-out') }, { home }), /符号链接/)
    await assert.rejects(browseDirs({ path: join(home, 'link-out', 'nested') }, { home }), /符号链接/)
    await assert.rejects(browseDirs({ path: join(home, 'link-in') }, { home }), /符号链接/)
    await assert.rejects(browseDirs({ path: join(home, 'missing') }, { home }), /not_found: 文件夹不存在/)
    await assert.rejects(browseDirs({ path: join(home, '说明.md') }, { home }), /不是文件夹/)

    // 根目录 parent 为空
    const fsRoot = await browseDirs({ path: '/' }, { home })
    assert.equal(fsRoot.parent, '')

    // AbortSignal 中止
    const ac = new AbortController()
    ac.abort()
    await assert.rejects(browseDirs({}, { home, signal: ac.signal }), /aborted/)
  } finally {
    await s.done()
    await rm(home, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

// =====================================================================
// 4. defaultSources 默认覆盖常见办公文档，保留老仓库省略 include 兼容
// =====================================================================
test('#65 defaultSources: factory local source defaults to COMMON_DOC_INCLUDES while DEFAULT_INCLUDE & normalizeSources preserve **/*.md', () => {
  const local = defaultSources().find(s => s.id === 'local')
  assert.deepEqual(local.include, COMMON_DOC_INCLUDES)
  assert.deepEqual(DEFAULT_INCLUDE, ['**/*.md'])
  const legacy = normalizeSources([{ id: 'doc', type: 'folder-of-doc' }, { id: 'local', type: 'fts', roots: ['/tmp/old'] }])
  assert.deepEqual(legacy.sources[1].include, ['**/*.md'])
})

// =====================================================================
// 5. mountPresets 前端交互：预览/删除、上传范文建文体、一键提取、一键并入并保存、无模型引导
// =====================================================================
test('#65 mountPresets: preview/remove sample, quick create with samples, post-upload quick extract, apply-and-save, no-model guide', async () => {
  assert.equal(suggestNameFromFile('/tmp/2026年度工作汇报.docx'), '2026年度工作汇报')
  assert.equal(suggestNameFromFile('.md'), '自定义文体')
  assert.equal(uniquePresetId('report', ['report', 'report-2']), 'report-3')

  const calls = []
  let confirmAnswer = true
  let presets = [
    { id: 'blank', name: '空白', extends: '', samples: 0, skeleton: 0, rules: 0, problems: [] },
    { id: 'demo', name: '示例', extends: '', samples: 2, skeleton: 0, rules: 0, problems: [] },
  ]
  const stObj = sampleStats('# 一、基本情况\n\n今年完成工作。\n')
  let demoSamples = [
    { path: 'samples/正常.md', origin: '', stats: stObj },
    { path: 'samples/缺失.md', origin: '', missing: true, stats: sampleStats('') },
  ]
  const ctx = {
    rpc: {
      async call(m, p) {
        calls.push([m, p])
        if (m === 'preset.list') return { items: presets.map(x => ({ ...x })), root: '/r', created: false, commit: '' }
        if (m === 'preset.get') {
          const item = presets.find(x => x.id === p.id)
          const samples = p.id === 'demo' ? demoSamples : [{ path: 'samples/新范文.md', origin: '', stats: stObj }]
          return {
            preset: { id: p.id, name: item.name, extends: '', skeleton: [], rules: [], title_patterns: [], measured: samples.length ? { samples: samples.length, chars: [10, 20], sentence_len: [8, 12] } : {}, params_ref: '', samples: samples.map(x => x.path), sample_policy: { pick: 2, by: 'similarity', excerpt_chars: 1500 }, roles: {} },
            resolved: { layers: [{ id: p.id, name: item.name }], skeleton: [], rules: [], title_patterns: [], measured: {}, roles: {}, fields: {}, samples: [] },
            samples,
            baseline: { skeleton: [], rules: [], title_patterns: [] },
            problems: [],
            path: `/r/presets/${p.id}/preset.yaml`,
          }
        }
        if (m === 'preset.sample_read') return { id: p.id, path: p.path, origin: '', content: '# 一、基本情况\n\n今年完成工作。', chars: 120000, truncated: true, stats: stObj }
        if (m === 'preset.sample_remove') {
          demoSamples = demoSamples.filter(x => x.path !== p.path)
          return { id: p.id, path: p.path, removed_files: [p.path], samples: demoSamples.map(x => x.path), measured: demoSamples.length ? { samples: demoSamples.length, chars: [10, 10], sentence_len: [8, 8] } : {}, commit: '1234567890' }
        }
        if (m === 'preset.save') {
          if (p.create) presets.push({ id: p.id, name: p.name, extends: '', samples: 0, skeleton: 0, rules: 0, problems: [] })
          return { id: p.id, commit: 'abcdef1234', created: Boolean(p.create) }
        }
        if (m === 'preset.add_samples') return { task: 't-up' }
        if (m === 'task.get') return { task: 't-up', state: 'done', samples: { preset_id: 'new', commit: '2222222', added: [{ name: '新范文.md', path: 'samples/新范文.md', origin: '', stats: stObj }], errors: [] } }
        if (m === 'preset.extract') return { id: p.id, name: '新文体', chunks: [{ sample: 'samples/新范文.md', part: 1, parts: 1, text: '[标题] # 一、基本情况\n\n[1] 今年完成工作。', chars: 24 }], skipped: [], role: { role: 'extract', model: { provider: '', model: '', reasoning_effort: '' }, fallback: { provider: '', model: '' }, problems: [] } }
        throw new Error(`unexpected ${m}`)
      },
    },
    host: {
      bots: { models: { list: async () => ({ groups: [{ provider: 'p1', label: '测试提供商', profile: 'default', models: ['m1'] }] }) } },
      models: {
        list: async () => ({ models: [{ id: 'p1/m1', provider: 'p1', model: 'm1' }] }),
        respond: async () => ({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify({ skeleton: [{ title: '基本情况', level: 1, basis: [{ at: '标题', quote: '一、基本情况' }] }], rules: [], title_patterns: [] }) }] }] }),
      },
    },
    ui: { notify() {}, confirm: async () => confirmAnswer },
  }
  const box = h('section')
  await mountPresets(box, ctx, { h, errText: e => String(e?.message || e) })
  // 打开 demo 文体
  findAll(box, e => e.attrs['data-act'] === 'preset-open')[1].click()
  await tick(); await tick()
  const rows = findAll(byRole(box, 'sample-stats'), e => e.attrs['data-sample'])
  assert.equal(rows.length, 2)
  assert.equal(byAct(rows[1], 'sample-preview').disabled, true, 'missing sample disables preview')
  assert.equal(byAct(rows[1], 'sample-remove').disabled, false, 'missing sample still removable')

  // 预览与截断提示 + Esc 阻止冒泡关闭
  byAct(rows[0], 'sample-preview').click()
  await tick(); await tick()
  const pv = byRole(box, 'sample-preview')
  assert.ok(pv)
  assert.match(textOf(byRole(pv, 'sample-preview-content')), /今年完成工作/)
  assert.ok(byRole(pv, 'sample-preview-truncated'))
  const esc = fire(pv, 'keydown', 'Escape')
  assert.equal(esc.stopped, true)
  assert.equal(byRole(box, 'sample-preview'), null)

  // 取消删除不发 RPC
  confirmAnswer = false
  byAct(rows[0], 'sample-remove').click()
  await tick()
  assert.equal(calls.filter(c => c[0] === 'preset.sample_remove').length, 0)

  // 确认删除时保留未保存草稿
  fire(fieldIn(byRole(box, 'preset-detail'), 'name'), 'input', '未保存改名')
  confirmAnswer = true
  byAct(rows[0], 'sample-remove').click()
  await tick(); await tick(); await tick()
  assert.equal(calls.filter(c => c[0] === 'preset.sample_remove').length, 1)
  assert.equal(fieldIn(byRole(box, 'preset-detail'), 'name').value, '未保存改名')

  // 上传范文建文体 → 上传后出现一键提取条 → 一键提取 → 一键并入并保存
  const newIn = byRole(box, 'new-sample-input')
  fire(newIn, 'change', [fakeFile('专项调研报告.md', '# 一、基本情况\n\n今年完成工作。\n')], 'files')
  for (let i = 0; i < 10; i++) await tick()
  const createdSave = calls.find(c => c[0] === 'preset.save' && c[1].create)
  assert.equal(createdSave[1].name, '专项调研报告')
  const quickBtn = byAct(byRole(box, 'post-upload-bar'), 'sample-quick-extract')
  assert.ok(quickBtn, 'post-upload quick extract button visible')
  quickBtn.click()
  for (let i = 0; i < 10; i++) await tick()
  assert.ok(byAct(box, 'diff-apply'), 'manual 并入草稿 preserved')
  const applySaveBtn = byAct(box, 'diff-apply-save')
  assert.ok(applySaveBtn, '一键并入并保存 visible')
  // 取消勾选 → 拦截不保存
  const chk = byAct(byRole(box, 'preset-diff'), 'diff-take')
  fire(chk, 'change', false, 'checked')
  const saveCountBefore = calls.filter(c => c[0] === 'preset.save').length
  applySaveBtn.click()
  await tick()
  assert.equal(calls.filter(c => c[0] === 'preset.save').length, saveCountBefore)
  // 重新勾选 → 一键并入并保存落盘
  fire(chk, 'change', true, 'checked')
  applySaveBtn.click()
  for (let i = 0; i < 8; i++) await tick()
  const finalSave = calls.filter(c => c[0] === 'preset.save').at(-1)
  assert.equal(finalSave[1].skeleton[0].title, '基本情况')

  // 无可用模型时给出明确中文引导
  const noModelCtx = { ...ctx, host: { ...ctx.host, bots: { models: { list: async () => ({ bots: [] }) } } } }
  const b2 = h('section')
  await mountPresets(b2, noModelCtx, { h, errText: String })
  findAll(b2, e => e.attrs['data-act'] === 'preset-open')[0].click()
  await tick(); await tick()
  assert.match(textOf(byRole(b2, 'extract-no-model')), /未检测到可用模型[\s\S]*模型分工/)
})

// =====================================================================
// 6. mountSources 前端交互：目录浏览、保存即测 / 保存并重建索引、参数指引与脱敏排查
// =====================================================================
test('#65 settings-sources pure helpers: param guides, appendRoot, secret redaction & troubleshooting hints', () => {
  for (const k of ['dify', 'ragflow', 'fastgpt', 'custom', 'mcp-weknora', 'mcp-generic']) {
    assert.ok(SOURCE_PARAM_GUIDE[k]?.length >= 2, k)
  }
  assert.deepEqual(appendRoot([], '~/Documents/'), { roots: ['~/Documents/'], duplicate: false, wasEmpty: true })
  assert.equal(appendRoot(['~/Documents'], '~/Documents/').duplicate, true)
  assert.match(appendRoot(['a', 'b'], 'c', 2).error, /最多添加 2 个/)

  const secret = 'my-super-secret-token-999'
  const redacted = redactSecret(`Authorization: Bearer ${secret} failed with sk-abcdef123456`, [secret])
  assert.ok(!redacted.includes(secret) && !redacted.includes('sk-abcdef123456'))
  assert.match(troubleshootHint('HTTP 401 unauthorized', { provider: 'dify' }), /数据集/)
  assert.match(troubleshootHint('HTTP 403 forbidden'), /读取权限/)
  assert.match(troubleshootHint('HTTP 404 not found', { provider: 'ragflow' }), /9380/)
  assert.match(troubleshootHint('HTTP 404 not found', { type: 'mcp' }), /MCP 端点/)
  assert.match(troubleshootHint('20 秒内没有响应'), /网络与代理/)
  assert.match(troubleshootHint('ECONNREFUSED'), /未启动/)
  assert.match(troubleshootHint('ENOTFOUND'), /域名/)
  assert.match(troubleshootHint('返回跳转（HTTP 301）'), /不跟随跳转/)
  assert.match(troubleshootHint('返回的不是 JSON'), /网页控制台/)
})

test('#65 mountSources: folder browser modal populates root and auto-enables empty disabled local card; fresh card supports save-and-test / save-and-reindex with validation guard & secret redaction', async () => {
  const calls = []
  let serverSources = [
    { id: 'doc', type: 'folder-of-doc', name: '本稿资料', enabled: true },
    { id: 'local', type: 'fts', name: '本地文件库', enabled: false, roots: [], include: [...COMMON_DOC_INCLUDES], exclude: [], index: { files: 0, segs: 0, built_at: '', running: false } },
  ]
  const secret = 'secret-dify-xyz789'
  const ctx = {
    rpc: {
      async call(m, p) {
        calls.push([m, p])
        if (m === 'source.list') return { path: '/r/sources.yaml', exists: false, problems: [], data_dir: true, sources: JSON.parse(JSON.stringify(serverSources)) }
        if (m === 'source.browse_dirs') {
          if (p.path === '/home/u/Documents') return { path: '/home/u/Documents', display_path: '~/Documents', parent: '/home/u', doc_count: 3, doc_capped: false, entries: [], total_dirs: 0, truncated: false, shortcuts: [{ label: '主目录', path: '/home/u', display_path: '~' }] }
          return { path: '/home/u', display_path: '~', parent: '/home', doc_count: 1, doc_capped: false, entries: [{ name: 'Documents', path: '/home/u/Documents', display_path: '~/Documents', doc_count: 3, doc_capped: false }], total_dirs: 1, truncated: false, shortcuts: [{ label: '主目录', path: '/home/u', display_path: '~' }] }
        }
        if (m === 'source.save') {
          serverSources = p.sources.map(s => ({ ...s, ...(s.type === 'fts' ? { index: { files: 0, segs: 0, built_at: '', running: false } } : { token_set: true }) }))
          return { path: '/r/sources.yaml', exists: true, problems: [], data_dir: true, commit: '99887766', sources: JSON.parse(JSON.stringify(serverSources)) }
        }
        if (m === 'source.reindex') return { task: 't-re' }
        if (m === 'source.test') return { ok: false, ms: 15, message: `Dify 鉴权失败（HTTP 401）：invalid ${secret}`, hits: [] }
        throw new Error(`unexpected ${m}`)
      },
    },
  }
  const box = h('section')
  const stop = await mountSources(box, ctx, { h, errText: String })
  const localCard = () => find(box, e => e.attrs['data-source'] === 'local')
  byAct(localCard(), 'source-browse-dir').click()
  await tick(); await tick()
  byAct(byRole(box, 'dir-browser'), 'dir-enter').click()
  await tick(); await tick()
  assert.equal(textOf(byRole(box, 'dir-current')), '~/Documents')
  byAct(byRole(box, 'dir-browser'), 'dir-select').click()
  assert.equal(fieldIn(localCard(), 'roots').value, '~/Documents')
  assert.equal(fieldIn(localCard(), 'enabled').checked, true, 'empty disabled local card auto-enabled after picking folder')
  assert.equal(textOf(byAct(localCard(), 'source-reindex')), '保存并重建索引')

  // 点击「保存并重建索引」：先 source.save，再 source.reindex
  byAct(localCard(), 'source-reindex').click()
  await tick(); await tick(); await tick()
  assert.deepEqual(calls.slice(-2).map(c => c[0]), ['source.save', 'source.reindex'])

  // 新加 Dify 卡片：直接可见「保存并测试」和「参数去哪找？」；缺必填项时拦截不保存不测试
  byAct(box, 'source-add-dify').click()
  const difyCard = () => find(box, e => e.attrs['data-source'] === 'dify')
  assert.ok(byRole(difyCard(), 'param-guide'))
  assert.equal(textOf(byAct(difyCard(), 'source-test')), '保存并测试')
  const beforeCalls = calls.length
  byAct(difyCard(), 'source-test').click()
  await tick()
  assert.equal(calls.length, beforeCalls, 'validation failure blocks save-and-test')
  assert.match(textOf(byRole(difyCard(), 'source-result')), /启用前要填服务地址/)

  // 填全后点击「保存并测试」→ 先保存再测试，401 附中文排查建议且脱敏密钥
  fire(fieldIn(difyCard(), 'url'), 'input', 'https://api.dify.ai/v1')
  fire(fieldIn(difyCard(), 'dataset_ids'), 'input', 'ds-1')
  fire(fieldIn(difyCard(), 'token'), 'input', secret)
  byAct(difyCard(), 'source-test').click()
  for (let i = 0; i < 6; i++) await tick()
  assert.deepEqual(calls.slice(-2).map(c => c[0]), ['source.save', 'source.test'])
  const resText = textOf(byRole(difyCard(), 'source-result'))
  assert.ok(!resText.includes(secret), 'secret redacted from test failure text')
  assert.match(resText, /排查建议：.*数据集/)
  stop()
})

// =====================================================================
// 7. 开箱引导直达入口与 #64 零依赖解析文案 + openSection 聚焦行为
// =====================================================================
test('#65 onboarding: step 1 preset-sample entry, step 2 #64 converter line, step 3 local-folder entry & openSection focus', async () => {
  const ok = value => ({ ok: true, value })
  const env = { export_engine: { ok: true, mode: '内置纯 Node（无需安装 Python）', layout_ok: true }, converters: [{ formats: '.docx', via: '内置', ok: true }, { formats: '.pdf', via: '内置', ok: true }, { formats: '.doc', via: '内置', ok: true }] }
  const steps = guideSteps({
    presets: ok({ items: [{ id: 'blank', name: '空白' }, { id: 'tong-zhi', name: '通知' }], root: '/r' }),
    env: ok(env),
    roles: ok({ roles: [{ id: 'draft', model: { provider: 'p', model: 'm', reasoning_effort: '' } }] }),
    sources: ok({ sources: [] }),
  })
  assert.equal(steps[0].extraActions[0].act, 'guide-presets-sample')
  assert.ok(steps[1].lines.some(l => /文档解析：已内置 Word \/ Excel \/ PPT \/ PDF \/ \.doc/.test(l.text)))
  assert.equal(steps[2].actions[1].act, 'guide-local-folder')

  const jumped = []
  const box = h('div')
  mountGuide(box, {
    rpc: {
      async call(m) {
        if (m === 'preset.list') return { items: [{ id: 'blank', name: '空白' }, { id: 'tong-zhi', name: '通知' }], root: '/r' }
        if (m === 'env.info') return env
        if (m === 'roles.get') return { roles: [{ id: 'draft', model: { provider: '', model: '', reasoning_effort: '' } }] }
        if (m === 'source.list') return { sources: [] }
      },
    },
  }, { h, errText: String, onNew() {}, onSettings: (role, opts) => jumped.push([role, opts]) })
  await tick(); await tick()
  byAct(box, 'guide-presets-sample').click()
  byAct(box, 'guide-local-folder').click()
  assert.deepEqual(jumped, [
    ['presets-settings', { focus: 'preset-sample' }],
    ['sources-settings', { focus: 'local-folder' }],
  ])

  // openSection 在 index.mjs 中带 opts.focus 时定位到对应控件
  const indexSrc = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  const a = indexSrc.indexOf('  // ---------- #60 空白稿纸区')
  const b = indexSrc.indexOf('  // ---------- panel & tabs ----------', a)
  const block = indexSrc.slice(a, b)
  const newName = h('input', { 'data-field': 'new-name' })
  const presetsSec = h('section', { 'data-role': 'presets-settings' }, h('h3', { text: '文体预设' }), newName)
  const browseBtn = h('button', { 'data-act': 'source-browse-dir' })
  const ftsCard = h('div', { 'data-type': 'fts' }, browseBtn)
  const sourcesSec = h('section', { 'data-role': 'sources-settings' }, h('h3', { text: '数据源' }), ftsCard)
  const settingsBody = { querySelector: sel => (sel.includes('presets-settings') ? presetsSec : sel.includes('sources-settings') ? sourcesSec : null) }
  const { openSection } = new Function(
    'state', 'paperHost', 'shell', 'h', 'ctx', 'errText', 'localStorage', 'emptyMode', 'guideDismissed', 'GUIDE_OPEN_EVENT', 'PRESET_KEY', 'deskDocs', 'presetSel', 'settings', 'settingsDrawer', 'settingsHint', 'window', 'settingsBody', 'mountGuide', 'createBlank', 'openSettings',
    `${block}\nreturn { openSection }`,
  )({}, h('div'), h('div'), h, {}, String, {}, () => 'plain', () => false, 'e', 'k', x => x, { options: [] }, { open: true }, h('div'), h('div'), { addEventListener() {} }, settingsBody, () => () => {}, async () => {}, async () => {})
  await openSection('presets-settings', { focus: 'preset-sample' })
  assert.equal(newName.focused, 1)
  await openSection('sources-settings', { focus: 'local-folder' })
  assert.equal(browseBtn.focused, 1)
})
