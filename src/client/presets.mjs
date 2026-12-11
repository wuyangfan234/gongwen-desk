// #23 文体预设的页面侧纯函数（设计文档 §6.2）：提取的提示词、模型回复解析、依据核对、跨块合并、逐块调用。
// 页面（settings-presets.mjs）只接线；这里便于单测。
//
// - 模型调用走宿主 ctx.host.models.respond（后端没有 host）；块形态与超时沿用 #22 rewrite.mjs 的 extractRewrite / withTimeout。
// - 每条候选都要带依据（哪篇范文、第几段 / 哪个标题、原文片段）。依据由页面按服务端给的分块原文核对：
//   原文片段找得到 → verified=true，并按实际位置改写 at；找不到 → verified=false（照样列出，界面标「依据对不上」，由人删改）。
// - 结果只是草稿：并入编辑器后由人删改，点「保存」才经 preset.save 落盘（R1 的同款口径：模型输出不直接成为正式配置）。
import { extractRewrite, withTimeout, respondInput, REWRITE_TIMEOUT_MS } from './rewrite.mjs'
import { isEffortRejection } from './reasoning.mjs'
import { itemKey, KINDS, LIMITS } from '../server/preset-core.mjs'

/** 一块范文里各类最多要几条（提示词里写明；跨块合并后再按 preset.yaml 的上限截断）。 */
export const EXTRACT_PER_CHUNK = { skeleton: 15, rules: 12, title_patterns: 8 }
/** 合并后的上限 = 契约与 preset.yaml 的上限（骨架 60、规则 80、句式 40）。 */
export const MERGED_LIMIT = { skeleton: LIMITS.skeleton, rules: LIMITS.rules, title_patterns: LIMITS.patterns }

export { diffExtraction, applyExtraction, KINDS, KIND_LABEL, itemKey, RULE_LEVEL_LABEL, CONTEXT_LABEL } from '../server/preset-core.mjs'
export const EXTRACT_TIMEOUT_MS = REWRITE_TIMEOUT_MS
export const SAMPLE_ACCEPT = '.md,.markdown,.txt,.docx,.doc,.pdf,.rtf,.odt,.xlsx,.pptx,.csv'
/** preset.add_samples 一次的 base64 合计上限（宿主 RPC JSON 2MB，留余量）。 */
export const UPLOAD_BATCH_B64 = 1800000
export const UPLOAD_MAX_FILES = 5
export const SAMPLE_MAX_BYTES = 1400000

/** 范文上传按大小分批：每批 base64 合计不超过上限、不超过 5 个；单个超限的单独报错。 */
export function uploadBatches(files) {
  const batches = []
  const rejected = []
  let cur = []
  let size = 0
  for (const f of files) {
    if (f.size > SAMPLE_MAX_BYTES) { rejected.push({ name: f.name, error: `超过 ${SAMPLE_MAX_BYTES} 字节，先转成 Markdown 再上传` }); continue }
    const b = Math.ceil(f.size / 3) * 4
    if (cur.length && (size + b > UPLOAD_BATCH_B64 || cur.length >= UPLOAD_MAX_FILES)) { batches.push(cur); cur = []; size = 0 }
    cur.push(f)
    size += b
  }
  if (cur.length) batches.push(cur)
  return { batches, rejected }
}

/** 一块范文的提取提示词：只要 JSON；每条带依据（段号与原文片段逐字摘自给出的范文）。 */
export function extractPrompt(chunk, { presetName = '' } = {}) {
  return [
    '你是公文写作助手。下面是一篇公文范文（或其中一部分），每段前标了段号：[n] 是正文第 n 段，[标题] 是标题行。',
    `请从中提取这一类公文${presetName ? `（文体：${presetName}）` : ''}的写法，供以后起草同类材料时套用。只提取三类：`,
    `1. skeleton 骨架：同类材料通用的正文结构，只要一级、二级标题（「一、」级为 level 1，「（一）」级为 level 2；三级及更细的具体条目不要），去掉项目名、公司名等具体内容，写成通用说法（如「项目基本情况」「合作模式」「有关建议」），按范文里的先后排列，最多 ${EXTRACT_PER_CHUNK.skeleton} 项。`,
    `2. rules 硬规则候选：这类材料在格式与写法上明显遵守的规则（如「不用表格和列表符号」「数字用阿拉伯数字」「不用第一人称」）；level 为 must（范文里一贯如此）或 should（多数如此）；check 为 program（可由程序判断，如是否出现表格、列表符号、数字写法）或 model（需模型判断）；最多 ${EXTRACT_PER_CHUNK.rules} 条。`,
    `3. title_patterns 标题句式：标题或小标题的句式模板（如「关于××的汇报」「（一）××情况」），example 给范文里的实例；最多 ${EXTRACT_PER_CHUNK.title_patterns} 条。`,
    '每一条都要给 basis 依据：at 写「第 n 段」或「标题「…」」，quote 逐字摘录范文原文（不超过 60 字，必须能在范文里原样找到）。没有依据的不要写。',
    '只输出一个 JSON 对象，不要解释，不要代码块围栏。格式：',
    '{"skeleton":[{"title":"","level":1,"basis":[{"at":"","quote":""}]}],"rules":[{"text":"","level":"must","check":"program","basis":[{"at":"","quote":""}]}],"title_patterns":[{"text":"","example":"","basis":[{"at":"","quote":""}]}]}',
    '',
    `范文：${chunk.sample}${chunk.parts > 1 ? `（第 ${chunk.part}/${chunk.parts} 部分）` : ''}`,
    chunk.text,
  ].join('\n')
}

