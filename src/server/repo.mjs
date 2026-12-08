import { execFile } from 'node:child_process'
import { mkdir, readFile, writeFile, readdir, rename, stat, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import YAML from 'yaml'
import { sha256, beijingDate, slugify, applyAt, locate, locateInRound, relocate, BODY_MAX_CHARS } from './text.mjs'

export const DEFAULT_ROOT = '~/Documents/gongwen-desk-drafts'
export const STAGES = ['new', 'draft', 'verify', 'polish', 'frozen', 'archived']
/** Stages in which the assistant may propose changes (design §8.2). */
export const PROPOSE_STAGES = ['new', 'draft', 'polish']
/** doc.attach raw-size cap: base64 of it must fit the 2,000,000-byte RPC JSON value (contract media_base64 maxLength). */
export const ATTACH_FALLBACK_MAX_BYTES = 1400000
/** #11 office attachments: binary formats the model cannot read with read_file; doc.attach converts them (src/server/convert.mjs). */
/** 正文能引用的图片格式（出件脚本 python-docx 认得的）；webp / heic 等由页面先转成 jpg 再交上来。 */
export const ASSET_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'bmp']
export const ASSET_PATH_RE = /^assets\/[^\/\\]+\.(png|jpe?g|gif|bmp)$/i
const ASSET_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' }
/** 按文件头认图片格式（扩展名可以骗人，出件时 python-docx 认不出会整篇导不出）。 */
export function sniffImage(buf) {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) return 'png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  if (buf.length >= 6 && buf.toString('latin1', 0, 4) === 'GIF8') return 'gif'
  if (buf.length >= 2 && buf.toString('latin1', 0, 2) === 'BM') return 'bmp'
  return ''
}
export const ATTACH_CONVERT_EXTS = ['docx', 'doc', 'pdf', 'xlsx', 'pptx', 'rtf', 'odt']
/**
 * #15 执行 Agent：hermes、dsh；ekko 只为读旧稿保留（#55 起内置 Ekko 已从写作台卸载：旧稿里的 ekko 会话照常读出，不再新绑）。
 * 每个 Agent 在一篇稿里各有一条宿主会话
 * （宿主会话的 agent 建会话时固定，不能中途换），meta.yaml 的 agent_sessions 记全部，session_id/agent 记当前绑定的那条。
 */
export const AGENTS = ['ekko', 'hermes', 'dsh']
/** #55 能新绑会话的 Agent（不含已卸载的 ekko）。 */
export const BIND_AGENTS = ['hermes', 'dsh']
/**
 * R5: a frozen draft is never unfrozen. Every refusal on a frozen draft names the one way on —
 * doc.fork, shown to the user as 「另起新稿」 — so neither the user nor the assistant goes looking for an unfreeze.
 */
export const FROZEN_WAY_ON = '定稿即冻结，没有解冻；要再改，请在写作台点「另起新稿」，以这份定稿为底生成一篇新稿，在新稿里改'
/**
 * #8: the host renders a tool's `content` in the user's tool card AND hands that same text — and only
 * that text, not `error`/`data` — to the model. So a refusal's content is written for the user only
 * (no instructions aimed at the model), and it opens with a fixed marker the run instructions key on
 * (server/index.mjs chatInstructions rule 4). Change a marker here and the rule follows automatically.
 */
export const REFUSAL_MARK = {
  frozen: '【已定稿，修改未提交】',
  verify: '【核实阶段，修改未提交】',
  stale: '【正文已变化，修改未提交】',
  anchor: '【原文对不上，修改未提交】',
  role: '【只读角色，修改未提交】',
}
export const isFrozen = meta => meta.stage === 'frozen' || meta.stage === 'archived'
export const ID_RE = /^\d{4}-\d{2}-\d{2}-[^/\\\0]{1,100}$/
const GIT_IDENTITY = ['-c', 'user.name=gongwen-desk', '-c', 'user.email=gongwen-desk@localhost', '-c', 'commit.gpgsign=false']

export class DeskError extends Error {
  constructor(code, message) { super(`${code}: ${message}`); this.code = code }
}

export function resolveRoot(configured) {
  const raw = String(configured || '').trim() || DEFAULT_ROOT
  const expanded = raw === '~' ? homedir() : raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : raw
  return resolve(expanded)
}

function run(cmd, args, { cwd, input, timeout = 60000, signal } = {}) {
  return new Promise((ok, fail) => {
    const child = execFile(cmd, args, { cwd, timeout, maxBuffer: 32 * 1024 * 1024, signal, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (error, stdout, stderr) => {
      if (error) { error.stderr = String(stderr || ''); fail(error) } else ok(String(stdout))
    })
    if (input !== undefined) child.stdin.end(input)
  })
}

const nowIso = () => new Date().toISOString()
const str = v => (v === null || v === undefined ? '' : String(v))
// 老值兼容：#15 之前的旧稿没有 agent 键、却有 session_id——那时只有内置 Ekko，按 ekko 读（只读出，不再续用）。
// #55 没有任何会话的稿（新稿）按 Hermes 读。
const agentOf = meta => (AGENTS.includes(meta?.agent) ? meta.agent : str(meta?.session_id) ? 'ekko' : 'hermes')
/** agent_sessions 视图：旧稿只有 session_id（没有 agent/agent_sessions 键）时读出为 {ekko: session_id}。 */
export function agentSessions(meta) {
  const raw = meta?.agent_sessions && typeof meta.agent_sessions === 'object' && !Array.isArray(meta.agent_sessions) ? meta.agent_sessions : {}
  const out = {}
  for (const a of AGENTS) if (typeof raw[a] === 'string' && raw[a]) out[a] = raw[a]
  const current = str(meta?.session_id)
  if (current && !out[agentOf(meta)]) out[agentOf(meta)] = current
  return out
}

async function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}

export class DraftRepo {
  constructor(root) {
    this.root = resolveRoot(root)
    this.queue = Promise.resolve()
    this.ready = null
  }

  /** Serialize every mutation so Git commits never interleave. */
  exclusive(fn) {
    const next = this.queue.then(fn, fn)
    this.queue = next.catch(() => {})
    return next
  }

  git(args, opts = {}) { return run('git', [...GIT_IDENTITY, ...args], { cwd: this.root, ...opts }) }

  async ensure() {
    // Re-check on every call: the repository may be moved or deleted while the plugin runs.
    // Only reset a finished initialisation; concurrent callers share the one in flight, otherwise
    // parallel `git init` runs race on .git/info (seen live as "cannot copy .../info/exclude").
    if (this.initDone && !(existsSync(join(this.root, '.git')) && existsSync(join(this.root, 'docs')))) { this.ready = null; this.initDone = false }
    if (!this.ready) this.ready = (async () => {
      await mkdir(join(this.root, 'docs'), { recursive: true })
      if (!existsSync(join(this.root, '.git'))) {
        await this.git(['init', '-q'])
        await writeAtomic(join(this.root, '.gitignore'), '.DS_Store\n*.tmp-*\n')
        await writeAtomic(join(this.root, 'README.md'), '# 公文写作台 稿件仓库\n\n由公文写作台插件维护。每篇稿一个目录：docs/YYYY/MM/<id>/，正文只有 draft.md。\n')
        await this.git(['add', '-A'])
        await this.git(['commit', '-q', '-m', '初始化稿件仓库'])
      }
      this.initDone = true
    })().catch(error => { this.ready = null; throw error })
    return this.ready
  }

