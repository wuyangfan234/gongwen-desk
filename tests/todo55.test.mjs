// #55 卸载内置 Ekko、只留 Hermes：
// ① 无工具核实——核实指令的无工具变体（正文随指令下发、清单写进 ```gongwen-review 代码块）、页面解析器 parseReviewReply、
//   服务端 verify.submit_text 只调与 submit_review 工具同一个 submitReview（同一份闸门，拒绝时什么都不写，条目记 via=no_tools）；
// ② 「Hermes 运行时」诊断——探宿主 /api/hermes/mcp/tools 分三态（可用 / MCP 模块不可用 / 探不到），不可用时给自查路径；
// ③ 老值兼容——roles.yaml 里的 ekko 读成 hermes 并明说、不改文件；源码里残留的 'ekko' 字面量都注明是老值兼容或宿主口径；
// ④ 面向用户的文案里没有「切到 / 切回内置 Ekko」。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseReviewReply, parseChangesReply, fenceRe, REVIEW_FENCE, CHANGES_FENCE, REVIEW_LIMITS, stripReviewFence, REVIEW_FENCE_NOTE } from '../src/client/notools.mjs'
import { runSummary } from '../src/client/review.mjs'
import { classifyMcpProbe, probeHermesRuntime, runtimeView, runtimeNote, HERMES_MCP_TOOLS_PATH, MCP_UNAVAILABLE_MARK, MCP_SELF_CHECK } from '../src/client/hermes-runtime.mjs'
import { mountRuntime } from '../src/client/settings-runtime.mjs'
import { isExcluded } from '../scripts/pack-public.mjs'
import { verifyInstructions, VERIFY_NO_TOOLS_LEAD, VERIFY_NO_SEARCH_RULE, submitReview, normalizeIssue } from '../src/server/review.mjs'
import { verifyRunView, verifyOutcome, issuesEmptyText, reviewSummary, SEVERITY_LABEL, ISSUE_STATUS_LABEL, VERIFY_PROMPT, VERIFY_PROMPT_NO_TOOLS } from '../src/client/review.mjs'
import { DraftRepo } from '../src/server/repo.mjs'
import { TOOL_MISSING_REPLY } from '../src/server/toolnames.mjs'
import { NO_TOOLS_FULL_HINT } from '../src/server/text.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const sha = t => createHash('sha256').update(t, 'utf8').digest('hex')
const tok = v => /verify_token：([0-9a-f]{32})/.exec(v.instructions)[1]
const INSTRUCTIONS_MAX = 20000

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gd55-'))
  const rpc = new Map(), tools = new Map(), emitted = []
  let n = 0
  const ctx = { config: {}, log: { warn() {}, info() {} }, extensions: { rpc: { register(k, f) { rpc.set(k, f) } }, tools: { register(d) { tools.set(d.name, d) } } } }
  apply(ctx, { root })
  const run = sessionId => ({
    identity: { userId: 1, profile: 'default', ...(sessionId ? { sessionId } : {}) },
    messages: { emit: (type, data) => emitted.push({ type, data }) },
    host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), archive: async () => {} } },
  })
  const call = (name, input, sid) => rpc.get(name)(input, run(sid))
  const tool = (name, input, sid) => tools.get(name).execute(input, run(sid))
  const docDir = id => join(root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
  const head = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim()
  const reviews = async id => { try { return (await readdir(join(docDir(id), 'review'))).filter(f => /^\d+\.yaml$/.test(f)).sort() } catch { return [] } }
  return { root, call, tool, emitted, docDir, head, reviews, done: () => rm(root, { recursive: true, force: true }) }
}
const BODY = '# 关于动漫节联动的汇报\n\n今年动漫节观展人次达118万人次，共设6个展馆。\n\n我司负责主场馆运营。\n'
const newDoc = async (s, body = BODY) => (await s.call('doc.create', { title: '联动汇报', preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })).id
const ISSUE = { para: 1, quote: '118万人次', issue: '数字没有出处', basis: '无出处', severity: 'high' }

// ---------- ① 核实指令：无工具变体 ----------
test('#55 verify.start{no_tools}：正文随指令下发、清单写进 gongwen-review 代码块、明说没有检索工具；不提任何工具名；≤ 20000', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id, agent: 'hermes', no_tools: true })
    const ins = v.instructions
    assert.ok(ins.includes(VERIFY_NO_TOOLS_LEAD))
    assert.ok(ins.includes(VERIFY_NO_SEARCH_RULE), '没有检索工具，只用已给的来源清单与正文')
    assert.match(VERIFY_NO_SEARCH_RULE, /本轮没有检索工具，只用下面已给的来源清单/)
    assert.match(VERIFY_NO_SEARCH_RULE, /不要声称查过/)
    assert.ok(ins.includes(`\`\`\`${REVIEW_FENCE}`), '写死了清单围栏标签')
    assert.match(ins, /"verify_token": "原样抄上面的 verify_token"/)
    assert.match(ins, /"issues": \[\{"para": 段号, "quote": "逐字照抄正文里有问题的原文", "issue": "问题是什么", "basis": "依据：来源编号与原文、台账名目，或「无出处」", "severity": "high 或 medium 或 low"\}\]/)
    assert.match(ins, /没有问题也写这个代码块，issues 为空数组/)
    assert.match(ins, /不要输出 gongwen-changes 代码块/)
    assert.match(ins, /【正文】（带段号）\n\[标题\] # 关于动漫节联动的汇报\n\n\[1\] 今年动漫节观展人次达118万人次，共设6个展馆。\n\n\[2\] 我司负责主场馆运营。/)
    assert.ok(ins.includes(`verify_token：${tok(v)}`))
    assert.ok(ins.includes(`body_hash：${sha(BODY)}`))
    for (const raw of ['get_document', 'submit_review', 'search_local', 'get_udocument', 'submit_ureview', '名字含', '读稿工具（', TOOL_MISSING_REPLY]) assert.ok(!ins.includes(raw), `无工具指令不提工具：${raw}`)
    assert.ok(ins.length <= INSTRUCTIONS_MAX)
    assert.equal(v.body_hash, sha(BODY))
    assert.equal(v.agent, 'hermes')
    // 工具版照旧提工具
    const t = await s.call('verify.start', { id, agent: 'hermes' })
    assert.ok(t.instructions.includes('submit_review') && !t.instructions.includes(REVIEW_FENCE))
  } finally { await s.done() }
})

