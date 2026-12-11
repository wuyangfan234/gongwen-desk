// 第 5 期出件（#20）与 #64 纯 Node 出件底座：
// 稿件 draft.md + 仓库根 layout.yaml → 纯 Node 排版（docx-gen.mjs）+ XML 校验（docx-verify.mjs）+ 写作说明（notes.mjs）→ 稿件 out/。
// 零 Python / 零外部依赖开箱即用；排版只由 layout.yaml 与确定性脚本决定，不经模型；同稿同配置的 .docx 逐字节一致。
import { execFile } from 'node:child_process'
import { existsSync, statSync, readdirSync, realpathSync } from 'node:fs'
import { readFile, writeFile, stat, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, delimiter, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'
import { DeskError } from './repo.mjs'
import { slugify } from './text.mjs'
import { generateDocx, ExportError } from './docx-gen.mjs'
import { verifyDocx } from './docx-verify.mjs'
import { writeNotes } from './notes.mjs'
import { loadLayout, fontReport } from './export-layout.mjs'
import { detectFonts, fontInstallHint } from './fonts.mjs'

/**
 * #58 出件解释器不再写死：按 pythonCandidates 的顺序逐个探测，取第一个「Python ≥3.9 且能 import docx 与 yaml」的。
 * 宿主 PATH 靠前的 python3 可能是没有 docx 的 venv，所以要逐个验，不能只看 PATH；带上 HOME 让用户 site-packages 可见。
 */
export const PYTHON_ENV = 'GONGWEN_PYTHON'
/** 探测结果缓存时长：成功的结果缓存 5 分钟（出件一次跑三个脚本，不必每次都探）；失败不缓存，装好后下一次就能用。 */
export const PYTHON_CACHE_MS = 5 * 60 * 1000
/** 单个候选的探测时限。 */
export const PYTHON_PROBE_MS = 15000
/** 浏览器下载走 RPC 返回 base64：原件 ≤1.3MB（base64 ≈1.73MB），留足宿主 2,000,000 字节 JSON 上限的余量。 */
export const DOWNLOAD_MAX_BYTES = 1300000
export const NOTES_NAME = '写作说明.md'
export const CHECK_NAME = '校验.json'
export const PREVIEW_CHECK_NAME = '校验-本机预览.json'
const DOCX_NAME_RE = /^[^/\\\0]{1,60}\.docx$/

/** 找插件根目录（含 layout.yaml）：dist/server.mjs 与 src/server/*.mjs 都能找到。 */
export function findPluginRoot(start = import.meta.url) {
  let dir = dirname(fileURLToPath(start))
  for (let i = 0; i < 5; i++) {
    if (existsSync(join(dir, 'layout.yaml'))) return dir
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  return ''
}

/** 出件文件名：稿件标题按稿件 ID 同一规则清洗，后缀 .docx；本机预览版附加「-本机预览」避免覆盖正式件。 */
export function docxNameOf(title, { previewFonts = false } = {}) {
  const base = slugify(title || '未命名稿')
  if (!previewFonts) return `${base}.docx`
  const suffix = '-本机预览'
  return `${base.slice(0, Math.max(1, 60 - suffix.length))}${suffix}.docx`
}

export function pyEnv() {
  return {
    ...process.env, HOME: process.env.HOME || homedir(),
    PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1',
  }
}

function runPy(python, script, args, { signal, timeout = 120000 } = {}) {
  return new Promise(resolve => {
    execFile(python, [script, ...args], { timeout, maxBuffer: 16 * 1024 * 1024, signal, env: pyEnv() }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : -1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), error })
    })
  })
}

/** 在 searchPath（默认 process.env.PATH）里找可执行文件，返回绝对路径或 ''；Windows 按 PATHEXT 试后缀。 */
export function findCommand(cmd, { searchPath, platform = process.platform } = {}) {
  if (isAbsolute(cmd)) { try { return statSync(cmd).isFile() ? cmd : '' } catch { return '' } }
  const path = searchPath ?? process.env.PATH ?? ''
  const exts = platform === 'win32' ? ['', ...(process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean).map(e => e.toLowerCase())] : ['']
  for (const dir of String(path).split(platform === 'win32' ? ';' : delimiter).filter(Boolean)) {
    for (const e of exts) {
      const p = join(dir, cmd + e)
      try { if (statSync(p).isFile()) return p } catch { /* next */ }
    }
  }
  return ''
}