/** 模型回复 → 候选（三类数组）。容忍围栏、前后多余文字；不是 JSON 抛中文错误。 */
export function parseExtractReply(text) {
  let t = String(text ?? '').trim()
  const fence = t.match(/```(?:json)?\s*\n?([\s\S]*?)```/)
  if (fence) t = fence[1].trim()
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON')
  let obj
  try { obj = JSON.parse(t.slice(start, end + 1)) } catch (e) { throw new Error(`模型返回的 JSON 解析不了（${String(e.message).slice(0, 80)}）`) }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('模型返回的不是 JSON 对象')
  const arr = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])
  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
  const basis = v => arr(v).map(b => ({ at: str(b.at, 100), quote: str(b.quote, 300) })).filter(b => b.quote).slice(0, 5)
  return {
    skeleton: arr(obj.skeleton).map(k => ({ title: str(k.title, 100), level: [1, 2, 3].includes(k.level) ? k.level : 1, basis: basis(k.basis) })).filter(k => k.title),
    rules: arr(obj.rules).map(r => ({ text: str(r.text, 500), level: r.level === 'must' ? 'must' : 'should', check: r.check === 'program' ? 'program' : 'model', basis: basis(r.basis) })).filter(r => r.text),
    title_patterns: arr(obj.title_patterns).map(p => ({ text: str(p.text, 200), ...(str(p.example, 200) ? { example: str(p.example, 200) } : {}), basis: basis(p.basis) })).filter(p => p.text),
  }
}

const squash = s => String(s ?? '').replace(/\s+/g, '')
/** 分块原文 → 块列表 [{tag:'[n]'|'[标题]', n, text}]。 */
export function chunkBlocks(text) {
  return String(text ?? '').split(/\n\s*\n/).map(b => {
    const m = b.match(/^\[(\d+|标题)\]\s?([\s\S]*)$/)
    return m ? { n: m[1] === '标题' ? 0 : Number(m[1]), heading: m[1] === '标题', text: m[2] } : null
  }).filter(Boolean)
}
/**
 * 依据核对：每条 basis 的 quote 在这一块原文里逐字（忽略空白）找得到才算 verified，并按实际位置改写 at；
 * 找不到保留模型写的 at、verified=false。sample 一律填这一块所属的范文路径。
 */
export function verifyBasis(cands, chunk) {
  const blocks = chunkBlocks(chunk.text)
  const fix = b => {
    const q = squash(b.quote)
    const hit = q ? blocks.find(x => squash(x.text).includes(q)) : null
    if (!hit) return { sample: chunk.sample, at: b.at || '', quote: b.quote, verified: false }
    const at = hit.heading ? `标题「${hit.text.replace(/^#+\s*/, '').slice(0, 40)}」` : `第 ${hit.n} 段`
    return { sample: chunk.sample, at, quote: b.quote, verified: true }
  }
  const out = {}
  for (const kind of KINDS) out[kind] = (cands[kind] || []).map(item => ({ ...item, basis: (item.basis || []).map(fix) }))
  return out
}

/**
 * 多块的候选合并：同键（标题 / 规则文字 / 句式）只留一条，依据并起来（最多 5 条，核对通过的在前）；规则有一块说 must 即 must。
 * 每类按先后截到 preset.yaml 的上限（MERGED_LIMIT），保存时不会因条数超限被拒。
 */
