// #21 角色与模型分工：roles.yaml 读写与校验、三层覆盖解析、本稿覆盖、chat.prepare 的 role/by、修改记 by、角色权限。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import YAML from 'yaml'
import { resolveRole, parseRolesYaml, checkRole, defaultRolesYaml, ROLE_IDS, roleForStage, builtinRole } from '../src/server/roles.mjs'

const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply, chatInstructions } = await import(entry)

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'gd-roles-'))
  const rpc = new Map(), tools = new Map()
  const ctx = {
    config: {}, log: { warn() {}, info() {} },
    extensions: {
      rpc: { register(name, fn) { rpc.set(name, fn); return () => rpc.delete(name) } },
      tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } },
    },
  }
  apply(ctx, { root })
  let n = 0
  const run = () => ({ identity: { userId: 1, profile: 'default' }, messages: { emit() {} }, host: { sessions: { create: async () => ({ session: { id: `sess-${++n}` } }), archive: async () => ({ ok: true }), get: async id => ({ session: { id, is_archived: 1 } }) } } })
  const call = (name, input) => rpc.get(name)(input, run())
  const tool = (name, input) => tools.get(name).execute(input, run())
  const log = () => execFileSync('git', ['log', '--format=%s'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  return { root, call, tool, log, done: () => rm(root, { recursive: true, force: true }) }
}

// ---------- 纯函数：三层覆盖 ----------

/** 验收 2 的三份示例配置：全局 roles.yaml、本稿 meta.yaml overrides.roles、单次临时指定。 */
export const EXAMPLE = {
  global: { draft: { agent: 'hermes', model: { provider: 'deepseek', model: 'deepseek-v4-flash', reasoning_effort: 'high' }, channel: 'session', permission: 'propose', fallback: { provider: 'kimi-coding', model: 'k3.1-pro' }, instructions: 'roles/draft.md' } },
  doc: { draft: { model: { provider: 'qwen', model: 'qwen4-max' } } },
  oneshot: { model: { provider: 'minimax-oauth', model: 'MiniMax-M3', reasoning_effort: 'none' } },
}

test('resolveRole: global → doc → oneshot, higher wins, the rest inherits, every field names its layer', () => {
  const g = resolveRole('draft', { rolesFile: EXAMPLE.global })
  assert.deepEqual([g.agent, g.model, g.fallback, g.source], ['hermes', { provider: 'deepseek', model: 'deepseek-v4-flash', reasoning_effort: 'high' }, { provider: 'kimi-coding', model: 'k3.1-pro' }, 'global'])
  assert.equal(g.sources.model, 'global')

  const d = resolveRole('draft', { rolesFile: EXAMPLE.global, docOverrides: EXAMPLE.doc })
  assert.deepEqual(d.model, { provider: 'qwen', model: 'qwen4-max', reasoning_effort: '' }, 'a doc model replaces the whole model unit (its effort too)')
  assert.deepEqual(d.fallback, { provider: 'kimi-coding', model: 'k3.1-pro' }, 'fallback still inherited from global')
  assert.deepEqual([d.sources.model, d.sources.fallback, d.sources.agent, d.source], ['doc', 'global', 'global', 'doc'])

  const o = resolveRole('draft', { rolesFile: EXAMPLE.global, docOverrides: EXAMPLE.doc, oneShot: EXAMPLE.oneshot })
  assert.deepEqual(o.model, { provider: 'minimax-oauth', model: 'MiniMax-M3', reasoning_effort: 'none' })
  assert.deepEqual([o.sources.model, o.sources.effort, o.sources.fallback, o.source], ['oneshot', 'oneshot', 'global', 'oneshot'])
  assert.equal(o.permission, 'propose')
})

test('resolveRole: a preset layer sits between global and doc', () => {
  const r = resolveRole('polish', { rolesFile: { polish: { model: { provider: 'a', model: 'm1' } } }, presetRoles: { polish: { model: { provider: 'b', model: 'm2' } } } })
  assert.deepEqual([r.model.model, r.sources.model], ['m2', 'preset'])
  const r2 = resolveRole('polish', { rolesFile: { polish: { model: { provider: 'a', model: 'm1' } } }, presetRoles: { polish: { model: { provider: 'b', model: 'm2' } } }, docOverrides: { polish: { model: { provider: 'c', model: 'm3' } } } })
  assert.deepEqual([r2.model.model, r2.sources.model], ['m3', 'doc'])
})

test('resolveRole: doc/oneshot cannot change channel or permission; an empty model above global does not erase it', () => {
  const r = resolveRole('draft', { rolesFile: EXAMPLE.global, docOverrides: { draft: { permission: 'read', channel: 'oneshot', model: { provider: '', model: '' } } } })
  assert.equal(r.permission, 'propose')
  assert.equal(r.channel, 'session')
  assert.equal(r.model.model, 'deepseek-v4-flash')
  assert.ok(r.problems.some(p => p.includes('只能在全局')), r.problems.join('\n'))
})

test('resolveRole: missing roles.yaml entry falls back to builtin', () => {
  const r = resolveRole('verify', {})
  assert.deepEqual([r.agent, r.channel, r.permission, r.model.model, r.source, r.instructions], ['hermes', 'session', 'read', '', 'builtin', 'roles/verify.md'], '#55 the builtin agent is Hermes')
  assert.deepEqual(['draft', 'new', 'frozen', 'verify', 'polish'].map(roleForStage), ['draft', 'draft', 'draft', 'verify', 'polish'])
})

test('checkRole: combinations the desk cannot run are refused with a reason', () => {
  const bad = [
    ['draft', { channel: 'oneshot' }, /只能走会话通道/],
    ['verify', { permission: 'propose' }, /核实.*只能是 read/],
    ['convert', { permission: 'propose' }, /一次性调用.*只能是 none/],
    ['draft', { permission: 'none' }, /不能是 none/],
    ['draft', { model: { provider: 'x', model: '' } }, /同时填提供商和模型名/],
    ['draft', { fallback: { provider: '', model: 'y' } }, /备用模型要同时填/],
    ['draft', { model: { provider: 'x', model: 'm' }, fallback: { provider: 'x', model: 'm' } }, /和主模型相同/],
    ['draft', { model: { provider: 'x', model: 'm', reasoning_effort: 'turbo' } }, /思考强度「turbo」不认识/],
    ['draft', { agent: 'codex' }, /不认识/],
    ['draft', { instructions: '../etc/passwd' }, /roles\/<文件名>\.md/],
  ]
  for (const [id, raw, re] of bad) {
    const { problems } = checkRole(id, raw, 'global')
    assert.ok(problems.some(p => re.test(p)), `${id} ${JSON.stringify(raw)} → ${problems.join('；')}`)
  }
  // #55 老值兼容：ekko / ekko-agent 读成 hermes 并明说（不改文件）；other layers say which layer to fix
  for (const old of ['ekko', 'ekko-agent']) {
    const c = checkRole('verify', { agent: old })
    assert.equal(c.value.agent, 'hermes', old)
    assert.equal(c.problems.length, 1, old)
    assert.match(c.problems[0], new RegExp(`「核实」的 Agent 写的是 ${old}：内置 Ekko 已从写作台卸载，本次按 Hermes 运行；全局 roles\\.yaml没有改动，到设置页「模型分工」保存一次即写成 hermes`))
  }
  assert.match(checkRole('draft', { agent: 'ekko' }, 'doc').problems[0], /本稿没有改动，改成 hermes 或删掉这项即可/)
  assert.doesNotMatch(defaultRolesYaml(), /ekko|Ekko/, '#55 the default roles.yaml header and values no longer offer ekko')
  assert.deepEqual(parseRolesYaml(defaultRolesYaml()).problems, [], 'defaults are valid')
  assert.match(parseRolesYaml('roles: [').problems[0], /不是合法的 YAML/)
})

// ---------- roles.yaml 文件 ----------

test('roles.get: creates roles.yaml + roles/*.md with the 7 builtin roles, one 「初始化角色配置」 commit, only once', async () => {
  const s = await setup()
  try {
    const first = await s.call('roles.get', null)
    assert.equal(first.created, true)
    assert.ok(first.commit)
    assert.deepEqual(first.roles.map(r => r.id), ROLE_IDS)
    for (const r of first.roles) for (const k of ['agent', 'model', 'channel', 'permission', 'fallback', 'instructions']) assert.ok(k in r, `${r.id}.${k}`)
    const file = YAML.parse(await readFile(join(s.root, 'roles.yaml'), 'utf8'))
    assert.deepEqual(Object.keys(file.roles), ROLE_IDS)
    for (const id of ROLE_IDS) assert.deepEqual(Object.keys(file.roles[id]).sort(), ['agent', 'channel', 'fallback', 'instructions', 'model', 'permission'])
    assert.deepEqual((await readdir(join(s.root, 'roles'))).sort(), ROLE_IDS.map(id => `${id}.md`).sort())
    const second = await s.call('roles.get', null)
    assert.equal(second.created, false)
    assert.equal(second.commit, '')
    assert.equal(s.log().filter(m => m === '初始化角色配置').length, 1)
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: s.root, encoding: 'utf8' }), '')
  } finally { await s.done() }
})

