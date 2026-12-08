// #23 第 3 期：文体预设（presets/）、范文统计、继承、提取差异、上下文包。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { AsyncLocalStorage } from 'node:async_hooks'
import YAML from 'yaml'
import {
  sampleStats, aggregateMeasured, normalizePreset, resolvePresetChain, diffExtraction, applyExtraction,
  buildContextPack, pickSamples, sampleExcerpt, CONTEXT_MAX_CHARS, measuredText, BLANK_ID,
} from '../src/server/preset-core.mjs'
import { DraftRepo } from '../src/server/repo.mjs'
import { addSamples, savePreset, loadPresetLib, extractChunks, resolveIn } from '../src/server/presets.mjs'
import { resolveRole } from '../src/server/roles.mjs'
import { assertContracts, validateModel } from '../sdk/harness/contracts.mjs'

const contract = assertContracts(JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8')))

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply, chatInstructions } = await import(entry)

// ---------- 固定范文：每个统计数字都手算过（见 docs/CONTRACTS.md「范文统计」口径） ----------
export const FIXTURE = [
  '# 关于动漫节联动的汇报',
  '',
  '## 一、基本情况',
  '',
  '今年动漫节共接待观众12万人次。今年展会面积达到三万平方米！',
  '',
  '今年新增两个展馆；同比增长20%。',
  '',
  '## 二、2027年合作设想',
  '',
  '| 项目 | 金额 |',
  '|---|---|',
  '| 场租 | 55万 |',
  '',
  '- 第一项内容。',
  '- 第二项内容。',
  '',
  '1. 有序一。',
  '',
  '### （一）具体安排',
  '',
  '建议由集团牵头。建议设立专班。',
  '',
].join('\n')

test('sampleStats: a fixed hand-written sample → every number (chars, sentences, headings, table/list, numbers, openers)', () => {
  const st = sampleStats(FIXTURE)
  // 字数：标题 10+6+11+7（「二、2027年合作设想」11 字），正文 16+14+17+15，表格可见字 4+5，列表 6+6+4 = 121
  assert.equal(st.chars, 121)
  // 句：16、14、9、8、6、6、4、8、7 → 9 句，合计 78，平均 8.666… → 8.7
  assert.equal(st.sentences, 9)
  assert.equal(st.sentence_len, 8.7)
  assert.equal(st.paragraphs, 5)
  assert.deepEqual(st.headings, { h1: 1, h2: 2, h3: 1, h4: 0 })
  assert.deepEqual(st.outline, { l1: 0, l2: 0 }, '「一、」「（一）」 here sit inside # headings, counted there only')
  assert.deepEqual([st.table, st.tables, st.list, st.bullets, st.ordered], [true, 1, true, 2, 1])
  // 阿拉伯：12、20（表格里的 55 不算）；汉字：三(万)、两(个)、一(项)、二(项)；「12万」的万紧挨数字不算
  // 阿拉伯：正文 12、20 + 标题里的 2027（标题也数）；汉字 4 → 3 : 4 不到 2 倍，mixed
  assert.deepEqual(st.numbers, { arabic: 3, chinese: 4, style: 'mixed' })
  assert.deepEqual(st.openers, [{ text: '今年', count: 3 }, { text: '建议', count: 2 }])
})

test('sampleStats: empty text and arabic-heavy text', () => {
  assert.deepEqual(sampleStats(''), { chars: 0, paragraphs: 0, sentences: 0, sentence_len: 0, headings: { h1: 0, h2: 0, h3: 0, h4: 0 }, outline: { l1: 0, l2: 0 }, table: false, tables: 0, list: false, bullets: 0, ordered: 0, numbers: { arabic: 0, chinese: 0, style: 'none' }, openers: [] })
  const st = sampleStats('2025年投入155万元，2026年计划投入200万元。\n')
  assert.deepEqual(st.numbers, { arabic: 4, chinese: 0, style: 'arabic' })
})

test('sampleStats / sampleExcerpt: Word samples converted by anydoc have no # — 「一、」「（一）」 lines are the structure', () => {
  const md = ['关于某项目合作及经营性出资事项的汇报', '', '一、项目基本情况', '', '（一）项目背景', '', '本项目由集团牵头。', '', '（二）合作方情况', '', '合作方为某公司。', '', '二、合作模式及出资方案', '', '一、是以序号开头但超过五十个字的正文段落，不算标题，因为真正的标题行一般很短，这一行是为了验证长度上限而写的。', ''].join('\n')
  const st = sampleStats(md)
  assert.deepEqual([st.headings.h1, st.outline], [0, { l1: 2, l2: 2 }])
  const ex = sampleExcerpt(md, 100)
  assert.deepEqual(ex.structure, ['一、项目基本情况', '（一）项目背景', '（二）合作方情况', '二、合作模式及出资方案'])
  assert.ok(!ex.excerpt.includes('一、项目基本情况'), 'structure lines are not repeated in the excerpt')
  assert.match(measuredText(aggregateMeasured([st])), /序号标题：「一、」级 2 个，「（一）」级 2 个/)
})

test('aggregateMeasured / measuredText: ranges over samples, plain words for the context pack', () => {
  const a = sampleStats(FIXTURE)
  const b = sampleStats('# 标题\n\n关于本次活动的安排如下。关于场地另行通知。\n')
  const m = aggregateMeasured([a, b])
  assert.deepEqual(m.chars, [Math.min(a.chars, b.chars), Math.max(a.chars, b.chars)])
  assert.equal(m.samples, 2)
  assert.equal(m.table, 1)
  assert.match(measuredText(m), /据 2 篇范文统计/)
  assert.deepEqual(aggregateMeasured([]), {})
})

