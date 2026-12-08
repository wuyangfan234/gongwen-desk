// #23 页面侧：提取（提示词、回复解析、依据核对、跨块合并、逐块调用与超时/备用模型）、范文分批上传、
// 「引用内容」的临时取消只作用于一次发送、新建选文体、设置页分区接线。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  extractPrompt, parseExtractReply, verifyBasis, mergeCandidates, runExtraction, uploadBatches, chunkBlocks, basisText, statsRow, suggestId,
  SAMPLE_MAX_BYTES, diffExtraction, overLimit, MERGED_LIMIT, EXTRACT_PER_CHUNK, consolidatePrompt, applyConsolidation,
} from '../src/client/presets.mjs'
import { sampleStats } from '../src/server/preset-core.mjs'
import { runOptions, isEffortRejection, effortLabel } from '../src/client/reasoning.mjs'
import { attachRefusal, agentRunOptions } from '../src/client/agents.mjs'
import { hermesSetModelInput } from '../src/client/hermes-model.mjs'
import { blankDocParams } from '../src/client/newdoc.mjs'

const CHUNK = { sample: 'samples/动漫节联动汇报.md', part: 1, parts: 1, text: '[标题] # 关于动漫节联动的汇报\n\n[标题] ## 一、基本情况\n\n[1] 今年动漫节共接待观众12万人次。\n\n[2] 建议由集团牵头。' }

test('extractPrompt: numbered sample, three kinds, basis required, JSON only', () => {
  const p = extractPrompt(CHUNK, { presetName: '汇报' })
  for (const t of ['skeleton', 'rules', 'title_patterns', 'basis', '只输出一个 JSON 对象', '范文：samples/动漫节联动汇报.md', '[1] 今年动漫节']) assert.ok(p.includes(t), t)
})

test('parseExtractReply: fenced / chatty replies parsed; junk is a plain error; fields normalised', () => {
  const reply = '好的，结果如下：\n```json\n{"skeleton":[{"title":"基本情况","level":1,"basis":[{"at":"标题「一、基本情况」","quote":"一、基本情况"}]},{"title":""}],"rules":[{"text":"不用表格","level":"MUST","check":"program","basis":[]}],"title_patterns":[{"text":"关于××的汇报","example":"关于动漫节联动的汇报"}]}\n```'
  const out = parseExtractReply(reply)
  assert.deepEqual(out.skeleton.map(k => k.title), ['基本情况'])
  assert.deepEqual([out.rules[0].level, out.rules[0].check], ['should', 'program'], 'unknown level → should')
  assert.equal(out.title_patterns[0].example, '关于动漫节联动的汇报')
  assert.throws(() => parseExtractReply('没有结果'), /没有返回 JSON/)
  assert.throws(() => parseExtractReply('{bad json}'), /解析不了/)
})

test('verifyBasis: quotes found in the chunk get the real place and verified=true; others are flagged, never dropped', () => {
  const cands = { skeleton: [{ title: '基本情况', level: 1, basis: [{ at: '第 9 段', quote: '一、基本情况' }] }], rules: [{ text: '数字用阿拉伯数字', level: 'must', check: 'program', basis: [{ at: '第 1 段', quote: '接待观众12万人次' }, { at: '第 3 段', quote: '编出来的原文' }] }], title_patterns: [] }
  const v = verifyBasis(cands, CHUNK)
  assert.deepEqual(v.skeleton[0].basis[0], { sample: 'samples/动漫节联动汇报.md', at: '标题「一、基本情况」', quote: '一、基本情况', verified: true })
  assert.deepEqual(v.rules[0].basis.map(b => [b.at, b.verified]), [['第 1 段', true], ['第 3 段', false]])
  assert.match(basisText(v.rules[0].basis[1]), /依据对不上原文/)
  assert.deepEqual(chunkBlocks(CHUNK.text).map(b => b.n), [0, 0, 1, 2])
})

test('mergeCandidates: same key across chunks → one item, bases joined (verified first), must wins', () => {
  const a = { skeleton: [{ title: '基本情况', level: 1, basis: [{ sample: 'a', at: '', quote: 'x', verified: false }] }], rules: [{ text: '不用表格', level: 'should', check: 'program', basis: [] }], title_patterns: [] }
  const b = { skeleton: [{ title: '基本 情况', level: 1, basis: [{ sample: 'b', at: '第 1 段', quote: 'y', verified: true }] }], rules: [{ text: '不用表格。', level: 'must', check: 'program', basis: [] }], title_patterns: [{ text: '关于××的汇报', basis: [] }] }
  const m = mergeCandidates([a, b])
  assert.equal(m.skeleton.length, 1)
  assert.deepEqual(m.skeleton[0].basis.map(x => x.sample), ['b', 'a'])
  assert.deepEqual([m.rules.length, m.rules[0].level], [1, 'must'])
  assert.equal(m.title_patterns.length, 1)
})