test('roles.save: writes the 7 rows back, keeps comments / user keys / custom roles, commits 「更新角色配置」', async () => {
  const s = await setup()
  try {
    const { roles } = await s.call('roles.get', null)
    // 用户手写：注释、额外键、自定义角色
    const text = (await readFile(join(s.root, 'roles.yaml'), 'utf8')) + '  memo:\n    agent: hermes\n    note: 我自己的\n' + 'extra: 保留我\n'
    const doc = YAML.parseDocument(text)
    doc.setIn(['roles', 'draft', 'guard'], ['numbers'])
    await writeFile(join(s.root, 'roles.yaml'), `# 我的注释\n${doc.toString()}`)
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', '手改'], { cwd: s.root })
    const rows = roles.map(r => r.id === 'draft' ? { ...r, agent: 'hermes', model: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoning_effort: 'max' }, fallback: { provider: 'kimi-coding', model: 'k3.1-pro' } } : r)
    const out = await s.call('roles.save', { roles: rows })
    assert.ok(out.commit)
    assert.equal(s.log()[0], '更新角色配置')
    const after = await readFile(join(s.root, 'roles.yaml'), 'utf8')
    assert.match(after, /# 我的注释/)
    const parsed = YAML.parse(after)
    assert.equal(parsed.extra, '保留我')
    assert.deepEqual(parsed.roles.memo, { agent: 'hermes', note: '我自己的' })
    assert.deepEqual(parsed.roles.draft.guard, ['numbers'])
    assert.deepEqual(parsed.roles.draft.model, { provider: 'deepseek', model: 'deepseek-v4-pro', reasoning_effort: 'max' })
    assert.equal(parsed.roles.draft.agent, 'hermes')
    assert.deepEqual(out.roles.find(r => r.id === 'draft').fallback, { provider: 'kimi-coding', model: 'k3.1-pro' })
    // 不变再存：不提交
    assert.equal((await s.call('roles.save', { roles: out.roles })).commit, '')
  } finally { await s.done() }
})

