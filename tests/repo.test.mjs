import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { DraftRepo, DeskError, resolveRoot } from '../src/server/repo.mjs'
import { sha256, paragraphs, numbered, locate, locateInRound, applyItem, slugify } from '../src/server/text.mjs'

const tmpRepo = async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd-repo-'))
  return { root, repo: new DraftRepo(root), done: () => rm(root, { recursive: true, force: true }) }
}
const commits = root => Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: root }).toString().trim())
const lastMsg = root => execFileSync('git', ['log', '-1', '--format=%s'], { cwd: root }).toString().trim()

const SAMPLE = '# 关于动漫节联动的汇报\n\n我们结合了双方各自的资源情况，打算按三步推进。\n\n第二段写观展人次 118 万。\n'

test('text helpers: paragraphs, numbering, locate and apply', () => {
  const ps = paragraphs(SAMPLE)
  assert.equal(ps.length, 3)
  assert.equal(ps[1].text, '我们结合了双方各自的资源情况，打算按三步推进。')
  assert.deepEqual(ps.map(p => [p.n, p.heading]), [[0, true], [1, false], [2, false]])
  assert.match(numbered(SAMPLE), /^\[标题\] # 关于[^\n]*\n\n\[1\] 我们结合/)
  assert.deepEqual(locate(SAMPLE, '不存在的片段', 1), { error: 'anchor_not_found' })
  const twice = 'A 段落。\n\nA 段落。\n'
  assert.deepEqual(locate(twice, 'A 段落', 0), { error: 'anchor_ambiguous' })
  assert.equal(locate(twice, 'A 段落', 2).index, twice.lastIndexOf('A 段落'))
  assert.equal(applyItem(SAMPLE, { quote: '我们结合了双方各自的资源情况，打算', after: '结合双方资源，拟', para: 1 }).body.includes('结合双方资源，拟按三步推进。'), true)
  assert.equal(applyItem('', { quote: '', after: '初稿第一段。', para: 0 }).body, '初稿第一段。\n')
  assert.equal(slugify('关于/动漫节:联动?'), '关于-动漫节-联动')
  assert.equal(resolveRoot('~/x').endsWith('/x'), true)
})

test('create initialises the git repo, layout and first commit', async () => {
  const { root, repo, done } = await tmpRepo()
  try {
    const { id, commit } = await repo.create({ title: '关于动漫节联动的汇报', preset: 'blank', start_mode: 'import', import_markdown: SAMPLE, import_name: '旧稿.md' })
    assert.match(id, /^\d{4}-\d{2}-\d{2}-关于动漫节联动的汇报$/)
    assert.match(commit, /^[0-9a-f]{40}$/)
    const dir = repo.dirOf(id)
    for (const sub of ['draft.md', 'meta.yaml', 'sources.yaml', 'changes', 'review', 'assets', 'origin', 'out']) assert.ok(existsSync(join(dir, sub)), sub)
    assert.equal(await readFile(join(dir, 'draft.md'), 'utf8'), SAMPLE)
    assert.deepEqual(await readdir(join(dir, 'origin')), ['.gitkeep', '旧稿.md'])
    const meta = YAML.parse(await readFile(join(dir, 'meta.yaml'), 'utf8'))
    assert.equal(meta.stage, 'draft')
    assert.equal(meta.body_hash, sha256(SAMPLE))
    assert.equal(commits(root), 2)
    assert.equal(lastMsg(root), '新建：关于动漫节联动的汇报')
    const again = await repo.create({ title: '关于动漫节联动的汇报', preset: 'blank', start_mode: 'brief', brief: '写一份汇报' })
    assert.equal(again.id, `${id}-2`)
    const list = await repo.list({ limit: 10 })
    assert.equal(list.items.length, 2)
    assert.equal(list.root, root)
    assert.equal((await repo.list({ stage: 'new', limit: 10 })).items[0].id, again.id)
    assert.equal((await repo.list({ limit: 1 })).next, '1')
  } finally { await done() }
})

test('propose → accept writes draft.md and commits; reject only records', async () => {
  const { root, repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '汇报', preset: 'blank', start_mode: 'import', import_markdown: SAMPLE })
    const { body_hash } = await repo.get(id)
    const before = commits(root)
    const res = await repo.propose(id, { base_hash: body_hash, by: 'assistant:test-model', items: [
      { para: 2, quote: '我们结合了双方各自的资源情况，打算', after: '结合双方资源，拟', reason: '去第一人称' },
      { para: 3, quote: '第二段写', after: '据统计，', reason: '口径' },
      { para: 0, quote: '', after: '特此报告。', reason: '补结尾' },
    ] })
    assert.deepEqual([res.round, res.count], [1, 3])
    assert.equal(commits(root), before + 1)
    assert.equal(await readFile(join(repo.dirOf(id), 'draft.md'), 'utf8'), SAMPLE, 'proposal must not touch the body')
    const round = YAML.parse(await readFile(join(repo.dirOf(id), 'changes', '001.yaml'), 'utf8'))
    assert.equal(round.by, 'assistant:test-model')
    assert.equal(round.items[0].status, 'pending')

    const acc = await repo.decide(id, 1, ['c1', 'c3'], 'accept')
    assert.ok(acc.body.includes('结合双方资源，拟按三步推进。'))
    assert.ok(acc.body.trimEnd().endsWith('特此报告。'))
    assert.equal(await readFile(join(repo.dirOf(id), 'draft.md'), 'utf8'), acc.body)
    assert.equal(lastMsg(root), '接受修改：汇报 第 1 轮 c1,c3')
    assert.match(acc.commit, /^[0-9a-f]{40}$/)
    const rej = await repo.decide(id, 1, ['c2'], 'reject')
    assert.equal(rej.items[0].status, 'rejected')
    assert.equal(rej.body, acc.body)
    const doc = await repo.get(id)
    assert.equal(doc.pending_changes.length, 0)
    assert.equal(doc.body_hash, sha256(acc.body))
    const hist = await repo.history(id)
    assert.ok(hist.versions.length >= 4)
    assert.equal(hist.versions[0].note, '拒绝修改：汇报 第 1 轮 c2')
  } finally { await done() }
})

