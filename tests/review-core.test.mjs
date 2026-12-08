// #25 第 6 期纯逻辑：自动校验（数字 / 专名 / 文体规则）、润色拦截、对照、规则候选、闸门判定、核实指令封顶。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cnToNumber, numbersIn, checkNumbers, checkNames, checkStyle, runChecks, polishGuard, matchSources, diffBlocks,
  similarity, duplicateHints, ruleCandidate, checkerFor, ledgerNumber, termBefore, numbersAfter, sourceNumber,
} from '../src/server/check-core.mjs'
import { gateView, missingGates, missingText, verifyInstructions, REVIEW_MARK, ledgerFileOf, normalizeReview } from '../src/server/review.mjs'
import { INSTRUCTIONS_MAX } from '../src/server/preset-core.mjs'

test('cnToNumber: 中文数字按值换算（个十百千万亿、零、两、年份逐位）；没有数字字的「数万」不是确数', () => {
  const cases = { 六: 6, 十: 10, 十二: 12, 二十: 20, 一百零五: 105, 两千: 2000, 三万: 30000, 十二万: 120000, 三亿五千万: 350000000, 二〇二六: 2026, 一千零十: 1010 }
  for (const [k, v] of Object.entries(cases)) assert.equal(cnToNumber(k), v, k)
  assert.equal(cnToNumber('万'), null)
  assert.equal(cnToNumber('数'), null)
})

test('numbersIn: 阿拉伯（千分位、小数、万/亿倍数、单位）与汉字数字（必须带单位）；「第三」「统一」不算', () => {
  const got = numbersIn('观展人次达118万，共设六个展馆，投入1,350.50万元，占比15%，第三届，统一部署，数万人参加')
  assert.deepEqual(got.map(n => [n.raw, n.value, n.unit, n.form]), [
    ['118万', 1180000, '', 'arabic'], ['六个', 6, '个', 'chinese'], ['1,350.50万元', 13505000, '元', 'arabic'], ['15%', 15, '%', 'arabic'],
  ])
})

test('termBefore / numbersAfter / sourceNumber：名目取数字前的汉字（剥掉「达」等虚词），数字在名目前（6 个展馆）或后（人次达 118 万）', () => {
  const t = '今年观展人次达128万'
  assert.equal(termBefore(t, t.indexOf('128')), '今年观展人次')
  assert.deepEqual(numbersAfter('共设6个展馆', '展馆').map(h => h.num.raw), ['6个'])
  assert.deepEqual(numbersAfter('观展人次达118万，同比增长两成', '观展人次').map(h => h.num.raw), ['118万'], '只到分句末，不跨到「两成」')
  assert.equal(sourceNumber('观展人次118万', '今年观展人次').term, '观展人次', '后缀从长到短，至少 4 字')
  assert.equal(sourceNumber('参展人次5万', '今年观展人次'), null, '「展人次」不足 4 字不当名目')
  assert.equal(sourceNumber('2025 年观展人次 118 万', '今年观展人次').num.raw, '118 万', '名目前不带单位的数字（年份）不算')
  assert.equal(sourceNumber('动漫节观展人次 118 万', '今年动漫节观展人次').term, '观展人次', '显示名取同一处最短的后缀，不出现「漫节观展人次」这种半截词')
})

const LEDGER = [{ key: '观展人次', value: '118', unit: '万人次', source_ref: '2025 年度总结第 3 段', note: '' }, { key: '展馆', value: '6', unit: '个', source_ref: '场馆手册', note: '' }]

test('数字一致性：对台账不一致报 error（带段号、原文、依据）；单位不同也报；值相同写法不同报 info，不静默放过', () => {
  const body = '# 标题\n\n今年观展人次达128万。\n\n共设六个展馆。\n\n观展人次达118万人次。\n\n展馆共6个，另有展馆3处。'
  const issues = checkNumbers(body, { ledger: LEDGER, ledgerFile: 'ledger/common.yaml' })
  const view = issues.map(i => [i.level, i.para, i.message])
  assert.deepEqual(view, [
    ['error', 1, '「观展人次」写的是「128万」，台账记的是「118万人次」，数字不一致'],
    ['info', 2, '「展馆」的「六个」与台账「6个」数值一致、写法不同，按文体统一写法'],
    ['error', 4, '「展馆」写的是「3处」，台账记的是「6个」，单位对不上'],
  ])
  assert.match(issues[0].quote, /今年观展人次达128万/)
  assert.match(issues[0].basis, /台账 ledger\/common\.yaml ·「观展人次」118万人次（出处：2025 年度总结第 3 段）/)
})