/**
 * 出件 Python 的候选（顺序即优先级），返回 [{path, source}]；path 为空表示该位置没有解释器（仍列出，env.info 照实显示）。
 * 1 explicit（apply 的 options.python，测试与将来的插件配置用）→ 2 环境变量 GONGWEN_PYTHON → 3 插件数据目录 venv
 * （<dataDir>/venv/bin/python3，Windows 为 venv\Scripts\python.exe）→ 4 PATH 里的 python3、python → 5 常见安装位置
 * （/usr/bin/python3、/opt/homebrew/bin/python3、/usr/local/bin/python3；Windows 为 %LOCALAPPDATA%\Programs\Python\Python3*）。
 * 同一个真实文件（符号链接解析后）只留第一次出现的那条。common=false 时不列第 5 类（单测隔离本机环境用）。
 */
export function pythonCandidates({ explicit = '', dataDir = '', env = process.env, platform = process.platform, searchPath, common = true } = {}) {
  const win = platform === 'win32'
  const list = []
  if (explicit) list.push({ path: String(explicit), source: '插件配置' })
  if (env[PYTHON_ENV]) list.push({ path: String(env[PYTHON_ENV]), source: `环境变量 ${PYTHON_ENV}` })
  if (dataDir) list.push({ path: win ? join(dataDir, 'venv', 'Scripts', 'python.exe') : join(dataDir, 'venv', 'bin', 'python3'), source: '插件数据目录 venv' })
  for (const name of win ? ['python', 'python3'] : ['python3', 'python']) list.push({ path: findCommand(name, { searchPath, platform }), source: `PATH ${name}`, name })
  if (!common) { /* 单测：不看本机常见安装位置 */ } else if (win) {
    const base = join(env.LOCALAPPDATA || '', 'Programs', 'Python')
    let dirs = []
    try { dirs = readdirSync(base).filter(d => /^Python3\d+/i.test(d)).sort().reverse() } catch { /* none */ }
    for (const d of dirs) list.push({ path: join(base, d, 'python.exe'), source: 'Windows 安装目录' })
  } else {
    for (const [p, source] of [['/usr/bin/python3', '系统 Python'], ['/opt/homebrew/bin/python3', 'Homebrew'], ['/usr/local/bin/python3', '/usr/local']]) list.push({ path: p, source })
  }
  const seen = new Set()
  const out = []
  for (const c of list) {
    const exists = c.path && (() => { try { return statSync(c.path).isFile() } catch { return false } })()
    let key = c.path
    if (exists) { try { key = realpathSync(c.path) } catch { /* keep */ } }
    // 不存在的位置也列出（便于界面说明查过哪里），但只列显式指定的与 venv；常见位置不存在就略过
    if (!exists && !['插件配置', `环境变量 ${PYTHON_ENV}`, '插件数据目录 venv'].includes(c.source) && !c.name) continue
    if (exists && seen.has(key)) continue
    if (exists) seen.add(key)
    out.push({ path: exists ? c.path : '', want: c.path || c.name || '', source: c.source })
  }
  return out
}

/** 探测脚本：只打印一行 JSON，不因缺库而失败（缺什么写进 missing）。pdf 字段给文档转换用（fitz / pdfplumber / pypdf）。 */
const PROBE_PY = `import sys, json
r = {"python": "%d.%d.%d" % tuple(sys.version_info[:3]), "missing": []}
if sys.version_info < (3, 9):
    r["missing"].append("Python 3.9+")
try:
    import docx
    try:
        import importlib.metadata as m
        r["docx"] = m.version("python-docx")
    except Exception:
        r["docx"] = getattr(docx, "__version__", "?")
except Exception:
    r["missing"].append("python-docx")
try:
    import yaml
    r["yaml"] = getattr(yaml, "__version__", "?")
except Exception:
    r["missing"].append("PyYAML")
try:
    import importlib.util as u
    r["pdf"] = next((n for n in ("fitz", "pdfplumber", "pypdf") if u.find_spec(n)), "")
except Exception:
    r["pdf"] = ""
print(json.dumps(r))
`