  dirOf(id) {
    if (typeof id !== 'string' || !ID_RE.test(id) || id.includes('..')) throw new DeskError('invalid_input', `稿件 ID 不合法：${String(id).slice(0, 60)}`)
    return join(this.root, 'docs', id.slice(0, 4), id.slice(5, 7), id)
  }

  relOf(id) { return join('docs', id.slice(0, 4), id.slice(5, 7), id) }

  async commit(paths, message) {
    await this.git(['add', '-A', '--', ...paths])
    const staged = await this.git(['diff', '--cached', '--name-only', '--', ...paths])
    if (!staged.trim()) return ''
    await this.git(['commit', '-q', '-m', message, '--', ...paths])
    return (await this.git(['rev-parse', 'HEAD'])).trim()
  }

  async readMeta(id) {
    const dir = this.dirOf(id)
    let text
    try { text = await readFile(join(dir, 'meta.yaml'), 'utf8') } catch { throw new DeskError('not_found', `找不到稿件 ${id}`) }
    return YAML.parse(text) || {}
  }

  async writeMeta(id, meta) {
    meta.updated_at = nowIso()
    await writeAtomic(join(this.dirOf(id), 'meta.yaml'), YAML.stringify(meta))
  }

  async readBody(id) {
    try { return await readFile(join(this.dirOf(id), 'draft.md'), 'utf8') } catch { throw new DeskError('not_found', `找不到稿件 ${id} 的正文`) }
  }

  /** Public meta view matching the docMeta contract. */
  view(meta, id) {
    return {
      id, title: str(meta.title), preset: str(meta.preset || 'blank'), project: str(meta.project),
      stage: STAGES.includes(meta.stage) ? meta.stage : 'draft', start_mode: ['brief', 'outline', 'import', 'fork'].includes(meta.start_mode) ? meta.start_mode : 'import',
      brief: str(meta.brief), session_id: str(meta.session_id), agent: agentOf(meta), agent_sessions: agentSessions(meta), body_hash: str(meta.body_hash),
      created_at: str(meta.created_at), updated_at: str(meta.updated_at),
      frozen_at: str(meta.frozen?.at), frozen_commit: str(meta.frozen?.commit),
      forked_from: str(meta.forked_from?.id), forked_from_commit: str(meta.forked_from?.commit), path: this.dirOf(id),
      ...(meta.archived?.at ? { archived_at: str(meta.archived.at), archived_commit: str(meta.archived.commit) } : {}),
    }
  }

  async create({ title, preset = 'blank', start_mode, brief, import_markdown, import_name, origin }) {
    await this.ensure()
    return this.exclusive(async () => {
      const body = start_mode === 'import' ? String(import_markdown || '') : ''
      if (body.length > BODY_MAX_CHARS) throw new DeskError('too_large', `正文超过 ${BODY_MAX_CHARS} 字符`)
      const { year, month, day } = beijingDate()
      const base = `${year}-${month}-${day}-${slugify(title)}`
      let id = base
      for (let i = 2; existsSync(this.dirOf(id)); i++) id = `${base}-${i}`
      const dir = this.dirOf(id)
      for (const sub of ['changes', 'review', 'assets', 'origin', 'out']) {
        await mkdir(join(dir, sub), { recursive: true })
        await writeFile(join(dir, sub, '.gitkeep'), '')
      }
      await writeAtomic(join(dir, 'draft.md'), body)
      await writeAtomic(join(dir, 'sources.yaml'), '[]\n')
      if (start_mode === 'import') {
        const name = slugify(String(import_name || 'import.md').replace(/\.[^.]+$/, '')) + (String(import_name || '').match(/\.[A-Za-z0-9]{1,8}$/)?.[0] || '.md')
        if (origin) await writeFile(join(dir, 'origin', name), origin)
        else await writeAtomic(join(dir, 'origin', name), body)
      }
      const at = nowIso()
      const meta = {
        id, title, preset, project: '', stage: start_mode === 'import' ? 'draft' : 'new', start_mode,
        brief: brief || '', session_id: '', verify_session_id: '', body_hash: sha256(body), created_at: at, updated_at: at,
        gates: { verify: { passed_at: null, body_hash: null }, polish: { passed_at: null, body_hash: null }, check: { passed_at: null, body_hash: null } },
        frozen: { at: null, commit: null }, overrides: {},
      }
      await writeAtomic(join(dir, 'meta.yaml'), YAML.stringify(meta))
      const commit = await this.commit([this.relOf(id)], `新建：${title}`)
      return { id, commit }
    })
  }

