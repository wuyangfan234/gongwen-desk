// #57 公开化 P1：去私化脱敏 + 出厂内置中国公文文体预设。
// 1. 出厂数据源不指向个人目录、不带私有业务名，本地文件库与 MCP 知识库出厂不启用；老仓库的 sources.yaml（id: zzk / type: mcp）照常读。
// 2. 新仓库第一次初始化 presets/ 时一次写入「空白」+ 请示 / 报告 / 通知 / 函 / 会议纪要；已有 presets/ 不补文种预设、不覆盖；文种预设可改可删、删了不重建。
// 3. 源码、出件样例与 package.json 不再有个人目录、私有业务名与 private 标记。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { defaultSources, normalizeSources, checkSourceRows, DEFAULT_LOCAL_ROOT, RECORD_LABEL } from '../src/server/sources-core.mjs'
import { BUILTIN_PRESETS, BUILTIN_PRESET_IDS } from '../src/server/preset-builtin.mjs'
import { normalizePreset, PRESET_ID_RE } from '../src/server/preset-core.mjs'
import { checkerFor, checkStyle } from '../src/server/check-core.mjs'
import { scanText } from '../scripts/pack-public.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const ROOT = new URL('..', import.meta.url).pathname

/** 公开插件里不该出现的私有字样：真实业务项目用词（原样），加上 #61 公开检查脚本的私有词表（旧称原样、个人标识只存哈希，原文不进仓库）。 */
const BUSINESS = ['会展', '动漫', '守望先锋', '杭州', '博览', '观众']
const privateHits = text => [...BUSINESS.filter(w => text.includes(w)), ...scanText(text, { home: '', user: '' }).filter(x => x.kind === '私有字样').map(x => x.what)]

async function setup({ dataDir = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd-57-'))
  const data = dataDir ? await mkdtemp(join(tmpdir(), 'gd-57-data-')) : ''
  const rpc = new Map(), disposers = []
  const ctx = {
    config: {}, log: { warn() {}, info() {} },
    lifecycle: { add(fn) { disposers.push(fn); return () => {} } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn); return () => {} } }, tools: { register() { return () => {} } } },
  }
  apply(ctx, { root, ...(dataDir ? { dataDir: data } : {}) })
  let n = 0
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit() {} }, host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), archive: async () => ({ ok: true }), get: async id => ({ session: { id, is_archived: 1 } }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const wait = async task => { for (let i = 0; i < 400; i++) { const t = await call('task.get', { task }); if (t.state !== 'running') return t; await new Promise(r => setTimeout(r, 25)) } throw new Error('task timeout') }
  const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { cwd: root, encoding: 'utf8' }).trim()
  const log = () => { try { return git('log', '--format=%s').split('\n').filter(Boolean) } catch { return [] } }
  const done = async () => { for (const fn of disposers.reverse()) await fn(); await rm(root, { recursive: true, force: true }); if (data) await rm(data, { recursive: true, force: true }) }
  return { root, call, wait, git, log, done }
}
const SIX = ['bao-gao', 'blank', 'han', 'ji-yao', 'qing-shi', 'tong-zhi']

// ---------------------------------------------------------------------
// 数据源出厂值
// ---------------------------------------------------------------------

test('#57 出厂数据源：本地文件库无根目录、MCP 知识库无端点，二者都不启用；名称不带私有业务名', () => {
  assert.equal(DEFAULT_LOCAL_ROOT, '')
  const d = defaultSources()
  assert.deepEqual(d.map(s => [s.id, s.type, s.enabled]), [['doc', 'folder-of-doc', true], ['local', 'fts', false], ['zzk', 'mcp', false], ['sample', 'preset-samples', true], ['web', 'host-tool', false]])
  assert.deepEqual(d.find(s => s.id === 'local').roots, [])
  assert.equal(d.find(s => s.id === 'zzk').url, '')
  assert.equal(RECORD_LABEL.zzk, '知识库')
  const text = JSON.stringify(d)
  assert.deepEqual(privateHits(text), [])
  // 缺 sources.yaml 时读出的就是出厂登记，且不因「没填根目录」报问题（不启用就不检索）
  const norm = normalizeSources(undefined)
  assert.deepEqual(norm.sources.map(s => [s.id, s.enabled]), d.map(s => [s.id, s.enabled]))
  assert.deepEqual(norm.problems, [])
})