/** 探测一个解释器：{ok, path, version, docx, yaml, pdf, missing[], error}。ok = 能跑、≥3.9、docx 与 yaml 都在。 */
export function probePython(path, { signal, timeout = PYTHON_PROBE_MS } = {}) {
  return new Promise(resolve => {
    if (!path) return resolve({ ok: false, path: '', missing: [], error: '没有这个解释器' })
    execFile(path, ['-c', PROBE_PY], { timeout, maxBuffer: 1024 * 1024, signal, env: pyEnv() }, (error, stdout, stderr) => {
      if (error) {
        const why = error.name === 'AbortError' ? '已中止' : error.code === 'ENOENT' ? '没有这个解释器' : error.killed ? '探测超时' : String(stderr || error.message).trim().split('\n').pop().slice(0, 200)
        return resolve({ ok: false, path, missing: [], error: why, aborted: error.name === 'AbortError' })
      }
      try {
        const r = JSON.parse(String(stdout).trim().split('\n').pop())
        resolve({ ok: !r.missing.length, path, version: r.python, docx: r.docx || '', yaml: r.yaml || '', pdf: r.pdf || '', missing: r.missing })
      } catch { resolve({ ok: false, path, missing: [], error: '探测输出看不懂（不是 Python？）' }) }
    })
  })
}

const pythonCache = new Map()
/** 清掉探测缓存（出件因解释器出错时调用，下一次重新探测）。 */
export const resetPythonCache = () => pythonCache.clear()

/**
 * 找出件用的 Python。explicit（options.python）给了就只用它、不探测（调用方指定，测试注入慢桩 / 假解释器用）。
 * 否则按 pythonCandidates 逐个 probePython，取第一个 ok；成功结果按候选清单缓存 PYTHON_CACHE_MS。
 * 返回 {ok, path, source, version, docx, yaml, tried:[{path, want, source, ok, missing, error, version}]}；一个都不行时 ok=false。
 */
export async function detectExportPython({ explicit = '', dataDir = '', signal, fresh = false, env = process.env, platform = process.platform, searchPath, common = true, now = Date.now() } = {}) {
  if (explicit) return { ok: true, path: String(explicit), source: '插件配置', version: '', docx: '', yaml: '', tried: [] }
  const cands = pythonCandidates({ dataDir, env, platform, searchPath, common })
  const key = JSON.stringify(cands)
  const hit = pythonCache.get(key)
  if (!fresh && hit && now - hit.at < PYTHON_CACHE_MS) return hit.result
  const tried = []
  for (const c of cands) {
    if (signal?.aborted) break
    const r = c.path ? await probePython(c.path, { signal }) : { ok: false, missing: [], error: '没有这个解释器' }
    tried.push({ path: c.path, want: c.want, source: c.source, ok: r.ok, missing: r.missing || [], error: r.error || '', version: r.version || '', pdf: r.pdf || '' })
    if (r.ok) {
      const result = { ok: true, path: c.path, source: c.source, version: r.version, docx: r.docx, yaml: r.yaml, pdf: r.pdf || '', tried }
      pythonCache.set(key, { at: now, result })
      return result
    }
  }
  return { ok: false, path: '', source: '', version: '', docx: '', yaml: '', tried }
}

/** 一条候选的结论，给人看：「/usr/bin/python3（缺 python-docx）」。 */
export const triedText = t => `${t.path || (/^PATH /.test(t.source) ? t.source : t.want || t.source)}${t.ok ? '（可用）' : t.missing?.length ? `（缺 ${t.missing.join('、')}）` : `（${t.error || '不可用'}）`}`