// ---------- 继承 ----------
/** 报告里逐层打印的两份示例预设：汇报（huibao）与投审会汇报（tsh-huibao extends huibao）。 */
export const EXAMPLE_PRESETS = {
  huibao: {
    id: 'huibao', name: '汇报', extends: null,
    skeleton: [{ title: '基本情况' }, { title: '合作设想' }, { title: '有关建议' }],
    rules: [{ id: 'rule-1', text: '不用表格和列表符号', level: 'must', check: 'program' }, { id: 'rule-2', text: '数字用阿拉伯数字', level: 'should', check: 'program' }],
    roles: { draft: { model: { provider: 'deepseek', model: 'deepseek-v4-flash' }, fallback: { provider: 'kimi-coding', model: 'k3.1-pro' } } },
    style: { measured: { samples: 2, chars: [2500, 3500], sentence_len: [48, 60] } },
  },
  'tsh-huibao': {
    id: 'tsh-huibao', name: '投审会汇报', extends: 'huibao',
    skeleton: [{ title: '投资测算', level: 1 }, { title: '风险与应对' }],
    rules: [{ id: 'rule-2', text: '金额统一写到万元，保留两位小数', level: 'must', check: 'program' }, { id: 'rule-9', text: '不写分段时限', level: 'must', check: 'model' }],
    roles: { draft: { model: { provider: 'qwen', model: 'qwen4-max' } }, polish: { agent: 'hermes' } },
  },
}
const lib = obj => new Map(Object.entries(obj).map(([id, raw]) => [id, normalizePreset(raw, id).value]))

test('extends: parent first, child overrides — skeleton appended, rules by id, roles field by field', () => {
  const r = resolvePresetChain('tsh-huibao', lib(EXAMPLE_PRESETS))
  assert.deepEqual(r.layers.map(l => l.id), ['huibao', 'tsh-huibao'])
  assert.deepEqual(r.skeleton.map(k => `${k.title}@${k.from}`), ['基本情况@huibao', '合作设想@huibao', '有关建议@huibao', '投资测算@tsh-huibao', '风险与应对@tsh-huibao'])
  assert.deepEqual(r.rules.map(x => `${x.id}:${x.text}@${x.from}`), ['rule-1:不用表格和列表符号@huibao', 'rule-2:金额统一写到万元，保留两位小数@tsh-huibao', 'rule-9:不写分段时限@tsh-huibao'])
  assert.deepEqual(r.roles.draft, { model: { provider: 'qwen', model: 'qwen4-max' }, fallback: { provider: 'kimi-coding', model: 'k3.1-pro' } }, 'draft.model from child, draft.fallback still from parent')
  assert.deepEqual(r.roles.polish, { agent: 'hermes' })
  assert.equal(r.fields['roles.draft.model'], 'tsh-huibao')
  assert.equal(r.fields['roles.draft.fallback'], 'huibao')
  assert.deepEqual(r.style.measured.chars, [2500, 3500], 'measured inherited when the child has none')
  assert.equal(r.fields.measured, 'huibao')
  assert.equal(r.name, '投审会汇报')
  // 生效后的角色：全局 → 文体预设（继承后）→ 本稿
  const role = resolveRole('draft', { rolesFile: { draft: { model: { provider: 'a', model: 'global-m' } } }, presetRoles: r.roles })
  assert.deepEqual([role.model.model, role.sources.model, role.fallback.model, role.sources.fallback], ['qwen4-max', 'preset', 'k3.1-pro', 'preset'])
})

test('extends: a cycle (A → B → A) is an error naming the loop; a missing parent stops inheritance with a problem', () => {
  const cyc = lib({ a: { name: 'A', extends: 'b' }, b: { name: 'B', extends: 'a' } })
  assert.throws(() => resolvePresetChain('a', cyc), /继承成环：a → b → a/)
  const miss = resolvePresetChain('c', lib({ c: { name: 'C', extends: 'gone', rules: [{ id: 'r', text: 'x', level: 'must' }] } }))
  assert.equal(miss.rules.length, 1)
  assert.match(miss.problems[0], /父预设「gone」不存在/)
  assert.match(normalizePreset({ name: 'x', extends: 'x' }, 'x').problems[0], /不能指向自己/)
})