  async list({ stage, limit = 50, cursor } = {}) {
    await this.ensure()
    const items = []
    const docs = join(this.root, 'docs')
    for (const y of await safeDir(docs)) for (const m of await safeDir(join(docs, y))) for (const id of await safeDir(join(docs, y, m))) {
      if (!ID_RE.test(id)) continue
      try {
        const meta = await this.readMeta(id)
        const v = this.view(meta, id)
        if (stage && v.stage !== stage) continue
        const rounds = await this.rounds(id)
        const pending = rounds.reduce((n, r) => n + r.items.filter(i => i.status === 'pending').length, 0)
        // #26 归档页按项目筛选：project 随列表返回（空字符串＝未填项目）；frozen_at / archived_at 供归档页按时间显示。
        items.push({ id, title: v.title, preset: v.preset, stage: v.stage, updated_at: v.updated_at, pending, project: v.project, ...(v.frozen_at ? { frozen_at: v.frozen_at } : {}), ...(v.archived_at ? { archived_at: v.archived_at } : {}) })
      } catch { /* skip unreadable directories */ }
    }
    items.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id))
    const start = Math.max(0, Number.parseInt(cursor || '0', 10) || 0)
    const page = items.slice(start, start + limit)
    const out = { items: page, root: this.root }
    if (start + limit < items.length) out.next = String(start + limit)
    return out
  }

  async get(id) {
    await this.ensure()
    const meta = await this.readMeta(id)
    const body = await this.readBody(id)
    const rounds = await this.rounds(id)
    // #25 被自动校验拦截、还没点「知道了」的条目也随 pending_changes 返回（页面显示拦截原因）。
    return { meta: this.view(meta, id), body, body_hash: sha256(body), pending_changes: rounds.filter(r => r.items.some(i => i.status === 'pending' || (i.status === 'blocked' && !i.decided_at))) }
  }

  async save(id, body, baseHash) {
    await this.ensure()
    if (String(body).length > BODY_MAX_CHARS) throw new DeskError('too_large', `正文超过 ${BODY_MAX_CHARS} 字符`)
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (isFrozen(meta)) throw new DeskError('frozen', FROZEN_WAY_ON)
      const current = await this.readBody(id)
      const hash = sha256(current)
      if (baseHash !== hash) return { status: 'conflict', body_hash: hash, commit: '', stage: meta.stage, stale_items: 0 }
      if (body === current) return { status: 'unchanged', body_hash: hash, commit: '', stage: meta.stage, stale_items: 0 }
      await writeAtomic(join(this.dirOf(id), 'draft.md'), body)
      meta.body_hash = sha256(body)
      if (meta.stage === 'new' || meta.stage === 'verify') meta.stage = 'draft'
      const stale = await this.markStale(id, body)
      await this.writeMeta(id, meta)
      const commit = await this.commit([this.relOf(id)], `保存：${meta.title}`)
      return { status: 'saved', body_hash: meta.body_hash, commit, stage: meta.stage, stale_items: stale }
    })
  }

  /**
   * The body a round was proposed against, looked up by its sha256 in this draft's Git history
   * (every write to draft.md is committed). Returns null when it cannot be found, which makes
   * locateInRound fall back to unique quotes only. `cache` maps base_hash → body for one call.
   */
  async baseBody(id, round, body, cache = new Map()) {
    if (sha256(body) === round.base_hash) return body
    if (cache.has(round.base_hash)) return cache.get(round.base_hash)
    let found = null
    try {
      const rel = `${this.relOf(id)}/draft.md`.split('\\').join('/')
      const shas = (await this.git(['log', '-n', '200', '--format=%H', '--', rel])).split('\n').filter(Boolean)
      for (const commit of shas) {
        const text = await this.git(['show', `${commit}:${rel}`])
        if (sha256(text) === round.base_hash) { found = text; break }
      }
    } catch { found = null }
    cache.set(round.base_hash, found)
    return found
  }

  /** Items of a round already written to the body, in the order they were applied. */
  static acceptedOf(round) {
    return round.items.filter(i => i.status === 'accepted').sort((a, b) => a.decided_at.localeCompare(b.decided_at))
  }

  /** Mark pending items that no longer locate exactly as stale. Caller holds the lock. */
  async markStale(id, body) {
    let count = 0
    const cache = new Map()
    for (const r of await this.rounds(id)) {
      if (!r.items.some(i => i.status === 'pending' && i.quote !== '')) continue
      const base = await this.baseBody(id, r, body, cache)
      const accepted = DraftRepo.acceptedOf(r)
      let dirty = false
      for (const item of r.items) {
        if (item.status !== 'pending' || item.quote === '') continue
        if (locateInRound({ base, body, accepted, item }).error) { item.status = 'stale'; item.decided_at = nowIso(); dirty = true; count++ }
      }
      if (dirty) await this.writeRound(id, r)
    }
    return count
  }

  async history(id) {
    await this.ensure()
    this.dirOf(id)
    const out = await this.git(['log', '-n', '200', '--format=%H%x1f%cI%x1f%s', '--', this.relOf(id)])
    return { versions: out.split('\n').filter(Boolean).map(line => { const [commit, at, note] = line.split('\x1f'); return { commit, at, note: str(note).slice(0, 500) } }) }
  }

  /**
   * #28 改标题：只改 meta.yaml 的 title 并提交「改标题：旧 → 新」；稿件 ID 与目录名不变（会话绑定、forked_from、
   * 稿库索引、Git 历史都按 ID / 目录认稿，改目录会断开它们）。标题去首尾空白、截 200 字；空白拒绝（invalid_input）；
   * 与原标题相同不提交（status=unchanged）。定稿 / 归档稿同样可改：R5 锁的是 draft.md，标题不是正文——
   * 改 title 不动 body_hash，闸门按 body_hash 判定仍有效，changes/ 不动；定稿时还叫「未命名稿」的稿要靠它修出件文件名。
   */
  async rename(id, title) {
    await this.ensure()
    const next = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!next) throw new DeskError('invalid_input', '标题不能为空')
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      const prev = str(meta.title)
      if (prev === next) return { status: 'unchanged', meta: this.view(meta, id), commit: '' }
      meta.title = next
      await this.writeMeta(id, meta)
      const commit = await this.commit([this.relOf(id)], `改标题：${prev || '（无标题）'} → ${next}`)
      return { status: 'renamed', meta: this.view(meta, id), commit }
    })
  }

  /**
   * #25 gateCheck(meta, body, to) → 缺闸说明（''＝放行）：在写锁里、按当前正文判定闸门（设计 §8、§9.2「不满足闸门时返回缺哪一道」）。
   */
  async setStage(id, to, { gateCheck } = {}) {
    await this.ensure()
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (isFrozen(meta)) throw new DeskError('frozen', `阶段不能回退。${FROZEN_WAY_ON}`)
      if (!['draft', 'verify', 'polish'].includes(to)) throw new DeskError('invalid_input', `不支持的目标阶段 ${to}`)
      const missing = gateCheck ? await gateCheck(meta, await this.readBody(id), to) : ''
      if (missing) throw new DeskError('gate_required', missing)
      meta.stage = to
      await this.writeMeta(id, meta)
      const commit = await this.commit([this.relOf(id)], `阶段：${meta.title} → ${to}`)
      return { meta: this.view(meta, id), commit }
    })
  }

  async freeze(id, { gateCheck } = {}) {
    await this.ensure()
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (isFrozen(meta)) throw new DeskError('frozen', `已经定稿。${FROZEN_WAY_ON}`)
      const body = await this.readBody(id)
      const missing = gateCheck ? await gateCheck(meta, body, 'frozen') : ''
      if (missing) throw new DeskError('gate_required', missing)
      meta.stage = 'frozen'
      meta.body_hash = sha256(body)
      meta.frozen = { at: nowIso(), commit: null }
      await this.writeMeta(id, meta)
      const commit = await this.commit([this.relOf(id)], `定稿冻结：${meta.title}`)
      // Record the freeze commit itself; this follow-up only touches meta.yaml.
      meta.frozen.commit = commit
      await this.writeMeta(id, meta)
      await this.commit([this.relOf(id)], `定稿冻结记录：${meta.title}`)
      return { meta: this.view(meta, id), commit }
    })
  }

  /**
   * #26 归档（设计 §8.1 状态机 frozen → archived）：只有已定稿（frozen）的稿能归档；归档不改正文、不改 changes/，
   * 只把 meta.stage 改成 archived 并记 archived.{at, commit}，两次提交（与 freeze 同样先提交再记下提交号）。
   * 没有「解档」：归档后与冻结稿一样只读（isFrozen 判 frozen || archived），要再改只能另起新稿（doc.fork）。
   * 冻结时记录的正文哈希对不上（有人手改了 draft.md）时拒绝归档，不把被改过的正文封存进归档。
   */
  async archive(id, { project } = {}) {
    await this.ensure()
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (meta.stage === 'archived') throw new DeskError('archived', '这篇稿已经归档。归档稿只读，没有解档；要再改，请点「另起新稿」')
      if (meta.stage !== 'frozen') throw new DeskError('not_frozen', '只有已定稿的稿件才能归档：先「定稿」，再归档')
      const body = await this.readBody(id)
      if (meta.body_hash && sha256(body) !== meta.body_hash) throw new DeskError('conflict', '定稿正文与冻结时的记录不一致，已拒绝归档；请检查稿件仓库')
      // 归档时可顺手填「所属项目」（归档页按项目筛选用；只改 meta.yaml，正文不动）。省略则保留原值。
      if (typeof project === 'string') meta.project = project.trim().slice(0, 200)
      meta.stage = 'archived'
      meta.archived = { at: nowIso(), commit: null }
      await this.writeMeta(id, meta)
      const commit = await this.commit([this.relOf(id)], `归档：${meta.title}`)
      meta.archived.commit = commit
      await this.writeMeta(id, meta)
      await this.commit([this.relOf(id)], `归档记录：${meta.title}`)
      return { meta: this.view(meta, id), commit }
    })
  }

  /**
   * #54 删除稿件：任何阶段（draft / frozen / archived）都能删——R5 的冻结锁的是正文，不是「不许删」。
   * 只动该稿目录 docs/YYYY/MM/<id>/，一次提交「删除稿件：<标题>」（pathspec 只含该目录，目录外的未提交改动不会被带进去）。
   * 没有回收站、没有软删除：恢复靠 Git 历史（git checkout <删除提交>^ -- docs/YYYY/MM/<id>）。
   * 做法：先把整个目录挪进 .git/ 下的临时位置（不在工作区、git status 看不到），再按路径提交删除；
   * 提交失败就把索引复位、目录原样挪回（逐字节，连未跟踪的文件一起），HEAD 不变，再把原错误抛给调用方。
   * 成功后才真删临时目录。稿不存在（目录或 meta.yaml 没了）返回 not_found。
   */
  async remove(id) {
    await this.ensure()
    const dir = this.dirOf(id)
    return this.exclusive(async () => {
      if (!existsSync(join(dir, 'meta.yaml'))) throw new DeskError('not_found', '这篇稿已经不在文稿库里')
      const meta = await this.readMeta(id)
      const title = str(meta.title) || id
      const rel = this.relOf(id)
      const parked = join(this.root, '.git', `gongwen-delete-${process.pid}-${Date.now()}`)
      await rename(dir, parked)
      let commit
      try {
        commit = await this.commit([rel], `删除稿件：${title}`)
      } catch (error) {
        try { await this.git(['reset', '-q', '--', rel]) } catch { /* index already clean */ }
        await rename(parked, dir)
        throw error
      }
      await rm(parked, { recursive: true, force: true })
      return { id, title, commit }
    })
  }

  /**
   * R5 / design §9.2 doc.fork: start a new draft on top of a frozen one. The source is only read
   * (its directory, meta and history stay untouched); the new draft gets the frozen body, a fresh
   * stage (draft), no conversation and no change rounds, and remembers where it came from.
   */
  async fork(id, title) {
    await this.ensure()
    return this.exclusive(async () => {
      const src = await this.readMeta(id)
      if (!isFrozen(src)) throw new DeskError('not_frozen', '只有已定稿的稿件需要另起新稿；未定稿的稿直接在原稿上改')
      const body = await this.readBody(id)
      // The frozen body must still be the one recorded at freeze time; refuse to fork a tampered file.
      if (src.body_hash && sha256(body) !== src.body_hash) throw new DeskError('conflict', '定稿正文与冻结时的记录不一致，已拒绝另起新稿；请检查稿件仓库')
      const newTitle = String(title || '').trim().slice(0, 200) || `${str(src.title)}（新稿）`
      const { year, month, day } = beijingDate()
      const base = `${year}-${month}-${day}-${slugify(newTitle)}`
      let newId = base
      for (let i = 2; existsSync(this.dirOf(newId)); i++) newId = `${base}-${i}`
      const dir = this.dirOf(newId)
      for (const sub of ['changes', 'review', 'assets', 'origin', 'out']) {
        await mkdir(join(dir, sub), { recursive: true })
        await writeFile(join(dir, sub, '.gitkeep'), '')
      }
      await writeAtomic(join(dir, 'draft.md'), body)
      let sources = '[]\n'
      try { sources = await readFile(join(this.dirOf(id), 'sources.yaml'), 'utf8') } catch { /* keep empty */ }
      await writeAtomic(join(dir, 'sources.yaml'), sources)
      const at = nowIso()
      const fromCommit = str(src.frozen?.commit)
      const meta = {
        id: newId, title: newTitle, preset: str(src.preset || 'blank'), project: str(src.project), stage: 'draft', start_mode: 'fork',
        // brief is the source's 起稿要求 (start_mode brief/outline); a fork starts from a finished body,
        // so the old request is not carried over — it would read as "draft this again". forked_from keeps the trail.
        brief: '', session_id: '', verify_session_id: '', body_hash: sha256(body), created_at: at, updated_at: at,
        gates: { verify: { passed_at: null, body_hash: null }, polish: { passed_at: null, body_hash: null }, check: { passed_at: null, body_hash: null } },
        frozen: { at: null, commit: null }, overrides: {},
        forked_from: { id, commit: fromCommit || null },
      }
      await writeAtomic(join(dir, 'meta.yaml'), YAML.stringify(meta))
      const commit = await this.commit([this.relOf(newId)], `另起新稿：${newTitle}（底稿 ${id}${fromCommit ? ` @ ${fromCommit.slice(0, 7)}` : ''}）`)
      return { id: newId, commit, from: id, from_commit: fromCommit }
    })
  }

  /** 把 agent 的会话设为本稿当前绑定会话（session_id/agent），并记入 agent_sessions；一次提交。 */
  async bindSession(id, sessionId, agent = 'hermes') {
    // #55 老值兼容：旧稿的 ekko 会话照常读出（AGENTS），但不再为它新绑会话（BIND_AGENTS）。
    if (!BIND_AGENTS.includes(agent)) throw new DeskError('invalid_input', agent === 'ekko' ? '内置 Ekko 已从写作台卸载，不再为它绑定会话' : `未知的执行 Agent：${agent}`)
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      const sessions = agentSessions(meta)
      const fresh = sessions[agent] !== sessionId
      sessions[agent] = sessionId
      meta.session_id = sessionId
      meta.agent = agent
      meta.agent_sessions = sessions
      await this.writeMeta(id, meta)
      await this.commit([this.relOf(id)], fresh ? `绑定会话：${meta.title}（${agent}）` : `切换执行 Agent：${meta.title}（${agent}）`)
      return this.view(meta, id)
    })
  }

  /**
   * #21 本稿角色覆盖（meta.yaml overrides.roles.<role>）：value 为 {agent?, model?, fallback?}，null 清除该角色的覆盖。
   * 只改 meta.yaml，一次提交；已定稿的稿拒绝（定稿后不再对话改稿，覆盖没有意义）。返回新的 overrides.roles。
   */
  async setRoleOverride(id, role, value) {
    await this.ensure()
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (isFrozen(meta)) throw new DeskError('frozen', `本稿已定稿，不能再改本稿的模型分工。${FROZEN_WAY_ON}`)
      const overrides = meta.overrides && typeof meta.overrides === 'object' && !Array.isArray(meta.overrides) ? meta.overrides : {}
      const roles = overrides.roles && typeof overrides.roles === 'object' && !Array.isArray(overrides.roles) ? { ...overrides.roles } : {}
      if (value) roles[role] = value
      else delete roles[role]
      meta.overrides = { ...overrides, roles }
      if (!Object.keys(roles).length) delete meta.overrides.roles
      await this.writeMeta(id, meta)
      const what = value?.model?.model ? `${value.model.model}` : '恢复全局'
      const commit = await this.commit([this.relOf(id)], `本稿模型分工：${meta.title} · ${role} → ${what}`)
      return { roles: meta.overrides.roles || {}, commit }
    })
  }

  /**
   * #25 开核实：记下本稿的独立核实会话（meta.verify_session_id；起草会话 session_id / agent_sessions 不动），阶段转核实，一次提交。
   * 冻结稿拒绝（R5）。每次开核实都是新会话（设计 §5.2：核实与起草隔开；多轮复用不做）。
   */
  async startVerify(id, sessionId, tokenHash = '') {
    await this.ensure()
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (isFrozen(meta)) throw new DeskError('frozen', `本稿已定稿，不再核实。${FROZEN_WAY_ON}`)
      meta.verify_session_id = sessionId
      // #25 核实令牌（只存 SHA-256）：submit_review 必须带上原文，Hermes 等拿不到会话身份时靠它区分核实会话与起草会话。
      if (tokenHash) meta.verify_token_sha256 = tokenHash
      meta.stage = 'verify'
      await this.writeMeta(id, meta)
      const commit = await this.commit([this.relOf(id)], `开核实：${meta.title}（核实会话 ${sessionId}）`)
      return { meta: this.view(meta, id), commit }
    })
  }

  /**
   * #14: clear a binding whose host session no longer exists, so the chat column starts empty and the next
   * chat.prepare creates (and archives) a fresh session. Only clears when the draft still refers to
   * `staleId` (a concurrent rebind wins); returns the current view either way. Touches meta.yaml only.
   */
  /** #45 reason：提交说明的开头（默认「解绑失效会话」；模式切换重开会话时为「模式切换重开会话」）。 */
  async unbindSession(id, staleId, reason = '解绑失效会话') {
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      // #15: the stale id may be any agent's session, bound or not; drop it from agent_sessions too.
      // A pre-#15 meta without that key keeps its shape (only session_id is cleared, as before).
      const sessions = agentSessions(meta)
      const inMap = Object.values(sessions).includes(staleId)
      if (!staleId || (meta.session_id !== staleId && !inMap)) return this.view(meta, id)
      if (meta.session_id === staleId) meta.session_id = ''
      if (meta.agent_sessions !== undefined) meta.agent_sessions = Object.fromEntries(Object.entries(sessions).filter(([, v]) => v !== staleId))
      await this.writeMeta(id, meta)
      await this.commit([this.relOf(id)], `${reason}：${meta.title}（${staleId}）`)
      return this.view(meta, id)
    })
  }

  /**
   * #14: every draft bound to a host session, as `{id, title, session_id}`. Read-only: reads meta.yaml
   * only and does not initialise a missing repository (used by scripts/archive-sessions.mjs).
   */
  async boundSessions() {
    const out = []
    const docs = join(this.root, 'docs')
    for (const y of await safeDir(docs)) for (const m of await safeDir(join(docs, y))) for (const id of await safeDir(join(docs, y, m))) {
      if (!ID_RE.test(id)) continue
      try {
        const v = this.view(await this.readMeta(id), id)
        if (v.session_id) out.push({ id, title: v.title, session_id: v.session_id })
      } catch { /* skip unreadable directories */ }
    }
    return out.sort((a, b) => a.id.localeCompare(b.id))
  }

  /**
   * #11 chat attachments stored in the draft's origin/ (never draft.md) with one commit; returns paths
   * relative to the draft directory. Used when the host upload fails, and always for office documents:
   * with `convert(buffer, name) → markdown`, an ATTACH_CONVERT_EXTS file is converted and the Markdown is
   * written next to the original as `<file>.md` in the same commit. A failed or empty conversion still
   * keeps the original and reports `convert_error`. A frozen draft's directory is not written.
   */
  async attach(id, name, buffer, { convert } = {}) {
    await this.ensure()
    if (!buffer?.length) throw new DeskError('invalid_input', '附件为空')
    if (buffer.length > ATTACH_FALLBACK_MAX_BYTES) throw new DeskError('too_large', `附件超过 ${ATTACH_FALLBACK_MAX_BYTES} 字节，无法存入稿件目录`)
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (isFrozen(meta)) throw new DeskError('frozen', `附件未存入。${FROZEN_WAY_ON}`)
      const raw = String(name).split(/[\\/]/).pop()
      const ext = raw.match(/\.[A-Za-z0-9]{1,8}$/)?.[0]?.toLowerCase() || ''
      const stem = slugify(ext ? raw.slice(0, -ext.length) : raw)
      const dir = join(this.dirOf(id), 'origin')
      await mkdir(dir, { recursive: true })
      let file = `${stem}${ext}`
      for (let i = 2; existsSync(join(dir, file)); i++) file = `${stem}-${i}${ext}`
      await writeFile(join(dir, file), buffer)
      const out = { path: `origin/${file}` }
      if (convert && ATTACH_CONVERT_EXTS.includes(ext.slice(1))) {
        try {
          const md = String(await convert(buffer, raw))
          if (!md.trim()) throw new Error('转换结果为空（扫描件或纯图片文档需要先 OCR）')
          await writeFile(join(dir, `${file}.md`), md, 'utf8')
          out.markdown = `origin/${file}.md`
        } catch (error) { out.convert_error = String(error?.message || error).replace(/^Error:\s*/, '').slice(0, 500) }
      }
      out.commit = await this.commit([this.relOf(id)], `附件：${meta.title} ← ${file}${out.markdown ? `（含 ${file}.md）` : ''}`)
      return out
    })
  }

  /**
   * 正文配图：把一张图片存进该稿 assets/（正文里写 ![图注](assets/文件名)，出件脚本只认稿件目录内的相对路径）。
   * 只收 ASSET_EXTS 且文件头对得上的图片；同名且内容相同直接复用（不重复存、不提交）；同名不同内容加 -2、-3…。
   */
  async addAsset(id, name, buffer) {
    await this.ensure()
    if (!buffer?.length) throw new DeskError('invalid_input', '图片是空的')
    if (buffer.length > ATTACH_FALLBACK_MAX_BYTES) throw new DeskError('too_large', `图片超过 ${ATTACH_FALLBACK_MAX_BYTES} 字节，无法存入稿件`)
    const kind = sniffImage(buffer)
    if (!kind) throw new DeskError('invalid_input', '不是可用的图片：只支持 PNG、JPG、GIF、BMP')
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (isFrozen(meta)) throw new DeskError('frozen', `图片未存入。${FROZEN_WAY_ON}`)
      const raw = String(name).split(/[\\/]/).pop()
      const rawExt = raw.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] || ''
      // 扩展名以文件头为准（.jpeg 与 .jpg 都算 jpg；改过后缀的按真实格式写）
      const ext = `.${kind === 'jpg' && rawExt.toLowerCase() === '.jpeg' ? 'jpeg' : kind}`
      const stem = slugify(rawExt ? raw.slice(0, -rawExt.length) : raw) || '图片'
      const dir = join(this.dirOf(id), 'assets')
      await mkdir(dir, { recursive: true })
      let file = `${stem}${ext}`
      for (let i = 2; existsSync(join(dir, file)); i++) {
        if ((await readFile(join(dir, file))).equals(buffer)) return { path: `assets/${file}`, bytes: buffer.length, reused: true, commit: '' }
        file = `${stem}-${i}${ext}`
      }
      await writeFile(join(dir, file), buffer)
      const commit = await this.commit([this.relOf(id)], `图片：${meta.title} ← ${file}`)
      return { path: `assets/${file}`, bytes: buffer.length, reused: false, commit }
    })
  }

  /** 该稿 assets/ 下能进正文的图片（按文件名排序）。 */
  async listAssets(id) {
    await this.readMeta(id)
    const dir = join(this.dirOf(id), 'assets')
    const out = []
    for (const name of (await safeDir(dir)).sort()) {
      const path = `assets/${name}`
      if (!ASSET_PATH_RE.test(path)) continue
      try { const info = await stat(join(dir, name)); if (info.isFile()) out.push({ path, bytes: info.size }) } catch { /* 读不到的跳过 */ }
    }
    return out
  }

  /** 读回一张图片给稿纸显示；只接受 assets/<文件名>，不出稿件目录。 */
  async readAsset(id, path) {
    const p = String(path)
    if (!ASSET_PATH_RE.test(p) || p.includes('..')) throw new DeskError('invalid_input', `图片路径不合法：${p.slice(0, 120)}（只能是 assets/图片名）`)
    await this.readMeta(id)
    const file = join(this.dirOf(id), p)
    let info
    try { info = await stat(file) } catch { throw new DeskError('not_found', `${p} 不存在`) }
    if (!info.isFile()) throw new DeskError('not_found', `${p} 不是文件`)
    if (info.size > ATTACH_FALLBACK_MAX_BYTES) throw new DeskError('too_large', `${p} 有 ${info.size} 字节，稿纸上显示不了（导出 Word 不受影响）`)
    const data = await readFile(file)
    return { path: p, bytes: data.length, media_type: ASSET_MIME[p.split('.').pop().toLowerCase()], data_base64: data.toString('base64') }
  }

  async rounds(id) {
    const dir = join(this.dirOf(id), 'changes')
    const out = []
    for (const name of (await safeDir(dir)).filter(n => /^\d{3,}\.yaml$/.test(n)).sort()) {
      try {
        const r = YAML.parse(await readFile(join(dir, name), 'utf8'))
        out.push(normalizeRound(r))
      } catch { /* ignore a corrupt round file */ }
    }
    return out.sort((a, b) => a.round - b.round)
  }

  async writeRound(id, round) {
    const file = join(this.dirOf(id), 'changes', `${String(round.round).padStart(3, '0')}.yaml`)
    await writeAtomic(file, YAML.stringify(round))
  }

  /** Assistant proposal: stage gate, stale base and anchor checks happen here, inside the tool. */
  /**
   * #25 guard(quote, after) → null | {blocked_by, reason}：润色阶段逐条过自动校验（设计 §8.3 第 1 条：数字、专名有变即拦截该条），
   * 被拦的条目照样写进本轮、status: blocked，不能接受。其他阶段不调用。
   */
  /** #45 via（可省略）：写在每条修改上的来源，no_tools = 无工具模式下页面从助手回复的文本格式解析出来的（change.adopt）；工具路径不传、条目不带该键。 */
  async propose(id, { base_hash, items, by = 'assistant', byModel = null, guard = null, via = '' }) {
    await this.ensure()
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      // Messages below are shown to the user verbatim: user-facing wording only (see REFUSAL_MARK).
      if (isFrozen(meta)) return { error: 'stage_forbidden', stage: meta.stage, message: `${REFUSAL_MARK.frozen}本稿已定稿，正文锁定。${FROZEN_WAY_ON}。` }
      if (!PROPOSE_STAGES.includes(meta.stage)) return { error: 'stage_forbidden', stage: meta.stage, message: `${REFUSAL_MARK.verify}核实阶段只出问题清单、不改稿。要改稿，请把阶段切回「起草」或「润色」。` }
      const body = await this.readBody(id)
      const hash = sha256(body)
      if (base_hash !== hash) return { error: 'stale_base', message: `${REFUSAL_MARK.stale}正文在助手读取之后又改过，这轮修改要按最新正文重新提出。`, body_hash: hash }
      const problems = []
      items.forEach((item, i) => {
        if (item.quote === '') return
        const at = locate(body, item.quote, item.para)
        if (at.error) problems.push({ index: i + 1, error: at.error, quote: item.quote.slice(0, 80) })
      })
      if (problems.length) return { error: problems[0].error, message: `${REFUSAL_MARK.anchor}有 ${problems.length} 处原文在正文里找不到或不唯一，整轮修改没有写入。`, problems }
      const rounds = await this.rounds(id)
      const round = {
        round: (rounds.at(-1)?.round || 0) + 1, stage: meta.stage, by: String(by).slice(0, 200), base_hash: hash, created_at: nowIso(),
        // #21: 每条修改记下出自哪个角色/Agent/模型（byModel 为 null 时省略，旧条目同样没有该键）。
        items: items.map((item, i) => {
          const blocked = meta.stage === 'polish' && guard ? guard(item.quote, item.after) : null
          return { id: `c${i + 1}`, para: item.para, quote: item.quote, after: item.after, reason: item.reason, basis: item.basis || '', status: blocked ? 'blocked' : 'pending', decided_at: '', ...(byModel ? { by: { ...byModel } } : {}), ...(ITEM_VIA.includes(via) ? { via } : {}), ...(blocked ? { blocked_by: blocked.blocked_by, block_reason: blocked.reason } : {}) }
        }),
      }
      await this.writeRound(id, round)
      const blocked = round.items.filter(i => i.status === 'blocked')
      const commit = await this.commit([this.relOf(id)], `修改提案：${meta.title} 第 ${round.round} 轮（${round.items.length} 条${blocked.length ? `，${blocked.length} 条被校验拦截` : ''}）`)
      return { round: round.round, count: round.items.length, commit, blocked: blocked.map(i => ({ id: i.id, para: i.para, reason: i.block_reason })) }
    })
  }

  /**
   * #22 换模型重写落库（设计文档 §5.4）。页面用另一个模型把第 `para` 段（原文 `quote`）重写成 `after`，用户选了新版后
   * 走这里：不写正文（R1），只生成一轮只有一条的 pending 修改，`via: rewrite`，by 记实际使用的模型。
   * - 闸门与 propose 同一口径：冻结稿、非 PROPOSE_STAGES（核实）、当前角色不是 propose 一律拒绝（`refusal`，以 REFUSAL_MARK 开头）。
   * - 选段之后正文可能改过：按 relocate 重新定位（先段号、再全文唯一命中），都不行就把这条记成 stale 写入，不猜位置。
   * - `check` 为真时只做闸门与定位检查，不写任何文件（页面在调模型之前先问一次，免得白跑一次模型再被拒）。
   * @returns {{status:'refused', error, message} | {status:'ok'|'proposed'|'stale', para, round?, item_id?, commit?, message}}
   */
  /** #25 guard：与 propose 同一个润色拦截函数（index.mjs polishGuardFor）；润色阶段命中即记 blocked，不能接受。 */
  async proposeRewrite(id, { para, quote, after = '', byModel, permission = 'propose', roleLabel = '', check = false, guard = null }) {
    await this.ensure()
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      const refused = rewriteRefusal(meta, permission, roleLabel)
      if (refused) return { status: 'refused', ...refused }
      const body = await this.readBody(id)
      const at = relocate(body, quote, para)
      if (check) {
        if (at.error) return { status: 'stale', para, message: `${REWRITE_STALE_MSG}（${at.error === 'anchor_ambiguous' ? '这段原文在正文里出现了不止一处' : '这段原文在正文里找不到'}）` }
        return { status: 'ok', para: at.para, message: '可以换模型重写' }
      }
      if (!String(after).trim()) throw new DeskError('invalid_input', '新版是空的，没有写入')
      if (after === quote) throw new DeskError('invalid_input', '新版与原文一字不差，没有写入')
      const rounds = await this.rounds(id)
      const hash = sha256(body)
      const model = str(byModel?.model)
      const at2 = nowIso()
      const blocked = !at.error && meta.stage === 'polish' && guard ? guard(quote, after) : null
      const item = {
        id: 'c1', para: at.error ? para : at.para, quote, after, reason: `换模型重写（${model || '未知模型'}）`, basis: '',
        status: at.error ? 'stale' : blocked ? 'blocked' : 'pending', decided_at: at.error ? at2 : '', ...(byModel ? { by: { ...byModel } } : {}), via: 'rewrite',
        ...(blocked ? { blocked_by: blocked.blocked_by, block_reason: blocked.reason } : {}),
      }
      const round = { round: (rounds.at(-1)?.round || 0) + 1, stage: meta.stage, by: `rewrite:${model || 'unknown'}`.slice(0, 200), base_hash: hash, created_at: at2, items: [item] }
      await this.writeRound(id, round)
      const commit = await this.commit([this.relOf(id)], at.error
        ? `换模型重写（失效）：${meta.title} 第 ${round.round} 轮 · ${model || '未知模型'}`
        : `换模型重写${blocked ? '（被校验拦截）' : ''}：${meta.title} 第 ${round.round} 轮 · 第 ${item.para} 段 · ${model || '未知模型'}`)
      if (at.error) return { status: 'stale', para: item.para, round: round.round, item_id: 'c1', commit, message: `${REWRITE_STALE_MSG}，这条已记为失效、没有写入正文；请重新划选后再试。` }
      if (blocked) return { status: 'blocked', para: item.para, round: round.round, item_id: 'c1', commit, message: `新版被自动校验拦截（${blocked.reason}）：润色不改事实，这条已记为「被拦截」，不能接受，正文没有改变。` }
      return { status: 'proposed', para: item.para, round: round.round, item_id: 'c1', commit, message: `已生成第 ${round.round} 轮修改（换模型重写 · ${model || '未知模型'}），在修改条上接受或拒绝。正文尚未改变。` }
    })
  }

  /**
   * #22 设置页「用量与采纳」：扫稿件仓库里每篇稿的 changes/*.yaml，按「模型 × 文体（meta.preset）」聚合条目状态。
   * 不另存统计账；每篇稿的计数按 meta.yaml 与 changes/*.yaml 的 (文件名, inode, 大小, mtime) 签名缓存在内存里，
   * 任一文件变化（写入都是原子改名，inode 必变）即重算该稿。by 缺失、是字符串（#21 之前的旧条目）或没有模型名的归「未知模型」。
   */
  async usage() {
    await this.ensure()
    if (!this.usageCache) this.usageCache = new Map()
    const seen = new Set()
    const rows = new Map()
    let docs = 0
    const docsDir = join(this.root, 'docs')
    for (const y of await safeDir(docsDir)) for (const m of await safeDir(join(docsDir, y))) for (const id of await safeDir(join(docsDir, y, m))) {
      if (!ID_RE.test(id)) continue
      const dir = join(docsDir, y, m, id)
      let sig
      try { sig = await usageSignature(dir) } catch { continue }
      seen.add(id)
      let entry = this.usageCache.get(id)
      if (!entry || entry.sig !== sig) {
        let preset = 'blank'
        try { preset = str((await this.readMeta(id)).preset) || 'blank' } catch { continue }
        entry = { sig, counts: usageCounts(await this.rounds(id), preset) }
        this.usageCache.set(id, entry)
      }
      docs++
      for (const [key, c] of entry.counts) {
        const row = rows.get(key) || { ...c, total: 0, accepted: 0, rejected: 0, pending: 0, stale: 0, rewrite: 0 }
        for (const k of ['total', 'accepted', 'rejected', 'pending', 'stale', 'rewrite']) row[k] += c[k]
        rows.set(key, row)
      }
    }
    for (const id of [...this.usageCache.keys()]) if (!seen.has(id)) this.usageCache.delete(id)
    // 采纳率 = 接受 ÷ 已决定（接受 + 拒绝）；一条都没决定时省略 rate（页面显示「—」）。
    const out = [...rows.values()].map(r => (r.accepted + r.rejected ? { ...r, rate: r.accepted / (r.accepted + r.rejected) } : r))
      .sort((a, b) => Number(a.model === '') - Number(b.model === '') || b.total - a.total || a.model.localeCompare(b.model) || a.preset.localeCompare(b.preset))
    return { rows: out, docs, items: out.reduce((n, r) => n + r.total, 0), root: this.root }
  }

  async decide(id, roundNo, itemIds, decision) {
    await this.ensure()
    return this.exclusive(async () => {
      const meta = await this.readMeta(id)
      if (isFrozen(meta)) throw new DeskError('frozen', `不能处理修改。${FROZEN_WAY_ON}`)
      if (decision === 'accept' && meta.stage === 'verify') throw new DeskError('stage_forbidden', '核实阶段不改稿')
      const round = (await this.rounds(id)).find(r => r.round === roundNo)
      if (!round) throw new DeskError('not_found', `第 ${roundNo} 轮修改不存在`)
      let body = await this.readBody(id)
      const touched = []
      const at = nowIso()
      // Paragraph numbers refer to the round's base body; map positions through the items
      // of this round that are already written instead of re-reading para against the new body.
      const base = decision === 'accept' ? await this.baseBody(id, round, body) : null
      const accepted = DraftRepo.acceptedOf(round)
      for (const itemId of itemIds) {
        const item = round.items.find(i => i.id === itemId)
        if (!item) throw new DeskError('not_found', `条目 ${itemId} 不存在`)
        // #25 被拦截的条目不能接受；「拒绝」= 知道了（记 decided_at，状态仍是 blocked，不再随 pending_changes 返回）。
        if (item.status === 'blocked' && decision === 'reject' && !item.decided_at) { item.decided_at = at; touched.push(item); continue }
        if (item.status !== 'pending') { touched.push(item); continue }
        if (decision === 'reject') { item.status = 'rejected'; item.decided_at = at; touched.push(item); continue }
        const found = item.quote === '' ? { index: -1 } : locateInRound({ base, body, accepted, item })
        if (found.error) item.status = 'stale'
        else { body = applyAt(body, item, found.index).body; item.status = 'accepted'; accepted.push(item) }
        item.decided_at = at
        touched.push(item)
      }
      await this.writeRound(id, round)
      const acceptedNow = touched.filter(i => i.status === 'accepted' && i.decided_at === at).map(i => i.id)
      if (acceptedNow.length) {
        await writeAtomic(join(this.dirOf(id), 'draft.md'), body)
        meta.body_hash = sha256(body)
        if (meta.stage === 'new') meta.stage = 'draft'
        await this.markStale(id, body)
      }
      await this.writeMeta(id, meta)
      const note = acceptedNow.length ? `接受修改：${meta.title} 第 ${roundNo} 轮 ${acceptedNow.join(',')}` : `${decision === 'reject' ? '拒绝' : '处理'}修改：${meta.title} 第 ${roundNo} 轮 ${itemIds.join(',')}`
      const commit = await this.commit([this.relOf(id)], note)
      return { body, body_hash: sha256(body), commit, items: touched }
    })
  }

  async search(query, limit = 10) {
    await this.ensure()
    const q = String(query)
    const hits = []
    const docs = join(this.root, 'docs')
    for (const y of await safeDir(docs)) for (const m of await safeDir(join(docs, y))) for (const id of await safeDir(join(docs, y, m))) {
      if (!ID_RE.test(id) || hits.length >= limit) continue
      let body
      try { body = await readFile(join(docs, y, m, id, 'draft.md'), 'utf8') } catch { continue }
      let i = body.indexOf(q)
      let title = id
      try { title = str((await this.readMeta(id)).title) || id } catch { /* keep id */ }
      while (i !== -1 && hits.length < limit) {
        hits.push({ doc_id: id, title, snippet: body.slice(Math.max(0, i - 40), i + q.length + 40).replace(/\n+/g, ' ') })
        i = body.indexOf(q, i + q.length)
      }
    }
    return hits
  }
}