test('#55 核实指令工具版：除兜底那一句外与 #55 之前逐字相同（快照取自 392679d）；无工具变体超长正文按整段截短并注明「不要对它们列问题」', () => {
  const g = JSON.parse(readFileSync(new URL('./fixtures/todo55-verify-golden.json', import.meta.url), 'utf8'))
  assert.match(g.old_missing_reply, /切到内置 Ekko/, '快照里确实是旧句')
  for (const c of g.cases) {
    const input = { ...c.input, body: typeof c.input.body === 'object' ? c.input.body.repeat.repeat(c.input.body.n) : c.input.body }
    const out = verifyInstructions(input)
    const want = c.out.split(g.old_missing_reply).join(TOOL_MISSING_REPLY)
    if (input.body.length < 5000) assert.equal(out, want)
    else {
      // 长正文：开头（规则）逐字相同；正文按剩余篇幅截，兜底句变长几个字，正文就少几个字
      const cut = want.indexOf('【正文】')
      assert.equal(out.slice(0, cut), want.slice(0, cut))
      assert.ok(out.length <= INSTRUCTIONS_MAX && Math.abs(out.length - want.length) <= 20)
    }
    assert.doesNotMatch(out, /Ekko/)
  }
  const long = Array.from({ length: 120 }, (_, i) => `第${i + 1}段：${'会展项目推进情况说明，'.repeat(30)}`).join('\n\n')
  const nt = verifyInstructions({ meta: { id: 'x', title: 't' }, body: long, bodyHash: 'h', token: 'k', noTools: true })
  assert.ok(nt.length <= INSTRUCTIONS_MAX, `${nt.length}`)
  const m = nt.match(new RegExp(`正文过长只给了前 (\\d+) 段，后面的段落没有下发，不要对它们列问题；${NO_TOOLS_FULL_HINT}`))
  assert.ok(m, '注明截短')
  assert.deepEqual([...nt.matchAll(/^\[(\d+)\] /gm)].map(x => Number(x[1])), Array.from({ length: Number(m[1]) }, (_, i) => i + 1))
})

// ---------- ② verify.submit_text：同一个 submitReview ----------
test('#55 verify.submit_text 成功：写一份清单、每条 via=no_tools、session_id 是这次核实会话；正文不动；发 review.updated', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id, agent: 'hermes', no_tools: true })
    const before = await readFile(join(s.docDir(id), 'draft.md'), 'utf8')
    const r = await s.call('verify.submit_text', { id, session_id: v.session_id, base_hash: v.body_hash, verify_token: tok(v), issues: [ISSUE, { ...ISSUE, para: 2, quote: '我司', issue: '自称不规范', severity: 'low' }], summary: '两处' })
    assert.deepEqual([r.ok, r.round, r.count], [true, 1, 2])
    assert.match(r.message, /^已按无工具模式交上第 1 份核实清单，共 2 条问题/)
    const got = await s.call('verify.get', { id })
    assert.equal(got.rounds.length, 1)
    assert.equal(got.rounds[0].session_id, v.session_id, '#53 的 done 判据按会话认，这里就是这次核实会话')
    assert.deepEqual(got.rounds[0].issues.map(i => [i.id, i.via, i.located]), [['v1', 'no_tools', true], ['v2', 'no_tools', true]])
    assert.equal(got.rounds[0].summary, '两处')
    assert.equal(await readFile(join(s.docDir(id), 'draft.md'), 'utf8'), before, 'R2：不改稿')
    assert.ok(s.emitted.some(e => e.type === 'review.updated' && e.data.doc_id === id && e.data.round === 1))
    // 没有问题也能交（空清单）
    const v2 = await s.call('verify.start', { id, agent: 'hermes', no_tools: true })
    const empty = await s.call('verify.submit_text', { id, session_id: v2.session_id, base_hash: v2.body_hash, verify_token: tok(v2), issues: [] })
    assert.deepEqual([empty.ok, empty.count], [true, 0])
  } finally { await s.done() }
})

test('#55 工具交的清单仍不带 via（submit_review 语义不变）', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id, agent: 'hermes' })
    const r = await s.tool('submit_review', { doc_id: id, verify_token: tok(v), base_hash: sha(BODY), issues: [ISSUE] }, v.session_id)
    assert.equal(r.ok, true)
    const got = await s.call('verify.get', { id })
    assert.equal('via' in got.rounds[0].issues[0], false)
    assert.deepEqual(normalizeIssue({ ...ISSUE, via: 'other' }, 1).via, undefined, '只认 no_tools')
    assert.equal(normalizeIssue({ ...ISSUE, via: 'no_tools' }, 1).via, 'no_tools')
  } finally { await s.done() }
})