test('数字一致性：对来源清单——同名目数字不同报 error 并给出来源编号与原文；相同不报', () => {
  const body = '今年观展人次达128万。\n\n展商数量达到520家。'
  const sources = [{ id: 's1', ref: 'a.md · 第 2 行', quote: '2025 年观展人次 118 万，展商 520 家' }, { id: 's2', ref: 'b.md', quote: '展商数量达到520家' }]
  const issues = checkNumbers(body, { sources })
  assert.equal(issues.length, 1)
  assert.deepEqual([issues[0].level, issues[0].para], ['error', 1])
  assert.match(issues[0].message, /来源 s1 里是「118 万」/)
  assert.match(issues[0].basis, /^来源 s1〔a\.md · 第 2 行〕/)
})

test('专名口径：同组出现两种写法时标少数写法每一处；口径库全称优先；自动识别「××有限公司」与「××公司」', () => {
  const body = '我司负责主场馆。\n\n我司另负责票务，本公司负责安保。\n\n东湖大会展中心有限公司为承办方，东湖大会展中心公司负责场地。\n\n大会展中心位于西岭，东湖大会展中心为主场馆。'
  const issues = checkNames(body, { lexicon: [{ name: '东湖大会展中心', aliases: ['大会展中心'] }] })
  const view = issues.map(i => [i.para, i.quote.slice(0, 12), i.basis])
  assert.deepEqual(view, [
    [4, '大会展中心位于西岭，东湖', '口径库：东湖大会展中心'],
    [2, '我司另负责票务，本公司负', '内置口径：本单位自称'],
    [3, '东湖大会展中心有限公司为', '自动识别：同一主干的「有限公司」与「公司」'],
  ])
  assert.match(issues[1].message, /「本公司」与「我司」是同一自称的不同写法（全文 「我司」2 处、「本公司」1 处）/)
  assert.equal(checkNames('我司负责。我司另负责。').length, 0, '只有一种写法不报')
})

test('文体规则 check: program：五种检查器；must → error、should → warn；认不出的进 skipped 并写原因；check: model 的不跑', () => {
  const body = '# 一、总体情况\n\n我们共接待观众六万人次，其中两个展馆满员！\n\n总投入350万元，另投入12.50万元。\n\n- 第一项\n\n| a | b |\n|---|---|'
  const rules = [
    { id: 'r1', text: '不用表格和列表符号', level: 'must', check: 'program' },
    { id: 'r2', text: '数字用阿拉伯数字', level: 'should', check: 'program' },
    { id: 'r3', text: '金额统一用万元，保留两位小数', level: 'must', check: 'program' },
    { id: 'r4', text: '不用第一人称', level: 'must', check: 'program' },
    { id: 'r5', text: '不用感叹号', level: 'should', check: 'program' },
    { id: 'r6', text: '语气庄重', level: 'must', check: 'program' },
    { id: 'r7', text: '不用表格', level: 'must', check: 'model' },
  ]
  const { issues, skipped } = checkStyle(body, rules)
  const view = issues.map(i => [i.rule_id, i.level, i.para, i.message.split('，不合规则')[0]])
  assert.deepEqual(view, [
    ['r1', 'error', 3, '列表符号'], ['r1', 'error', 4, '表格行'], ['r1', 'error', 4, '表格行'],
    ['r2', 'warn', 1, '「六万人次」宜写作「60000 人次」'],
    ['r3', 'error', 2, '「350万元」应写成「350.00万元」'],
    ['r4', 'error', 1, '用了第一人称「我们」'],
    ['r5', 'warn', 1, '用了感叹号'],
  ])
  assert.deepEqual(skipped.map(x => x.rule_id), ['r6'])
  assert.match(skipped[0].reason, /程序认不出/)
  assert.equal(checkerFor('数字一律用阿拉伯数字'), 'arabic_numbers')
})