const reply = obj => ({ output: [{ type: 'reasoning', summary: [] }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(obj) }] }] })
const GOOD = { skeleton: [{ title: '基本情况', level: 1, basis: [{ at: '', quote: '一、基本情况' }] }], rules: [], title_patterns: [] }

test('mergeCandidates / overLimit: merged lists never exceed the preset.yaml limits; saving over the limit is refused in plain words', () => {
  const many = n => Array.from({ length: n }, (_, i) => ({ title: `标题${i}`, level: 1, basis: [] }))
  const m = mergeCandidates([{ skeleton: many(40), rules: [], title_patterns: [] }, { skeleton: many(70).map(k => ({ ...k, title: `乙${k.title}` })), rules: [], title_patterns: [] }])
  assert.equal(m.skeleton.length, MERGED_LIMIT.skeleton)
  assert.deepEqual(overLimit({ skeleton: many(61), rules: [], title_patterns: [] }), ['骨架有 61 条，超过上限 60，删减后再保存'])
  assert.deepEqual(overLimit({ skeleton: many(60), rules: [], title_patterns: [] }), [])
  assert.match(extractPrompt(CHUNK), new RegExp(`只要一级、二级标题.*最多 ${EXTRACT_PER_CHUNK.skeleton} 项`))
})

const B = (sample, quote, verified = true) => ({ sample, at: '第 1 段', quote, verified })
const MERGED = {
  skeleton: [{ title: '项目背景', level: 1, basis: [B('samples/a.md', '一、项目背景')] }, { title: '项目基本情况', level: 1, basis: [B('samples/b.md', '一、项目基本情况')] }, { title: '风险研判', level: 1, basis: [B('samples/a.md', '四、风险研判')] }],
  rules: [{ text: '不用表格', level: 'must', check: 'program', basis: [] }, { text: '全文不使用表格', level: 'should', check: 'program', basis: [] }],
  title_patterns: [],
}
test('consolidation: merged items inherit the sources\' basis; items that cite no candidate are dropped (no invention)', () => {
  const p = consolidatePrompt(MERGED, { presetName: '汇报' })
  for (const t of ['S1 [1级] 项目背景（出自 a.md）', 'S2 [1级] 项目基本情况（出自 b.md）', 'R2 [should/program] 全文不使用表格', '必须用 from']) assert.ok(p.includes(t), t)
  const reply = JSON.stringify({
    skeleton: [{ title: '项目基本情况', level: 1, from: ['S1', 'S2'] }, { title: '风险研判及管控', level: 1, from: ['S3'] }, { title: '凭空加的', level: 1, from: [] }, { title: '指错编号', level: 1, from: ['S99', 'R1'] }],
    rules: [{ text: '不用表格', level: 'must', check: 'program', from: ['R1', 'R2'] }],
    title_patterns: [],
  })
  const out = applyConsolidation(MERGED, reply)
  assert.deepEqual(out.candidates.skeleton.map(k => [k.title, k.basis.map(b => b.sample)]), [['项目基本情况', ['samples/a.md', 'samples/b.md']], ['风险研判及管控', ['samples/a.md']]])
  assert.equal(out.dropped, 2)
  assert.equal(out.candidates.rules.length, 1)
  assert.throws(() => applyConsolidation(MERGED, '不是 JSON'), /不是 JSON/)
  assert.throws(() => applyConsolidation(MERGED, JSON.stringify({ skeleton: [{ title: 'x', from: [] }] })), /没有骨架/)
})

test('runExtraction: several chunks → one consolidation call; if it fails the plain merge is kept and the reason reported', async () => {
  const calls = []
  const chunks = [CHUNK, { ...CHUNK, sample: 'samples/b.md' }]
  const ok = await runExtraction({ chunks, respond: async input => { calls.push(input.input.slice(0, 20)); return input.input.startsWith('下面是从几篇') ? reply({ skeleton: [{ title: '基本情况', level: 1, from: ['S1'] }], rules: [], title_patterns: [] }) : reply(GOOD) }, modelIdOf: r => r.model, model: { provider: 'p', model: 'm' } })
  assert.equal(calls.length, 3, 'two chunks + one consolidation')
  assert.deepEqual([ok.consolidated, ok.candidates.skeleton.map(k => k.title)], [true, ['基本情况']])
  const bad = await runExtraction({ chunks, respond: async input => (input.input.startsWith('下面是从几篇') ? { output: [] } : reply(GOOD)), modelIdOf: r => r.model, model: { provider: 'p', model: 'm' } })
  assert.deepEqual([bad.consolidated, bad.candidates.skeleton.length], [false, 1])
  assert.match(bad.consolidateError, /m：模型没有返回正文/)
  const single = await runExtraction({ chunks: [CHUNK], respond: async () => reply(GOOD), modelIdOf: r => r.model, model: { provider: 'p', model: 'm' } })
  assert.equal(single.consolidated, false, 'one chunk: nothing to consolidate')
})