test('#55 verify.submit_text 的五条拒绝与 submit_review 工具同一份闸门：error 与文案逐字相同，且什么都没写（review 目录、git HEAD 不变）', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id, agent: 'hermes', no_tools: true })
    const good = { id, session_id: v.session_id, base_hash: v.body_hash, verify_token: tok(v), issues: [ISSUE] }
    const toolArgs = x => ({ doc_id: id, base_hash: x.base_hash, verify_token: x.verify_token, issues: x.issues })
    const same = async (label, input, sid, want) => {
      const filesBefore = await s.reviews(id), headBefore = s.head()
      const viaText = await s.call('verify.submit_text', input)
      const viaTool = await s.tool('submit_review', toolArgs(input), sid)
      assert.equal(viaText.ok, false, label)
      assert.equal(viaText.error, want, label)
      assert.equal(viaText.error, viaTool.error, `${label}：error 同工具`)
      assert.equal(viaText.message, viaTool.content, `${label}：文案同工具（同一个 submitReview）`)
      assert.deepEqual(await s.reviews(id), filesBefore, `${label}：没写清单`)
      assert.equal(s.head(), headBefore, `${label}：没提交`)
      return viaText
    }
    // ① 令牌对不上
    await same('令牌', { ...good, verify_token: 'f'.repeat(32) }, v.session_id, 'session_mismatch')
    // ② 不是这次核实会话（会话 ID 对不上）
    await same('会话', { ...good, session_id: 'sess-other' }, 'sess-other', 'session_mismatch')
    // ③ 正文在下发之后又改过
    const stale = await same('正文', { ...good, base_hash: 'e'.repeat(64) }, v.session_id, 'stale_base')
    assert.equal(stale.body_hash, sha(BODY))
    // ④ 不在核实阶段
    await s.call('doc.set_stage', { id, to: 'polish' })
    await same('阶段', good, v.session_id, 'stage_forbidden')
    // ⑤ 已定稿
    await s.call('doc.freeze', { id })
    const frozen = await same('定稿', good, v.session_id, 'stage_forbidden')
    assert.match(frozen.message, /本稿已定稿，不再核实/)
    assert.deepEqual(await s.reviews(id), [], '五条拒绝后仍一份清单都没有')
  } finally { await s.done() }
})

test('#55 verify.submit_text 不另写判定：handler 只调 submitReview（源码里没有自己的阶段 / 令牌 / 哈希判断）；契约挡住多余字段', async () => {
  const src = await readFile(new URL('../src/server/index.mjs', import.meta.url), 'utf8')
  const a = src.indexOf("rpc25('verify.submit_text'")
  const block = src.slice(a, src.indexOf("rpc25('verify.get'", a))
  assert.match(block, /await submitReview\(repo, input\.id, \{ base_hash: input\.base_hash, issues: input\.issues, summary: input\.summary \|\| '', sessionId: input\.session_id, by: verifyBy\.get\(input\.id\) \|\| null, token: input\.verify_token, via: 'no_tools' \}\)/)
  assert.doesNotMatch(block, /stage|tokenHash|sha256|frozen|verify_session_id/, '闸门全在 submitReview 里')
  const s = await setup()
  try {
    const id = await newDoc(s)
    const v = await s.call('verify.start', { id, agent: 'hermes', no_tools: true })
    await assert.rejects(s.call('verify.submit_text', { id, session_id: v.session_id, base_hash: v.body_hash, verify_token: tok(v), issues: [{ ...ISSUE, via: 'no_tools' }] }), /unknown property via/, '页面不能自己塞 via：来源由服务端记')
    await assert.rejects(s.call('verify.start', { id, agent: 'ekko' }), /not in enum/, '#55 不再接受 ekko')
  } finally { await s.done() }
  // submitReview 的 via 只是贴标签：不传 via 时与 #55 之前逐字相同（工具路径）
  assert.match(submitReview.toString(), /\.\.\.\(via \? \{ via \} : \{\}\)/)
})

// ---------- ③ 页面解析器：parseReviewReply ----------
const fence = (tag, body) => `\`\`\`${tag}\n${body}\n\`\`\``
test('#55 parseReviewReply：合格清单（块外解释文字不管）；没提格式 = found:false（只回了文字）', () => {
  const ok = parseReviewReply(`核了两段，一处问题。\n${fence(REVIEW_FENCE, JSON.stringify({ verify_token: ' tk ', summary: '一处', issues: [{ ...ISSUE, extra: 1 }] }))}\n以上。`)
  assert.deepEqual(ok, { found: true, review: { verify_token: 'tk', issues: [ISSUE], summary: '一处' } }, '只取已知字段、令牌去空白')
  assert.deepEqual(parseReviewReply(fence(REVIEW_FENCE, '{"verify_token":"t","issues":[]}')), { found: true, review: { verify_token: 't', issues: [] } })
  assert.deepEqual(parseReviewReply('核完了，没有问题。'), { found: false })
  assert.deepEqual(parseReviewReply(''), { found: false })
  const noBasis = parseReviewReply(fence(REVIEW_FENCE, JSON.stringify({ verify_token: 't', issues: [{ para: 0, quote: '', issue: '标题不规范', severity: 'low' }] })))
  assert.deepEqual(noBasis.review.issues, [{ para: 0, quote: '', issue: '标题不规范', severity: 'low' }], 'basis 可省略；quote 可为空')
})

