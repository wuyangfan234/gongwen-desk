// #42 指令里认写作台工具按片段，不写死原名：宿主把 `_` 编码成 `_u`（get_document → get_udocument），
// 内置 Ekko 显示为 `gongwen-desk__get_udocument`，Hermes 显示为 `mcp__gongwen_desk__gongwen_desk__get_udocument`。
// 每个分支（起草 / 冻结 / 归档 / 核实阶段 / 只读角色 / 独立核实会话 / 上下文包检索工具说明）：
//   1. 工具引用是「功能 + 片段 + 原名与编码名」三件套，去掉这些三件套与总则后，正文里不再剩任何裸原名；
//   2. 有总则「不要因为找不到一字不差的名字就认为工具缺失」+ 兜底一句「本轮没拿到写作台工具，请再发一次」；
//   3. 没有把排查推给用户的话（检查 MCP / 重启 / 改配置 / 去设置里确认启用）。
// 直接读 src（变异不用重建 dist）；dist 的同一份指令由 tests/server.test.mjs 覆盖。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, chatInstructions } from '../src/server/index.mjs'
import { verifyInstructions } from '../src/server/review.mjs'
import { buildContextPack } from '../src/server/preset-core.mjs'
import { TOOL_NAMES, TOOL_PREFIXES, TOOL_ROLES, TOOL_MISSING_REPLY, encodeToolName, toolRef, toolNameRule } from '../src/server/toolnames.mjs'
import { VERIFY_PROMPT } from '../src/client/review.mjs'

const RAW = /get_document|propose_changes|search_local|submit_review/
const PUSH_TO_USER = /检查\s*MCP|MCP\s*连接|连接是否|重启|改配置|修改配置|配置文件|确认[^。]{0,12}启用|重新安装|重装/
const NOT_MISSING = '不要因为找不到一字不差的名字就认为工具缺失'

/** 去掉三件套与总则后，正文里不该再有裸原名（防止某处改回只写原名）。 */
function strip(text, names) {
  let out = text.split(toolNameRule(names)).join('〔总则〕')
  for (const n of Object.keys(TOOL_ROLES)) out = out.split(toolRef(n)).join('〔工具〕')
  return out
}

function assertFragmentNaming(text, names, label) {
  for (const n of names) {
    const { frag } = TOOL_ROLES[n]
    assert.ok(text.includes(n), `${label}: 原名 ${n}`)
    assert.ok(text.includes(encodeToolName(n)), `${label}: 编码名 ${encodeToolName(n)}`)
    assert.ok(text.includes(`名字含 \`${frag}\``), `${label}: 片段 ${frag}`)
  }
  for (const p of TOOL_PREFIXES) assert.ok(text.includes(`${p}get_udocument`), `${label}: 带前缀的完整名 ${p}get_udocument`)
  assert.ok(text.includes(NOT_MISSING), `${label}: 找不到原名不等于缺失`)
  assert.ok(text.includes(`只对用户说一句「${TOOL_MISSING_REPLY}」`), `${label}: 兜底只说一句`)
  assert.doesNotMatch(strip(text, names), RAW, `${label}: 去掉三件套与总则后仍有裸原名`)
  // #44：兜底那一句里的「等宿主重启 Hermes 执行进程」是等，不是让用户去排查；只查这句以外的指令正文。
  assert.doesNotMatch(text.split(TOOL_MISSING_REPLY).join('〔兜底〕'), PUSH_TO_USER, `${label}: 把排查推给用户`)
  assert.doesNotMatch(text, /gongwen-desk 的 /, `${label}: 仍按「gongwen-desk 的 <原名>」写死`)
}

const CHAT_TOOLS = [TOOL_NAMES.get, TOOL_NAMES.propose, TOOL_NAMES.search]
const VERIFY_TOOLS = [TOOL_NAMES.get, TOOL_NAMES.review, TOOL_NAMES.search]

