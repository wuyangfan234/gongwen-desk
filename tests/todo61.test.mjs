// #61 公开包检查与导出（scripts/pack-public.mjs）：排除规则、各类命中、Office 压缩包解开再查、导出干净树、本仓库公开面零命中。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { isExcluded, scanText, scanFile, unzipTexts, checkTree, exportTree, listFiles, HASHED_TOKENS, HASHED_CJK, HASHED_IPS, PLAIN_TERMS, EXCLUDE_RULES, INTERNAL_RES } from '../scripts/pack-public.mjs'

const ROOT = new URL('..', import.meta.url).pathname
const h16 = s => createHash('sha256').update(s.toLowerCase()).digest('hex').slice(0, 16)
const NO_HOME = { home: '', user: '' }
const kinds = hits => hits.map(x => `${x.kind}:${x.what}`)
// 用户目录样例拼出来写，免得本测试文件自己被公开检查判成泄露
const UH = n => ['', 'Users', n].join('/'), HH = n => ['', 'home', n].join('/'), WH = n => ['C:', 'Users', n].join('\\')

test('#61 排除规则：内部证据、依赖、.env*、日志、开发目录不进公开包；同名前缀的正常文件照常进', () => {
  assert.deepEqual(EXCLUDE_RULES, ['docs/evidence/', 'node_modules/', '.git/', '.agents/', '.hermes/', '.env', '.env.*', '*.log', '.DS_Store'])
  for (const p of ['docs/evidence/todo60-1.png', 'docs/evidence/sub/a.md', 'node_modules/yaml/index.js', 'sdk/node_modules/x/y.js', '.env', '.env.local', 'sub/.env.production', 'server.log', 'a/b/debug.log', '.agents/skills/x/SKILL.md', '.hermes/plans/p.md', '.DS_Store', 'docs/.DS_Store'])
    assert.equal(isExcluded(p), true, p)
  for (const p of ['docs/使用说明.md', 'docs/evidence.md', 'docs/evidencex/a.md', 'src/server/index.mjs', '.gitignore', 'env.mjs', 'tests/fixtures/todo58-sample.docx', 'catalog.md', 'scripts/export/sample/draft.md'])
    assert.equal(isExcluded(p), false, p)
})

test('#61 本机目录：当前 HOME、/Users/<名>、/home/<名>、C:\\Users\\<名> 都命中；示例名 u / user / example 放行', () => {
  const opts = { home: UH('alice'), user: 'alice' }
  assert.deepEqual(kinds(scanText(`库在 ${UH('alice')}/Documents/kb 里`, opts)), ['本机目录:当前用户的 HOME 路径'])
  assert.deepEqual(kinds(scanText(`见 ${HH('bob')}/kb 与 ${WH('carol')}\\kb`, NO_HOME)), ['本机目录:用户目录 bob', '本机目录:用户目录 carol'])
  assert.deepEqual(scanText('示例：/Users/u/Library/Fonts、/home/u/.fonts、/Users/example/x、/home/.hermes', NO_HOME), [])
  // 行号按命中位置算
  assert.equal(scanText(`a\nb\n${HH('dave')}/x`, NO_HOME)[0].line, 3)
})

test('#61 密钥形态：sk- / ghp_ / Dify app- / 私钥块 / 长 Bearer / JWT 命中；短串与占位不命中', () => {
  const s = (...p) => p.join('')
  const text = [s('sk-', 'A'.repeat(24)), s('ghp_', 'b'.repeat(36)), s('app-', 'C'.repeat(24)), s('-----BEGIN ', 'RSA PRIVATE KEY-----'), s('Bearer ', 'x'.repeat(40)), s('eyJ', 'a'.repeat(20), '.', 'b'.repeat(20), '.', 'c'.repeat(12)), s('AKIA', 'ABCDEFGHIJKLMNOP')].join('\n')
  assert.deepEqual(kinds(scanText(text, NO_HOME)).sort(), ['密钥:AWS 访问键', '密钥:Bearer 令牌', '密钥:Dify API Key', '密钥:GitHub 令牌', '密钥:JWT', '密钥:OpenAI 类密钥', '密钥:私钥'])
  assert.deepEqual(scanText("headers: { Authorization: 'Bearer {{api_key}}' }  sk-short  app-x", NO_HOME), [])
})