test('#55 parseReviewReply：格式坏一律 found:true + error（一条都不交），每种坏法说清是哪里', () => {
  const bad = [
    [`提到了 ${REVIEW_FENCE} 但没写代码块`, /没有成对的 ``` 围栏代码块/],
    [`${fence(REVIEW_FENCE, '{}')}\n${fence(REVIEW_FENCE, '{}')}`, /有 2 个 gongwen-review 代码块，一份清单只能写在一个代码块里/],
    [fence(REVIEW_FENCE, '{"verify_token": "t", "issues": [}'), /清单代码块不是合法的 JSON/],
    [fence(REVIEW_FENCE, '[]'), /不是一个 JSON 对象/],
    [fence(REVIEW_FENCE, '{"issues": []}'), /缺少 verify_token/],
    [fence(REVIEW_FENCE, '{"verify_token": "t"}'), /缺少 issues 数组/],
    [fence(REVIEW_FENCE, JSON.stringify({ verify_token: 't', issues: [{ ...ISSUE, severity: 'urgent' }] })), /清单第 1 条的 severity 只能是 high \/ medium \/ low/],
    [fence(REVIEW_FENCE, JSON.stringify({ verify_token: 't', issues: [{ ...ISSUE, para: -1 }] })), /para 不是不小于 0 的整数/],
    [fence(REVIEW_FENCE, JSON.stringify({ verify_token: 't', issues: [{ ...ISSUE, quote: 'x'.repeat(REVIEW_LIMITS.quote + 1) }] })), /quote 超过 300 字/],
    [fence(REVIEW_FENCE, JSON.stringify({ verify_token: 't', issues: [{ ...ISSUE, issue: ' ' }] })), /缺少 issue/],
    [fence(REVIEW_FENCE, JSON.stringify({ verify_token: 't', issues: [ISSUE, 'x'] })), /清单第 2 条不是/],
    [fence(REVIEW_FENCE, JSON.stringify({ verify_token: 't', issues: Array(101).fill(ISSUE) })), /最多 100 条问题/],
    [fence(REVIEW_FENCE, JSON.stringify({ verify_token: 't', issues: [], summary: 3 })), /summary 不是/],
  ]
  for (const [text, re] of bad) {
    const r = parseReviewReply(text)
    assert.equal(r.found, true, text.slice(0, 40))
    assert.equal(r.review, undefined)
    assert.match(r.error, re, text.slice(0, 60))
  }
})

test('#55 两种围栏互不误认：清单回复不当成修改，修改回复不当成清单', () => {
  const review = fence(REVIEW_FENCE, '{"verify_token":"t","issues":[]}')
  const changes = fence(CHANGES_FENCE, JSON.stringify([{ para: 1, quote: 'a', after: 'b', reason: 'c' }]))
  assert.deepEqual(parseChangesReply(review), { found: false, items: [] })
  assert.deepEqual(parseReviewReply(changes), { found: false })
  assert.equal(parseReviewReply(`${changes}\n${review}`).found, true)
  assert.equal(parseChangesReply(`${changes}\n${review}`).items.length, 1)
  assert.equal([...`\`\`\`gongwen-reviewx\n{}\n\`\`\``.matchAll(fenceRe(REVIEW_FENCE))].length, 0, '标签后只许空白再换行')
})

// ---------- ④ Hermes 运行时诊断 ----------
const OK_BODY = { ok: true, results: [{ server: 'obscura', tools: [{}, {}] }, { server: 'gongwen-desk', tools: [{}, {}, {}, {}] }, { server: 'other-plugin', tools: [] }] }
test('#55 classifyMcpProbe 三态：可用（列服务 / 工具 / 写作台工具数）、MCP 模块不可用（认宿主原文）、探不到（原因照写）', () => {
  assert.deepEqual(classifyMcpProbe({ ok: true, value: OK_BODY }), { state: 'ok', servers: 3, tools: 6, deskTools: 4 })
  assert.deepEqual(classifyMcpProbe({ ok: true, value: { ok: true, results: [] } }), { state: 'ok', servers: 0, tools: 0, deskTools: 0 })
  const raw = '{"error":"Hermes Runtime MCP module is unavailable; update Hermes Runtime"}'
  for (const error of [new Error(`API Error 503: ${raw}`), Object.assign(new Error('Request failed'), { status: 503, body: JSON.parse(raw) }), raw]) {
    assert.deepEqual(classifyMcpProbe({ ok: false, error }), { state: 'mcp_unavailable', raw: MCP_UNAVAILABLE_MARK })
  }
  assert.deepEqual(classifyMcpProbe({ ok: true, value: { ok: false, error: 'Hermes Runtime MCP module is unavailable; update Hermes Runtime' } }), { state: 'mcp_unavailable', raw: MCP_UNAVAILABLE_MARK })
  assert.deepEqual(classifyMcpProbe({ ok: false, error: new Error('Error: fetch failed') }), { state: 'unknown', reason: 'fetch failed' })
  assert.equal(classifyMcpProbe({ ok: true, value: { tools: [] } }).state, 'unknown')
  assert.match(classifyMcpProbe({ ok: true, value: { tools: [] } }).reason, /形状不认识/)
  assert.equal(classifyMcpProbe(null).state, 'unknown')
  assert.equal(classifyMcpProbe({ ok: true, value: { ok: false } }).state, 'unknown')
})