test('roles.save: an invalid combination is refused in Chinese and nothing is written', async () => {
  const s = await setup()
  try {
    const { roles } = await s.call('roles.get', null)
    const before = await readFile(join(s.root, 'roles.yaml'), 'utf8')
    const rows = roles.map(r => r.id === 'verify' ? { ...r, permission: 'propose' } : r.id === 'draft' ? { ...r, channel: 'oneshot' } : r)
    await assert.rejects(s.call('roles.save', { roles: rows }), e => /角色配置没有保存/.test(e.message) && /核实/.test(e.message) && /会话通道/.test(e.message))
    assert.equal(await readFile(join(s.root, 'roles.yaml'), 'utf8'), before)
    assert.equal(s.log()[0], '初始化角色配置')
  } finally { await s.done() }
})

// ---------- 本稿覆盖 + chat.prepare ----------

async function draftWithRoles(s, draft = {}) {
  const { roles } = await s.call('roles.get', null)
  await s.call('roles.save', { roles: roles.map(r => r.id === 'draft' ? { ...r, model: { provider: 'deepseek', model: 'deepseek-v4-flash', reasoning_effort: 'high' }, fallback: { provider: 'kimi-coding', model: 'k3.1-pro' }, ...draft } : r) })
  const { id } = await s.call('doc.create', { title: '角色测试', preset: 'blank', start_mode: 'import', import_markdown: '第一段原文。\n\n第二段原文。\n' })
  return id
}