/** 跨平台的中文安装指引（缺解释器或缺库时给用户照抄）。dataDir 有时附「专用环境」一条（写作台自动识别）。 */
export function pythonInstallHint({ platform = process.platform, dataDir = '', hasPython = true } = {}) {
  const win = platform === 'win32'
  const py = win ? 'py' : 'python3'
  const lines = []
  if (!hasPython) {
    lines.push(win ? '先装 Python 3.9 或以上：到 python.org 下载 Windows 安装包，安装时勾选「Add python.exe to PATH」。'
      : platform === 'darwin' ? '先装 Python 3.9 或以上：终端运行 xcode-select --install（系统自带 python3），或 brew install python。'
        : '先装 Python 3.9 或以上：sudo apt install python3 python3-pip python3-venv（Fedora 用 dnf）。')
  }
  lines.push('安装出件依赖（任选一种）：')
  lines.push(`① ${py} -m pip install --user python-docx pyyaml`)
  lines.push('② 用 uv：uv pip install --system python-docx pyyaml')
  if (dataDir) {
    const venv = join(dataDir, 'venv')
    const vpy = win ? join(venv, 'Scripts', 'python.exe') : join(venv, 'bin', 'python3')
    lines.push(`③ 专用环境（不动系统 Python，写作台自动识别）：${py} -m venv "${venv}" && "${vpy}" -m pip install python-docx pyyaml`)
  }
  lines.push(`装在别的位置时，把环境变量 ${PYTHON_ENV} 设成那个解释器的路径，再重启 Studio。`)
  return lines.join('\n')
}

/**
 * 找不到可用解释器时的报错（DeskError export_failed）：先一句最短的装法（界面通知只显示前 300 字），再列查过哪些、
 * 各缺什么，最后是完整的分平台安装指引。
 */
export function noPythonError(found, opts = {}) {
  const tried = found.tried.map(triedText).join('、') || '（一个候选都没有）'
  const hasPython = found.tried.some(t => t.path && !/没有这个解释器/.test(t.error || ''))
  const py = (opts.platform || process.platform) === 'win32' ? 'py' : 'python3'
  const quick = hasPython ? `装法：终端运行 ${py} -m pip install --user python-docx pyyaml，或到设置页「运行环境」复制安装命令` : '本机还没有 Python 3.9+，先装 Python，再按设置页「运行环境」的指引装依赖'
  return new DeskError('export_failed', `没有找到可用于导出 Word 的 Python（需要 3.9 及以上，并装有 python-docx 与 PyYAML）。${quick}。已检查：${tried}。\n${pythonInstallHint({ ...opts, hasPython })}`.slice(0, 1900))
}

/** stderr 里给人看的那几行（不含 Traceback 正文），截断到 600 字。 */
const humanErr = (r, fallback, python = '') => {
  if (r.error && r.error.name === 'AbortError') return '出件已中止'
  if (r.error && r.error.code === 'ENOENT') return `找不到 Python 解释器 ${python}`
  if (r.error && r.error.killed) return `${fallback}：脚本超时`
  // 脚本自带的「出件失败：」等前缀去掉，界面已写「导出失败」
  const lines = r.stderr.split('\n').map(s => s.trim().replace(/^(出件失败|写作说明生成失败|校验无法进行)：/, '')).filter(Boolean)
  // 【字体告警】【提示】是成功时也有的告警，不当作失败原因
  const real = lines.filter(l => !l.startsWith('【'))
  const main = real.filter(l => /失败|无法|不允许|不在|不存在|错误|为空/.test(l))
  return (main.length ? main : real.slice(-3)).join('；').slice(0, 600) || `${fallback}（退出码 ${r.code}）`
}

/** layout.yaml 的 overrides 键：只有登记过的文体才传 --preset。 */
export async function layoutPresets(layoutPath) {
  try {
    const data = YAML.parse(await readFile(layoutPath, 'utf8')) || {}
    return data.overrides && typeof data.overrides === 'object' ? Object.keys(data.overrides) : []
  } catch { return [] }
}

export function verifySummary(res) {
  const rows = Array.isArray(res?.rows) ? res.rows : []
  const by = k => rows.filter(r => r.result === k)
  const pick = list => list.slice(0, 20).map(r => ({ item: String(r.item).slice(0, 200), expect: String(r.expect).slice(0, 300), actual: String(r.actual).slice(0, 300) }))
  const out = { ok: Boolean(res?.ok), total: rows.length, pass: by('PASS').length, warn: by('WARN').length, fail: by('FAIL').length, failed_items: pick(by('FAIL')), warn_items: pick(by('WARN')) }
  if (res?.chars && Number.isInteger(res.chars.md) && Number.isInteger(res.chars.docx)) out.chars = { md: res.chars.md, docx: res.chars.docx }
  return out
}

