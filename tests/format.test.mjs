import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { renderInline, toolLabel, itemPlace, composerHintText, cardText } from '../src/client/format.mjs'

test('chat markdown escapes HTML before formatting', () => {
  assert.equal(renderInline('**第二段**：改为`拟`'), '<strong>第二段</strong>：改为<code>拟</code>')
  assert.equal(renderInline('<img src=x onerror=alert(1)> **a**'), '&lt;img src=x onerror=alert(1)&gt; <strong>a</strong>')
  assert.equal(renderInline('## 小结\n正文'), '<strong>小结</strong>\n正文')
})

test('tool labels decode the host MCP naming for this plugin only', () => {
  assert.equal(toolLabel('gongwen-desk__get_udocument'), 'get_document')
  assert.equal(toolLabel('gongwen-desk__propose_uchanges'), 'propose_changes')
  assert.equal(toolLabel('list_session_tasks'), 'list_session_tasks')
  // #15: Hermes calls the same tools through the plugin MCP server (names as stored by Studio 0.8.32)
  assert.equal(toolLabel('mcp__gongwen_desk__gongwen_desk__get_udocument'), 'get_document')
  assert.equal(toolLabel('mcp__gongwen_desk__gongwen_desk__propose_uchanges'), 'propose_changes')
  assert.equal(toolLabel('tool_describe'), 'tool_describe')
})

test('change cards use the heading-free paragraph number', () => {
  assert.equal(itemPlace({ para: 3, quote: '乙' }), '第 3 段')
  assert.equal(itemPlace({ para: 0, quote: '' }), '文末追加')
  assert.equal(itemPlace({ para: 0, quote: '标题里的字' }), '标题')
})

test('frozen drafts do not advertise the save shortcut', () => {
  assert.match(composerHintText(false), /⌘S 保存/)
  assert.doesNotMatch(composerHintText(true), /⌘S/)
  assert.match(composerHintText(true), /已定稿/)
  assert.match(composerHintText(true), /另起新稿/)
  assert.doesNotMatch(composerHintText(true), /解冻/)
})

test('change cards keep paragraph breaks: text keeps inner newlines, CSS renders them (#5 issue 1)', async () => {
  const drafted = '\n\n一、检查范围。\n\n二、检查时间。\n\n三、工作要求。\n'
  assert.equal(cardText(drafted), '一、检查范围。\n\n二、检查时间。\n\n三、工作要求。')
  assert.equal(cardText('单段'), '单段')
  // The DOM uses textContent, so the newlines only show if the card does not collapse white space.
  const files = ['../src/client/styles.css', ...(existsSync(new URL('../dist/client.mjs', import.meta.url)) ? ['../dist/client.mjs'] : [])]
  for (const file of files) {
    const code = await readFile(new URL(file, import.meta.url), 'utf8')
    const rule = /\.gd-change \.diff\s*\{([^}]*)\}/.exec(code)
    assert.ok(rule, `${file} has the .gd-change .diff rule`)
    assert.match(rule[1], /white-space:\s*pre-wrap/, `${file}: .gd-change .diff must keep line breaks`)
  }
})