test('role.override: 本稿都用 lands in meta.yaml overrides.roles (one commit) and wins over global; clear goes back', async () => {
  const s = await setup()
  try {
    const id = await draftWithRoles(s)
    assert.equal((await s.call('role.resolve', { id })).sources.model, 'global')
    const out = await s.call('role.override', { id, role: 'draft', agent: 'hermes', model: { provider: 'qwen', model: 'qwen4-max', reasoning_effort: '' } })
    assert.match(s.log()[0], /^本稿模型分工：角色测试 · draft → qwen4-max$/)
    assert.deepEqual([out.role.model.model, out.role.sources.model, out.role.source], ['qwen4-max', 'doc', 'doc'])
    const meta = YAML.parse(await readFile(join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'meta.yaml'), 'utf8'))
    assert.deepEqual(meta.overrides.roles.draft, { agent: 'hermes', model: { provider: 'qwen', model: 'qwen4-max', reasoning_effort: '' } })
    // 仅本次：只在这次解析里生效，不落盘
    const once = await s.call('role.resolve', { id, oneshot: { model: { provider: 'minimax-oauth', model: 'MiniMax-M3', reasoning_effort: 'none' } } })
    assert.deepEqual([once.model.model, once.sources.model], ['MiniMax-M3', 'oneshot'])
    assert.equal((await s.call('role.resolve', { id })).model.model, 'qwen4-max')
    const cleared = await s.call('role.override', { id, role: 'draft', clear: true })
    assert.deepEqual([cleared.role.model.model, cleared.role.sources.model], ['deepseek-v4-flash', 'global'])
    const meta2 = YAML.parse(await readFile(join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'meta.yaml'), 'utf8'))
    assert.deepEqual(meta2.overrides, {})
  } finally { await s.done() }
})

test('role.override on a frozen draft is refused; a pre-#21 meta without overrides reads as {}', async () => {
  const s = await setup()
  try {
    const id = await draftWithRoles(s)
    const dir = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
    const meta = YAML.parse(await readFile(join(dir, 'meta.yaml'), 'utf8'))
    delete meta.overrides
    await writeFile(join(dir, 'meta.yaml'), YAML.stringify(meta))
    assert.equal((await s.call('role.resolve', { id })).sources.model, 'global')
    await s.call('doc.freeze', { id })
    await assert.rejects(s.call('role.override', { id, role: 'draft', model: { provider: 'q', model: 'm', reasoning_effort: '' } }), /frozen/)
  } finally { await s.done() }
})

test('chat.prepare returns the stage role and puts its note in the instructions', async () => {
  const s = await setup()
  try {
    const id = await draftWithRoles(s)
    const prep = await s.call('chat.prepare', { id })
    assert.equal(prep.role.role, 'draft')
    assert.equal(prep.role.model.model, 'deepseek-v4-flash')
    assert.match(prep.instructions, /当前角色：起草\n/)
    assert.match(prep.instructions, /角色说明：你是公文起草者/)
    await s.call('doc.set_stage', { id, to: 'verify' })
    const v = await s.call('chat.prepare', { id })
    assert.equal(v.role.role, 'verify')
    assert.match(v.instructions, /当前角色：核实（只读：本角色不提交修改/)
    assert.match(chatInstructions({ id: 'x', title: 't', stage: 'draft' }), /^你在「公文写作台」/, 'no role → unchanged head')
  } finally { await s.done() }
})