test('runExtraction: one respond per chunk with the role model; output read from the message block', async () => {
  const calls = []
  const out = await runExtraction({ chunks: [CHUNK, { ...CHUNK, sample: 'samples/b.md' }], respond: async input => { calls.push(input); return reply(GOOD) }, modelIdOf: r => `${r.provider}/${r.model}`, model: { provider: 'qwen', model: 'qwen4-max' } })
  assert.deepEqual(calls.map(c => c.model), ['qwen/qwen4-max', 'qwen/qwen4-max', 'qwen/qwen4-max'], 'two chunks + the consolidation call')
  assert.equal(out.consolidated, false, 'GOOD carries no from → consolidation rejected, plain merge kept')
  assert.equal(out.candidates.skeleton.length, 1)
  assert.deepEqual(out.candidates.skeleton[0].basis.map(b => b.sample), ['samples/动漫节联动汇报.md', 'samples/b.md'])
  assert.deepEqual(out.failed, [])
})

test('runExtraction: timeout → fallback model once; a chunk that fails on both is reported, the rest still count', async () => {
  const calls = []
  const respond = async input => {
    calls.push(input.model)
    if (input.model === 'p/main') return new Promise(() => {}) // never answers
    if (input.input.includes('samples/坏.md')) throw new Error('上游 500')
    return reply(GOOD)
  }
  const out = await runExtraction({ chunks: [CHUNK, { ...CHUNK, sample: 'samples/坏.md' }], respond, modelIdOf: r => `p/${r.model}`, model: { provider: 'p', model: 'main' }, fallback: { provider: 'p', model: 'fb' }, timeoutMs: 30 })
  assert.deepEqual(calls, ['p/main', 'p/fb', 'p/main', 'p/fb'])
  assert.deepEqual(out.used, ['fb'])
  assert.equal(out.failed.length, 1)
  assert.match(out.failed[0].error, /main：超过 0 秒没有返回，判为超时；fb：上游 500/)
  await assert.rejects(runExtraction({ chunks: [CHUNK], respond: async () => ({ output: [] }), modelIdOf: r => r.model, model: { provider: 'p', model: 'm' } }), /提取失败：samples\/动漫节联动汇报\.md：m：模型没有返回正文/)
})

test('runExtraction → diffExtraction: a first extraction is all 新增 and nothing is saved by it', async () => {
  const out = await runExtraction({ chunks: [CHUNK], respond: async () => reply(GOOD), modelIdOf: r => r.model, model: { provider: 'p', model: 'm' } })
  const d = diffExtraction({ skeleton: [], rules: [], title_patterns: [] }, { skeleton: [], rules: [], title_patterns: [] }, out.candidates)
  assert.deepEqual(d.map(x => [x.kind, x.change, x.take]), [['skeleton', 'added', true]])
})

test('uploadBatches: ≤5 files and ≤1.8MB base64 per call; oversize files rejected with a reason', () => {
  const f = (name, size) => ({ name, size })
  const { batches, rejected } = uploadBatches([f('a', 900000), f('b', 600000), f('c', 10), f('big', SAMPLE_MAX_BYTES + 1), ...Array.from({ length: 6 }, (_, i) => f(`s${i}`, 10))])
  assert.deepEqual(batches.map(b => b.map(x => x.name)), [['a'], ['b', 'c', 's0', 's1', 's2'], ['s3', 's4', 's5']])
  assert.equal(rejected[0].name, 'big')
})

test('statsRow / suggestId / blankDocParams(preset)', () => {
  const r = statsRow(sampleStats('# 甲\n\n今年一共两个。今年完成。\n'))
  assert.deepEqual([r.headings, r.table, r.numbers], ['1/0/0', '无', '汉字（0/1）'])
  assert.equal(suggestId('Huibao 汇报'), 'huibao')
  assert.equal(suggestId('汇报', 36 ** 3), 'p-1000')
  assert.deepEqual(blankDocParams('huibao'), { title: '未命名稿', preset: 'huibao', start_mode: 'brief', brief: '' })
  assert.equal(blankDocParams().preset, 'blank')
})