test('#42 toolnames：编码规则与宿主一致（_ → _u）、片段在原名与编码名里都出现且互不相同', () => {
  assert.deepEqual(TOOL_NAMES, { get: 'get_document', propose: 'propose_changes', search: 'search_local', review: 'submit_review' }, '注册名不改')
  assert.equal(encodeToolName('get_document'), 'get_udocument')
  assert.equal(encodeToolName('propose_changes'), 'propose_uchanges')
  assert.equal(encodeToolName('search_local'), 'search_ulocal')
  assert.equal(encodeToolName('submit_review'), 'submit_ureview')
  const frags = Object.values(TOOL_ROLES).map(r => r.frag)
  assert.equal(new Set(frags).size, frags.length)
  for (const [n, { frag }] of Object.entries(TOOL_ROLES)) {
    assert.ok(n.includes(frag) && encodeToolName(n).includes(frag), `${frag} 在 ${n} 与编码名里都出现`)
    // 其他工具的编码名里不含本片段：按片段认不会认错
    for (const m of Object.keys(TOOL_ROLES)) if (m !== n) assert.ok(!encodeToolName(m).includes(frag), `${frag} 不出现在 ${m}`)
  }
  assert.deepEqual(TOOL_PREFIXES, ['gongwen-desk__', 'mcp__gongwen_desk__gongwen_desk__'], '#42 实测：内置 Ekko 与 Hermes 两种前缀')
  assert.equal(toolRef('get_document'), '读稿工具（名字含 `document`，如 `get_document` 或 `get_udocument`）')
})

test('#42 起草（普通）分支：工具引用按片段口径，有总则与兜底，不把排查推给用户', () => {
  const text = chatInstructions({ id: 'x', title: 't', stage: 'draft', brief: '' })
  assertFragmentNaming(text, CHAT_TOOLS, 'draft')
  // 总则排在规则 1 之前
  assert.ok(text.indexOf('0. 认工具：') > 0 && text.indexOf('0. 认工具：') < text.indexOf('\n1. '), '总则在规则 1 之前')
  // 规则 1、2、4、5、7 都用三件套
  assert.match(text, /1\. 正文只有一份。先调用写作台的读稿工具（名字含 `document`，如 `get_document` 或 `get_udocument`）/)
  assert.match(text, /2\. 任何对正文的改动都必须通过提修改工具（名字含 `changes`，如 `propose_changes` 或 `propose_uchanges`）/)
  assert.match(text, /4\. 提修改工具（名字含 `changes`/)
  assert.match(text, /5\. 需要查已有稿件里的说法时可调用查已有稿件的检索工具（名字含 `local`，如 `search_local` 或 `search_ulocal`）/)
  assert.match(text, /7\. 本次运行只用写作台的三个工具：读稿工具（[^）]*）、提修改工具（[^）]*）、查已有稿件的检索工具（[^）]*）。/)
  assert.ok(!text.includes('submit_review') && !text.includes('submit_ureview'), '起草会话不提核实工具')
})

test('#42 冻结 / 归档 / 核实阶段 / 润色 / 新建分支：工具引用同样是片段口径', () => {
  for (const stage of ['frozen', 'archived', 'verify', 'polish', 'new']) {
    const text = chatInstructions({ id: 'x', title: 't', stage, brief: '' })
    assertFragmentNaming(text, CHAT_TOOLS, stage)
  }
  assert.match(chatInstructions({ id: 'x', title: 't', stage: 'frozen', brief: '' }), /本稿已定稿冻结/, '冻结分支确实走到了')
})

test('#42 只读角色分支：工具引用同样是片段口径', () => {
  const text = chatInstructions({ id: 'x', title: 't', stage: 'draft', brief: '' }, { label: '审读', permission: 'read', note: '只提意见' })
  assert.match(text, /当前角色：审读（只读/)
  assertFragmentNaming(text, CHAT_TOOLS, 'read-only role')
})