test('runChecks：编号 n/m/s，按段号排；有 error 不通过', () => {
  const r = runChecks('观展人次达128万。我司与本公司。', { ledger: LEDGER, rules: [] })
  assert.deepEqual([r.numbers[0].id, r.names[0].id, r.passed, r.counts.error, r.counts.warn], ['n1', 'm1', false, 1, 1])
  assert.equal(runChecks('观展人次达118万人次。', { ledger: LEDGER }).passed, true)
})

test('polishGuard：数字（值+单位）有变 → number_changed；专名出现次数有变 → name_changed；只改写法（六→6）不拦', () => {
  assert.deepEqual(polishGuard('观展人次118万', '观展人次128万'), { blocked_by: 'number_changed', reason: '数字有变：原文「118万」→ 修改后「128万」' })
  assert.equal(polishGuard('观展人次118万', '观展人次118万'), null)
  assert.equal(polishGuard('共设六个展馆', '共设 6 个展馆'), null)
  assert.equal(polishGuard('我司负责', '本公司负责').blocked_by, 'name_changed')
  assert.equal(polishGuard('大会展中心负责', '东湖大会展中心负责', { lexicon: [{ name: '东湖大会展中心', aliases: ['大会展中心'] }] }).blocked_by, 'name_changed')
  assert.equal(polishGuard('我们打算办展', '拟办展'), null)
})

test('matchSources：数字一致 number、冲突 conflict、原文重合 text；对不上的来源列 unmatched', () => {
  const body = '今年观展人次达128万。\n\n共设6个展馆。\n\n本届展会围绕数字文创产业链条展开招商。'
  const m = matchSources(body, [
    { id: 's1', ref: 'x', quote: '观展人次118万' }, { id: 's2', ref: 'y', quote: '共设六个展馆' },
    { id: 's3', ref: 'z', quote: '围绕数字文创产业链条展开招商工作' }, { id: 's4', ref: 'w', quote: '无关内容' },
  ])
  assert.deepEqual(m.rows.map(r => [r.para, r.source_id, r.match]), [[1, 's1', 'conflict'], [2, 's2', 'number'], [3, 's3', 'text']])
  assert.deepEqual(m.unmatched, ['s4'])
})

test('diffBlocks：按段对齐，删与增配成「改」，新增与删除照实记', () => {
  const d = diffBlocks('# T\n\na\n\nb\n\nc', '# T\n\na\n\nB\n\nc\n\nd')
  assert.deepEqual(d.blocks, [{ para: 2, kind: 'changed', before: 'b', after: 'B' }, { para: 4, kind: 'added', before: '', after: 'd' }])
  assert.deepEqual(diffBlocks('a\n\nb', 'a').blocks, [{ para: 1, kind: 'removed', before: 'b', after: '' }])
  assert.deepEqual(diffBlocks('a', 'a').stats, { changed: 0, added: 0, removed: 0 })
})

test('规则候选与重复提示：说明优先；短改动写成「用 A，不用 B」；与现有规则相似 ≥0.5 或包含即提示', () => {
  assert.equal(ruleCandidate({ before: '我们', after: '我单位' }), '用「我单位」，不用「我们」')
  assert.equal(ruleCandidate({ before: 'x', after: 'y', note: '称谓一律用全称' }), '称谓一律用全称')
  assert.match(ruleCandidate({ before: 'a'.repeat(40), after: 'b' }), /^参照领导改法/)
  const hints = duplicateHints('用「我单位」，不用「我们」', [{ id: 'r1', text: '不用「我们」，用「我单位」' }, { id: 'r2', text: '标题用黑体' }])
  assert.deepEqual(hints.map(h => h.rule_id), ['r1'])
  assert.ok(similarity('abc', 'xyz') < 0.5)
})

