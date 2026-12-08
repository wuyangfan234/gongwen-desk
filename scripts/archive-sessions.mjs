#!/usr/bin/env node
// #14 存量清理：把稿件库里每篇稿绑定的宿主会话在 Studio 归档，让它们不再出现在会话列表。
// 只读 meta.yaml、只调宿主 HTTP 归档接口（与 SDK sessions.archive 同一路径），不改、不删任何稿件文件。
//
// 用法：node scripts/archive-sessions.mjs [--root <稿件库>] [--base <宿主地址>] [--profile <Profile>] [--dry-run]
//   --root     稿件库，默认 ~/Documents/gongwen-desk-drafts（与插件配置 draftsRoot 同一口径）
//   --base     宿主地址，默认 http://127.0.0.1:8648
//   --profile  宿主 Profile，默认 default
//   --dry-run  只列出将要归档的会话，不调用宿主
// 令牌：环境变量 GONGWEN_HOST_TOKEN；未设时读 ~/.hermes-web-ui/profiles/<Profile>/.model-run-token。
// 令牌只在进程内使用，不打印。
// 输出：每个会话一行，最后一行「归档 N 条 / 跳过 M 条」（跳过 = 会话在宿主已不存在）；
// 其他失败另计「失败 K 条」并以退出码 1 结束。
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { DraftRepo, resolveRoot } from '../src/server/repo.mjs'

/** Archive every bound session; `request(path)` POSTs and resolves `{status, text}`. */
export async function archiveBoundSessions(repo, request, { dryRun = false, log = console.log } = {}) {
  const bound = await repo.boundSessions()
  const tally = { archived: 0, skipped: 0, failed: 0 }
  for (const { id, title, session_id: sid } of bound) {
    if (dryRun) { log(`将归档  ${sid}  《${title}》`); continue }
    const { status, text } = await request(`/api/studio/sessions/${encodeURIComponent(sid)}/archive`)
    if (status >= 200 && status < 300) { tally.archived++; log(`已归档  ${sid}  《${title}》`) }
    else if (status === 404) { tally.skipped++; log(`跳过    ${sid}  《${title}》：会话已不存在`) }
    else { tally.failed++; log(`失败    ${sid}  《${title}》（${id}）：HTTP ${status} ${String(text).slice(0, 200)}`) }
  }
  return { bound: bound.length, ...tally }
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      root: { type: 'string' }, base: { type: 'string', default: 'http://127.0.0.1:8648' },
      profile: { type: 'string', default: 'default' }, 'dry-run': { type: 'boolean', default: false },
    },
  })
  const root = resolveRoot(args.root)
  if (!existsSync(join(root, 'docs'))) { console.error(`稿件库不存在：${root}`); process.exit(2) }
  const repo = new DraftRepo(root)
  let token = process.env.GONGWEN_HOST_TOKEN || ''
  if (!token && !args['dry-run']) {
    const file = join(homedir(), '.hermes-web-ui', 'profiles', args.profile, '.model-run-token')
    try { token = (await readFile(file, 'utf8')).trim() } catch { console.error(`拿不到宿主令牌：未设 GONGWEN_HOST_TOKEN，也读不到 ${file}`); process.exit(2) }
  }
  const base = args.base.replace(/\/+$/, '')
  const request = async path => {
    try {
      const res = await fetch(`${base}${path}`, {
        method: 'POST', redirect: 'error', body: '{}',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Hermes-Profile': args.profile },
      })
      return { status: res.status, text: await res.text() }
    } catch (error) { return { status: 0, text: String(error.message || error) } }
  }
  console.log(`稿件库：${root}`)
  const out = await archiveBoundSessions(repo, request, { dryRun: args['dry-run'] })
  if (args['dry-run']) { console.log(`（试运行）绑定会话 ${out.bound} 条，未调用宿主`); return }
  console.log(`归档 ${out.archived} 条 / 跳过 ${out.skipped} 条${out.failed ? ` / 失败 ${out.failed} 条` : ''}`)
  if (out.failed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