test('#55 probeHermesRuntime：只读 GET 宿主 /api/hermes/mcp/tools（不 reload）；请求抛错也不抛出', async () => {
  const seen = []
  const ok = await probeHermesRuntime({ host: { request: async (path, opts) => { seen.push([path, opts]); return OK_BODY } } })
  assert.deepEqual(seen, [[HERMES_MCP_TOOLS_PATH, undefined]], '没有 method / body：默认 GET')
  assert.equal(HERMES_MCP_TOOLS_PATH, '/api/hermes/mcp/tools')
  assert.equal(ok.state, 'ok')
  assert.equal((await probeHermesRuntime({ host: { request: async () => { throw new Error('API Error 503: Hermes Runtime MCP module is unavailable; update Hermes Runtime') } } })).state, 'mcp_unavailable')
  assert.equal((await probeHermesRuntime({ host: {} })).state, 'unknown', '宿主没给 request 也不抛')
})

test('#55 runtimeView / runtimeNote：不可用时写清宿主侧原因、影响与可执行的自查路径，注明插件不改上游；不再写「等宿主重启」', () => {
  const un = runtimeView({ state: 'mcp_unavailable', raw: MCP_UNAVAILABLE_MARK })
  assert.equal(un.title, 'Hermes 运行时：MCP 模块不可用')
  const text = un.lines.join('\n')
  assert.match(text, /宿主的 Hermes 运行时 MCP 模块不可用（宿主接口原文：Hermes Runtime MCP module is unavailable）/)
  assert.match(text, /写作台会改用无工具模式，起草、核实、润色仍可用，但无法调用检索工具/)
  assert.match(text, /这是宿主侧问题，插件不改上游/)
  assert.match(text, /重启宿主不能解决/)
  assert.deepEqual(un.checks, MCP_SELF_CHECK)
  assert.match(un.checks[0], /~\/\.hermes\/hermes-agent\/tools\/mcp_tool_loop\.py 在不在/)
  assert.match(un.checks[0], /插件目录 scripts\/mcp-shim\/ 里跑 apply\.sh 补回、verify\.sh 验证/, '#56 的可重放垫片是可执行的出路（#61 起在随插件分发的 scripts/ 下）')
  assert.match(un.checks[1], /hermes_agent\/compat\/moves\.py 是否已登记 tools\.mcp_tool_loop/)
  assert.ok(existsSync(join(ROOT, 'scripts/mcp-shim/apply.sh')) && existsSync(join(ROOT, 'scripts/mcp-shim/verify.sh')), '自查路径里点名的脚本在仓库里')
  // #61 公开包不含 docs/evidence/：页面点名的脚本必须在公开范围内，且与开发证据里那份逐字相同（同一套垫片）
  for (const f of ['apply.sh', 'verify.sh', 'rollback.sh']) {
    assert.equal(isExcluded(`scripts/mcp-shim/${f}`), false, f)
    if (existsSync(join(ROOT, 'docs/evidence/mcp-shim', f))) assert.equal(readFileSync(join(ROOT, 'scripts/mcp-shim', f), 'utf8'), shimPublic(readFileSync(join(ROOT, 'docs/evidence/mcp-shim', f), 'utf8')), f)
  }
  const ok = runtimeView({ state: 'ok', servers: 9, tools: 54, deskTools: 4 })
  assert.equal(ok.title, 'Hermes 运行时：可用')
  assert.match(ok.lines[0], /9 个服务、共 54 个工具，其中写作台工具 4 个/)
  assert.deepEqual(ok.checks, [])
  assert.match(runtimeView({ state: 'ok', servers: 9, tools: 50, deskTools: 0 }).lines[1], /写作台的工具一个都没注册上/)
  const unk = runtimeView({ state: 'unknown', reason: 'fetch failed' })
  assert.equal(unk.title, 'Hermes 运行时：探不到')
  assert.match(unk.lines[0], /探不到宿主 Hermes 运行时的 MCP 状态：fetch failed/)
  assert.equal(runtimeView(null).state, 'pending')
  assert.match(runtimeNote({ state: 'mcp_unavailable' }), /宿主 Hermes 运行时的 MCP 模块不可用（宿主侧问题，插件不改上游；自查路径见设置页「Hermes 运行时」）/)
  assert.match(runtimeNote({ state: 'ok', deskTools: 0 }), /写作台工具没注册上/)
  assert.match(runtimeNote(null), /^原因见设置页「Hermes 运行时」。$/)
  for (const v of [un, ok, unk]) assert.doesNotMatch(`${v.title}${v.lines.join('')}${v.checks.join('')}`, /等宿主重启|Ekko/)
})