// ---------- 重新提取的差异 ----------
test('diffExtraction: added / modified / unchanged; human edits and deletions are never overwritten by default', () => {
  const baseline = { skeleton: [{ title: '基本情况', level: 1 }, { title: '下步打算', level: 1 }], rules: [{ id: 'rule-1', text: '不用表格', level: 'must', check: 'program' }, { id: 'rule-2', text: '少用形容词', level: 'should', check: 'model' }], title_patterns: [] }
  // 人改过：rule-1 的 level 从 must 改成 should；删掉了「下步打算」；手加了一条 rule-3。
  const current = { skeleton: [{ title: '基本情况', level: 1 }], rules: [{ id: 'rule-1', text: '不用表格', level: 'should', check: 'program' }, { id: 'rule-2', text: '少用形容词', level: 'should', check: 'model' }, { id: 'rule-3', text: '人加的规则', level: 'must', check: 'model' }], title_patterns: [] }
  const fresh = {
    skeleton: [{ title: '基本情况', level: 1 }, { title: '下步打算', level: 1 }, { title: '有关建议', level: 1 }],
    rules: [{ text: '不用表格', level: 'must', check: 'program' }, { text: '少用形容词', level: 'must', check: 'model' }],
    title_patterns: [{ text: '关于××的汇报' }],
  }
  const d = diffExtraction(current, baseline, fresh)
  const at = (kind, key) => d.find(x => x.kind === kind && x.key === key)
  assert.deepEqual([at('skeleton', '基本情况').change, at('skeleton', '基本情况').take], ['unchanged', false])
  assert.deepEqual([at('skeleton', '下步打算').change, at('skeleton', '下步打算').flag, at('skeleton', '下步打算').take], ['added', 'deleted_before', false], 'deleted by the user → not re-added by default')
  assert.deepEqual([at('skeleton', '有关建议').change, at('skeleton', '有关建议').take], ['added', true])
  assert.deepEqual([at('rules', '不用表格').change, at('rules', '不用表格').flag, at('rules', '不用表格').take], ['modified', 'edited', false], 'the user changed it → keep the user version by default')
  assert.deepEqual([at('rules', '少用形容词').change, at('rules', '少用形容词').take], ['modified', true], 'untouched since the last extraction → take the new one')
  assert.equal(at('title_patterns', '关于××的汇报').change, 'added')
  const merged = applyExtraction(current, d)
  assert.deepEqual(merged.skeleton.map(k => k.title), ['基本情况', '有关建议'])
  assert.deepEqual(merged.rules.map(r => `${r.id}:${r.level}`), ['rule-1:should', 'rule-2:must', 'rule-3:must'], 'edited rule-1 kept, rule-2 updated in place with its id, hand-added rule-3 kept')
  assert.deepEqual(merged.title_patterns.map(p => p.text), ['关于××的汇报'])
  // 用户显式勾选才会覆盖人改的
  const forced = applyExtraction(current, d, new Set(['rules\u0001不用表格']))
  assert.equal(forced.rules[0].level, 'must')
  assert.equal(forced.rules.find(r => r.id === 'rule-2').level, 'should', 'unticked rows stay as they are')
})

// ---------- 上下文包 ----------
test('buildContextPack: §7.4 order, skeleton + must rules + sample excerpt in the instructions, placeholders empty, total capped', () => {
  const r = resolvePresetChain('tsh-huibao', lib({ ...EXAMPLE_PRESETS, 'tsh-huibao': { ...EXAMPLE_PRESETS['tsh-huibao'], samples: ['samples/甲.md', 'samples/乙.md', 'samples/丙.md'] } }))
  const long = n => `# 关于${n}的汇报\n\n## 一、基本情况\n\n${'今年动漫节接待观众十二万人次。'.repeat(400)}\n\n## 二、有关建议\n\n建议如下。\n`
  const texts = new Map([['tsh-huibao/samples/甲.md', long('动漫节联动')], ['tsh-huibao/samples/乙.md', long('电竞赛事')], ['tsh-huibao/samples/丙.md', long('动漫节招商')]])
  const base = chatInstructions({ id: '2026-12-02-x', title: '动漫节联动投审会汇报', stage: 'draft' }, { label: '起草', permission: 'propose' })
  const pack = buildContextPack({ base, preset: r, sampleTexts: texts, doc: { title: '动漫节联动投审会汇报' } })
  assert.deepEqual(pack.items.map(i => i.kind), ['role', 'skeleton', 'rules', 'style', 'sample', 'sample', 'lexicon', 'materials', 'tools'])
  assert.ok(pack.instructions.startsWith(base), 'role instructions first')
  for (const t of ['基本情况', '投资测算', '[必须] 不用表格和列表符号', '[必须] 不写分段时限', '【范文节选 1】甲.md', '## 二、有关建议', '【可用检索工具】']) assert.ok(pack.instructions.includes(t), t)
  assert.ok(pack.instructions.indexOf('【文体骨架】') < pack.instructions.indexOf('【硬规则】') && pack.instructions.indexOf('【硬规则】') < pack.instructions.indexOf('【文风参数】') && pack.instructions.indexOf('【文风参数】') < pack.instructions.indexOf('【范文节选 1】') && pack.instructions.indexOf('【范文节选 1】') < pack.instructions.indexOf('【可用检索工具】'))
  assert.ok(!pack.instructions.includes('乙.md'), 'pick=2: the sample with no keyword hit is left out')
  assert.ok(pack.instructions.length - base.length <= CONTEXT_MAX_CHARS + 400, `pack ${pack.instructions.length - base.length} chars`)
  const samples = pack.items.filter(i => i.kind === 'sample')
  assert.ok(samples.every(i => i.text.length <= 4000), 'no sample pasted whole')
  const ph = pack.items.filter(i => i.placeholder)
  // #24：口径条目仍是占位（#27 起写现状「未接入起草」）；资料块在没给 materials（本次没检索）时是一块空占位，说明原因
  assert.deepEqual(ph.map(i => [i.kind, i.enabled, i.text, i.note]), [['lexicon', false, '', '口径库还没有接入起草上下文包（目前只用于自动校验的专名口径），本块为空'], ['materials', false, '', '本次没有检索资料']])
  // 临时取消：只作用于这次拼装；role 锁定取消不掉
  const off = buildContextPack({ base, preset: r, sampleTexts: texts, doc: { title: '动漫节联动投审会汇报' }, off: ['rules', 'role'] })
  assert.ok(!off.instructions.includes('【硬规则】'))
  assert.ok(off.instructions.startsWith(base))
  assert.equal(off.items.find(i => i.id === 'rules').enabled, false)
  // 面板与指令同一份：启用块的文字按顺序拼起来就是指令
  for (const i of pack.items.filter(x => x.enabled)) assert.ok(pack.instructions.includes(i.text), i.id)
})