/** #21 修改条目的 by：{role, agent, provider, model}，四个都是字符串；缺失或不是对象时返回 null（读出时省略）。 */
export function normalizeBy(by) {
  if (!by || typeof by !== 'object' || Array.isArray(by)) return null
  const out = { role: str(by.role).slice(0, 40), agent: str(by.agent).slice(0, 40), provider: str(by.provider).slice(0, 200), model: str(by.model).slice(0, 200) }
  return out.model || out.provider || out.role ? out : null
}

/** #25 被润色校验拦截的原因：数字有变 / 专名有变（设计 §3.3 blocked_by）。 */
export const BLOCKED_BY = ['number_changed', 'name_changed']
/** #22 条目来源：'rewrite' = 换模型重写；#45 'no_tools' = 无工具模式下从助手回复的文本格式落成（change.adopt）；经 propose_changes 工具提出的条目没有该键。 */
export const ITEM_VIA = ['rewrite', 'no_tools']
const REWRITE_STALE_MSG = '选段之后正文改过，按段号和原文都对不上这段了'

/**
 * #22 换模型重写的闸门（与 propose_changes 同一口径，文案以 REFUSAL_MARK 开头、只写给人看）。
 * 顺序：已定稿 → 不在 PROPOSE_STAGES（核实）→ 当前角色权限不是 propose。放行返回 null。
 */