function fakeDom() {
  const mk = (tag, attrs = {}, ...kids) => {
    const n = { tag, attrs, dataset: {}, style: {}, children: kids.flat().filter(k => k != null && k !== false), textContent: attrs.text || '', disabled: false,
      replaceChildren(...k) { n.children = k.flat().filter(x => x != null) }, append(...k) { n.children.push(...k.flat().filter(x => x != null)) } }
    if (attrs.onclick) n.onclick = attrs.onclick
    return n
  }
  const all = n => [n, ...(n.children || []).filter(c => typeof c === 'object').flatMap(all)]
  return { h: mk, all }
}
test('#55 设置页「Hermes 运行时」一栏：三种探测结果各画各的标题与说明；「重新探测」再探一次；结论交回工作台', async () => {
  const { h, all } = fakeDom()
  const answers = [OK_BODY, new Error('API Error 503: {"error":"Hermes Runtime MCP module is unavailable; update Hermes Runtime"}'), new Error('fetch failed')]
  let k = 0
  const ctx = { host: { request: async () => { const a = answers[k++]; if (a instanceof Error) throw a; return a } } }
  const got = []
  const box = h('section')
  const { refresh } = await mountRuntime(box, ctx, { h, onResult: d => got.push(d.state) })
  const title = () => all(box).find(n => n.attrs?.['data-role'] === 'runtime-title').textContent
  const checks = () => all(box).find(n => n.attrs?.['data-role'] === 'runtime-checks')
  assert.equal(title(), 'Hermes 运行时：可用')
  assert.equal(box.dataset.state, 'ok')
  assert.equal(checks(), undefined)
  const btn = all(box).find(n => n.attrs?.['data-act'] === 'runtime-probe')
  assert.equal(btn.children[0], '重新探测')
  await btn.onclick()
  assert.equal(title(), 'Hermes 运行时：MCP 模块不可用')
  assert.equal(checks().children.length, 2)
  assert.match(all(box).map(n => n.textContent).join('\n'), /这是宿主侧问题，插件不改上游/)
  await refresh()
  assert.equal(title(), 'Hermes 运行时：探不到')
  assert.deepEqual(got, ['ok', 'mcp_unavailable', 'unknown'])
})

test('#55 页面接线：设置抽屉第四个分区是「Hermes 运行时」（在模型分工下面）；页面打开时探一次；结论进无工具提示条与核实面板', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  assert.match(src, /box\.append\(presetsBox, sourcesBox, rolesBox, runtimeBox, usageBox\)/)
  assert.match(src, /await mountRuntime\(runtimeBox, ctx, \{ h, \.\.\.\(onRuntime \? \{ onResult: onRuntime \} : \{\}\) \}\)/)
  assert.match(src, /mountSettingSections\(body, ctx, \{ onRuntime: diag => setRuntime\(diag\) \}\)/)
  assert.match(src, /probeHermesRuntime\(ctx\)\.then\(diag => setRuntime\(diag\), \(\) => \{\}\)/)
  assert.match(src, /text: `\$\{noToolsBanner\(agentLabel\(state\.agent\)\)\}。\$\{runtimeNote\(state\.hermesRuntime\)\}`/)
  assert.match(src, /runtime: runtimeNote\(state\.hermesRuntime\)/)
  assert.match(src, /'data-act': 'notools-runtime'/)
  assert.doesNotMatch(src, /等宿主重启 Hermes 执行进程/)
})

// ---------- ⑤ 老值兼容 ----------
test('#55 roles.yaml 里写着 ekko：读出按 Hermes 运行、problems 明说，文件一字不改；设置页保存带 ekko 整批拒绝', async () => {
  const s = await setup()
  try {
    await s.call('roles.get', null)
    const file = join(s.root, 'roles.yaml')
    const text = (await readFile(file, 'utf8')).replace(/(verify:\n\s+agent: )hermes/, '$1ekko')
    assert.match(text, /verify:\n\s+agent: ekko/)
    await writeFile(file, text)
    const got = await s.call('roles.get', null)
    assert.equal(got.roles.find(r => r.id === 'verify').agent, 'hermes')
    assert.ok(got.problems.some(p => /「核实」的 Agent 写的是 ekko：内置 Ekko 已从写作台卸载，本次按 Hermes 运行/.test(p)), got.problems.join('\n'))
    assert.equal(await readFile(file, 'utf8'), text, '不静默改用户的文件')
    const rows = got.roles.map(r => (r.id === 'verify' ? { ...r, agent: 'ekko' } : r))
    await assert.rejects(s.call('roles.save', { roles: rows }), /内置 Ekko 已从写作台卸载/)
    assert.equal(await readFile(file, 'utf8'), text)
    // 页面保存时行里已是 hermes：写成 hermes
    await s.call('roles.save', { roles: got.roles })
    assert.match(await readFile(file, 'utf8'), /verify:\n\s+agent: hermes/)
  } finally { await s.done() }
})