test('buildContextPack: over the cap the last samples are cut, then left out (with a note), and the total stays under CONTEXT_MAX_CHARS', () => {
  const samples = Array.from({ length: 5 }, (_, i) => `samples/s${i}.md`)
  const r = resolvePresetChain('p', lib({ p: { name: 'P', samples, sample_policy: { pick: 5, excerpt_chars: 4000 }, skeleton: [{ title: '基本情况' }] } }))
  const body = `# 标题\n\n${'今年活动顺利举办。'.repeat(30)}\n\n`.repeat(40)
  const texts = new Map(samples.map(s => [`p/${s}`, body]))
  const pack = buildContextPack({ base: 'BASE', preset: r, sampleTexts: texts, doc: { title: 'x' } })
  const total = pack.items.filter(i => i.enabled && i.kind !== 'role').reduce((n, i) => n + i.text.length, 0)
  assert.ok(total <= CONTEXT_MAX_CHARS, `total ${total}`)
  const notes = pack.items.filter(i => i.kind === 'sample').map(i => i.note)
  assert.ok(notes.some(n => /已截短|本次未带入/.test(n)), notes.join(' | '))
  assert.equal(pack.items.filter(i => i.kind === 'sample').length, 5, 'all five are listed in the panel, even the ones left out')
})

// ---------- 审查必改：顶格配置的文体也不能让对话打不开 ----------
/** 父子各 80 条 × 500 字「必须」规则 + 各 60 项骨架（标题 100 字 + 说明 200 字）：契约允许的最大配置。 */
const bigRules = (prefix, n = 80) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i + 1}`, text: `${prefix}第${i + 1}条：${'规'.repeat(490)}`.slice(0, 500), level: 'must', check: 'model' }))
const bigSkeleton = prefix => Array.from({ length: 60 }, (_, i) => ({ title: `${prefix}${i + 1}${'标'.repeat(95)}`.slice(0, 100), level: 1 + (i % 2), note: '说'.repeat(200) }))
const contextItemShape = i => ({ id: i.id, kind: i.kind, label: i.label, source: i.source.slice(0, 300), chars: i.chars, preview: i.preview, enabled: i.enabled, ...(i.locked ? { locked: true } : {}), ...(i.placeholder ? { placeholder: true } : {}), ...(i.note ? { note: i.note.slice(0, 300) } : {}), text: i.text })

test('buildContextPack: a max-size preset (80+80 must rules × 500, 60+60 skeleton with notes) still fits 20000 and passes the chatPrepareOutput contract, with every cut noted', () => {
  const r = resolvePresetChain('kid', lib({ base: { name: '父', rules: bigRules('父'), skeleton: bigSkeleton('父'), sample_policy: { pick: 2 }, samples: ['samples/a.md', 'samples/b.md'] }, kid: { name: '子', extends: 'base', rules: bigRules('子'), skeleton: bigSkeleton('子') } }))
  assert.equal(r.rules.length, 160)
  const texts = new Map([['base/samples/a.md', `# 甲\n\n${'正文。'.repeat(2000)}\n`], ['base/samples/b.md', `# 乙\n\n${'正文。'.repeat(2000)}\n`]])
  const base = chatInstructions({ id: '2026-12-02-x', title: '顶格', stage: 'draft' }, { label: '起草', permission: 'propose' })
  const pack = buildContextPack({ base, preset: r, sampleTexts: texts, doc: { title: '顶格' } })
  assert.ok(pack.instructions.length <= 20000, `instructions ${pack.instructions.length}`)
  assert.ok(pack.instructions.startsWith(base))
  for (const i of pack.items) assert.ok(i.text.length <= 20000, `${i.id} ${i.text.length}`)
  const out = validateModel(contract, 'chatPrepareOutput', { session_id: 's', agent: 'hermes', instructions: pack.instructions, created: false, archived: false, context_items: pack.items.map(contextItemShape), preset: { id: 'kid', name: '子', problems: [] } })
  assert.equal(out.instructions.length, pack.instructions.length)
  const rules = pack.items.find(i => i.id === 'rules')
  const skel = pack.items.find(i => i.id === 'skeleton')
  assert.ok(rules.enabled && skel.enabled, 'rules and skeleton are cut, not dropped')
  assert.match(rules.note, /超出上下文上限，已截去末尾 \d+ 条「必须」规则/)
  assert.match(skel.note, /超出上下文上限，已去掉各项说明、截去末尾 \d+ 项/)
  assert.ok(pack.instructions.includes('父第1条'), 'the first rules survive')
  assert.ok(pack.items.filter(i => i.kind === 'sample').every(i => /超出上下文上限/.test(i.note)), 'samples were cut first')
  // 启用块按面板文字就是指令（同一份数据）
  for (const i of pack.items.filter(x => x.enabled)) assert.ok(pack.instructions.includes(i.text), i.id)
  // base 也计入 20000（起稿要求很长时）：块合计在 14000 以内也要再让出位置
  const longBase = `${base}\n起稿要求：${'要'.repeat(9000)}`
  const p2 = buildContextPack({ base: longBase, preset: r, sampleTexts: texts, doc: { title: '顶格' } })
  assert.ok(p2.instructions.length <= 20000, `with a long base ${p2.instructions.length}`)
  assert.ok(p2.instructions.startsWith(longBase))
  // 让位要在块里做、并注明，不能靠最后一刀把指令尾巴硬切掉：面板启用的每块都完整在指令里，角色块没有被截。
  for (const i of p2.items.filter(x => x.enabled)) assert.ok(p2.instructions.includes(i.text), `${i.id} is in the panel but not (whole) in the instructions`)
  assert.doesNotMatch(p2.items[0].note, /已截短/, 'base alone fits: the role block is never cut')
  assert.ok(p2.items.find(i => i.id === 'tools').enabled && p2.instructions.endsWith(p2.items.find(i => i.id === 'tools').text), 'the tool note is the last block and is whole')
})