export function rewriteRefusal(meta, permission = 'propose', roleLabel = '') {
  if (isFrozen(meta)) return { error: 'stage_forbidden', stage: str(meta.stage), message: `${REFUSAL_MARK.frozen}本稿已定稿，正文锁定，不能换模型重写。${FROZEN_WAY_ON}。` }
  if (!PROPOSE_STAGES.includes(meta.stage)) return { error: 'stage_forbidden', stage: str(meta.stage), message: `${REFUSAL_MARK.verify}核实阶段只出问题清单、不改稿，不能换模型重写。要改稿，请把阶段切回「起草」或「润色」。` }
  if (permission !== 'propose') return { error: 'role_forbidden', stage: str(meta.stage), message: `${REFUSAL_MARK.role}当前角色${roleLabel ? `「${roleLabel}」` : ''}在模型分工里是只读，不能换模型重写。要改稿，请在设置页「模型分工」把它的权限改成「可提修改」。` }
  return null
}

/** 统计缓存签名：meta.yaml 与 changes/ 下每个轮次文件的 (名, inode, 大小, mtime)。 */
async function usageSignature(dir) {
  const parts = []
  const s = await stat(join(dir, 'meta.yaml'))
  parts.push(`meta:${s.ino}:${s.size}:${s.mtimeMs}`)
  for (const name of (await safeDir(join(dir, 'changes'))).filter(n => /^\d{3,}\.yaml$/.test(n)).sort()) {
    const f = await stat(join(dir, 'changes', name))
    parts.push(`${name}:${f.ino}:${f.size}:${f.mtimeMs}`)
  }
  return parts.join('|')
}