test('#57 checkSourceRows：不启用的本地文件库可以先空着根目录保存，启用时才要求根目录', () => {
  assert.deepEqual(checkSourceRows(defaultSources()), [])
  const on = defaultSources().map(s => (s.id === 'local' ? { ...s, enabled: true } : s))
  assert.ok(checkSourceRows(on).some(p => p.includes('启用前至少要填一个根目录')))
  // 启用但没根目录的旧文件：读时如实报
  assert.ok(normalizeSources([{ id: 'doc', type: 'folder-of-doc' }, { id: 'kb', type: 'fts', name: '库', enabled: true }]).problems.some(p => p.includes('没有填根目录')))
})

test('#57 老仓库的 sources.yaml（id: zzk、type: mcp、mode: hybrid、旧名称）照常读，启用状态与名称以文件为准', () => {
  const old = [
    { id: 'doc', type: 'folder-of-doc', name: '本稿资料', enabled: true },
    { id: 'local', type: 'fts', name: '本地工作文件库', enabled: true, roots: ['~/kb'], include: ['**/*.md'] },
    { id: 'zzk', type: 'mcp', name: '旧知识库', enabled: true, url: 'https://kb.example/mcp/1', mode: 'hybrid', wiki: true },
    { id: 'sample', type: 'preset-samples', name: '范文', enabled: true },
  ]
  const { sources, problems } = normalizeSources(old)
  assert.deepEqual(problems, [])
  assert.deepEqual(sources.map(s => [s.id, s.type, s.name, s.enabled]), [['doc', 'folder-of-doc', '本稿资料', true], ['local', 'fts', '本地工作文件库', true], ['zzk', 'mcp', '旧知识库', true], ['sample', 'preset-samples', '范文', true]])
  const z = sources.find(s => s.id === 'zzk')
  assert.deepEqual([z.url, z.mode, z.wiki], ['https://kb.example/mcp/1', 'hybrid', true])
  assert.deepEqual(sources.find(s => s.id === 'local').roots, ['~/kb'])
})

test('#57 RPC：老仓库根的 sources.yaml（id: zzk）照常读；新仓库 source.list 给出厂登记且不写盘', async () => {
  const s = await setup()
  try {
    const fresh = await s.call('source.list', null)
    assert.deepEqual(fresh.sources.map(x => [x.id, x.enabled]), [['doc', true], ['local', false], ['zzk', false], ['sample', true], ['web', false]])
    assert.equal(existsSync(join(s.root, 'sources.yaml')), false, 'reading never writes sources.yaml')
    await writeFile(join(s.root, 'sources.yaml'), YAML.stringify([{ id: 'doc', type: 'folder-of-doc' }, { id: 'zzk', type: 'mcp', name: '旧知识库', enabled: true, url: 'https://kb.example/mcp/1', mode: 'hybrid' }]))
    const old = await s.call('source.list', null)
    const z = old.sources.find(x => x.id === 'zzk')
    assert.deepEqual([z.type, z.name, z.enabled, z.url, z.mode], ['mcp', '旧知识库', true, 'https://kb.example/mcp/1', 'hybrid'])
  } finally { await s.done() }
})