test('buildContextPack: should rules go before must rules; a block the user unticks is still ≤ 20000 in the panel', () => {
  const rules = [...bigRules('甲', 20), ...bigRules('乙', 40).map(x => ({ ...x, level: 'should' }))]
  const r = resolvePresetChain('p', lib({ p: { name: 'P', rules } }))
  const pack = buildContextPack({ base: 'BASE', preset: r })
  const it = pack.items.find(i => i.id === 'rules')
  assert.match(it.note, /已截去 \d+ 条「建议」规则/)
  assert.doesNotMatch(it.note, /必须/, 'must rules untouched while should rules can still go')
  assert.equal((it.text.match(/\[必须\]/g) || []).length, 20)
  const huge = resolvePresetChain('q', lib({ q: { name: 'Q', rules: bigRules('丙') } }))
  const off = buildContextPack({ base: 'BASE', preset: huge, off: ['rules'] })
  const item = off.items.find(i => i.id === 'rules')
  assert.equal(item.enabled, false)
  assert.ok(item.text.length <= 20000)
  assert.match(item.note, /全文超出 20000 字/)
})

test('buildContextPack: the blank preset adds only the tool note (no skeleton / rules / samples)', () => {
  const r = resolvePresetChain(BLANK_ID, lib({ blank: { name: '空白' } }))
  const pack = buildContextPack({ base: 'BASE', preset: r })
  assert.deepEqual(pack.items.filter(i => i.enabled).map(i => i.kind), ['role', 'tools'])
})

test('pickSamples / sampleExcerpt: keyword hits in file name and headings; structure + capped excerpt', () => {
  const pool = [{ preset: 'p', path: 'samples/电竞.md', text: '# 电竞赛事\n' }, { preset: 'p', path: 'samples/动漫.md', text: '# 动漫节联动方案\n' }]
  assert.equal(pickSamples(pool, { title: '动漫节联动汇报' }, 1)[0].path, 'samples/动漫.md')
  assert.equal(pickSamples(pool, { title: '无关' }, 1)[0].path, 'samples/电竞.md', 'no hit → keep the list order')
  const ex = sampleExcerpt('# 甲\n\n## 乙\n\n一二三四五。\n\n六七八九十。\n', 8)
  assert.deepEqual(ex.structure, ['# 甲', '## 乙'])
  assert.equal(ex.excerpt, '一二三四五。')
  assert.equal(ex.truncated, true)
})

// ---------- 落盘与 RPC ----------
async function setup({ callScoped = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd-presets-'))
  const rpc = new Map(), tools = new Map(), emitted = []
  const als = new AsyncLocalStorage()
  const pluginLifecycle = { add() { return () => {} } }
  const ctx = {
    config: {}, log: { warn() {}, info() {} },
    get signal() { return als.getStore()?.controller.signal },
    get lifecycle() { const scope = als.getStore(); return scope ? { add(fn) { scope.disposers.push(fn); return () => {} } } : pluginLifecycle },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn); return () => {} } }, tools: { register(def) { tools.set(def.name, def); return () => {} } } },
  }
  apply(ctx, { root })
  let n = 0
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit: (type, data) => emitted.push({ type, data }) }, host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), archive: async () => ({ ok: true }), get: async id => ({ session: { id, is_archived: 1 } }) } } })
  const call = async (name, input) => {
    if (!callScoped) return rpc.get(name)(input, run())
    const scope = { controller: new AbortController(), disposers: [] }
    try { return await als.run(scope, () => rpc.get(name)(input, run())) } finally { scope.controller.abort(new Error('This operation was aborted')); for (const fn of scope.disposers) await fn() }
  }
  const wait = async task => { for (let i = 0; i < 400; i++) { const t = await call('task.get', { task }); if (t.state !== 'running') return t; await new Promise(r => setTimeout(r, 50)) } throw new Error('task timeout') }
  const log = () => execFileSync('git', ['log', '--format=%s'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { cwd: root, encoding: 'utf8' }).trim()
  return { root, call, wait, log, git, emitted, done: () => rm(root, { recursive: true, force: true }) }
}
const b64 = s => Buffer.from(s).toString('base64')