/** 一篇稿的条目计数：Map<"provider\u0001model\u0001preset", {provider, model, preset, total, accepted, rejected, pending, stale, rewrite}>。 */
export function usageCounts(rounds, preset) {
  const out = new Map()
  for (const r of rounds) for (const i of r.items) {
    const by = normalizeBy(i.by)
    const provider = by?.model ? by.provider : ''
    const model = by?.model || ''
    const key = `${provider}\u0001${model}\u0001${preset}`
    const c = out.get(key) || { provider, model, preset, total: 0, accepted: 0, rejected: 0, pending: 0, stale: 0, rewrite: 0 }
    c.total++
    if (i.status === 'accepted') c.accepted++
    else if (i.status === 'rejected') c.rejected++
    else if (i.status === 'pending') c.pending++
    else c.stale++ // stale / blocked：失效或被拦截
    if (i.via === 'rewrite') c.rewrite++
    out.set(key, c)
  }
  return out
}

function normalizeRound(r) {
  return {
    round: Number(r?.round) || 1, stage: str(r?.stage), by: str(r?.by), base_hash: str(r?.base_hash), created_at: str(r?.created_at),
    items: (Array.isArray(r?.items) ? r.items : []).map(i => {
      const by = normalizeBy(i.by)
      return {
        id: str(i.id), para: Number.isInteger(i.para) && i.para >= 0 ? i.para : 0, quote: str(i.quote), after: str(i.after), reason: str(i.reason), basis: str(i.basis),
        status: ['pending', 'accepted', 'rejected', 'blocked', 'stale'].includes(i.status) ? i.status : 'pending', decided_at: str(i.decided_at),
        ...(by ? { by } : {}),
        ...(ITEM_VIA.includes(i.via) ? { via: i.via } : {}),
        ...(i.status === 'blocked' && BLOCKED_BY.includes(i.blocked_by) ? { blocked_by: i.blocked_by, block_reason: str(i.block_reason).slice(0, 500) } : {}),
      }
    }),
  }
}

async function safeDir(dir) {
  try { return (await readdir(dir, { withFileTypes: true })).filter(d => d.isDirectory() || d.isFile()).map(d => d.name).filter(n => !n.startsWith('.')) } catch { return [] }
}