test('#57 source.test 不填检索词时用通用公文词「工作」', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd-57-kb-'))
  await writeFile(join(dir, 'a.md'), '# 年度总结\n\n今年工作总体平稳。\n')
  const s = await setup()
  try {
    const rows = defaultSources().map(x => (x.id === 'local' ? { ...x, enabled: true, roots: [dir] } : x))
    await s.call('source.save', { sources: rows })
    assert.equal((await s.wait((await s.call('source.reindex', { id: 'local' })).task)).state, 'done')
    const t = await s.call('source.test', { id: 'local' })
    assert.equal(t.ok, true, t.message)
    assert.match(t.message, /「工作」/)
    assert.ok(t.hits.length >= 1)
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

// ---------------------------------------------------------------------
// 出厂文种预设
// ---------------------------------------------------------------------

test('#57 出厂文种预设：五个文种齐全，骨架 / 规则 / 标题句式非空，按规范形态读取无问题，程序检查项都认得出', () => {
  assert.deepEqual(BUILTIN_PRESET_IDS, ['qing-shi', 'bao-gao', 'tong-zhi', 'han', 'ji-yao'])
  assert.deepEqual(BUILTIN_PRESETS.map(p => p.name), ['请示', '报告', '通知', '函', '会议纪要'])
  for (const p of BUILTIN_PRESETS) {
    assert.ok(PRESET_ID_RE.test(p.id), p.id)
    assert.ok(p.skeleton.length >= 3 && p.rules.length >= 4 && p.title_patterns.length >= 2, p.id)
    const norm = normalizePreset(p, p.id)
    assert.deepEqual(norm.problems, [], p.id)
    assert.equal(norm.value.rules.length, p.rules.length, `${p.id}: rule ids unique`)
    assert.ok(norm.value.rules.some(r => r.level === 'must'), `${p.id}: has must rules`)
    for (const r of p.rules.filter(r => r.check === 'program')) assert.ok(checkerFor(r.text), `${p.id}/${r.id}: program rule has a checker`)
    assert.deepEqual(checkStyle('正文一段。', norm.value.rules).skipped, [], `${p.id}: nothing skipped`)
    const text = JSON.stringify(p)
    assert.deepEqual(privateHits(text), [], p.id)
  }
  // 文种要点（《党政机关公文处理工作条例》）
  const rule = (id, rid) => BUILTIN_PRESETS.find(p => p.id === id).rules.find(r => r.id === rid)
  assert.match(rule('qing-shi', 'qs-one-matter').text, /一文一事/)
  assert.match(rule('qing-shi', 'qs-closing').text, /妥否，请批示/)
  assert.match(rule('bao-gao', 'bg-no-request').text, /不得夹带请示事项/)
  assert.match(rule('han', 'han-scope').text, /不相隶属机关/)
  assert.match(rule('ji-yao', 'jy-essence').text, /议定事项/)
  assert.match(rule('tong-zhi', 'gb-levels').text, /「一、」「（一）」「1\.」「（1）」/)
})

test('#57 新仓库首次 preset.list：空白 + 五个文种预设一次写入、同一个「初始化文体预设」提交；再读不再提交', async () => {
  const s = await setup()
  try {
    assert.equal(existsSync(join(s.root, 'presets')), false)
    const first = await s.call('preset.list', null)
    assert.equal(first.created, true)
    assert.deepEqual(first.items.map(i => i.id).sort(), SIX)
    assert.equal(first.items[0].id, 'blank', 'blank first')
    for (const it of first.items) assert.deepEqual(it.problems, [], it.id)
    assert.equal(s.log().filter(m => m === '初始化文体预设').length, 1)
    const files = s.git('show', '--name-only', '--format=', first.commit).split('\n').filter(Boolean).sort()
    assert.deepEqual(files, SIX.flatMap(id => [`presets/${id}/preset.yaml`, `presets/${id}/samples/.gitkeep`]).sort(), 'one commit carries all six')
    const qs = YAML.parse(await readFile(join(s.root, 'presets/qing-shi/preset.yaml'), 'utf8'))
    for (const k of ['id', 'name', 'extends', 'skeleton', 'rules', 'title_patterns', 'style', 'skills', 'samples', 'sample_policy', 'sources', 'gates', 'roles', 'ppt_rules', 'output']) assert.ok(k in qs, k)
    assert.equal(qs.name, '请示')
    assert.deepEqual(qs.skeleton.map(k => k.title), ['请示缘由', '请示事项', '结语'])
    const got = await s.call('preset.get', { id: 'ji-yao' })
    assert.equal(got.preset.name, '会议纪要')
    assert.ok(got.preset.rules.length >= 4)
    const again = await s.call('preset.list', null)
    assert.equal(again.created, false)
    assert.equal(s.log().filter(m => m === '初始化文体预设').length, 1)
  } finally { await s.done() }
})

test('#57 已有 presets/（没有空白）：只补「空白」，不写文种预设，用户自己的预设一字不动', async () => {
  const s = await setup()
  try {
    await s.call('doc.list', { limit: 1 }) // 建仓库
    await mkdir(join(s.root, 'presets/huibao'), { recursive: true })
    const mine = 'id: huibao\nname: 汇报 # 手写注释\nskeleton: [基本情况]\n'
    await writeFile(join(s.root, 'presets/huibao/preset.yaml'), mine)
    const lib = await s.call('preset.list', null)
    assert.equal(lib.created, true)
    assert.deepEqual(lib.items.map(i => i.id).sort(), ['blank', 'huibao'])
    for (const id of BUILTIN_PRESET_IDS) assert.equal(existsSync(join(s.root, 'presets', id)), false, id)
    assert.equal(await readFile(join(s.root, 'presets/huibao/preset.yaml'), 'utf8'), mine)
  } finally { await s.done() }
})

test('#57 已有 presets/ 与空白：不再初始化、不提交、不补文种预设', async () => {
  const s = await setup()
  try {
    await s.call('doc.list', { limit: 1 })
    await mkdir(join(s.root, 'presets/blank'), { recursive: true })
    await writeFile(join(s.root, 'presets/blank/preset.yaml'), 'id: blank\nname: 空白\n')
    const before = s.log().length
    const lib = await s.call('preset.list', null)
    assert.equal(lib.created, false)
    assert.deepEqual(lib.items.map(i => i.id), ['blank'])
    assert.equal(s.log().length, before)
  } finally { await s.done() }
})

test('#57 文种预设可编辑、可删除；删掉的不会在下次读取时重建；空白仍不能删', async () => {
  const s = await setup()
  try {
    await s.call('preset.list', null)
    const saved = await s.call('preset.save', { id: 'qing-shi', name: '请示（本单位）', rules: [{ id: 'mine', text: '附注写明经办部门', level: 'must', check: 'model' }] })
    assert.match(saved.commit, /^[0-9a-f]{40}$/)
    const raw = YAML.parse(await readFile(join(s.root, 'presets/qing-shi/preset.yaml'), 'utf8'))
    assert.equal(raw.name, '请示（本单位）')
    assert.deepEqual(raw.rules.map(r => r.id), ['mine'])
    assert.deepEqual(raw.skeleton.map(k => k.title), ['请示缘由', '请示事项', '结语'], 'unsaved keys kept')
    const del = await s.call('preset.remove', { id: 'han' })
    assert.match(del.commit, /^[0-9a-f]{40}$/)
    assert.equal(existsSync(join(s.root, 'presets/han')), false)
    const after = await s.call('preset.list', null)
    assert.equal(after.created, false)
    assert.ok(!after.items.some(i => i.id === 'han'), 'not recreated')
    assert.equal(existsSync(join(s.root, 'presets/han')), false)
    await assert.rejects(s.call('preset.remove', { id: 'blank' }), /出厂预设，不能删除/)
  } finally { await s.done() }
})

test('#57 presets/ 还没落盘时，用文种预设建的稿照样按该文种拼上下文，且不往仓库写 presets/', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '关于申请专项经费的请示', preset: 'qing-shi', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id })
    assert.equal(prep.preset.id, 'qing-shi')
    assert.deepEqual(prep.preset.problems || [], [])
    for (const t of ['【文体骨架】', '请示缘由', '一文一事']) assert.ok(prep.instructions.includes(t), t)
    assert.equal(existsSync(join(s.root, 'presets')), false, 'read-only paths never create presets/')
  } finally { await s.done() }
})

// ---------------------------------------------------------------------
// 源码与样例去私化
// ---------------------------------------------------------------------

async function walk(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) await walk(p, out)
    else if (e.isFile() && /\.(mjs|js|css|py|md|yaml|json)$/.test(e.name)) out.push(p)
  }
  return out
}

test('#57 src/、scripts/export/、package.json、contracts/plugin.json 不含个人目录与私有业务名；package.json 不再标 private', async () => {
  const files = [...await walk(join(ROOT, 'src')), ...await walk(join(ROOT, 'scripts/export')), join(ROOT, 'package.json'), join(ROOT, 'contracts/plugin.json')]
  const hits = []
  for (const f of files) {
    const text = await readFile(f, 'utf8')
    for (const w of privateHits(text)) hits.push(`${relative(ROOT, f)}: ${w}`)
  }
  assert.deepEqual(hits, [])
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  assert.equal('private' in pkg, false)
})