export function mergeCandidates(list) {
  const out = { skeleton: [], rules: [], title_patterns: [] }
  for (const cands of list) for (const kind of KINDS) for (const item of cands[kind] || []) {
    const key = itemKey(kind, item)
    const cur = out[kind].find(x => itemKey(kind, x) === key)
    if (!cur) { out[kind].push({ ...item, basis: [...(item.basis || [])] }); continue }
    cur.basis = [...cur.basis, ...(item.basis || [])]
    if (kind === 'rules' && item.level === 'must') cur.level = 'must'
  }
  for (const kind of KINDS) out[kind] = out[kind].slice(0, MERGED_LIMIT[kind])
  for (const kind of KINDS) for (const item of out[kind]) {
    const seen = new Set()
    item.basis = item.basis.filter(b => { const k = `${b.sample}\u0001${squash(b.quote)}`; if (seen.has(k)) return false; seen.add(k); return true })
      .sort((a, b) => Number(Boolean(b.verified)) - Number(Boolean(a.verified))).slice(0, 5)
  }
  return out
}

/**
 * 合并（多块时）：各块各自提出的骨架是「这一篇的结构」，按标题去重只能把几篇的结构首尾相接。
 * 再请模型把候选并成「这一类材料」的一套通用结构 / 规则 / 句式：每条输出必须用 from 指回候选编号，
 * 依据从被指回的候选继承（仍是核对过的范文原文）；指不回任何候选的输出一律丢弃——模型只能合并、改写，不能凭空加。
 */