test('#42 独立核实会话指令（verifyInstructions 直调与 verify.start 接线）：读稿 / 交清单 / 检索都按片段口径', async () => {
  const direct = verifyInstructions({ meta: { id: 'x', title: 't' }, body: '# 汇报\n\n观展人次118万。', bodyHash: 'h', token: 'k' })
  assertFragmentNaming(direct, VERIFY_TOOLS, 'verifyInstructions')
  assert.match(direct, /1\. 只出问题清单，不改稿：不调用提修改工具（名字含 `changes`，如 `propose_changes` 或 `propose_uchanges`）/)
  assert.match(direct, /3\. 核完调用一次交核实清单工具（名字含 `review`，如 `submit_review` 或 `submit_ureview`）：/)
  assert.match(direct, /6\. 只用写作台的三个工具：读稿工具（[^）]*）、交核实清单工具（[^）]*）、查已有稿件的检索工具（[^）]*）。/)
  // 超长正文的截短注明也不写原名
  const big = verifyInstructions({ meta: { id: 'x', title: 't' }, body: Array.from({ length: 3000 }, (_, i) => `第${i}段比较长的一句话。`).join('\n\n'), bodyHash: 'h' })
  assert.match(big, /完整正文用读稿工具读/)

  // 真实 RPC：verify.start 生成的指令（index.mjs 把 TOOL_NAMES 传进 verifyInstructions）
  const root = await mkdtemp(join(tmpdir(), 'gd-42-'))
  const rpc = new Map(), tools = new Map()
  let n = 0
  apply({ config: {}, log: { warn() {}, info() {} }, extensions: { rpc: { register(k, fn) { rpc.set(k, fn); return () => {} } }, tools: { register(d) { tools.set(d.name, d); return () => {} } } } }, { root })
  const run = { identity: { userId: 1, profile: 'default' }, messages: { emit() {} }, host: { sessions: { create: async () => ({ session: { id: `s-${++n}` } }), archive: async () => {} } } }
  try {
    assert.deepEqual([...tools.keys()].sort(), ['get_document', 'propose_changes', 'search_local', 'submit_review'], '注册名不改')
    const { id } = await rpc.get('doc.create')({ title: '核实', preset: 'blank', start_mode: 'import', import_markdown: '# 核实\n\n观展人次118万。\n', import_name: 'a.md' }, run)
    const v = await rpc.get('verify.start')({ id }, run)
    assertFragmentNaming(v.instructions, VERIFY_TOOLS, 'verify.start')
    const prep = await rpc.get('chat.prepare')({ id }, run)
    assertFragmentNaming(prep.instructions, CHAT_TOOLS, 'chat.prepare（核实阶段起草会话）')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('#42 上下文包的检索工具说明与核实提示词：不写裸原名', () => {
  const pack = buildContextPack({ preset: null, rules: [], samples: [], materials: null })
  const tools = pack.items.find(i => i.id === 'tools')
  assert.ok(tools, '有检索工具说明块')
  assert.ok(tools.text.includes(toolRef(TOOL_NAMES.search)), '检索工具用三件套')
  assert.doesNotMatch(strip(tools.text, []), RAW)
  // 核实会话那句用户消息不点原名（模型看到的是编码名），怎么认工具交给运行指令
  assert.doesNotMatch(VERIFY_PROMPT, RAW)
  assert.match(VERIFY_PROMPT, /交核实清单工具/)
})

test('#42 兜底话术只有一句、不让用户排查；总则写明 _u 编码与两种前缀', () => {
  const rule = toolNameRule(CHAT_TOOLS)
  // #44：#43 实测同一执行进程里重发无效，兜底不再说「请再发一次」。#55：内置 Ekko 已卸载、「等宿主重启执行进程」不是可靠出路，
  // 只说写作台接下来做什么（无工具模式）与去哪看原因（设置页「Hermes 运行时」）。
  assert.equal(TOOL_MISSING_REPLY, '本轮没拿到写作台工具：写作台会改用无工具模式，请点「用无工具模式重发本轮」；原因见设置页「Hermes 运行时」')
  assert.doesNotMatch(TOOL_MISSING_REPLY, /再发一次|检查|MCP|连接|配置|Ekko|重启/)
  assert.match(rule, /下划线可能被编码成 `_u`：`get_document` 会显示为 `get_udocument`/)
  assert.match(rule, /`gongwen-desk__get_udocument` 或 `mcp__gongwen_desk__gongwen_desk__get_udocument`/)
  assert.match(rule, /按 `document`（读稿工具） \/ `changes`（提修改工具） \/ `local`（查已有稿件的检索工具） 这几个片段认写作台的工具/)
  assert.match(rule, /不要给用户布置任何排查步骤/)
  assert.doesNotMatch(rule.split(TOOL_MISSING_REPLY).join('〔兜底〕'), PUSH_TO_USER)
})