// ---------- ⑥ 面向用户的文案与残留字面量 ----------
const walk = dir => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p] })
const ROOT = new URL('..', import.meta.url).pathname
// #62 公开那份 verify.sh 只核对写作台一个服务：开发证据里那份多核对一个开发者本机的服务名，其余逐字相同。
const shimPublic = s => s.replace(`if s["name"] in ("gongwen-desk", "${'ekko'}-todo"):`, 'if s["name"] == "gongwen-desk":')
const SWITCH = /切到内置 Ekko|切回内置 Ekko|切回「内置 Ekko」|等宿主重启 Hermes 执行进程/
test('#55 面向用户的文案里没有「切到 / 切回内置 Ekko」与「等宿主重启」：源码、样式、插件契约、使用说明、已知限制、README、未发版 CHANGELOG、dist；开发文档 CONTRACTS 里只剩标明 #55 作废 / 取代的历史对照', () => {
  const files = [...walk(join(ROOT, 'src')), join(ROOT, 'contracts', 'plugin.json'), ...['README.md', 'docs/使用说明.md', 'docs/已知限制.md', 'dist/client.mjs', 'dist/server.mjs'].map(f => join(ROOT, f))]
  const hits = files.flatMap(f => readFileSync(f, 'utf8').split('\n').map((l, i) => [f, i + 1, l]).filter(([, , l]) => SWITCH.test(l)))
  assert.deepEqual(hits.map(([f, n]) => `${f.replace(ROOT, '')}:${n}`), [])
  const dev = readFileSync(join(ROOT, 'docs', 'CONTRACTS.md'), 'utf8').split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => SWITCH.test(l))
  for (const [n, l] of dev) assert.match(l, /#55/, `CONTRACTS.md:${n} 提到旧出口却没标明是 #55 作废 / 取代的历史`)
  for (const [n, l] of dev) assert.match(l, /作废|取代|不再|取消|改：/, `CONTRACTS.md:${n}`)
  const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  const unreleased = changelog.slice(0, changelog.search(/\n## \d/))
  assert.doesNotMatch(unreleased, /切到内置 Ekko|切回内置 Ekko/)
})

test('#55 src 里残留的 \'ekko\' 字面量每一处都注明是老值兼容或宿主口径，不再有「可以切回 Ekko」的功能路径', () => {
  const lines = walk(join(ROOT, 'src')).filter(f => /\.(mjs|css)$/.test(f)).flatMap(f => readFileSync(f, 'utf8').split('\n').map((l, i, all) => ({ f: f.replace(ROOT, ''), n: i + 1, l, ctx: all.slice(Math.max(0, i - 4), i + 1).join('\n') })))
  const lits = lines.filter(x => /['"]ekko(-agent)?['"]/.test(x.l))
  assert.ok(lits.length >= 4 && lits.length <= 10, `${lits.length} 处`)
  for (const x of lits) assert.match(x.ctx, /老值兼容|旧稿|宿主|#55/, `${x.f}:${x.n} 没注明：${x.l.trim()}`)
  for (const x of lines) assert.doesNotMatch(x.l, /setAgent\(['"]ekko|agent = ['"]ekko|to-ekko|switch-ekko|verifyForce/, `${x.f}:${x.n}`)
})

// ---------- ⑦ 补充：样式、条目标签、绑定、页面初值 ----------
test('#55 bad_review 的样式：st-bad_review + bad（红），与 no_review（不标 bad）两两不同', () => {
  const r = extra => ({ id: 'd', sessionId: 's', running: false, failed: '', text: '', reply: '', model: 'm', agent: 'hermes', deskTools: 0, ...extra })
  const bad = verifyRunView(r({ noTools: true, fenceError: 'x' }), { rounds: [] })
  const none = verifyRunView(r({ noTools: true }), { rounds: [] })
  assert.match(bad.cls, /\bst-bad_review\b/)
  assert.match(bad.cls, /\bbad\b/)
  assert.doesNotMatch(none.cls, /\bbad\b/)
  assert.notEqual(bad.cls, none.cls)
  const css = readFileSync(join(ROOT, 'src/client/styles.css'), 'utf8')
  assert.match(css, /\.gd-vf-via \{/, '「无工具」小标签有样式')
  assert.match(css, /\.gd-runtime-checks li \{ word-break: normal; overflow-wrap: break-word; \}/, '自查路径整词换行（不把 tools.mcp_tool_loop 从中间拆开）')
})

test('#55 核实台「原文对清单」：via=no_tools 的条目带「无工具」小标签；工具交的没有', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  const a = src.indexOf('  function drawIssues() {'), b = src.indexOf('  // 视图二：本稿对来源')
  assert.ok(a > 0 && b > a)
  const hh = (tag, props, ...kids) => ({ tag, ...props, kids: kids.flat().filter(k => k !== null && k !== undefined && k !== false) })
  const all = n => [n, ...(n.kids || []).filter(k => typeof k === 'object').flatMap(all)]
  const draw = round => {
    const state = { id: 'doc-A', verify: { rounds: [round], body_hash: 'H' }, doc: { meta: { stage: 'verify' } }, verifyRun: null }
    return new Function('state', 'h', 'issuesEmptyText', 'verifyOutcome', 'reviewSummary', 'SEVERITY_LABEL', 'ISSUE_STATUS_LABEL', 'locBtn', 'locatePara', 'ackIssue', `${src.slice(a, b)}\nreturn drawIssues()`)(
      state, hh, issuesEmptyText, verifyOutcome, reviewSummary, SEVERITY_LABEL, ISSUE_STATUS_LABEL, () => null, () => {}, () => {})
  }
  const issue = extra => ({ id: 'v1', para: 1, quote: 'q', issue: 'i', basis: '', severity: 'high', status: 'open', located: true, ...extra })
  const round = issues => ({ round: 1, body_hash: 'H', session_id: 's', created_at: '', summary: '', issues })
  const tags = nodes => nodes.flatMap(all).filter(n => n['data-via'] === 'no_tools')
  const nt = tags(draw(round([issue({ via: 'no_tools' })])))
  assert.equal(nt.length, 1)
  assert.equal(nt[0].text, '无工具')
  assert.equal(tags(draw(round([issue()]))).length, 0)
})

test('#55 repo.bindSession 不再为 ekko 新绑会话（旧稿的 ekko 会话照常读出）', async () => {
  const s = await setup()
  try {
    const id = await newDoc(s)
    const repo = new DraftRepo(s.root)
    await assert.rejects(repo.bindSession(id, 'sess-e', 'ekko'), /内置 Ekko 已从写作台卸载，不再为它绑定会话/)
    const ok = await repo.bindSession(id, 'sess-h')
    assert.deepEqual([ok.agent, ok.session_id, ok.agent_sessions], ['hermes', 'sess-h', { hermes: 'sess-h' }], '默认 hermes')
  } finally { await s.done() }
})

test('#55 页面初值：执行者 Hermes、下拉只有 Hermes；启动时把存储值读成 Hermes 也不写回存储', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  assert.match(src, /agent: 'hermes', agentCaps: agentCaps\('hermes'\), agentIds: \['hermes'\], hermesRuntime: null,/)
  assert.match(src, /state\.agentIds = \[\.\.\.new Set\(\['hermes', state\.agent\]\)\]/)
  const boot = src.slice(src.indexOf('  let storedAgent = '), src.indexOf('  state.agentsChecked = '))
  assert.doesNotMatch(boot, /localStorage\.setItem/, '读成 Hermes 只改读出值，不写回')
  assert.match(boot, /loadAgentState\(savedAgent\(storedAgent\)\)/)
})

test('#55 无工具核实那一轮本来就没有工具：回了兜底话术也不判 no_tools（否则会叫人「用无工具模式重开」死循环），按 no_review 说', () => {
  const r = { id: 'd', sessionId: 's', running: false, failed: '', text: TOOL_MISSING_REPLY, reply: TOOL_MISSING_REPLY, model: 'm', agent: 'hermes', deskTools: 0, noTools: true }
  assert.equal(verifyOutcome(r, { rounds: [] }).kind, 'no_review')
  assert.equal(verifyOutcome({ ...r, noTools: false }, { rounds: [] }).kind, 'no_tools', '对照：工具核实那一轮照判 no_tools')
  assert.deepEqual(verifyRunView(r, { rounds: [] }).actions, ['restart'])
})

test('#55 无工具核实那一句用户消息：要清单代码块、明说没有任何工具（含检索），不提交清单工具；与工具版不同', () => {
  assert.notEqual(VERIFY_PROMPT_NO_TOOLS, VERIFY_PROMPT)
  assert.ok(VERIFY_PROMPT_NO_TOOLS.includes(`\`\`\`${REVIEW_FENCE}`))
  assert.match(VERIFY_PROMPT_NO_TOOLS, /本轮没有任何工具（也没有检索工具）/)
  assert.match(VERIFY_PROMPT_NO_TOOLS, /没有问题也写，issues 为空数组/)
  assert.doesNotMatch(VERIFY_PROMPT_NO_TOOLS, /交核实清单工具/)
})

test('#55 核实面板不把清单代码块（JSON 与核实令牌）原样摊出来：跑完与流式中途都换成一句说明（真机 #55 首轮截图发现）', async () => {
  const tokenLine = '"verify_token": "31c53a81a01db67aa9e635d5b6c5cf0f"'
  const reply = `核了两段，发现 1 处。\n\`\`\`gongwen-review\n{${tokenLine}, "issues": []}\n\`\`\`\n以上。`
  const out = stripReviewFence(reply)
  assert.equal(out, `核了两段，发现 1 处。\n${REVIEW_FENCE_NOTE}\n以上。`)
  assert.equal(stripReviewFence(`核完了。\n\`\`\`gongwen-review\n{${tokenLine}, "iss`), `核完了。\n${REVIEW_FENCE_NOTE}`, '流式中途没闭合也换掉')
  assert.equal(stripReviewFence('只回了文字。'), '只回了文字。')
  assert.equal(stripReviewFence(fence(CHANGES_FENCE, '[]')), fence(CHANGES_FENCE, '[]'), '不碰修改块')
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  const a = src.indexOf('  function verifyRunEl(run, v, frozen) {'), b = src.indexOf('  /** 面板：闸门 + 操作 + 核实运行状态')
  const hh = (tag, props, ...kids) => ({ tag, ...props, kids: kids.flat().filter(k => k !== null && k !== undefined && k !== false) })
  const el = new Function('state', 'h', 'verifyRunView', 'agentLabel', 'fmtTime', 'runSummary', 'runtimeNote', 'startVerify', 'stripReviewFence', `${src.slice(a, b)}\nreturn verifyRunEl`)(
    { verifyRun: null }, hh, verifyRunView, x => x, () => '', runSummary, () => '', () => {}, stripReviewFence)
  for (const running of [false, true]) {
    const node = el({ id: 'd', sessionId: 's', running, failed: '', text: reply, reply, model: 'm', agent: 'hermes', deskTools: 0, noTools: true }, { rounds: [] }, false)
    const x = node.kids.find(k => k.class === 'gd-vf-run-x')
    assert.ok(x, `running=${running}`)
    assert.doesNotMatch(x.text, /verify_token|31c53a81|gongwen-review/, `running=${running}`)
    assert.ok(x.text.includes(REVIEW_FENCE_NOTE))
  }
  assert.match(src, /if \(x\) x\.textContent = stripReviewFence\(run\.text\)\.slice\(-600\)/, '流式增量更新同样换掉')
})