export const CONSOLIDATE_LIMIT = { skeleton: 15, rules: 15, title_patterns: 8 }
const TAG = { skeleton: 'S', rules: 'R', title_patterns: 'T' }
export function consolidatePrompt(cands, { presetName = '' } = {}) {
  const src = item => [...new Set((item.basis || []).map(b => String(b.sample || '').replace(/^samples\//, '')))].join('、')
  const lines = []
  cands.skeleton.forEach((k, i) => lines.push(`S${i + 1} [${k.level}级] ${k.title}${src(k) ? `（出自 ${src(k)}）` : ''}`))
  cands.rules.forEach((r, i) => lines.push(`R${i + 1} [${r.level}/${r.check}] ${r.text}`))
  cands.title_patterns.forEach((t, i) => lines.push(`T${i + 1} ${t.text}${t.example ? `（例：${t.example}）` : ''}`))
  return [
    `下面是从几篇同类公文范文${presetName ? `（文体：${presetName}）` : ''}里分别提取出的候选：S 为骨架标题，R 为硬规则，T 为标题句式。几篇范文各有自己的结构，候选里有重复、近义和只属于某一篇的条目。`,
    '请把它们合并成这一类材料通用的一套：',
    `1. skeleton：一套通用的正文结构，按通常的先后排列，只要一级、二级（level 1/2），最多 ${CONSOLIDATE_LIMIT.skeleton} 项；近义的合成一项，用通用说法（不写项目名、公司名）。`,
    `2. rules：去掉重复与近义，保留真正普遍的，最多 ${CONSOLIDATE_LIMIT.rules} 条；level 为 must 或 should，check 为 program 或 model。`,
    `3. title_patterns：去重，最多 ${CONSOLIDATE_LIMIT.title_patterns} 条。`,
    '每一条都必须用 from 列出它来自哪些候选编号（如 ["S1","S12"]）；不能写候选里没有的内容。',
    '只输出一个 JSON 对象，不要解释，不要代码块围栏。格式：',
    '{"skeleton":[{"title":"","level":1,"from":["S1"]}],"rules":[{"text":"","level":"must","check":"program","from":["R1"]}],"title_patterns":[{"text":"","example":"","from":["T1"]}]}',
    '',
    '候选：',
    ...lines,
  ].join('\n')
}
/** 合并结果 → 候选：from 指回的候选的依据并起来；没有合法 from 的丢弃，返回 {candidates, dropped}。 */
export function applyConsolidation(cands, text) {
  let t = String(text ?? '').trim()
  const fence = t.match(/```(?:json)?\s*\n?([\s\S]*?)```/)
  if (fence) t = fence[1].trim()
  const a = t.indexOf('{')
  const z = t.lastIndexOf('}')
  if (a < 0 || z <= a) throw new Error('合并结果不是 JSON')
  let obj
  try { obj = JSON.parse(t.slice(a, z + 1)) } catch (e) { throw new Error(`合并结果的 JSON 解析不了（${String(e.message).slice(0, 80)}）`) }
  const out = { skeleton: [], rules: [], title_patterns: [] }
  let dropped = 0
  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
  for (const kind of KINDS) {
    const list = Array.isArray(obj?.[kind]) ? obj[kind] : []
    for (const it of list.slice(0, CONSOLIDATE_LIMIT[kind])) {
      const refs = (Array.isArray(it?.from) ? it.from : []).map(x => String(x).trim().toUpperCase()).filter(x => x.startsWith(TAG[kind]))
      const srcs = refs.map(x => cands[kind][Number(x.slice(1)) - 1]).filter(Boolean)
      if (!srcs.length) { dropped++; continue }
      const basis = []
      const seen = new Set()
      for (const b of srcs.flatMap(x => x.basis || []).sort((p, q) => Number(Boolean(q.verified)) - Number(Boolean(p.verified)))) {
        const k = `${b.sample}\u0001${squash(b.quote)}`
        if (!seen.has(k) && basis.length < 5) { seen.add(k); basis.push(b) }
      }
      if (kind === 'skeleton') {
        const title = str(it.title, 100) || srcs[0].title
        out.skeleton.push({ title, level: [1, 2, 3].includes(it.level) ? it.level : srcs[0].level || 1, basis })
      } else if (kind === 'rules') {
        const text = str(it.text, 500) || srcs[0].text
        out.rules.push({ text, level: it.level === 'must' || it.level === 'should' ? it.level : srcs[0].level, check: it.check === 'program' || it.check === 'model' ? it.check : srcs[0].check, basis })
      } else {
        const text2 = str(it.text, 200) || srcs[0].text
        const example = str(it.example, 200) || srcs[0].example || ''
        out.title_patterns.push({ text: text2, ...(example ? { example } : {}), basis })
      }
    }
  }
  if (!out.skeleton.length && cands.skeleton.length) throw new Error('合并结果里没有骨架')
  return { candidates: out, dropped }
}

/**
 * 逐块调用模型提取（设计 §5.5：一次性调用 100 秒超时；失败改用备用模型重试一次）。
 * respond = ctx.host.models.respond；modelIdOf(ref) → models.respond 的模型 ID；onProgress(i, n, note)。
 * 返回 {candidates, failed:[{sample, part, error}], used:[模型名]}；所有块都失败时抛错（如实给出每块原因）。
 */
export async function runExtraction({ chunks, respond, modelIdOf, model, fallback = null, effort = '', presetName = '', timeoutMs = EXTRACT_TIMEOUT_MS, onProgress = () => {}, cancelled = () => false }) {
  const results = []
  const failed = []
  const used = new Set()
  for (let i = 0; i < chunks.length; i++) {
    if (cancelled()) throw new Error('已取消提取')
    const chunk = chunks[i]
    const prompt = extractPrompt(chunk, { presetName })
    const tried = []
    let ok = false
    for (const ref of [model, fallback].filter(Boolean)) {
      if (tried.length && ref.model === model.model && ref.provider === model.provider) continue
      onProgress(i, chunks.length, `「${ref.model}」正在提取 ${chunk.sample}${chunk.parts > 1 ? ` 第 ${chunk.part}/${chunk.parts} 部分` : ''}…${tried.length ? `（主模型失败，改用备用模型）` : ''}`)
      try {
        const call = e => withTimeout(respond(respondInput(modelIdOf(ref), prompt, e)), timeoutMs)
        let res
        try { res = await call(tried.length ? '' : effort) } catch (e) {
          if (tried.length || !effort || !isEffortRejection(e) || /超时/.test(String(e?.message))) throw e
          res = await call('')
        }
        if (cancelled()) throw new Error('已取消提取')
        const got = extractRewrite(res)
        if (got.error) throw new Error(got.error)
        results.push(verifyBasis(parseExtractReply(got.text), chunk))
        used.add(ref.model)
        ok = true
        break
      } catch (e) {
        if (/已取消提取/.test(String(e?.message))) throw e
        tried.push(`${ref.model}：${String(e?.message || e).replace(/^Error:\s*/, '').slice(0, 200)}`)
      }
    }
    if (!ok) failed.push({ sample: chunk.sample, part: chunk.part, error: tried.join('；') })
  }
  if (!results.length) throw new Error(`提取失败：${failed.map(f => `${f.sample}：${f.error}`).join('；') || '没有可提取的范文'}`)
  const merged = mergeCandidates(results)
  // 不止一块时再合并一次（同样 100 秒超时、失败改用备用模型）；合并失败就用按标题去重的结果，并如实说明。
  let consolidated = null
  let consolidateError = ''
  if (results.length > 1) {
    const prompt = consolidatePrompt(merged, { presetName })
    const tried = []
    for (const ref of [model, fallback].filter(Boolean)) {
      if (tried.length && ref.model === model.model && ref.provider === model.provider) continue
      if (cancelled()) throw new Error('已取消提取')
      onProgress(chunks.length - 1, chunks.length, `「${ref.model}」正在把 ${results.length} 块的结果合并成一套通用结构…`)
      try {
        const res = await withTimeout(respond(respondInput(modelIdOf(ref), prompt, '')), timeoutMs)
        const got = extractRewrite(res)
        if (got.error) throw new Error(got.error)
        consolidated = applyConsolidation(merged, got.text)
        used.add(ref.model)
        break
      } catch (e) { tried.push(`${ref.model}：${String(e?.message || e).replace(/^Error:\s*/, '').slice(0, 200)}`) }
    }
    if (!consolidated) consolidateError = tried.join('；')
  }
  return { candidates: consolidated ? consolidated.candidates : merged, failed, used: [...used], consolidated: Boolean(consolidated), dropped: consolidated?.dropped || 0, consolidateError }
}

/** 依据的一行文字：「a.md · 第 3 段 ·「原文」」，对不上的加标注。 */
export function basisText(b) {
  if (!b) return ''
  const name = String(b.sample || '').replace(/^samples\//, '')
  return `${name}${b.at ? ` · ${b.at}` : ''}${b.quote ? ` ·「${b.quote}」` : ''}${b.verified === false ? '（依据对不上原文）' : ''}`
}

/** 统计表一行的展示值（设置页范文表）。 */
export function statsRow(st) {
  const NUM = { arabic: '阿拉伯', chinese: '汉字', mixed: '混用', none: '—' }
  return {
    chars: String(st.chars), sentence_len: String(st.sentence_len),
    headings: `${st.headings.h1}/${st.headings.h2}/${st.headings.h3}`,
    outline: `${st.outline?.l1 ?? 0}/${st.outline?.l2 ?? 0}`,
    table: st.table ? `有（${st.tables}）` : '无', list: st.list ? `有（${st.bullets + st.ordered} 行）` : '无',
    numbers: `${NUM[st.numbers.style] || st.numbers.style}（${st.numbers.arabic}/${st.numbers.chinese}）`,
    openers: st.openers.length ? st.openers.slice(0, 4).map(o => `${o.text}×${o.count}`).join('、') : '—',
  }
}

/** 新建文体的 ID：名称里有英文/数字取其小写，否则 p- + 时间戳（base36）。 */
export function suggestId(name, now = Date.now()) {
  const ascii = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30)
  return ascii && /^[a-z0-9]/.test(ascii) ? ascii : `p-${now.toString(36)}`
}

/** #65 从首个上传范文文件名推导新文体名称（去目录与扩展名，裁剪到 60 字；为空时返回「自定义文体」）。 */
export function suggestNameFromFile(fileName) {
  const base = String(fileName || '').split(/[\\/]/).pop() || ''
  const stem = base.replace(/\.[A-Za-z0-9]{1,8}$/, '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60)
  return stem || '自定义文体'
}

/** #65 在已有预设 ID 集合中避重生成合法 ID（≤40 位）。 */
export function uniquePresetId(name, existingIds = [], now = Date.now()) {
  const taken = new Set(existingIds)
  const base = suggestId(name, now).slice(0, 34)
  if (!taken.has(base)) return base
  for (let i = 2; i < 1000; i++) {
    const cand = `${base}-${i}`.slice(0, 40)
    if (!taken.has(cand)) return cand
  }
  return `p-${now.toString(36)}`.slice(0, 40)
}

export const PRESET_KEY = 'gongwen-desk:preset'

/** 保存前的条数检查（与 preset.yaml / 契约上限一致）：超了给中文说明，不让 RPC 报英文校验错误。 */
export function overLimit(edit) {
  const out = []
  for (const kind of KINDS) if ((edit[kind] || []).length > MERGED_LIMIT[kind]) out.push(`${({ skeleton: '骨架', rules: '硬规则', title_patterns: '标题句式' })[kind]}有 ${edit[kind].length} 条，超过上限 ${MERGED_LIMIT[kind]}，删减后再保存`)
  return out
}