test('propose rejects stale base, missing anchors and forbidden stages without writing', async () => {
  const { root, repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '汇报', preset: 'blank', start_mode: 'import', import_markdown: SAMPLE })
    const { body_hash } = await repo.get(id)
    const n = commits(root)
    assert.equal((await repo.propose(id, { base_hash: 'x'.repeat(64), items: [{ para: 1, quote: '汇报', after: '报告', reason: 'r' }] })).error, 'stale_base')
    assert.equal((await repo.propose(id, { base_hash: body_hash, items: [{ para: 1, quote: '没有这句话', after: 'x', reason: 'r' }] })).error, 'anchor_not_found')
    assert.equal(commits(root), n)
    await repo.setStage(id, 'verify')
    const v = await repo.propose(id, { base_hash: body_hash, items: [{ para: 1, quote: '汇报', after: '报告', reason: 'r' }] })
    assert.equal(v.error, 'stage_forbidden')
    await repo.setStage(id, 'polish')
    assert.equal((await repo.propose(id, { base_hash: body_hash, items: [{ para: 1, quote: '汇报', after: '报告', reason: 'r' }] })).round, 1)
    await repo.freeze(id)
    assert.equal((await repo.propose(id, { base_hash: body_hash, items: [{ para: 1, quote: '汇报', after: '报告', reason: 'r' }] })).error, 'stage_forbidden')
    await assert.rejects(repo.save(id, 'x', body_hash), err => err instanceof DeskError && err.code === 'frozen')
    await assert.rejects(repo.decide(id, 1, ['c1'], 'accept'), /frozen/)
    await assert.rejects(repo.setStage(id, 'draft'), /frozen/)
    const meta = (await repo.get(id)).meta
    assert.equal(meta.stage, 'frozen')
    assert.match(meta.frozen_commit, /^[0-9a-f]{40}$/)
  } finally { await done() }
})

test('save: conflict, unchanged, saved with commit, stage reset and stale marking', async () => {
  const { root, repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '汇报', preset: 'blank', start_mode: 'import', import_markdown: SAMPLE })
    const { body_hash } = await repo.get(id)
    await repo.propose(id, { base_hash: body_hash, items: [{ para: 3, quote: '118 万', after: '118万人次', reason: '口径' }] })
    assert.equal((await repo.save(id, 'new', 'bad')).status, 'conflict')
    assert.equal((await repo.save(id, SAMPLE, body_hash)).status, 'unchanged')
    await repo.setStage(id, 'verify')
    const edited = SAMPLE.replace('118 万', '120 万')
    const n = commits(root)
    const res = await repo.save(id, edited, body_hash)
    assert.equal(res.status, 'saved')
    assert.equal(res.stage, 'draft', 'body change in verify returns to draft')
    assert.equal(res.stale_items, 1)
    assert.equal(commits(root), n + 1)
    assert.equal(lastMsg(root), '保存：汇报')
    const rounds = await repo.rounds(id)
    assert.equal(rounds[0].items[0].status, 'stale')
  } finally { await done() }
})

