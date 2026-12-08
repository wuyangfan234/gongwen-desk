// #25 页面侧：核实台纯函数（逐字差异、定位段落、闸门显示、摘要、台账表单）与 index.mjs 接线不变量。
// index.mjs 依赖 DOM/Milkdown，node 下加载不了：纯逻辑在 review.mjs 直接测；startVerify 按源码切出来用假宿主跑。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { charDiff, paraTarget, runSummary, gatePills, checkItems, checkSummary, reviewSummary, ledgerItems, VERIFY_SEGMENTS, VERIFY_PROMPT, VERIFY_PROMPT_NO_TOOLS } from '../src/client/review.mjs'
import { runOptions } from '../src/client/reasoning.mjs'
import { agentRunOptions } from '../src/client/agents.mjs'
import { runBy, roleModelFor } from '../src/client/roles.mjs'
import { hermesSetModelInput } from '../src/client/hermes-model.mjs'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')

test('charDiff：逐字最长公共子序列，相邻同类合并；超长退成整段删 + 增', () => {
  assert.deepEqual(charDiff('观展人次118万', '观展人次128万'), [{ op: '=', text: '观展人次1' }, { op: '-', text: '1' }, { op: '+', text: '2' }, { op: '=', text: '8万' }])
  assert.deepEqual(charDiff('', '新增'), [{ op: '+', text: '新增' }])
  assert.deepEqual(charDiff('删掉', ''), [{ op: '-', text: '删掉' }])
  const big = charDiff('a'.repeat(3000), 'b'.repeat(3000))
  assert.deepEqual(big.map(x => x.op), ['-', '+'])
})

test('paraTarget：先按原文片段（去空白前 24 字）找块，再按段号（标题不计）；para 0 = 第一个标题；找不到 -1', () => {
  const blocks = [{ heading: true, text: '标题' }, { heading: false, text: '第一段 内容' }, { heading: true, text: '一、小标题' }, { heading: false, text: '第二段观展人次118万' }]
  assert.equal(paraTarget(blocks, { para: 1, quote: '观展人次 118万' }), 3, '原文片段优先（段号是旧的也能找到）')
  assert.equal(paraTarget(blocks, { para: 2, quote: '' }), 3)
  assert.equal(paraTarget(blocks, { para: 1 }), 1)
  assert.equal(paraTarget(blocks, { para: 0 }), 0)
  assert.equal(paraTarget(blocks, { para: 9, quote: '没有的话' }), -1)
})

test('gatePills：三道闸各一枚，需重过 / 已过 / 未过；必过的标出；title 写明原因', () => {
  const p = gatePills({ verify: { state: 'stale', passed_at: 't' }, polish: { state: 'none' }, check: { state: 'valid', passed_at: 't2' } }, { verify: true })
  assert.deepEqual(p.map(x => [x.gate, x.text, x.required]), [['verify', '核实·需重过', true], ['polish', '润色·未过', false], ['check', '校验·已过', false]])
  assert.match(p[0].title, /已作废：正文在通过之后改过，需重过.*本文体要求必过/)
})

test('摘要：校验结果一行（通过与否、各级条数、判不了的规则数）；核实清单一行（是否按当前正文）', () => {
  assert.equal(checkSummary(null), '还没运行过自动校验')
  assert.equal(checkSummary({ passed: false, counts: { error: 2, warn: 1, info: 0 }, skipped: [{}] }), '未通过：错误 2 · 警告 1 · 提示 0 · 程序判不了的规则 1 条')
  const r = { round: 2, body_hash: 'h1', by: { model: 'qwen4-max' }, issues: [{ status: 'open', severity: 'high' }, { status: 'ack', severity: 'low' }] }
  assert.equal(reviewSummary(r, 'h1'), '第 2 份 · qwen4-max · 2 条（待处理 1，其中严重 1）· 按当前正文')
  assert.match(reviewSummary(r, 'h2'), /正文已改过（这份清单对应旧版）/)
  assert.deepEqual(checkItems({ numbers: [{ kind: 'number', level: 'error' }], names: [], style: [{ kind: 'style', level: 'warn' }] }).map(i => [i.kindLabel, i.levelLabel]), [['数字', '错误'], ['文体规则', '警告']])
})

test('runSummary：跑完只留助手小结，去掉工具调用行', () => {
  assert.equal(runSummary('\n〔调用 get_document〕\n\n〔调用 submit_review〕\n已提交 6 条问题。'), '已提交 6 条问题。')
})

test('台账表单：去掉全空行、字段去空白', () => {
  assert.deepEqual(ledgerItems([{ key: ' 观展人次 ', value: '118', unit: '万人次', source_ref: '', note: '' }, { key: '', value: '', unit: '', source_ref: '', note: '' }]), [{ key: '观展人次', value: '118', unit: '万人次', source_ref: '', note: '' }])
})