test('闸门判定：哈希相同 valid、不同 stale、没过 none；只拦文体标为 required 的闸，文案写明缺哪一道', () => {
  const meta = { gates: { verify: { passed_at: '2026-12-02T01:00:00Z', body_hash: 'h1' }, polish: { passed_at: null, body_hash: null }, check: { passed_at: '2026-12-02T01:00:00Z', body_hash: 'h0' } } }
  const v = gateView(meta, 'h1')
  assert.deepEqual([v.verify.state, v.polish.state, v.check.state], ['valid', 'none', 'stale'])
  assert.equal(gateView(meta, 'h2').verify.state, 'stale', '正文一变即作废')
  const req = { verify: true, polish: false, check: true }
  assert.deepEqual(missingGates('polish', gateView(meta, 'h2'), req), [{ gate: 'verify', state: 'stale' }])
  assert.deepEqual(missingGates('polish', v, req), [])
  assert.deepEqual(missingGates('polish', gateView(meta, 'h2'), { verify: false, polish: false, check: false }), [], 'optional 不拦')
  assert.deepEqual(missingGates('frozen', v, req), [{ gate: 'check', state: 'stale' }])
  assert.match(missingText('polish', [{ gate: 'verify', state: 'stale' }]), /还不能进入「润色」：核实闸门已作废（正文在通过之后改过），需重过/)
  assert.deepEqual(missingGates('verify', gateView({}, 'h'), { verify: true, polish: true, check: true }), [])
})

test('核实指令：只含正文、来源清单、台账、硬规则（must）；不含起稿要求；超长正文封顶 INSTRUCTIONS_MAX 并注明用读稿工具读', () => {
  const meta = { id: '2026-12-02-x', title: '汇报', brief: '起稿要求：写成三段' }
  const rules = [{ id: 'm1', text: '不用第一人称', level: 'must' }, { id: 's1', text: '多用短句', level: 'should' }]
  const small = verifyInstructions({ meta, body: '# 汇报\n\n观展人次118万。', bodyHash: 'abc', sources: [{ id: 's1', ref: 'a.md', quote: '观展人次118万' }], ledger: { file: 'ledger/common.yaml', items: LEDGER }, rules })
  for (const want of ['body_hash：abc', '[1] 观展人次118万。', 's1〔a.md〕观展人次118万', '观展人次：118万人次（出处：2025 年度总结第 3 段）', 'm1：不用第一人称', REVIEW_MARK.stale]) assert.ok(small.includes(want), want)
  for (const not of ['起稿要求', '多用短句', 'propose_changes 工具']) assert.ok(!small.includes(not), not)
  const big = verifyInstructions({ meta, body: Array.from({ length: 3000 }, (_, i) => `第${i}段内容比较长的一句话。`).join('\n\n'), bodyHash: 'h',
    sources: Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, ref: `r${i}`, quote: '来源原文'.repeat(20) })), ledger: { file: 'f', items: [] }, rules })
  assert.ok(big.length <= INSTRUCTIONS_MAX, String(big.length))
  assert.match(big, /完整正文用读稿工具读/)
  assert.match(big, /来源清单超出 4000 字，以下略/)
  assert.ok(big.includes('m1：不用第一人称'), '硬规则不因正文长被挤掉')
})

test('台账：数值读成一个数字（「118」+「万人次」）；文件按项目分，项目为空用 common', () => {
  assert.equal(ledgerNumber({ value: '118', unit: '万人次' }).value, 1180000)
  assert.equal(ledgerNumber({ value: '很多', unit: '' }), null)
  assert.equal(ledgerFileOf({ project: '' }), 'ledger/common.yaml')
  assert.equal(ledgerFileOf({ project: '动漫节 联动' }), 'ledger/动漫节-联动.yaml')
  assert.deepEqual(normalizeReview({ round: 2, issues: [{ issue: 'x', severity: 'bogus' }] }).issues[0], { id: 'v1', para: 0, quote: '', issue: 'x', basis: '', severity: 'medium', status: 'open', located: true })
})

test('专名口径（变异 V51）：口径库给了全称时以全称为准，哪怕简称出现得更多', () => {
  const body = '大会展中心负责主场馆。\n\n大会展中心另负责票务。\n\n东湖大会展中心负责安保。'
  const issues = checkNames(body, { lexicon: [{ name: '东湖大会展中心', aliases: ['大会展中心'] }] })
  assert.deepEqual(issues.map(i => i.para), [1, 2], '报的是两处简称，不是那一处全称')
  assert.match(issues[0].message, /「大会展中心」与「东湖大会展中心」是同一对象的不同写法/)
})