test('propose_changes stamps every item with by {role, agent, provider, model} from chat.prepare; change.list returns it', async () => {
  const s = await setup()
  try {
    const id = await draftWithRoles(s)
    await s.call('chat.prepare', { id, by: { role: 'draft', agent: 'hermes', provider: 'deepseek', model: 'deepseek-v4-flash' } })
    const doc = await s.call('doc.get', { id })
    const res = await s.tool('propose_changes', { doc_id: id, base_hash: doc.body_hash, items: [{ para: 1, quote: '第一段原文。', after: '第一段新文。', reason: '试' }, { para: 2, quote: '第二段原文。', after: '第二段新文。', reason: '试' }] })
    assert.equal(res.ok, true, res.content)
    const round = YAML.parse(await readFile(join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'changes', '001.yaml'), 'utf8'))
    for (const item of round.items) assert.deepEqual(item.by, { role: 'draft', agent: 'hermes', provider: 'deepseek', model: 'deepseek-v4-flash' })
    assert.equal(round.by, 'assistant:deepseek-v4-flash')
    const listed = await s.call('change.list', { id })
    assert.deepEqual(listed.rounds[0].items[0].by, { role: 'draft', agent: 'hermes', provider: 'deepseek', model: 'deepseek-v4-flash' })
    // 改用备用模型：页面以新的 by 再调一次 chat.prepare，之后的修改记成备用模型
    await s.call('chat.prepare', { id, by: { role: 'draft', agent: 'hermes', provider: 'kimi-coding', model: 'k3.1-pro' } })
    const doc2 = await s.call('doc.get', { id })
    await s.tool('propose_changes', { doc_id: id, base_hash: doc2.body_hash, items: [{ para: 1, quote: '第一段原文。', after: '第一段又一版。', reason: '试' }] })
    const r2 = YAML.parse(await readFile(join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'changes', '002.yaml'), 'utf8'))
    assert.equal(r2.items[0].by.model, 'k3.1-pro')
    const decided = await s.call('change.decide', { id, round: 1, item_ids: ['c1'], decision: 'accept' })
    assert.equal(decided.items[0].by.model, 'deepseek-v4-flash', 'by survives the decision')
  } finally { await s.done() }
})

test('a round written before #21 (no by on items) still reads, without a by key', async () => {
  const s = await setup()
  try {
    const id = await draftWithRoles(s)
    const dir = join(s.root, 'docs', id.slice(0, 4), id.slice(5, 7), id, 'changes')
    await writeFile(join(dir, '001.yaml'), YAML.stringify({ round: 1, stage: 'draft', by: 'assistant', base_hash: 'x', created_at: '2026-12-01T00:00:00Z', items: [{ id: 'c1', para: 1, quote: '第一段原文。', after: 'x', reason: 'r', basis: '', status: 'pending', decided_at: '' }] }))
    const listed = await s.call('change.list', { id })
    assert.equal('by' in listed.rounds[0].items[0], false)
  } finally { await s.done() }
})

test('a read-only role cannot propose (role_forbidden); the verify stage keeps its own refusal', async () => {
  const s = await setup()
  try {
    const id = await draftWithRoles(s, { permission: 'read' })
    const doc = await s.call('doc.get', { id })
    const res = await s.tool('propose_changes', { doc_id: id, base_hash: doc.body_hash, items: [{ para: 1, quote: '第一段原文。', after: 'x', reason: 'r' }] })
    assert.equal(res.ok, false)
    assert.equal(res.error, 'role_forbidden')
    assert.match(res.content, /^【只读角色，修改未提交】/)
    assert.match((await s.call('chat.prepare', { id })).instructions, /【只读角色，修改未提交】 → 不再提修改/)
    await s.call('doc.set_stage', { id, to: 'verify' })
    const v = await s.tool('propose_changes', { doc_id: id, base_hash: doc.body_hash, items: [{ para: 1, quote: '第一段原文。', after: 'x', reason: 'r' }] })
    assert.match(v.content, /^【核实阶段，修改未提交】/)
  } finally { await s.done() }
})

test('builtin defaults: three session roles, four one-shot roles without tools', () => {
  assert.deepEqual(ROLE_IDS.map(id => [builtinRole(id).channel, builtinRole(id).permission]), [
    ['session', 'propose'], ['session', 'read'], ['session', 'propose'], ['oneshot', 'none'], ['oneshot', 'none'], ['oneshot', 'none'], ['oneshot', 'none'],
  ])
})