/** 切出 startVerify，用假宿主跑：先 verify.start，再连它给的核实会话（不是起草会话），用它给的指令与核实提示跑一次。 */
function loadStartVerify({ role = { model: { provider: '', model: '' } }, model = { provider: 'p', model: 'm' }, noTools = null } = {}) {
  const start = src.indexOf('  async function startVerify(')
  const end = src.indexOf('  function onVerifyEvent(')
  assert.ok(start > 0 && end > start, 'startVerify block not found')
  const calls = []
  const state = { id: 'doc-1', agent: 'hermes', model, effort: 'high', effortInfo: { supported: true, efforts: ['low', 'high'], source: 'catalog' }, dirty: false, doc: { meta: { session_id: 'draft-sess' } }, ...(noTools ? { noTools } : {}) }
  const ctx = {
    rpc: { call: async (name, input) => { calls.push(['rpc', name, input]); if (name === 'role.resolve') return role; if (name === 'verify.start') return { session_id: 'verify-sess', agent: 'hermes', instructions: '核实指令全文', stage: 'verify', body_hash: 'H1' }; return {} } },
    host: { sessions: { setModel: async (sid, body) => { calls.push(['setModel', sid, body]) }, connect: async (sid, fn) => { calls.push(['connect', sid]); return { run: async (input, opts) => { calls.push(['run', input, opts]) }, close() {} } } } },
    ui: { notify: (m, k) => calls.push(['notify', m, k]) },
  }
  const fn = new Function('state', 'ctx', 'save', 'resolveApiMode', 'pickModel', 'runBy', 'openDoc', 'setTab', 'renderVerify', 'runOptions', 'agentRunOptions', 'VERIFY_PROMPT', 'VERIFY_PROMPT_NO_TOOLS', 'VERIFY_WAIT_MS', 'finishVerify', 'onVerifyEvent', 'errText', 'agentLabel', 'saveError', 'roleModelFor', 'hermesSetModelInput',
    `${src.slice(start, end)}\nreturn startVerify`)(state, ctx, async () => {}, async ref => ({ ...ref, apiMode: 'resp' }), async () => null, runBy, async () => calls.push(['openDoc']), () => {}, () => {}, runOptions, agentRunOptions, VERIFY_PROMPT, VERIFY_PROMPT_NO_TOOLS, 1000, async m => calls.push(['finish', m]), () => {}, e => String(e?.message || e), a => a, e => String(e?.message || e), roleModelFor, hermesSetModelInput)
  return { fn, calls, state }
}

test('startVerify：verify.start → 连核实会话（不是起草会话）→ 用核实指令跑一次；by 记核实角色与实际模型', async () => {
  const t = loadStartVerify()
  await t.fn()
  clearTimeout(t.state.verifyTimer)
  const order = t.calls.filter(c => c[0] !== 'notify').map(c => (c[0] === 'rpc' ? c[1] : c[0]))
  assert.deepEqual(order, ['role.resolve', 'verify.start', 'openDoc', 'setModel', 'connect', 'run'])
  assert.deepEqual(t.calls.find(c => c[0] === 'setModel'), ['setModel', 'verify-sess', { provider: 'p', model: 'm' }], '#55 the verify session (not the draft one) runs on the model by records')
  assert.deepEqual(t.calls.find(c => c[1] === 'verify.start')[2], { id: 'doc-1', agent: 'hermes', by: { role: 'verify', agent: 'hermes', provider: 'p', model: 'm' } }, '#55 the agent is always named; tool mode has no no_tools')
  assert.deepEqual(t.calls.find(c => c[0] === 'connect'), ['connect', 'verify-sess'])
  const run = t.calls.find(c => c[0] === 'run')
  assert.equal(run[1], VERIFY_PROMPT)
  assert.deepEqual(run[2], { instructions: '核实指令全文', reasoning_effort: 'high' }, 'Hermes run: instructions + level only')
  assert.equal(t.state.verifyRun.sessionId, 'verify-sess')
  assert.equal('noTools' in t.state.verifyRun, false)
})

test('startVerify/#55：本稿这个 Agent 已被认定拿不到工具 → verify.start 带 no_tools、用无工具提示跑、运行记下 noTools 与下发正文哈希', async () => {
  const marks = []
  const t = loadStartVerify({ noTools: { active: (id, a) => id === 'doc-1' && a === 'hermes', mark: (id, a) => marks.push([id, a]) } })
  await t.fn()
  clearTimeout(t.state.verifyTimer)
  assert.deepEqual(t.calls.find(c => c[1] === 'verify.start')[2], { id: 'doc-1', agent: 'hermes', by: { role: 'verify', agent: 'hermes', provider: 'p', model: 'm' }, no_tools: true })
  assert.equal(t.calls.find(c => c[0] === 'run')[1], VERIFY_PROMPT_NO_TOOLS)
  assert.deepEqual([t.state.verifyRun.noTools, t.state.verifyRun.bodyHash], [true, 'H1'])
  assert.ok(t.calls.some(c => c[0] === 'notify' && /这次用无工具模式核实/.test(c[1])))
  assert.deepEqual(marks, [], 'already marked: not re-marked')
  // 「用无工具模式重开核实」：标记过期了也强制无工具，并续上标记
  const u = loadStartVerify({ noTools: { active: () => false, mark: (id, a) => marks.push([id, a]) } })
  await u.fn({ noTools: true })
  clearTimeout(u.state.verifyTimer)
  assert.equal(u.calls.find(c => c[1] === 'verify.start')[2].no_tools, true)
  assert.deepEqual(marks, [['doc-1', 'hermes']])
})