/**
 * #64 纯 Node 版式字体检查（供 env.info 复用，不依赖 Python 与 fc-list）。
 * 返回与 fonts.py 对齐的结构：{ checked, method, installed, missing, hint, note? }。
 */
export async function checkFontsForEnv(layoutPath, { preset = '', detection = null, platform = process.platform } = {}) {
  try {
    const layout = await loadLayout(layoutPath, preset)
    const det = detection || await detectFonts({ platform })
    if (!det.families) {
      return { checked: false, method: '', installed: [], missing: [], hint: '', note: '本机无法检测字体（没有 fc-list，系统字体目录也读不到）' }
    }
    const rows = fontReport(layout, det.families)
    const installed = rows.filter(x => x.installed).map(x => String(x.name).slice(0, 80)).slice(0, 20)
    const missing = rows.filter(x => x.installed === false).map(x => ({
      name: String(x.name).slice(0, 80),
      ...(x.preview ? { preview: String(x.preview).slice(0, 80) } : {}),
    })).slice(0, 20)
    return {
      checked: true,
      method: String(det.method || '').slice(0, 200),
      installed,
      missing,
      hint: missing.length ? fontInstallHint(platform) : '',
    }
  } catch (error) {
    return { checked: false, method: '', installed: [], missing: [], hint: '', note: `字体检查失败：${String(error?.message || error)}`.slice(0, 300) }
  }
}

/**
 * 出件主流程（#64 纯 Node，零 Python 依赖）。冻结稿照常出件（R5：产物可随时从冻结稿重新生成）：
 * 只写稿件 out/，不改 draft.md、meta.yaml，提交也只含 out/。整个过程持有仓库写锁，出件期间正文不会被并发保存改掉。
 * python / pythonProbe 参数保留为兼容签名，但不再依赖外部 Python 解释器。
 */
export async function exportDocx(repo, id, { preset, previewFonts = false, pluginRoot = findPluginRoot(), python = '', dataDir = '', pythonProbe = {}, haveFonts = 'detect', beforeExport, signal } = {}) {
  void python; void dataDir; void pythonProbe
  if (!pluginRoot || !existsSync(join(pluginRoot, 'layout.yaml'))) throw new DeskError('internal_error', '找不到出件版式配置（插件目录缺 layout.yaml）')
  if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
  await repo.ensure()
  const layout = join(pluginRoot, 'layout.yaml')
  return repo.exclusive(async () => {
    if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
    const meta = await repo.readMeta(id)
    const view = repo.view(meta, id)
    const dir = repo.dirOf(id)
    const body = await repo.readBody(id)
    if (!body.trim()) throw new DeskError('invalid_input', '稿件正文为空，没有可导出的内容')
    const presets = await layoutPresets(layout)
    if (preset && !presets.includes(preset)) throw new DeskError('invalid_input', `版式里没有文体「${preset}」，可用：${presets.join('、') || '（无）'}`)
    const usePreset = preset || (presets.includes(view.preset) ? view.preset : '')
    const isPreview = Boolean(previewFonts)
    const name = docxNameOf(view.title, { previewFonts: isPreview })
    const checkName = isPreview ? PREVIEW_CHECK_NAME : CHECK_NAME
    const outDir = join(dir, 'out')
    await mkdir(outDir, { recursive: true })
    const draft = join(dir, 'draft.md')
    const docx = join(outDir, name)

    if (typeof beforeExport === 'function') {
      await beforeExport({ signal, id })
      if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
    }

    let produced
    try {
      produced = await generateDocx({
        mdPath: draft, layoutPath: layout, preset: usePreset, docDir: dir, outPath: docx,
        previewFonts: isPreview, haveFonts, signal,
      })
    } catch (error) {
      if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
      const msg = error instanceof ExportError ? error.message : String(error?.message || error)
      throw new DeskError('export_failed', msg.slice(0, 600))
    }

    let checkedRaw
    try {
      // #64 正式件校验独立读取落盘 .docx 与 layout.yaml，与 docx-gen.mjs 完全解耦；本机预览版按替换后的有效版式校验且写入独立 JSON
      const verifyOpts = isPreview
        ? { layoutObj: produced.effective_layout, mdPath: draft, haveFonts, signal }
        : { layoutPath: layout, preset: usePreset, mdPath: draft, haveFonts, signal }
      checkedRaw = await verifyDocx(docx, verifyOpts)
      await writeFile(join(outDir, checkName), JSON.stringify(checkedRaw, null, 2), 'utf8')
    } catch (error) {
      if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
      throw new DeskError('export_failed', `XML 校验无法进行：${String(error?.message || error)}`.slice(0, 600))
    }
    const verify = verifySummary(checkedRaw)

    try {
      await writeNotes(dir, { outPath: join(outDir, NOTES_NAME), title: view.title })
    } catch (error) {
      if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
      throw new DeskError('export_failed', `写作说明生成失败：${String(error?.message || error)}`.slice(0, 600))
    }

    if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
    const frozen = view.stage === 'frozen' || view.stage === 'archived'
    const rel = `${repo.relOf(id)}/out`
    const commit = await repo.commit([rel], `出件：${view.title} → out/${name}${isPreview ? '（本机预览版）' : ''}${frozen ? '' : '（过程稿）'}`)
    const bytes = (await stat(docx)).size
    const warnings = (produced.all_warnings || []).map(s => String(s).trim()).filter(s => /^【/.test(s)).slice(0, 20).map(s => s.slice(0, 300))
    const fontSubs = isPreview && produced.font_substitutions
      ? Object.entries(produced.font_substitutions).sort(([a], [b]) => a.localeCompare(b)).slice(0, 20).map(([from, to]) => ({ from: String(from).slice(0, 80), to: String(to).slice(0, 80) }))
      : []
    return {
      doc_id: id, name, file: `out/${name}`, path: docx, bytes, sha256: String(produced.sha256 || ''),
      notes: `out/${NOTES_NAME}`, check: `out/${checkName}`, preset: usePreset, stage: view.stage, draft: !frozen,
      commit, downloadable: bytes <= DOWNLOAD_MAX_BYTES, verify, warnings,
      preview_fonts: isPreview,
      ...(fontSubs.length ? { font_substitutions: fontSubs } : {}),
    }
  })
}

