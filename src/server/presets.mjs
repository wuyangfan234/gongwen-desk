// #23 第 3 期：文体预设库（设计文档 §6）——稿件仓库根的 presets/<id>/preset.yaml + samples/。
//
// 落盘与提交模式照 roles.mjs：原子写（tmp + rename）、所有写入走 repo.exclusive、一次操作一个提交。
// presets/ 不存在时建内置「空白」（blank）与 #57 出厂文种预设（preset-builtin.mjs），并提交一次「初始化文体预设」。
// 保存只改本期认识的键（name/extends/skeleton/rules/title_patterns/sample_policy，范文入库时再改 samples 与 style.measured），
// 其余键（skills/sources/gates/roles/ppt_rules/output/style.params_ref、注释）原样保留，手改也能活。
import { readFile, mkdir, writeFile, rename, readdir, rm, lstat, realpath } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, relative, isAbsolute, sep } from 'node:path'
import { createHash } from 'node:crypto'
import YAML from 'yaml'
import { slugify, paragraphs } from './text.mjs'
import {
  PRESETS_DIR, BLANK_ID, PRESET_ID_RE, DEFAULT_SAMPLE_POLICY, normalizePreset, resolvePresetChain, presetChain,
  sampleStats, aggregateMeasured, LIMITS, outlineLevel,
} from './preset-core.mjs'
import { BUILTIN_PRESETS } from './preset-builtin.mjs'

export const PRESET_FILE = 'preset.yaml'
export const BASELINE_FILE = 'extracted.yaml'
/** 范文入库：文本类直接落 .md；办公文档转出 <原名>.md（#58 起 convert.mjs，内置优先），原件与 .md 同一次提交（与 #11 附件同口径）。 */
export const SAMPLE_TEXT_EXTS = ['md', 'markdown', 'txt']
// #58 转换走 convert.mjs：docx/xlsx/pptx/odt/rtf/csv 内置解析，pdf/doc 用本机工具
export const SAMPLE_CONVERT_EXTS = ['docx', 'doc', 'pdf', 'rtf', 'odt', 'xlsx', 'pptx', 'csv']
export const SAMPLE_MAX_BYTES = 1400000
/** #65 单篇范文只读预览字符上限（UTF-8 最坏约 300KB，远低于宿主 2MB RPC JSON 上限）。 */
export const SAMPLE_READ_MAX_CHARS = 100000
export const SAMPLE_PATH_RE = /^samples\/[^/\\\0]+\.md$/
/** 提取分块：每块（一篇范文或其一段一级标题之下的内容）不超过这么多字；一次提取最多这么多块，其余如实报「未参与提取」。 */
export const EXTRACT_CHUNK_CHARS = 12000
export const EXTRACT_MAX_CHUNKS = 8

const HEADER = [
  '# 公文写作台 · 文体预设（设计文档 §6.3）',
  '# 由设置页「文体预设」维护，也可以手改。保存时只改 name/extends/skeleton/rules/title_patterns/sample_policy，',
  '# 范文入库时改 samples 与 style.measured（程序统计）；其余键（skills/sources/gates/roles/ppt_rules/output）原样保留。',
  '# 插件读取：skeleton、rules、style.measured、title_patterns、samples、extends、roles、gates（闸门）、ppt_rules（派生 PPT 检查）；skills、sources、output 只登记、暂不读取。',
  '',
].join('\n')

/** 新预设（含出厂空白）的完整骨架：§6.3 的字段都给出来，便于手改时照着填。 */
export function presetTemplate(id, name, ext = '') {
  return {
    id, name, extends: ext || null,
    skeleton: [], rules: [], title_patterns: [],
    style: { params_ref: '', measured: {} },
    skills: [], samples: [],
    sample_policy: { ...DEFAULT_SAMPLE_POLICY },
    sources: { doc: true, local: true, zzk: true, sample: true, web: false },
    gates: { verify: 'optional', polish: 'optional', check: 'optional', freeze_before_export: false },
    roles: {}, ppt_rules: [],
    output: { naming: '{date}-{title}', extras: ['写作说明'] },
  }
}
export const presetYaml = (id, name, ext = '') => HEADER + YAML.stringify(presetTemplate(id, name, ext))
/** #57 出厂内置文种预设的完整 preset.yaml：模板默认值 + 该文种的骨架、规则与标题句式。 */
export const builtinPresetDoc = b => ({ ...presetTemplate(b.id, b.name), skeleton: b.skeleton, rules: b.rules, title_patterns: b.title_patterns })
const builtinYaml = b => HEADER + YAML.stringify(builtinPresetDoc(b))