test('#62 内部痕迹：内部服务名 / 取证脚本 / 事故记录 / 非占位实体 ID / 个人邮箱命中；占位 ID、相近正常词不命中', () => {
  const s = (...p) => p.join('')
  const text = [s('ekko', '-todo'), s('isolated', '_host.sh'), s('事故', '处置记录'), s('proj-', '1a2b3c4d'), s('agent-', '5e6f7a8b'), s('td-', '9c0d1e2f'), s('someone@', 'gmail.com')].join('\n')
  const hits = scanText(text, NO_HOME)
  assert.deepEqual(kinds(hits), ['内部痕迹:内部服务名', '内部痕迹:内部取证脚本', '内部痕迹:内部事故记录', '内部痕迹:内部实体 ID', '内部痕迹:内部实体 ID', '内部痕迹:内部实体 ID', '内部痕迹:个人邮箱'])
  assert.deepEqual(hits.map(x => x.line), [1, 2, 3, 4, 5, 6, 7])
  const benign = ['proj-00000000', 'td-aaaaaaaa', 'ekko-studio', 'Ekko Studio', 'host isolated', 'proj-1a2b3c4', 'myproj-1a2b3c4dx', 'a@example.com', 'agent-hermes'].join('\n')
  assert.deepEqual(scanText(benign, NO_HOME), [])
  // 规则本身不以明文存这些词（脚本源码可被自身检查）
  const src = readFileSync(join(ROOT, 'scripts/pack-public.mjs'), 'utf8')
  assert.equal(scanText(src, NO_HOME).length, 0)
  assert.equal(INTERNAL_RES.length, 5)
})

test('#61 私有字样：通用旧称原样比对；个人标识只按哈希比对（ASCII 切词、中文滑窗、完整 IP），脚本里不存原文', async () => {
  for (const t of PLAIN_TERMS) assert.deepEqual(kinds(scanText(`前${t}后`, NO_HOME)), [`私有字样:${t}`])
  // 拿测试专用词临时登记哈希，验证三种比对方式（不往仓库里写任何真实标识）
  HASHED_TOKENS.push(h16('zqtestname')); HASHED_CJK.push({ len: 5, h: h16('测试单位甲') }); HASHED_IPS.push(h16('10.9.8.7'))
  try {
    assert.deepEqual(kinds(scanText('path /srv/ZqTestName/x', NO_HOME)), ['私有字样:个人标识（已哈希）'])
    assert.deepEqual(scanText('zqtestnames 不是同一个词', NO_HOME), [])
    assert.deepEqual(kinds(scanText('由东湖测试单位甲承办', NO_HOME)), ['私有字样:个人标识（已哈希）'])
    assert.deepEqual(kinds(scanText('主机 10.9.8.7 与 10.9.8.70', NO_HOME)), ['私有字样:私有主机地址（已哈希）'])
  } finally { HASHED_TOKENS.pop(); HASHED_CJK.pop(); HASHED_IPS.pop() }
  // 本地词表（--terms / GONGWEN_PRIVATE_TERMS）只报「本地词表命中」，不回显词本身
  assert.deepEqual(kinds(scanText('某某集团', { ...NO_HOME, terms: ['某某集团'] })), ['私有字样:本地词表命中'])
  // 脚本源码自己过一遍检查：词表写成转义 / 哈希，不会自己命中自己
  assert.deepEqual(scanText(await readFile(join(ROOT, 'scripts/pack-public.mjs'), 'utf8'), NO_HOME), [])
})

/** 最小 zip：一个条目 deflate、一个条目 stored（只写本脚本解析用到的字段）。 */
function zip(entries) {
  const locals = [], centrals = []
  let off = 0
  for (const [name, text, method] of entries) {
    const raw = Buffer.from(text), data = method === 8 ? deflateRawSync(raw) : raw, n = Buffer.from(name)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42)
    locals.push(lh, n, data); centrals.push(ch, n); off += 30 + n.length + data.length
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
  return Buffer.concat([...locals, cd, end])
}