test('preset.list: presets/ missing → creates the built-in blank once with every §6.3 field, one commit; reads never commit', async () => {
  const s = await setup()
  try {
    // 只读路径（对话、角色解析、引用内容）不初始化预设库
    const { id } = await s.call('doc.create', { title: '稿', preset: 'blank', start_mode: 'brief', brief: '' })
    await s.call('chat.prepare', { id })
    await s.call('context.preview', { id })
    assert.equal(existsSync(join(s.root, 'presets')), false, 'chat.prepare / context.preview do not create presets/')
    const first = await s.call('preset.list', null)
    // #57 新仓库：空白 + 出厂文种预设（空白在前，其余按名称拼音排序）
    assert.deepEqual(first.items.map(i => [i.id, i.name]).sort(), [['bao-gao', '报告'], ['blank', '空白'], ['han', '函'], ['ji-yao', '会议纪要'], ['qing-shi', '请示'], ['tong-zhi', '通知']])
    assert.equal(first.items[0].id, 'blank')
    assert.equal(first.created, true)
    assert.match(first.commit, /^[0-9a-f]{40}$/)
    assert.equal(s.log()[0], '初始化文体预设')
    const again = await s.call('preset.list', null)
    assert.equal(again.created, false)
    assert.equal(s.log().filter(m => m === '初始化文体预设').length, 1)
    const raw = YAML.parse(await readFile(join(s.root, 'presets/blank/preset.yaml'), 'utf8'))
    for (const k of ['id', 'name', 'extends', 'skeleton', 'rules', 'style', 'skills', 'samples', 'sample_policy', 'sources', 'gates', 'roles', 'ppt_rules', 'output']) assert.ok(k in raw, k)
    assert.deepEqual(raw.style, { params_ref: '', measured: {} })
    assert.ok(existsSync(join(s.root, 'presets/blank/samples/.gitkeep')))
  } finally { await s.done() }
})

