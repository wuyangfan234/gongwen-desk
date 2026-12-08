// #42 写作台工具在指令里怎么称呼。
//
// 工具注册名是 TOOL_NAMES 的原名（契约、页面映射、调用方都依赖它，不改）。但模型看到的不是原名：
//   宿主自带运行时：`gongwen-desk__get_udocument`——服务名做前缀，名字里的 `_` 被编码成 `_u`；
//   Hermes：  `mcp__gongwen_desk__gongwen_desk__get_udocument`——再套一层 MCP 前缀（#42 隔离宿主实测）。
// 指令若写死 `get_document`，模型按字面找不到就会报「工具缺失」。所以指令只引用这里生成的描述：
// 功能 + 名字片段 + 原名与编码名，不直接拼 TOOL_NAMES。

export const TOOL_NAMES = { get: 'get_document', propose: 'propose_changes', search: 'search_local', review: 'submit_review' }

/** 宿主给插件工具加的前缀：宿主自带运行时、Hermes（经插件 MCP 服务）。前缀表是宿主运行时的命名，与执行者是谁无关（#55 不动）。 */
export const TOOL_PREFIXES = ['gongwen-desk__', 'mcp__gongwen_desk__gongwen_desk__']

/** 每个工具的功能说法与认名片段（片段在原名与编码名里都原样出现，四个互不相同）。 */
export const TOOL_ROLES = {
  get_document: { what: '读稿工具', frag: 'document' },
  propose_changes: { what: '提修改工具', frag: 'changes' },
  search_local: { what: '查已有稿件的检索工具', frag: 'local' },
  submit_review: { what: '交核实清单工具', frag: 'review' },
}

/** 宿主的编码：名字里的 `_` 写成 `_u`（get_document → get_udocument）。 */
export function encodeToolName(name) {
  return String(name).replace(/_/g, '_u')
}

/** 指令里引用一个工具：「读稿工具（名字含 document，如 get_document 或 get_udocument）」。 */
export function toolRef(name) {
  const r = TOOL_ROLES[name]
  if (!r) throw new Error(`unknown tool ${name}`)
  return `${r.what}（名字含 \`${r.frag}\`，如 \`${name}\` 或 \`${encodeToolName(name)}\`）`
}

/**
 * 本轮找不到工具时对用户说的唯一一句（不把排查推给用户）。#43 实测：同一进程里原样重发照样没有工具，所以不说「请再发一次」。
 * #55：内置 Ekko 已卸载、「等宿主重启执行进程」也不是可靠出路（#56 实证：宿主 MCP 模块缺文件时重启救不回来），
 * 这句只说写作台接下来会做什么（改用无工具模式）和去哪看原因（设置页「Hermes 运行时」）。
 * TOOL_MISSING_MARK 是这句的开头（#44 起未改），页面据此认出「这一轮没工具」并给「用无工具模式重发本轮」（src/client/agents.mjs）。
 */
export const TOOL_MISSING_MARK = '本轮没拿到写作台工具'
export const TOOL_MISSING_REPLY = `${TOOL_MISSING_MARK}：写作台会改用无工具模式，请点「用无工具模式重发本轮」；原因见设置页「Hermes 运行时」`

/**
 * #45 无工具模式：执行 Agent 拿不到写作台工具时，正文随指令下发，助手把修改写进回复里这个标签的围栏代码块
 * （JSON 数组，每项 {para, quote, after, reason}），页面解析后经 change.adopt 落成修改。服务端指令与页面解析共用这一个名字。
 */
export const CHANGES_FENCE = 'gongwen-changes'

/**
 * #55 无工具核实：核实会话拿不到交清单工具时，模型把清单写进回复里这个标签的围栏代码块（一个 JSON 对象
 * {verify_token, summary, issues: [{para, quote, issue, basis, severity}]}，字段与 submit_review 的入参一一对应），
 * 页面解析后经 verify.submit_text 交给与工具同一个 submitReview。与 CHANGES_FENCE 互不包含，两种围栏不会互相误认。
 */
export const REVIEW_FENCE = 'gongwen-review'

/**
 * 认工具的总则（放在规则 1 之前）：前缀、`_u` 编码、按片段认、找不到原名不等于缺失、兜底话术。
 * names：本次运行可用的写作台工具（原名）。
 */
export function toolNameRule(names) {
  const sample = TOOL_NAMES.get
  const list = names.map(n => `\`${TOOL_ROLES[n].frag}\`（${TOOL_ROLES[n].what}）`).join(' / ')
  return [
    `宿主显示的工具名可能带前缀，名字里的下划线可能被编码成 \`_u\`：\`${sample}\` 会显示为 \`${encodeToolName(sample)}\`，`,
    `完整名可能是 ${TOOL_PREFIXES.map(p => `\`${p}${encodeToolName(sample)}\``).join(' 或 ')}。`,
    `按 ${list} 这几个片段认写作台的工具，不要因为找不到一字不差的名字就认为工具缺失。`,
    `确实一个都对不上时，只对用户说一句「${TOOL_MISSING_REPLY}」，不要给用户布置任何排查步骤。`,
  ].join('')
}