async function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}
async function listDir(dir) {
  try { return (await readdir(dir, { withFileTypes: true })).filter(d => !d.name.startsWith('.')) } catch { return [] }
}

export class PresetError extends Error {
  constructor(code, message) { super(message); this.code = code }
}
export function checkId(id) {
  if (typeof id !== 'string' || !PRESET_ID_RE.test(id)) throw new PresetError('invalid_input', `文体预设 ID 不合法：「${String(id).slice(0, 40)}」（小写字母、数字、连字符，1–40 位）`)
  return id
}
/** #65 校验范文相对路径：必须在 samples/ 下一层、.md 结尾、非隐藏名且不含 .. 或空字节。 */
export function checkSamplePath(path) {
  if (typeof path !== 'string' || !SAMPLE_PATH_RE.test(path) || path.includes('..') || path.slice('samples/'.length).startsWith('.')) {
    throw new PresetError('invalid_input', `范文路径不合法：「${String(path).slice(0, 80)}」（须为 samples/<文件名>.md）`)
  }
  return path
}
/** 办公文档范文的关联原件路径（samples/a.docx.md → samples/a.docx）；纯文本范文返回空字符串。 */
export function sampleOriginRel(path) {
  const origin = String(path || '').replace(/\.md$/, '')
  return /\.[A-Za-z0-9]{1,8}$/.test(origin.replace(/^samples\//, '')) ? origin : ''
}
async function isInsideSamples(dir, rel) {
  try {
    const base = await realpath(join(dir, 'samples'))
    const target = await realpath(join(dir, rel))
    const diff = relative(base, target)
    return Boolean(diff) && !diff.startsWith('..') && !diff.split(sep).includes('..') && !isAbsolute(diff)
  } catch { return false }
}
async function pathExistsNoFollow(file) {
  try { await lstat(file); return true } catch { return false }
}
async function readSampleStats(dir, path, text) {
  try {
    const stats = JSON.parse(await readFile(join(dir, `${path}.stats.json`), 'utf8'))
    if (stats && typeof stats === 'object' && typeof stats.chars === 'number') return stats
  } catch { /* fall back to compute */ }
  return sampleStats(text)
}
const relDir = id => `${PRESETS_DIR}/${id}`
const hashText = t => createHash('sha256').update(String(t).replace(/\r\n?/g, '\n').trimEnd(), 'utf8').digest('hex')

/**
 * 读整个预设库；presets/ 不存在时先建出厂「空白」并提交一次。
 * #57：presets/ 目录整个不存在（新仓库）时，同一次「初始化文体预设」提交里再写入出厂文种预设（请示、报告、通知、函、会议纪要）；
 * presets/ 已存在（老仓库、用户手建过）时只补「空白」，不写文种预设；已存在的同名目录一律不覆盖。删掉的文种预设不会被再建。
 * 返回 { all: Map<id, 规范形态>, problems: Map<id, string[]>, created, commit }。
 */
export async function loadPresetLib(repo) {
  await repo.ensure()
  const root = join(repo.root, PRESETS_DIR)
  let created = false
  let commit = ''
  if (!existsSync(join(root, BLANK_ID, PRESET_FILE))) {
    commit = await repo.exclusive(async () => {
      if (existsSync(join(root, BLANK_ID, PRESET_FILE))) return ''
      const fresh = !existsSync(root)
      await mkdir(join(root, BLANK_ID, 'samples'), { recursive: true })
      await writeFile(join(root, BLANK_ID, 'samples', '.gitkeep'), '')
      await writeAtomic(join(root, BLANK_ID, PRESET_FILE), presetYaml(BLANK_ID, '空白'))
      if (fresh) {
        // presets/ 本来不存在，这些目录不可能已有：直接写
        for (const b of BUILTIN_PRESETS) {
          await mkdir(join(root, b.id, 'samples'), { recursive: true })
          await writeFile(join(root, b.id, 'samples', '.gitkeep'), '')
          await writeAtomic(join(root, b.id, PRESET_FILE), builtinYaml(b))
        }
      }
      created = true
      return repo.commit([PRESETS_DIR], '初始化文体预设')
    })
  }
  const all = new Map()
  const problems = new Map()
  for (const d of await listDir(root)) {
    if (!d.isDirectory() || !PRESET_ID_RE.test(d.name)) continue
    let raw = null
    const p = []
    try {
      const text = await readFile(join(root, d.name, PRESET_FILE), 'utf8')
      try { raw = YAML.parse(text) } catch (error) { p.push(`preset.yaml 不是合法的 YAML（${String(error.message).split('\n')[0].slice(0, 120)}），按空预设读取`) }
    } catch { continue }
    if (raw && typeof raw === 'object' && raw.id !== undefined && raw.id !== d.name) p.push(`preset.yaml 里的 id「${String(raw.id).slice(0, 40)}」与目录名「${d.name}」不一致，以目录名为准`)
    const norm = normalizePreset(raw, d.name)
    all.set(d.name, norm.value)
    problems.set(d.name, [...p, ...norm.problems])
  }
  return { all, problems, created, commit }
}

/**
 * 只读取预设库，不初始化、不提交（对话、角色解析、上下文包用：别因为读一次就往稿件仓库写提交）。
 * presets/ 还不存在时只有内存里的出厂预设（空白 + #57 文种预设，与第一次初始化将写入的一致）。
 */
export async function readPresetLib(repo) {
  if (existsSync(join(repo.root, PRESETS_DIR, BLANK_ID, PRESET_FILE))) {
    const lib = await loadPresetLib(repo)
    return lib
  }
  const all = new Map()
  const problems = new Map()
  if (!existsSync(join(repo.root, PRESETS_DIR))) {
    for (const b of BUILTIN_PRESETS) { all.set(b.id, normalizePreset(builtinPresetDoc(b), b.id).value); problems.set(b.id, []) }
  }
  for (const d of await listDir(join(repo.root, PRESETS_DIR))) {
    if (!d.isDirectory() || !PRESET_ID_RE.test(d.name)) continue
    try { const norm = normalizePreset(YAML.parse(await readFile(join(repo.root, PRESETS_DIR, d.name, PRESET_FILE), 'utf8')), d.name); all.set(d.name, norm.value); problems.set(d.name, norm.problems) } catch { /* unreadable */ }
  }
  if (!all.has(BLANK_ID)) { all.set(BLANK_ID, normalizePreset(presetTemplate(BLANK_ID, '空白'), BLANK_ID).value); problems.set(BLANK_ID, []) }
  return { all, problems, created: false, commit: '' }
}

/**
 * 稿件 meta.preset 的生效预设（只读）。找不到、成环时退回空白并把原因放进 problems（面板如实显示），不抛错。
 */
export async function presetForDoc(repo, presetId) {
  const lib = await readPresetLib(repo)
  const id = presetId || BLANK_ID
  try { return resolvePresetChain(id, lib.all) } catch (error) {
    const blank = resolvePresetChain(BLANK_ID, lib.all)
    blank.problems = [`本稿文体「${id}」${error.code === 'not_found' ? '已不存在' : '读不出来'}（${error.message}），按「空白」拼装`, ...blank.problems]
    return blank
  }
}

/** 一个预设的继承生效值；成环或找不到时抛 PresetError。 */
export function resolveIn(lib, id) {
  try { return resolvePresetChain(id, lib.all) } catch (error) { throw new PresetError(error.code || 'invalid_input', error.message) }
}

/** 范文清单（本预设自己的）：[{path, origin, stats}]；统计读 <md>.stats.json，缺了现算（不写文件）。 */
export async function presetSamples(repo, id, preset) {
  const dir = join(repo.root, relDir(id))
  const out = []
  for (const path of preset.samples) {
    let text = ''
    try { text = await readFile(join(dir, path), 'utf8') } catch { out.push({ path, origin: '', missing: true, stats: sampleStats('') }); continue }
    const stats = await readSampleStats(dir, path, text)
    const origin = sampleOriginRel(path)
    out.push({ path, origin: origin && existsSync(join(dir, origin)) && await isInsideSamples(dir, origin) ? origin : '', stats })
  }
  return out
}

/** #65 只读预览单篇已入库范文：不初始化、不写文件；拒绝未登记路径与符号链接逃逸；超长截断并标 truncated=true。 */
export async function readSample(repo, id, path, { maxChars = SAMPLE_READ_MAX_CHARS } = {}) {
  checkId(id)
  checkSamplePath(path)
  const lib = await readPresetLib(repo)
  const preset = lib.all.get(id)
  if (!preset) throw new PresetError('not_found', `找不到文体预设「${id}」`)
  if (!preset.samples.includes(path)) throw new PresetError('not_found', `范文「${path.replace(/^samples\//, '')}」不在该文体预设清单中`)
  const dir = join(repo.root, relDir(id))
  const file = join(dir, path)
  let lst
  try { lst = await lstat(file) } catch { throw new PresetError('not_found', `范文文件缺失或已被移除：${path.replace(/^samples\//, '')}`) }
  if (lst.isSymbolicLink() || !(await isInsideSamples(dir, path))) throw new PresetError('invalid_input', '拒绝读取指向范文目录之外的符号链接文件')
  if (!lst.isFile()) throw new PresetError('invalid_input', '目标范文不是普通文件')
  const text = await readFile(file, 'utf8')
  const stats = await readSampleStats(dir, path, text)
  const originRel = sampleOriginRel(path)
  const origin = originRel && (await pathExistsNoFollow(join(dir, originRel))) && !(await lstat(join(dir, originRel))).isSymbolicLink() && (await isInsideSamples(dir, originRel)) ? originRel : ''
  const cap = Math.max(1, Math.min(Number(maxChars) || SAMPLE_READ_MAX_CHARS, SAMPLE_READ_MAX_CHARS))
  const truncated = text.length > cap
  return { id, path, origin, content: truncated ? text.slice(0, cap) : text, chars: text.length, truncated, stats }
}

/**
 * #65 删除单篇已入库范文：写锁内按 preset.yaml 现值核对并移除条目，同步删除 .md、.stats.json 与未被引用的关联原件
 * （缺失文件也允许清理悬空条目；删除不跟随软链接），重算 style.measured（删空归 {}），一次只含该预设目录的 Git 提交；
 * 若提交失败则恢复暂移文件与原 preset.yaml 并复位该目录索引。
 */
export async function removeSample(repo, id, path) {
  checkId(id)
  checkSamplePath(path)
  const lib = await loadPresetLib(repo)
  if (!lib.all.has(id)) throw new PresetError('not_found', `找不到文体预设「${id}」`)
  return repo.exclusive(async () => {
    const rel = relDir(id)
    const dir = join(repo.root, rel)
    const file = join(dir, PRESET_FILE)
    let oldYaml
    try { oldYaml = await readFile(file, 'utf8') } catch { throw new PresetError('not_found', `找不到文体预设「${id}」`) }
    const doc = YAML.parseDocument(oldYaml)
    if (doc.errors?.length || (doc.contents !== null && !YAML.isMap(doc.contents))) {
      throw new PresetError('invalid_input', `${rel}/${PRESET_FILE} 不是合法的 YAML，范文没有删除`)
    }
    const raw = doc.toJS() || {}
    const presetName = String(raw.name || lib.all.get(id)?.name || id)
    const nowSamples = normalizePreset({ samples: raw.samples || [] }, id).value.samples
    if (!nowSamples.includes(path)) throw new PresetError('not_found', `范文「${path.replace(/^samples\//, '')}」不在该文体预设清单中`)
    const remaining = nowSamples.filter(p => p !== path)
    const origin = sampleOriginRel(path)
    const candidates = [path, `${path}.stats.json`]
    if (origin && !remaining.some(p => sampleOriginRel(p) === origin) && !remaining.includes(origin)) candidates.push(origin)
    const parkedDir = join(repo.root, '.git', `gongwen-sample-rm-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    const moved = []
    let yamlWritten = false
    try {
      for (const itemRel of candidates) {
        const src = join(dir, itemRel)
        if (!(await pathExistsNoFollow(src))) continue
        if (!moved.length) await mkdir(parkedDir, { recursive: true })
        const dst = join(parkedDir, String(moved.length))
        await rename(src, dst)
        moved.push({ rel: itemRel, src, dst })
      }
      setList(doc, 'samples', remaining)
      const stats = []
      for (const p of remaining) {
        try { stats.push(JSON.parse(await readFile(join(dir, `${p}.stats.json`), 'utf8'))) } catch {
          try { stats.push(sampleStats(await readFile(join(dir, p), 'utf8'))) } catch { /* missing sample */ }
        }
      }
      const measured = aggregateMeasured(stats)
      if (!YAML.isMap(doc.get('style'))) doc.set('style', doc.createNode({ params_ref: '', measured: {} }))
      doc.setIn(['style', 'measured'], doc.createNode(measured))
      await writeAtomic(file, doc.toString())
      yamlWritten = true
      const label = path.replace(/^samples\//, '')
      const commit = await repo.commit([rel], `删除文体范文：${presetName}（${id}）× ${label}`.slice(0, 500))
      if (moved.length) await rm(parkedDir, { recursive: true, force: true })
      return { id, path, removed_files: moved.map(m => m.rel), samples: remaining, measured, commit }
    } catch (error) {
      if (yamlWritten) { try { await writeAtomic(file, oldYaml) } catch { /* best-effort restore */ } }
      for (const m of moved.reverse()) { try { await rename(m.dst, m.src) } catch { /* best-effort restore */ } }
      try { await repo.git(['reset', '-q', '--', rel]) } catch { /* index already clean */ }
      if (moved.length) await rm(parkedDir, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  })
}

/** 上次提取生效时的机器结果（「重新提取」的比对底）。没有时返回空表。 */
export async function readBaseline(repo, id) {
  try {
    const raw = YAML.parse(await readFile(join(repo.root, relDir(id), BASELINE_FILE), 'utf8')) || {}
    const norm = normalizePreset({ skeleton: raw.skeleton, rules: raw.rules, title_patterns: raw.title_patterns }, id).value
    return { skeleton: norm.skeleton, rules: norm.rules, title_patterns: norm.title_patterns }
  } catch { return { skeleton: [], rules: [], title_patterns: [] } }
}

/** 某预设各层范文全文：Map<'<preset>/<path>', text>（上下文包挑范文用）。读不到的跳过。 */
export async function sampleTexts(repo, resolved) {
  const out = new Map()
  for (const smp of resolved.samples) {
    try { out.set(`${smp.preset}/${smp.path}`, await readFile(join(repo.root, relDir(smp.preset), smp.path), 'utf8')) } catch { /* missing sample */ }
  }
  return out
}

function setList(doc, key, list) { doc.set(key, doc.createNode(list)) }

/**
 * 新建或保存一个预设。input：{id, create?, name?, extends?, skeleton?, rules?, title_patterns?, sample_policy?, baseline?}。
 * 先整体校验（继承目标存在、不成环），再按 YAML 文档逐键写回（保留注释与其余键），baseline 给出时同写 extracted.yaml；一次提交。
 */
export async function savePreset(repo, input) {
  const id = checkId(input.id)
  const lib = await loadPresetLib(repo)
  const exists = lib.all.has(id)
  if (input.create && exists) throw new PresetError('conflict', `文体预设「${id}」已存在`)
  if (!input.create && !exists) throw new PresetError('not_found', `找不到文体预设「${id}」`)
  if (id === BLANK_ID && input.extends) throw new PresetError('invalid_input', '「空白」是出厂预设，不能继承别的预设')
  const name = input.name !== undefined ? String(input.name).trim().slice(0, 60) : undefined
  if (input.create && !name) throw new PresetError('invalid_input', '新建文体要填名称')
  if (name !== undefined && !name) throw new PresetError('invalid_input', '名称不能为空')
  const ext = input.extends === undefined ? undefined : String(input.extends || '').trim()
  if (ext) {
    checkId(ext)
    if (!lib.all.has(ext)) throw new PresetError('not_found', `要继承的文体预设「${ext}」不存在`)
    // 假设改成功后再解一次链：成环就整批不写。
    const trial = new Map(lib.all)
    trial.set(id, { ...(trial.get(id) || normalizePreset({}, id).value), extends: ext })
    try { presetChain(id, trial) } catch (error) { throw new PresetError('extends_cycle', error.message) }
  }
  // 先按规范形态把要写的列表过一遍，问题整批报出，不写半截。
  const patch = {}
  const problems = []
  for (const key of ['skeleton', 'rules', 'title_patterns']) {
    if (input[key] === undefined) continue
    const norm = normalizePreset({ [key]: input[key] }, id)
    problems.push(...norm.problems)
    patch[key] = norm.value[key].map(stripEmpty)
  }
  if (input.sample_policy !== undefined) patch.sample_policy = normalizePreset({ sample_policy: input.sample_policy }, id).value.sample_policy
  if (problems.length) throw new PresetError('invalid_input', `文体预设没有保存：${problems.join('；')}`)
  return repo.exclusive(async () => {
    const dir = join(repo.root, relDir(id))
    const file = join(dir, PRESET_FILE)
    if (input.create) {
      await mkdir(join(dir, 'samples'), { recursive: true })
      await writeFile(join(dir, 'samples', '.gitkeep'), '')
      await writeAtomic(file, presetYaml(id, name, ext || ''))
    }
    let doc
    try { doc = YAML.parseDocument(await readFile(file, 'utf8')) } catch { doc = null }
    if (!doc || doc.errors?.length || (doc.contents !== null && !YAML.isMap(doc.contents))) {
      if (!input.create) throw new PresetError('invalid_input', `${relDir(id)}/${PRESET_FILE} 不是合法的 YAML，请先手工修好再从设置页保存`)
      doc = YAML.parseDocument(presetYaml(id, name, ext || ''))
    }
    doc.set('id', id)
    if (name !== undefined) doc.set('name', name)
    if (ext !== undefined) doc.set('extends', ext || null)
    for (const [k, v] of Object.entries(patch)) setList(doc, k, v)
    await writeAtomic(file, doc.toString())
    if (input.baseline) {
      const b = normalizePreset({ skeleton: input.baseline.skeleton || [], rules: input.baseline.rules || [], title_patterns: input.baseline.title_patterns || [] }, id).value
      await writeAtomic(join(dir, BASELINE_FILE), `# 上次「提取」生效时的机器结果，「重新提取」据此判断哪些条目被人改过。不要手改。\n${YAML.stringify({ skeleton: b.skeleton.map(stripEmpty), rules: b.rules.map(stripEmpty), title_patterns: b.title_patterns.map(stripEmpty) })}`)
    }
    const what = input.create ? `新建文体预设：${name}（${id}）` : input.baseline ? `文体预设生效：${name || lib.all.get(id).name}（${id}）· 提取结果已确认` : `更新文体预设：${name || lib.all.get(id).name}（${id}）`
    const commit = await repo.commit([relDir(id)], what)
    return { id, commit, created: Boolean(input.create) }
  })
}
const stripEmpty = obj => Object.fromEntries(Object.entries(obj).filter(([k, v]) => k !== 'from' && v !== '' && v !== undefined && !(Array.isArray(v) && !v.length)))

/** 删除一个预设（整个目录，一次提交）。出厂空白、被别的预设继承的不能删；引用它的稿件改按空白（面板如实标注）。 */
export async function removePreset(repo, id) {
  checkId(id)
  if (id === BLANK_ID) throw new PresetError('invalid_input', '「空白」是出厂预设，不能删除')
  const lib = await loadPresetLib(repo)
  if (!lib.all.has(id)) throw new PresetError('not_found', `找不到文体预设「${id}」`)
  const kids = [...lib.all.values()].filter(p => p.extends === id).map(p => `${p.name}（${p.id}）`)
  if (kids.length) throw new PresetError('in_use', `还有文体预设继承它：${kids.join('、')}；先改掉它们的继承再删`)
  return repo.exclusive(async () => {
    await rm(join(repo.root, relDir(id)), { recursive: true, force: true })
    const commit = await repo.commit([relDir(id)], `删除文体预设：${lib.all.get(id).name}（${id}）`)
    return { id, commit }
  })
}

/**
 * 范文入库：files = [{name, buffer}]。办公文档先转（慢，在锁外做；convert 由调用方给，带插件级中止信号），
 * 再在一次加锁里写原件、.md、<md>.stats.json，更新 preset.yaml 的 samples 与 style.measured，一次提交。
 * 单个文件失败（类型不支持、转换失败、转出为空）记进 errors、不影响其余文件；全部失败则不提交。
 */
export async function addSamples(repo, id, files, { convert, signal, dedupe = false, message = '' } = {}) {
  checkId(id)
  const lib = await loadPresetLib(repo)
  const preset = lib.all.get(id)
  if (!preset) throw new PresetError('not_found', `找不到文体预设「${id}」`)
  const ready = []
  const errors = []
  for (const f of files) {
    if (signal?.aborted) throw new PresetError('aborted', '范文入库已中止')
    const raw = String(f.name).split(/[\\/]/).pop()
    const ext = (raw.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || '').toLowerCase()
    const stem = slugify(ext ? raw.slice(0, -(ext.length + 1)) : raw)
    if (!f.buffer?.length) { errors.push({ name: raw, error: '文件为空' }); continue }
    if (f.buffer.length > SAMPLE_MAX_BYTES) { errors.push({ name: raw, error: `超过 ${SAMPLE_MAX_BYTES} 字节` }); continue }
    try {
      if (SAMPLE_TEXT_EXTS.includes(ext)) ready.push({ raw, stem, ext: 'md', md: f.buffer.toString('utf8') })
      else if (SAMPLE_CONVERT_EXTS.includes(ext)) {
        if (!convert) throw new Error('没有可用的转换器')
        const md = String(await convert(f.buffer, raw))
        if (!md.trim()) throw new Error('转换结果为空（扫描件或纯图片文档需要先 OCR）')
        ready.push({ raw, stem, ext, md, origin: f.buffer })
      } else errors.push({ name: raw, error: `不支持的格式 .${ext || '?'}（可用 ${[...SAMPLE_TEXT_EXTS, ...SAMPLE_CONVERT_EXTS].join('/')}）` })
    } catch (error) { errors.push({ name: raw, error: String(error?.message || error).replace(/^Error:\s*/, '').slice(0, 500) }) }
  }
  if (signal?.aborted) throw new PresetError('aborted', '范文入库已中止')
  if (!ready.length) return { id, commit: '', added: [], errors }
  return repo.exclusive(async () => {
    const dir = join(repo.root, relDir(id))
    await mkdir(join(dir, 'samples'), { recursive: true })
    const added = []
    // #26 dedupe（设为范文用）：锁里按现有 samples/*.md 的内容哈希比对，内容逐字相同的不再入库，记进 duplicates（并发两次只入一次）。
    const duplicates = []
    const have = new Map()
    if (dedupe) for (const n of (await readdir(join(dir, 'samples')).catch(() => [])).filter(n => n.endsWith('.md'))) {
      try { have.set(hashText(await readFile(join(dir, 'samples', n), 'utf8')), `samples/${n}`) } catch { /* unreadable */ }
    }
    for (const r of ready) {
      if (dedupe && have.has(hashText(r.md))) { duplicates.push({ name: r.raw, path: have.get(hashText(r.md)) }); continue }
      if (dedupe) have.set(hashText(r.md), '')
      // 原件 <名>.<ext> + 转出 <名>.<ext>.md；文本类直接 <名>.md。重名加 -2、-3。
      let base = r.origin ? `${r.stem}.${r.ext}` : r.stem
      const taken = b => existsSync(join(dir, 'samples', `${b}.md`)) || (r.origin && existsSync(join(dir, 'samples', b)))
      for (let i = 2; taken(base); i++) base = r.origin ? `${r.stem}-${i}.${r.ext}` : `${r.stem}-${i}`
      const mdPath = `samples/${base}.md`
      if (r.origin) await writeFile(join(dir, 'samples', base), r.origin)
      await writeAtomic(join(dir, mdPath), r.md)
      const stats = sampleStats(r.md)
      await writeAtomic(join(dir, `${mdPath}.stats.json`), `${JSON.stringify(stats, null, 2)}\n`)
      added.push({ name: r.raw, path: mdPath, origin: r.origin ? `samples/${base}` : '', stats })
      if (dedupe) have.set(hashText(r.md), mdPath)
    }
    if (!added.length) return { id, commit: '', added, errors, duplicates }
    const file = join(dir, PRESET_FILE)
    const doc = YAML.parseDocument(await readFile(file, 'utf8'))
    if (doc.errors?.length) throw new PresetError('invalid_input', `${relDir(id)}/${PRESET_FILE} 不是合法的 YAML，范文没有入库`)
    // 锁里按文件现值重读 samples：并发的另一次入库（另一个标签页）可能刚追加过，不能用锁外读到的旧列表写回。
    const nowSamples = normalizePreset({ samples: doc.toJS()?.samples || [] }, id).value.samples
    const samples = [...nowSamples, ...added.map(a => a.path).filter(p => !nowSamples.includes(p))].slice(0, LIMITS.samples)
    setList(doc, 'samples', samples)
    const stats = []
    for (const p of samples) {
      try { stats.push(JSON.parse(await readFile(join(dir, `${p}.stats.json`), 'utf8'))) } catch {
        try { stats.push(sampleStats(await readFile(join(dir, p), 'utf8'))) } catch { /* missing sample */ }
      }
    }
    if (!YAML.isMap(doc.get('style'))) doc.set('style', doc.createNode({ params_ref: '', measured: {} }))
    doc.setIn(['style', 'measured'], doc.createNode(aggregateMeasured(stats)))
    await writeAtomic(file, doc.toString())
    const names = added.map(a => (a.origin ? `${a.origin.replace(/^samples\//, '')}（含 .md）` : a.path.replace(/^samples\//, ''))).join('、')
    const commit = await repo.commit([relDir(id)], `${message || '文体预设范文'}：${preset.name}（${id}）← ${names}`.slice(0, 500))
    return { id, commit, added, errors, duplicates }
  })
}

/**
 * 提取用的范文分块（§5.5：长文按一级标题分块）。每篇范文按段编号（与稿件同一套：[n] 不含标题，标题记 [标题]），
 * 超过 EXTRACT_CHUNK_CHARS 的按一级标题切成几块；整块仍超长的截断并记入 skipped；超过 EXTRACT_MAX_CHUNKS 块的范文不参与，记入 skipped。
 */
export async function extractChunks(repo, id, resolved) {
  const own = resolved.samples.filter(s => s.preset === id)
  const chunks = []
  const skipped = []
  for (const smp of own) {
    let text
    try { text = await readFile(join(repo.root, relDir(id), smp.path), 'utf8') } catch { skipped.push({ sample: smp.path, reason: '文件缺失' }); continue }
    // 一级标题：Markdown「# 」，或 Word 转出的公文序号「一、」行（anydoc 没有 #）。
    const lines = paragraphs(text).map(p => ({ line: `${p.heading ? '[标题]' : `[${p.n}]`} ${p.text}`, h1: /^#\s/.test(p.text) || outlineLevel(p.text.split('\n')[0]) === 1 }))
    const sections = []
    for (const l of lines) { if (l.h1 || !sections.length) sections.push([]); sections.at(-1).push(l.line) }
    const parts = []
    let cur = ''
    for (const sec of sections) {
      let t = sec.join('\n\n')
      if (t.length > EXTRACT_CHUNK_CHARS) { skipped.push({ sample: smp.path, reason: `「${sec[0].slice(0, 30)}」一节超过 ${EXTRACT_CHUNK_CHARS} 字，后半未参与提取` }); t = t.slice(0, EXTRACT_CHUNK_CHARS) }
      if (cur && cur.length + t.length + 2 > EXTRACT_CHUNK_CHARS) { parts.push(cur); cur = '' }
      cur = cur ? `${cur}\n\n${t}` : t
    }
    if (cur) parts.push(cur)
    parts.forEach((t, i) => {
      if (chunks.length >= EXTRACT_MAX_CHUNKS) { skipped.push({ sample: smp.path, reason: `超过一次提取最多 ${EXTRACT_MAX_CHUNKS} 块，第 ${i + 1}/${parts.length} 块未参与提取` }); return }
      chunks.push({ sample: smp.path, part: i + 1, parts: parts.length, text: t, chars: t.length })
    })
  }
  return { chunks, skipped }
}