/** 只生成写作说明（来源清单 + 待核定事项，#64 纯 Node 零 Python 依赖），写 out/写作说明.md 并提交；冻结稿同样允许。 */
export async function exportNotes(repo, id, { pluginRoot = findPluginRoot(), python = '', dataDir = '', pythonProbe = {}, signal } = {}) {
  void pluginRoot; void python; void dataDir; void pythonProbe
  if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
  await repo.ensure()
  return repo.exclusive(async () => {
    if (signal?.aborted) throw new DeskError('export_failed', '出件已中止')
    const view = repo.view(await repo.readMeta(id), id)
    const dir = repo.dirOf(id)
    const out = join(dir, 'out', NOTES_NAME)
    let markdown
    try {
      const res = await writeNotes(dir, { outPath: out, title: view.title })
      markdown = res.markdown
    } catch (error) {
      throw new DeskError('export_failed', `写作说明生成失败：${String(error?.message || error)}`.slice(0, 600))
    }
    const commit = await repo.commit([`${repo.relOf(id)}/out`], `写作说明：${view.title}`)
    return { path: `out/${NOTES_NAME}`, commit, markdown: markdown.slice(0, 200000) }
  })
}

/** 读回 out/ 下一份 .docx 供浏览器下载；超过 DOWNLOAD_MAX_BYTES 返回 too_large 并给出目录路径。 */
export async function readExport(repo, id, name) {
  if (!DOCX_NAME_RE.test(String(name)) || String(name).includes('..')) throw new DeskError('invalid_input', `文件名不合法：${String(name).slice(0, 80)}`)
  await repo.readMeta(id)
  const file = join(repo.dirOf(id), 'out', name)
  let info
  try { info = await stat(file) } catch { throw new DeskError('not_found', `out/${name} 不存在，请先导出`) }
  if (!info.isFile()) throw new DeskError('not_found', `out/${name} 不是文件`)
  if (info.size > DOWNLOAD_MAX_BYTES) throw new DeskError('too_large', `out/${name} 有 ${info.size} 字节，超过浏览器下载上限 ${DOWNLOAD_MAX_BYTES} 字节；请直接到稿件目录取件：${file}`)
  const data = await readFile(file)
  return { name, bytes: data.length, data_base64: data.toString('base64') }
}