// ---------- send()：「引用内容」的临时取消只作用于这一次 ----------
const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const block = src.slice(src.indexOf('  async function send(preset, round) {'), src.indexOf('  // #15: each agent has its own model key (modelKey). #55'))
function load({ off }) {
  const calls = { prepare: [], run: [], used: [] }
  const state = { id: 'doc-1', running: false, dirty: false, doc: { meta: {} }, model: null, effort: '', attachments: { files: [] }, agent: 'hermes', ...(off ? { ctxOff: new Set(off) } : {}) }
  const ctx = { rpc: { call: async (name, input) => { calls.prepare.push([name, input]); return { session_id: 's', agent: 'hermes', instructions: 'INS', created: false, context_items: [] } } }, ui: { notify() {} }, host: { sessions: {} } }
  const live = { run: async opts => { calls.run.push(opts) } }
  const contextUsed = prep => { calls.used.push(prep); state.ctxOff = new Set() }
  const fns = new Function('ctx', 'state', 'input', 'connect', 'addMsg', 'setRunning', 'save', 'pickModel', 'errText', 'runOptions', 'isEffortRejection', 'effortLabel', 'attachmentInput', 'clearAttachments', 'attachRefusal', 'agentRunOptions', 'hermesSetModelInput', 'contextUsed',
    `${block}\nreturn { send }`)(ctx, state, { value: '' }, async () => live, () => {}, on => { state.running = on }, async () => {}, async () => null, e => String(e), runOptions, isEffortRejection, effortLabel, async t => t, () => {}, attachRefusal, agentRunOptions, hermesSetModelInput, contextUsed)
  return { ...fns, calls, state }
}

test('send/#23: unticked blocks go to chat.prepare as context_off once, then reset; none unticked → request unchanged', async () => {
  const m = load({ off: ['rules', 'sample:huibao/samples/a.md'] })
  await m.send('起草')
  assert.deepEqual(m.calls.prepare, [['chat.prepare', { id: 'doc-1', agent: 'hermes', context_off: ['rules', 'sample:huibao/samples/a.md'], query: '起草' }]])
  assert.equal(m.state.ctxOff.size, 0, 'reset right after this run was prepared')
  assert.equal(m.calls.used.length, 1)
  m.state.running = false // run.completed would clear it
  await m.send('再来')
  assert.deepEqual(m.calls.prepare[1], ['chat.prepare', { id: 'doc-1', agent: 'hermes', query: '再来' }], 'the next run is complete again')
  const plain = load({})
  await plain.send('hi')
  assert.deepEqual(plain.calls.prepare, [['chat.prepare', { id: 'doc-1', agent: 'hermes', query: 'hi' }]], 'no ctxOff in state (older tests) → the pre-#23 request plus #24 query (#55 always names the agent)')
})

test('page wiring: 文体 picker feeds new + import; three tabs; context panel uses context.preview; settings section first', async () => {
  for (const t of ["blankDocParams(presetSel.value || 'blank')", "preset: presetSel.value || 'blank', start_mode: 'import'", "'doc.import_file', { title: plan.title, preset: presetSel.value || 'blank'", "'data-tab': 'context'", "ctx.rpc.call('context.preview'", "'aria-label': '文体'"]) assert.ok(src.includes(t), t)
  assert.doesNotMatch(src, /preset: 'blank'/, 'no hard-coded blank left in create / import')
  assert.match(src, /box\.append\(presetsBox, sourcesBox, rolesBox, runtimeBox, usageBox\)/, '#24: §10.1 order — 文体预设, 数据源, 模型分工, #55 Hermes 运行时, 用量')
  // 面板只读：不调任何写文件的 RPC
  const panel = src.slice(src.indexOf('  // ---------- #23 文体与「引用内容」'), src.indexOf('  // ---------- #22 换模型重写'))
  assert.ok(panel.length > 0)
  assert.doesNotMatch(panel, /'preset\.save'|'doc\.save'|'role\.override'/)
  const settings = await readFile(new URL('../src/client/settings-presets.mjs', import.meta.url), 'utf8')
  assert.match(settings, /ctx\.host\.models\.respond/, 'extraction calls the host model service from the page')
  assert.doesNotMatch(settings, /我的|你的|请您/, '§10.2: no personal pronouns in labels')
  // 提取结果只进草稿，保存才落盘
  const extract = settings.slice(settings.indexOf('  async function extract()'), settings.indexOf('  const counts ='))
  assert.doesNotMatch(extract, /'preset\.save'/, 'extraction never saves by itself')
})