test('#61 Office 文件按 zip 解开每个条目再查（作者元数据也在里面）；真实 docx 夹具可解开', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd-61-zip-'))
  try {
    const f = join(dir, 'a.docx')
    await writeFile(f, zip([['word/document.xml', '<w:t>正文</w:t>', 8], ['docProps/core.xml', `<dc:creator>${HH('erin')}/</dc:creator>`, 0]]))
    const r = await scanFile(f, NO_HOME)
    assert.equal(r.mode, 'zip')
    assert.deepEqual(r.hits.map(x => [x.entry, x.kind, x.what]), [['docProps/core.xml', '本机目录', '用户目录 erin']])
    const real = unzipTexts(await readFile(join(ROOT, 'tests/fixtures/todo58-sample.docx')))
    assert.ok(real.some(e => e.name === 'word/document.xml' && e.text.includes('<w:')), 'fixture docx entries readable')
    // 其他二进制按 latin1 与 UTF-16LE 两种读法查
    const b = join(dir, 'x.bin')
    await writeFile(b, Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(`${HH('frank')}/a`, 'utf16le')]))
    assert.deepEqual(kinds((await scanFile(b, NO_HOME)).hits), ['本机目录:用户目录 frank'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

async function fakeRepo() {
  const dir = await mkdtemp(join(tmpdir(), 'gd-61-repo-'))
  const w = async (p, t) => { await mkdir(join(dir, p, '..'), { recursive: true }); await writeFile(join(dir, p), t) }
  await w('.gitignore', 'node_modules/\n.env\n')
  await w('README.md', '# 公文写作台\n')
  await w('src/a.mjs', 'export const a = 1\n')
  await w('docs/evidence/run.json', `{"path": "${HH('grace')}/scratch"}\n`)
  await w('debug.log', 'x\n')
  await w('.env', 'KEY=1\n')
  await w('node_modules/x/index.js', 'module.exports = 1\n')
  execFileSync('git', ['init', '-q'], { cwd: dir })
  return { dir, w }
}

test('#61 checkTree / exportTree：排除项不进清单也不查；导出只含公开文件并附 sha256 清单；有命中拒绝导出', async () => {
  const { dir, w } = await fakeRepo()
  const out = await mkdtemp(join(tmpdir(), 'gd-61-out-'))
  try {
    const files = await listFiles(dir)
    assert.deepEqual(files, ['.gitignore', 'README.md', 'debug.log', 'docs/evidence/run.json', 'src/a.mjs'], 'git ls-files -co --exclude-standard (ignored .env / node_modules never listed)')
    const r = await checkTree(dir, NO_HOME)
    assert.deepEqual(r.files, ['.gitignore', 'README.md', 'src/a.mjs'])
    assert.deepEqual(r.excluded, ['debug.log', 'docs/evidence/run.json'])
    assert.deepEqual(r.findings, [], 'excluded evidence with a home path is not scanned')
    const e = await exportTree(dir, join(out, 'pub'), NO_HOME)
    assert.equal(e.written, 3)
    const shipped = execFileSync('find', ['.', '-type', 'f'], { cwd: join(out, 'pub'), encoding: 'utf8' }).split('\n').filter(Boolean).sort()
    assert.deepEqual(shipped, ['./.gitignore', './PUBLIC_MANIFEST.txt', './README.md', './src/a.mjs'])
    const manifest = await readFile(join(out, 'pub', 'PUBLIC_MANIFEST.txt'), 'utf8')
    assert.match(manifest, new RegExp(`${createHash('sha256').update('export const a = 1\n').digest('hex')}  19  src/a.mjs`))
    // 本地证据一个没删
    assert.ok(existsSync(join(dir, 'docs/evidence/run.json')) && existsSync(join(dir, '.env')))
    // 目标不合规
    await assert.rejects(exportTree(dir, join(out, 'pub'), NO_HOME), e => e.code === 'usage' && /不是空的/.test(e.message))
    await assert.rejects(exportTree(dir, join(dir, 'pub'), NO_HOME), e => e.code === 'usage' && /仓库里面/.test(e.message))
    // 公开文件里出现本机目录 → 拒绝导出、目标目录不建
    await w('src/b.mjs', `const p = '${HH('henry')}/kb'\n`)
    const bad = await checkTree(dir, NO_HOME)
    assert.deepEqual(bad.findings.map(x => [x.file, x.line, x.kind]), [['src/b.mjs', 1, '本机目录']])
    await assert.rejects(exportTree(dir, join(out, 'pub2'), NO_HOME), e => e.code === 'findings')
    assert.equal(existsSync(join(out, 'pub2')), false)
    // 没有 .git 时遍历目录（发行包里也能跑），排除规则同样生效
    await rm(join(dir, '.git'), { recursive: true, force: true })
    // 被排除的目录（docs/evidence/、node_modules/）整个不进去；被排除的单个文件（.env、*.log）列出后由 checkTree 归入排除
    assert.deepEqual(await listFiles(dir), ['.env', '.gitignore', 'README.md', 'debug.log', 'src/a.mjs', 'src/b.mjs'])
    assert.deepEqual((await checkTree(dir, NO_HOME)).files, ['.gitignore', 'README.md', 'src/a.mjs', 'src/b.mjs'])
  } finally { await rm(dir, { recursive: true, force: true }); await rm(out, { recursive: true, force: true }) }
})

test('#61 本仓库公开面：零命中，docs/evidence/ 全部排除且一个不少地留在本地', async () => {
  const r = await checkTree(ROOT)
  assert.deepEqual(r.findings, [])
  assert.equal(r.files.some(f => f.startsWith('docs/evidence/') || f.startsWith('node_modules/')), false)
  for (const f of ['README.md', 'docs/使用说明.md', 'docs/已知限制.md', 'CHANGELOG.md', 'plugin.json', 'contracts/plugin.json', 'dist/server.mjs', 'dist/client.mjs', 'layout.yaml', 'scripts/pack-public.mjs'])
    assert.ok(r.files.includes(f), f)
  // #62 公开仓从导出树建立、本来就没有 docs/evidence/：只在本机开发仓（有这个目录）锁住数目
  if (existsSync(join(ROOT, 'docs/evidence'))) assert.ok(r.excluded.filter(f => f.startsWith('docs/evidence/')).length > 100, 'evidence stays in the local repo')
})

test('#61 命令行：--check 通过退出 0；不认识的参数退出 2 并给用法', () => {
  const ok = spawnSync(process.execPath, [join(ROOT, 'scripts/pack-public.mjs'), '--check'], { encoding: 'utf8' })
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  assert.match(ok.stdout, /命中 0 处：可以公开/)
  const bad = spawnSync(process.execPath, [join(ROOT, 'scripts/pack-public.mjs'), '--bogus'], { encoding: 'utf8' })
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /用法：/)
})