test('accept marks an item stale instead of guessing when the quote is gone', async () => {
  const { repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '汇报', preset: 'blank', start_mode: 'import', import_markdown: SAMPLE })
    const { body_hash } = await repo.get(id)
    await repo.propose(id, { base_hash: body_hash, items: [
      { para: 2, quote: '打算按三步推进', after: '拟分三步推进', reason: 'a' },
      { para: 2, quote: '按三步', after: '分两步', reason: 'b' },
    ] })
    const res = await repo.decide(id, 1, ['c1', 'c2'], 'accept')
    assert.deepEqual(res.items.map(i => i.status), ['accepted', 'stale'])
    assert.ok(res.body.includes('拟分三步推进'))
  } finally { await done() }
})

test('repo is re-initialised when the root is deleted while running', async () => {
  const { root, repo, done } = await tmpRepo()
  try {
    await repo.create({ title: '第一篇', preset: 'blank', start_mode: 'brief', brief: 'x' })
    await rm(root, { recursive: true, force: true })
    const { id } = await repo.create({ title: '第二篇', preset: 'blank', start_mode: 'brief', brief: 'y' })
    assert.ok(existsSync(join(root, '.git')))
    assert.equal((await repo.list({ limit: 10 })).items.map(i => i.id).join(), id)
  } finally { await done() }
})

test('concurrent calls after the root is deleted share one git init', async () => {
  const { root, repo, done } = await tmpRepo()
  try {
    await repo.ensure()
    await rm(root, { recursive: true, force: true })
    const results = await Promise.allSettled([repo.list({ limit: 5 }), repo.list({ limit: 5 }), repo.list({ limit: 5 }), repo.list({ limit: 5 })])
    assert.deepEqual(results.map(r => r.status), ['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled'], JSON.stringify(results.map(r => String(r.reason || '').slice(0, 200))))
    assert.equal(commits(root), 1)
  } finally { await done() }
})

test('search finds text across drafts; invalid ids are refused', async () => {
  const { repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '汇报', preset: 'blank', start_mode: 'import', import_markdown: SAMPLE })
    const hits = await repo.search('118 万', 5)
    assert.equal(hits[0].doc_id, id)
    assert.match(hits[0].snippet, /118 万/)
    assert.throws(() => repo.dirOf('../etc'), /invalid_input/)
    await assert.rejects(repo.get('2026-01-01-不存在'), /not_found/)
  } finally { await done() }
})

// Review repro (#2): body 甲/乙/乙; c1 turns 甲 into 甲+a new paragraph, c2 targets the LAST 乙 (para 3).
// The old code re-read para=3 against the new body (where paragraph 3 is now the first 乙) and edited the wrong one.
const DUP = '甲\n\n乙\n\n乙\n'
const DUP_ITEMS = [
  { para: 1, quote: '甲', after: '甲\n\n新增', reason: '加一段' },
  { para: 3, quote: '乙', after: '丙', reason: '改最后一个乙' },
]

test('duplicate quote: accepting one by one maps c2 to the paragraph it was proposed for', async () => {
  const { repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '重复片段', preset: 'blank', start_mode: 'import', import_markdown: DUP })
    await repo.propose(id, { base_hash: (await repo.get(id)).body_hash, items: DUP_ITEMS })
    await repo.decide(id, 1, ['c1'], 'accept')
    const doc = await repo.get(id)
    assert.equal(doc.pending_changes[0].items[1].status, 'pending', 'c2 is still exactly locatable after c1')
    const res = await repo.decide(id, 1, ['c2'], 'accept')
    assert.deepEqual(res.items.map(i => i.status), ['accepted'])
    assert.equal(res.body, '甲\n\n新增\n\n乙\n\n丙\n')
  } finally { await done() }
})