test('startVerify：核实角色配了模型就用它（与起草不同模型），等级取角色的', async () => {
  const t = loadStartVerify({ role: { agent: 'hermes', model: { provider: 'q', model: 'verifier', reasoning_effort: 'low' } } })
  await t.fn()
  clearTimeout(t.state.verifyTimer)
  const run = t.calls.find(c => c[0] === 'run')
  assert.deepEqual(run[2], { instructions: '核实指令全文', reasoning_effort: 'low' }, 'the role level wins')
  assert.equal(t.calls.find(c => c[1] === 'verify.start')[2].by.model, 'verifier')
  assert.deepEqual(t.calls.find(c => c[0] === 'setModel'), ['setModel', 'verify-sess', { provider: 'q', model: 'verifier' }])
  // 角色配的是别的 Agent：跟随对话栏
  const o = loadStartVerify({ role: { agent: 'dsh', model: { provider: '', model: 'v4', reasoning_effort: '' } } })
  await o.fn()
  clearTimeout(o.state.verifyTimer)
  assert.equal(o.calls.find(c => c[1] === 'verify.start')[2].by.model, 'm')
})

test('页面接线：「核实」页签与六个分段；三种对照视图与校验条目点了都定位稿纸；闸门在工具条与核实台各画一处', () => {
  assert.deepEqual(VERIFY_SEGMENTS.map(s => s.label), ['原文对清单', '本稿对来源', '本轮对上一版', '自动校验', '数据台账', '领导意见'])
  assert.match(src, /'data-tab': 'verify'/)
  for (const fn of ['drawIssues', 'drawSources', 'drawDiff', 'drawCheck']) {
    const body = src.slice(src.indexOf(`  function ${fn}()`), src.indexOf('\n  }\n', src.indexOf(`  function ${fn}()`)))
    assert.match(body, /locatePara\(/, `${fn} 的条目能定位稿纸`)
  }
  assert.match(src, /gatesEl\.replaceChildren\(/)
  assert.match(src, /gateRow\(v, \{ 'data-role': 'panel-gates' \}\)/)
  // 定位高亮叠在稿纸容器里，不改 ProseMirror 自己的节点（它会把外加的 class 改回去，真宿主实测高亮不出现）
  const loc = src.slice(src.indexOf('  function locatePara(at) {'), src.indexOf('  const locBtn ='))
  assert.doesNotMatch(loc, /el\.classList\.add/)
  assert.match(loc, /paperHost\.append\(ov\)/)
  // 阶段 / 定稿被闸门拒绝：提示去掉「API Error 500: gate_required:」前缀
  assert.match(src.slice(src.indexOf('  async function setStage(to) {'), src.indexOf('  async function freeze() {')), /ctx\.ui\.notify\(saveError\(e\), 'error'\)/)
  // 保存后刷新闸门（正文一改「需重过」立刻可见）
  const save = src.slice(src.indexOf('  async function save() {'), src.indexOf('  async function setStage(to) {'))
  assert.match(save, /loadVerify\(\)/)
  // 被拦截的修改卡没有「接受」按钮
  const blocked = src.slice(src.indexOf('  function blockedCard(i) {'), src.indexOf('  // #19 处理一条修改要等'))
  assert.doesNotMatch(blocked, /'data-act': 'accept'/)
  assert.match(blocked, /'data-act': 'dismiss-blocked'/)
  // 「全部接受」只接受待处理的条目
  assert.match(src, /const items = all\.filter\(i => i\.status === 'pending'\)/)
  // 页面不直接写 preset：只有 opinion.adopt（人点「加入文体规则」）
  const ops = src.slice(src.indexOf('  function drawOpinions() {'), src.indexOf('  async function ackIssue('))
  assert.doesNotMatch(ops, /preset\.save/)
  assert.match(ops, /'opinion\.adopt'/)
  // 修改标记固定红删绿增
  assert.match(css, /\.gd-vf-dtext del \{ color: var\(--gd-del\)/)
  assert.match(css, /\.gd-vf-dtext ins \{ color: var\(--gd-add\)/)
  assert.match(css, /\.gd-gate\.stale \{[^}]*color: var\(--gd-del\)/)
})

test('dist 带上核实台', async () => {
  const dist = new URL('../dist/client.mjs', import.meta.url)
  if (!existsSync(dist)) return
  const bundle = await readFile(dist, 'utf8')
  for (const needle of ['verify.start', 'check.run', 'doc.diff', 'opinion.adopt', 'gd-vf-segs', '本轮对上一版']) assert.ok(bundle.includes(needle), needle)
})
