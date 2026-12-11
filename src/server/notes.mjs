// #64 纯 Node 生成「写作说明.md」（与 scripts/export/notes.py 输出逐字节一致，零 Python 依赖）。
// 由稿件目录里的 sources.yaml + review/*.yaml 生成：一、来源清单；二、待核定事项。
import { existsSync } from 'node:fs'
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import YAML from 'yaml'

const SOURCE_LABEL = { doc: '文稿资料', local: '本地资料', zzk: '知识库', http: 'HTTP 知识库', sample: '范文', web: '网络' }
const LAYER_LABEL = { fact: '原话', summary: '归纳', proposal: '新增建议' }

function cell(v) {
  if (v === null || v === undefined) return ''
  const s = Array.isArray(v) ? v.map(x => String(x)).join('、') : String(v)
  return s.replace(/\r/g, ' ').replace(/\n/g, ' ').replace(/\|/g, '\\|').trim()
}

async function loadYaml(path) {
  return YAML.parse(await readFile(path, 'utf8'))
}

async function resolveTitle(docDir, override) {
  if (override) return String(override)
  const metaPath = join(docDir, 'meta.yaml')
  if (existsSync(metaPath)) {
    const m = (await loadYaml(metaPath)) || {}
    if (m.title) return String(m.title)
  }
  const draftPath = join(docDir, 'draft.md')
  if (existsSync(draftPath)) {
    const text = await readFile(draftPath, 'utf8')
    for (const ln of text.split(/\r?\n/)) {
      const mm = /^#\s+(.*?)\s*#*\s*$/.exec(ln)
      if (mm) return mm[1]
    }
  }
  return basename(resolve(docDir))
}

export async function loadSources(docDir) {
  const path = join(docDir, 'sources.yaml')
  if (!existsSync(path)) return { sources: [], note: '未找到 sources.yaml' }
  const data = await loadYaml(path)
  if (data === null || data === undefined) return { sources: [], note: null }
  if (!Array.isArray(data)) throw new Error(`sources.yaml 应为列表，实际为 ${typeof data}`)
  return { sources: data, note: null }
}

export async function loadReviews(docDir) {
  const reviewDir = join(docDir, 'review')
  const warnings = []
  let files = []
  if (existsSync(reviewDir)) {
    const entries = await readdir(reviewDir)
    files = entries.filter(f => f.endsWith('.yaml')).sort().map(f => join(reviewDir, f))
  }
  const issues = []
  for (const fp of files) {
    const name = basename(fp)
    const data = (await loadYaml(fp)) ?? {}
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      warnings.push(`【告警】${name} 顶层不是键值表，已跳过整份清单`)
      continue
    }
    const rnd = data.round !== undefined && data.round !== null ? data.round : name.replace(/\.yaml$/, '')
    const raw = data.issues || []
    if (!Array.isArray(raw)) {
      warnings.push(`【告警】${name} 的 issues 不是列表，已跳过`)
      continue
    }
    for (let idx = 0; idx < raw.length; idx++) {
      const it = raw[idx]
      if (!it || typeof it !== 'object' || Array.isArray(it)) {
        warnings.push(`【告警】${name} 第 ${idx + 1} 条 issue 不是键值表，已跳过`)
        continue
      }
      issues.push({ ...it, _round: rnd })
    }
  }
  return { files, issues, warnings }
}

/** 生成「写作说明.md」文本（与 scripts/export/notes.py build_notes 逐字节对齐）。 */
export async function buildNotes(docDir, title = null) {
  const t = await resolveTitle(docDir, title)
  const { sources, note } = await loadSources(docDir)
  const { files: reviewFiles, issues, warnings } = await loadReviews(docDir)
  const lines = ['# 写作说明', '', `稿件：${t}`, '']

  lines.push('## 一、来源清单', '')
  if (!sources.length) {
    lines.push(`本稿未登记来源${note ? `（${note}）` : ''}。`)
    lines.push('')
  } else {
    const layers = new Map()
    for (const s of sources) {
      const k = LAYER_LABEL[s?.layer] || s?.layer || '未分层'
      layers.set(k, (layers.get(k) || 0) + 1)
    }
    const ordered = ['原话', '归纳', '新增建议'].filter(k => layers.has(k)).map(k => `${k} ${layers.get(k)} 条`)
    const extra = [...layers.entries()].filter(([k]) => !['原话', '归纳', '新增建议'].includes(k)).map(([k, v]) => `${k} ${v} 条`)
    lines.push(`共 ${sources.length} 条：${[...ordered, ...extra].join('，')}。`)
    lines.push('')
  }
  lines.push('| 序号 | 编号 | 来源类型 | 出处 | 引文 | 用于段落 | 分层 |')
  lines.push('|---|---|---|---|---|---|---|')
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i] || {}
    const used = Array.isArray(s.used_in) && s.used_in.length ? s.used_in : null
    lines.push(`| ${i + 1} | ${cell(s.id)} | ${cell(SOURCE_LABEL[s.source] ?? s.source)} | ${cell(s.ref)} | ${cell(s.quote) || '—'} | ${used ? cell(used.map(u => `第 ${u} 段`)) : '—'} | ${cell(LAYER_LABEL[s.layer] ?? s.layer)} |`)
  }
  lines.push('')

  lines.push('## 二、待核定事项', '')
  const pending = issues.filter(it => (it.status || 'open') === 'open')
  const done = issues.filter(it => (it.status || 'open') !== 'open')
  if (!reviewFiles.length) {
    lines.push('本稿暂无核实记录（review/ 下没有清单），无待核定事项。')
  } else if (!pending.length) {
    lines.push(`核实清单 ${reviewFiles.length} 份，共 ${issues.length} 条，均已处理，无待核定事项。`)
  } else {
    lines.push(`核实清单 ${reviewFiles.length} 份，共 ${issues.length} 条；待核定 ${pending.length} 条，已处理 ${done.length} 条。`)
  }
  lines.push('')
  lines.push('| 序号 | 段落 | 原文 | 问题 | 建议 | 关联来源 | 轮次 |')
  lines.push('|---|---|---|---|---|---|---|')
  for (let i = 0; i < pending.length; i++) {
    const it = pending[i]
    const paraLabel = it.para !== null && it.para !== undefined ? `第 ${it.para} 段` : '—'
    lines.push(`| ${i + 1} | ${paraLabel} | ${cell(it.quote) || '—'} | ${cell(it.problem) || '—'} | ${cell(it.suggestion) || '—'} | ${cell(it.source_ref) || '—'} | ${cell(it._round)} |`)
  }
  lines.push('')

  return { markdown: lines.join('\n'), warnings }
}

/** 生成并写入 out/写作说明.md。 */
export async function writeNotes(docDir, { outPath = join(docDir, 'out', '写作说明.md'), title = null } = {}) {
  const { markdown, warnings } = await buildNotes(docDir, title)
  await mkdir(dirname(resolve(outPath)), { recursive: true })
  await writeFile(outPath, markdown, 'utf8')
  return { outPath, markdown, warnings }
}