test('duplicate quote: accepting both in one call gives the same body', async () => {
  const { repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '重复片段', preset: 'blank', start_mode: 'import', import_markdown: DUP })
    await repo.propose(id, { base_hash: (await repo.get(id)).body_hash, items: DUP_ITEMS })
    const res = await repo.decide(id, 1, ['c1', 'c2'], 'accept')
    assert.deepEqual(res.items.map(i => i.status), ['accepted', 'accepted'])
    assert.equal(res.body, '甲\n\n新增\n\n乙\n\n丙\n')
    const res2 = await (async () => {
      const t = await tmpRepo()
      try {
        const { id: id2 } = await t.repo.create({ title: '逆序', preset: 'blank', start_mode: 'import', import_markdown: DUP })
        await t.repo.propose(id2, { base_hash: (await t.repo.get(id2)).body_hash, items: DUP_ITEMS })
        return await t.repo.decide(id2, 1, ['c2', 'c1'], 'accept')
      } finally { await t.done() }
    })()
    assert.equal(res2.body, '甲\n\n新增\n\n乙\n\n丙\n', 'order of acceptance does not matter')
  } finally { await done() }
})

test('duplicate quote after a manual save is marked stale instead of guessed', async () => {
  const { repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '重复片段', preset: 'blank', start_mode: 'import', import_markdown: DUP })
    const { body_hash } = await repo.get(id)
    await repo.propose(id, { base_hash: body_hash, items: [{ para: 3, quote: '乙', after: '丙', reason: 'r' }] })
    // A hand edit inserts a paragraph above: para 3 now points at the first 乙 and the base no longer maps.
    const saved = await repo.save(id, '前言\n\n甲\n\n乙\n\n乙\n', body_hash)
    assert.equal(saved.stale_items, 1)
    assert.equal((await repo.rounds(id))[0].items[0].status, 'stale')
    assert.equal((await repo.get(id)).body, '前言\n\n甲\n\n乙\n\n乙\n')
  } finally { await done() }
})

test('a later round accepted first does not let an earlier round guess with stale para', async () => {
  const { repo, done } = await tmpRepo()
  try {
    const { id } = await repo.create({ title: '两轮', preset: 'blank', start_mode: 'import', import_markdown: DUP })
    const h0 = (await repo.get(id)).body_hash
    await repo.propose(id, { base_hash: h0, items: [{ para: 3, quote: '乙', after: '丙', reason: 'r1' }] })
    await repo.propose(id, { base_hash: h0, items: [{ para: 1, quote: '甲', after: '序\n\n甲', reason: 'r2' }] })
    const r2 = await repo.decide(id, 2, ['c1'], 'accept')
    assert.equal(r2.body, '序\n\n甲\n\n乙\n\n乙\n')
    // Round 1 was proposed against h0; the body is no longer h0 + round-1 edits, and 乙 is ambiguous.
    assert.equal((await repo.rounds(id))[0].items[0].status, 'stale')
  } finally { await done() }
})

test('locateInRound: exact mapping, overlap and fallback without a base', () => {
  const after = '甲\n\n新增\n\n乙\n\n乙\n'
  const accepted = [{ ...DUP_ITEMS[0], status: 'accepted' }]
  assert.deepEqual(locateInRound({ base: DUP, body: after, accepted, item: DUP_ITEMS[1] }), { index: after.lastIndexOf('乙') })
  assert.deepEqual(locateInRound({ base: null, body: after, accepted, item: DUP_ITEMS[1] }), { error: 'anchor_ambiguous' })
  assert.deepEqual(locateInRound({ base: DUP, body: '甲\n\n乙\n\n乙\n\n乙\n', accepted: [], item: { para: 1, quote: '乙', after: 'x' } }), { error: 'anchor_ambiguous' }, 'body is not base: unique quotes only')
  const overlap = locateInRound({ base: DUP, body: after, accepted, item: { para: 1, quote: '甲', after: 'x' } })
  assert.deepEqual(overlap, { error: 'anchor_not_found' }, 'span already rewritten by an accepted item')
})

test('para skips headings: para 1 is the first body paragraph under a title', async () => {
  const body = '# 关于乙的报告\n\n乙一。\n\n乙二。\n'
  assert.equal(locate(body, '乙', 1).index, body.indexOf('乙一'))
  assert.equal(locate(body, '乙', 2).index, body.indexOf('乙二'))
  assert.deepEqual(locate(body, '乙', 0), { error: 'anchor_ambiguous' }, 'headings are not addressable by para')
})