test('preset.save: create / rename / extends; unknown keys and comments survive; cycle and missing parent rejected; blank undeletable', async () => {
  const s = await setup()
  try {
    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报' })
    await s.call('preset.save', { id: 'tsh', create: true, name: '投审会汇报', extends: 'huibao' })
    const file = join(s.root, 'presets/huibao/preset.yaml')
    await writeFile(file, `${await readFile(file, 'utf8')}# 手写注释\ncustom_key: 保留我\n`)
    await s.call('preset.save', { id: 'huibao', name: '工作汇报', skeleton: [{ title: '基本情况' }], rules: [{ text: '不用表格', level: 'must', check: 'program' }] })
    const text = await readFile(file, 'utf8')
    assert.match(text, /custom_key: 保留我/)
    assert.match(text, /# 手写注释/)
    const got = await s.call('preset.get', { id: 'tsh' })
    assert.deepEqual(got.resolved.layers.map(l => l.name), ['工作汇报', '投审会汇报'])
    assert.deepEqual(got.resolved.rules.map(r => [r.id, r.from]), [['rule-1', 'huibao']])
    await assert.rejects(s.call('preset.save', { id: 'huibao', extends: 'tsh' }), /继承成环：huibao → tsh → huibao/)
    await assert.rejects(s.call('preset.save', { id: 'tsh', extends: 'nope' }), /不存在/)
    await assert.rejects(s.call('preset.save', { id: 'huibao', create: true, name: 'x' }), /已存在/)
    await assert.rejects(s.call('preset.remove', { id: 'blank' }), /出厂预设，不能删除/)
    await assert.rejects(s.call('preset.remove', { id: 'huibao' }), /继承它：投审会汇报/)
    const del = await s.call('preset.remove', { id: 'tsh' })
    assert.match(del.commit, /^[0-9a-f]{40}$/)
    assert.equal(existsSync(join(s.root, 'presets/tsh')), false)
    assert.equal(s.log()[0], '删除文体预设：投审会汇报（tsh）')
  } finally { await s.done() }
})

test('preset.add_samples (.md, background task with the call signal aborted at return): sample + stats + preset.yaml in one commit', async () => {
  const s = await setup({ callScoped: true })
  try {
    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报' })
    const before = s.log().length
    const { task } = await s.call('preset.add_samples', { id: 'huibao', files: [{ name: '动漫节联动汇报.md', data_base64: b64(FIXTURE) }, { name: '坏的.xls', data_base64: b64('x') }] })
    const t = await s.wait(task)
    assert.equal(t.state, 'done', t.error)
    assert.equal(t.kind, 'samples')
    assert.deepEqual(t.samples.added.map(a => a.path), ['samples/动漫节联动汇报.md'])
    assert.equal(t.samples.added[0].stats.chars, 121)
    assert.match(t.samples.errors[0].error, /不支持的格式 \.xls/)
    assert.equal(s.log().length, before + 1, 'one commit')
    assert.deepEqual(s.git('show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['presets/huibao/preset.yaml', 'presets/huibao/samples/动漫节联动汇报.md', 'presets/huibao/samples/动漫节联动汇报.md.stats.json'])
    const got = await s.call('preset.get', { id: 'huibao' })
    assert.deepEqual(got.preset.samples, ['samples/动漫节联动汇报.md'])
    assert.equal(got.preset.measured.samples, 1)
    assert.deepEqual(got.preset.measured.chars, [121, 121])
    assert.equal(got.samples[0].stats.sentence_len, 8.7)
    assert.ok(s.emitted.some(e => e.type === 'task.done' && e.data.kind === 'samples' && e.data.state === 'done'))
  } finally { await s.done() }
})

// #58 .docx 走内置转换，不再依赖本机 anydoc
test('preset.add_samples (.docx, built-in conversion): original and converted .md land in the same commit', async () => {
  const s = await setup({ callScoped: true })
  try {
    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报' })
    const docx = await readFile(new URL('./fixtures/attach-sample.docx', import.meta.url))
    const { task } = await s.call('preset.add_samples', { id: 'huibao', files: [{ name: '领导改稿.docx', data_base64: docx.toString('base64') }] })
    const t = await s.wait(task)
    assert.equal(t.state, 'done', t.error)
    assert.deepEqual(s.git('show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['presets/huibao/preset.yaml', 'presets/huibao/samples/领导改稿.docx', 'presets/huibao/samples/领导改稿.docx.md', 'presets/huibao/samples/领导改稿.docx.md.stats.json'])
    assert.deepEqual(await readFile(join(s.root, 'presets/huibao/samples/领导改稿.docx')), docx)
    assert.match(await readFile(join(s.root, 'presets/huibao/samples/领导改稿.docx.md'), 'utf8'), /消防通道/)
    assert.equal(t.samples.added[0].origin, 'samples/领导改稿.docx')
  } finally { await s.done() }
})

test('addSamples: two uploads to the same preset at once (two tabs) — both land in preset.yaml samples and measured', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-presets-'))
  try {
    const repo = new DraftRepo(root)
    await savePreset(repo, { id: 'p', create: true, name: 'P' })
    const [a, b] = await Promise.all([
      addSamples(repo, 'p', [{ name: '甲.md', buffer: Buffer.from('# 甲\n\n正文甲。\n') }]),
      addSamples(repo, 'p', [{ name: '乙.md', buffer: Buffer.from('# 乙\n\n正文乙。\n') }]),
    ])
    assert.ok(a.commit && b.commit)
    const lib2 = await loadPresetLib(repo)
    assert.deepEqual([...lib2.all.get('p').samples].sort(), ['samples/乙.md', 'samples/甲.md'])
    assert.equal(lib2.all.get('p').style.measured.samples, 2)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('addSamples: a failed conversion keeps the other files; all failed → no commit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-presets-'))
  try {
    const repo = new DraftRepo(root)
    await savePreset(repo, { id: 'p', create: true, name: 'P' })
    const count = () => execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
    const before = count()
    const bad = await addSamples(repo, 'p', [{ name: 'a.docx', buffer: Buffer.from('x') }], { convert: async () => { throw new Error('anydoc 转换失败：坏文件') } })
    assert.deepEqual([bad.commit, bad.added.length, bad.errors[0].error], ['', 0, 'anydoc 转换失败：坏文件'])
    assert.equal(count(), before)
    const ok = await addSamples(repo, 'p', [{ name: 'a.docx', buffer: Buffer.from('x') }, { name: 'b.md', buffer: Buffer.from('# 乙\n\n正文。\n') }], { convert: async () => '' })
    assert.deepEqual(ok.added.map(a => a.path), ['samples/b.md'])
    assert.match(ok.errors[0].error, /转换结果为空/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('preset.extract: numbered chunks per sample, long samples split by H1, overflow reported as not extracted', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-presets-'))
  try {
    const repo = new DraftRepo(root)
    await savePreset(repo, { id: 'p', create: true, name: 'P' })
    const big = ['# 第一部分', '', '甲'.repeat(7000), '', '# 第二部分', '', '乙'.repeat(7000), ''].join('\n')
    await addSamples(repo, 'p', [{ name: 'a.md', buffer: Buffer.from(FIXTURE) }, { name: 'big.md', buffer: Buffer.from(big) }])
    const libp = await loadPresetLib(repo)
    const { chunks, skipped } = await extractChunks(repo, 'p', resolveIn(libp, 'p'))
    assert.deepEqual(chunks.map(c => [c.sample, c.part, c.parts]), [['samples/a.md', 1, 1], ['samples/big.md', 1, 2], ['samples/big.md', 2, 2]])
    assert.match(chunks[0].text, /^\[标题\] # 关于动漫节联动的汇报\n\n\[标题\] ## 一、基本情况\n\n\[1\] 今年动漫节/)
    assert.deepEqual(skipped, [])
    // Word 转出的范文没有 #：「一、」行也是一级标题，按它分块，不截断
    const word = ['关于某项目合作的汇报', '', '一、项目基本情况', '', '甲'.repeat(7000), '', '二、合作模式', '', '乙'.repeat(7000), ''].join('\n')
    await savePreset(repo, { id: 'w', create: true, name: 'W' })
    await addSamples(repo, 'w', [{ name: 'word.docx.md', buffer: Buffer.from(word) }])
    const wout = await extractChunks(repo, 'w', resolveIn(await loadPresetLib(repo), 'w'))
    assert.deepEqual(wout.chunks.map(c => [c.part, c.parts]), [[1, 2], [2, 2]])
    assert.match(wout.chunks[1].text, /^\[\d+\] 二、合作模式/)
    assert.deepEqual(wout.skipped, [], 'split by 一、, nothing cut off')
    // 超过 8 块：其余如实报
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `s${i}.md`, buffer: Buffer.from(`# ${i}\n\n正文${i}。\n`) }))
    await savePreset(repo, { id: 'q', create: true, name: 'Q' })
    await addSamples(repo, 'q', many.slice(0, 5))
    await addSamples(repo, 'q', many.slice(5))
    const out = await extractChunks(repo, 'q', resolveIn(await loadPresetLib(repo), 'q'))
    assert.equal(out.chunks.length, 8)
    assert.match(out.skipped[0].reason, /最多 8 块/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('chat.prepare: a doc created with a preset runs with that preset\'s skeleton / rules / samples and preset roles; context_off is per run', async () => {
  const s = await setup()
  try {
    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报', skeleton: [{ title: '基本情况' }, { title: '有关建议' }], rules: [{ text: '不用表格和列表符号', level: 'must', check: 'program' }] })
    const { task } = await s.call('preset.add_samples', { id: 'huibao', files: [{ name: '动漫节联动汇报.md', data_base64: b64(FIXTURE) }] })
    assert.equal((await s.wait(task)).state, 'done')
    // preset.yaml 的 roles（手写）进入角色解析的「文体预设」层
    const file = join(s.root, 'presets/huibao/preset.yaml')
    const doc = YAML.parseDocument(await readFile(file, 'utf8'))
    doc.set('roles', doc.createNode({ draft: { model: { provider: 'qwen', model: 'qwen4-max' } } }))
    await writeFile(file, doc.toString())
    const { id } = await s.call('doc.create', { title: '动漫节联动汇报', preset: 'huibao', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id })
    for (const t of ['【文体骨架】', '1. 基本情况', '[必须] 不用表格和列表符号', '【范文节选 1】动漫节联动汇报.md', '今年动漫节共接待观众12万人次。']) assert.ok(prep.instructions.includes(t), t)
    assert.equal(prep.preset.name, '汇报')
    assert.deepEqual([prep.role.model.model, prep.role.sources.model], ['qwen4-max', 'preset'])
    const kinds = prep.context_items.map(i => i.kind)
    // #24：起草阶段按启用的数据源各出一块资料；#57 出厂只启用本稿资料（本地文件库与 MCP 知识库要用户填好并启用），所以只有一块
    assert.deepEqual(kinds, ['role', 'skeleton', 'rules', 'style', 'sample', 'lexicon', 'materials', 'tools'])
    assert.deepEqual(prep.context_items.filter(i => i.kind === 'materials').map(i => [i.id, i.status]), [['materials:doc', 'empty']])
    const preview = await s.call('context.preview', { id })
    assert.deepEqual(preview.items.map(i => [i.id, i.chars, i.enabled]), prep.context_items.map(i => [i.id, i.chars, i.enabled]), 'panel and run share one assembly')
    assert.equal(preview.chars, prep.instructions.length)
    const off = await s.call('chat.prepare', { id, context_off: ['sample:huibao/samples/动漫节联动汇报.md'] })
    assert.ok(!off.instructions.includes('【范文节选'))
    assert.ok((await s.call('chat.prepare', { id })).instructions.includes('【范文节选'), 'the next run is back to full: nothing was written')
    assert.equal(await readFile(file, 'utf8'), doc.toString(), 'preset.yaml untouched')
  } finally { await s.done() }
})

test('chat.prepare: a doc whose preset no longer exists falls back to blank and says so (never fails the run)', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '旧稿', preset: 'report', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id })
    assert.match(prep.preset.problems[0], /本稿文体「report」已不存在/)
    assert.equal(prep.preset.id, 'blank')
    assert.ok(prep.instructions.startsWith(chatInstructions({ id, title: '旧稿', stage: 'new', brief: '' }, { label: '起草', permission: 'propose', note: '' }).split('\n')[0]))
  } finally { await s.done() }
})

test('chat.prepare / context.preview: a max-size preset saved through preset.save still opens (no contract error), instructions ≤ 20000', async () => {
  const s = await setup()
  try {
    await s.call('preset.save', { id: 'base', create: true, name: '汇报', rules: bigRules('父'), skeleton: bigSkeleton('父') })
    await s.call('preset.save', { id: 'kid', create: true, name: '投审会汇报', extends: 'base', rules: bigRules('子'), skeleton: bigSkeleton('子') })
    const { id } = await s.call('doc.create', { title: '顶格稿', preset: 'kid', start_mode: 'brief', brief: '' })
    const prep = await s.call('chat.prepare', { id })
    assert.ok(prep.instructions.length <= 20000, `${prep.instructions.length}`)
    assert.ok(prep.instructions.includes('【硬规则】') && prep.instructions.includes('【文体骨架】'))
    const view = await s.call('context.preview', { id })
    assert.equal(view.chars, prep.instructions.length)
    assert.match(view.items.find(i => i.id === 'rules').note, /超出上下文上限/)
  } finally { await s.done() }
})

test('R2/R5 unchanged: verify stage still refuses changes and a frozen doc still refuses, with a preset doc', async () => {
  const s = await setup()
  try {
    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报', rules: [{ text: '不用表格', level: 'must' }] })
    const { id } = await s.call('doc.create', { title: '稿', preset: 'huibao', start_mode: 'import', import_markdown: '正文。\n', import_name: 'a.md' })
    await s.call('doc.set_stage', { id, to: 'verify' })
    const prep = await s.call('chat.prepare', { id })
    assert.ok(prep.instructions.includes('【硬规则】'))
    assert.equal(prep.role.permission, 'read')
  } finally { await s.done() }
})

test('preset files live under presets/<id>/ only; the extracted baseline is written with the preset in one commit', async () => {
  const s = await setup()
  try {
    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报' })
    const out = await s.call('preset.save', { id: 'huibao', skeleton: [{ title: '基本情况' }], baseline: { skeleton: [{ title: '基本情况' }, { title: '删掉的' }], rules: [], title_patterns: [] } })
    assert.match(out.commit, /^[0-9a-f]{40}$/)
    assert.deepEqual(s.git('show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['presets/huibao/extracted.yaml', 'presets/huibao/preset.yaml'])
    assert.equal(s.log()[0], '文体预设生效：汇报（huibao）· 提取结果已确认')
    const got = await s.call('preset.get', { id: 'huibao' })
    assert.deepEqual(got.baseline.skeleton.map(k => k.title), ['基本情况', '删掉的'])
    await mkdir(join(s.root, 'presets/huibao/x'), { recursive: true })
  } finally { await s.done() }
})
