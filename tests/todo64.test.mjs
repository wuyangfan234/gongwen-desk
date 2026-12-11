// #64 纯 Node Word 出件、跨平台字体预览与内置 PDF/.doc 解析单元测试。
// 全量隔离外部工具与 Python（convertPath: ''、pythonProbe 全空、无效 python 路径），验证零外部依赖开箱即用。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, copyFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { AsyncLocalStorage } from 'node:async_hooks'

import { openZip, ZIP_FIXED_DOS_DATE, ZIP_FIXED_DOS_TIME } from '../src/server/zip-util.mjs'
import { loadLayout, normalizeLayout, parseMarkdown, previewLayout, visibleTextIndependent, squash } from '../src/server/export-layout.mjs'
import { detectFonts, fontDirs, scanFontFamilies, fontInstallHint } from '../src/server/fonts.mjs'
import { generateDocx } from '../src/server/docx-gen.mjs'
import { verifyDocx } from '../src/server/docx-verify.mjs'
import { buildNotes } from '../src/server/notes.mjs'
import { exportDocx, exportNotes, detectExportPython } from '../src/server/export.mjs'
import { pageItemsToText } from '../src/server/pdf-extract.mjs'
import { convertToMarkdown, converterStatus } from '../src/server/convert.mjs'
import { DraftRepo } from '../src/server/repo.mjs'
import { exportTitle, runExport, exportSummary } from '../src/client/export.mjs'
import { envRows, mountEnv } from '../src/client/settings-env.mjs'
import { guideSteps } from '../src/client/onboarding.mjs'
import { assertContracts, validateModel } from '../sdk/harness/contracts.mjs'

const ROOT = new URL('../', import.meta.url).pathname
const LAYOUT = join(ROOT, 'layout.yaml')
const SAMPLE_DIR = join(ROOT, 'scripts', 'export', 'sample')
const contract = assertContracts(JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8')))
const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const fx = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url))

/** 彻底隔离所有外部 CLI 与 Python（含 macOS /usr/bin/textutil 通过 platform:'linux' 屏蔽）。 */
const NOTHING = { searchPath: '', platform: 'linux', python: { env: {}, searchPath: '', common: false } }

async function setupServer(extra = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd64-srv-'))
  const data = await mkdtemp(join(tmpdir(), 'gd64-data-'))
  const rpc = new Map(), emitted = [], disposers = []
  const als = new AsyncLocalStorage()
  const ctx = {
    config: {}, log: { warn() {}, info() {} },
    get signal() { return als.getStore()?.controller.signal },
    get lifecycle() { const sc = als.getStore(); return sc ? { add(fn) { sc.disposers.push(fn) } } : { add(fn) { disposers.push(fn) } } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn) } }, tools: { register() {} } },
  }
  apply(ctx, { root, dataDir: data, convertPath: '', python: '/no/such/python3', pythonProbe: { env: {}, searchPath: '', common: false }, ...extra })
  const run = { identity: { userId: 1 }, messages: { emit: (type, d) => emitted.push({ type, data: d }) }, host: { sessions: {} } }
  const call = async (name, input) => {
    const scope = { controller: new AbortController(), disposers: [] }
    try { return await als.run(scope, () => rpc.get(name)(input, run)) } finally {
      scope.controller.abort(new Error('This operation was aborted'))
      for (const fn of scope.disposers) await fn()
    }
  }
  const wait = async task => {
    for (let i = 0; i < 500; i++) {
      const s = await call('task.get', { task })
      if (s.state !== 'running') return s
      await new Promise(r => setTimeout(r, 20))
    }
    throw new Error('task timeout')
  }
  return { root, data, call, wait, emitted, disposers, done: async () => { for (const fn of [...disposers].reverse()) await fn(); await rm(root, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) } }
}

/** 构造最小合法 PDF（支持纯文本层或空内容层，供单测使用）。 */
function makeMinimalPdf(streamContent, { encrypt = false } = {}) {
  const objs = []
  const add = body => { objs.push(body); return objs.length }
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>')
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const st = Buffer.from(streamContent, 'latin1')
  add(`<< /Length ${st.length} >>\nstream\n${streamContent}\nendstream`)
  const encId = encrypt ? add('<< /Filter /Standard /V 1 /R 2 /O (12345678901234567890123456789012) /U (12345678901234567890123456789012) /P -4 >>') : 0

  const parts = ['%PDF-1.4\n']
  const offsets = [0]
  for (let i = 0; i < objs.length; i++) {
    offsets.push(Buffer.byteLength(parts.join(''), 'latin1'))
    parts.push(`${i + 1} 0 obj\n${objs[i]}\nendobj\n`)
  }
  const xrefOff = Buffer.byteLength(parts.join(''), 'latin1')
  parts.push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`)
  for (let i = 1; i <= objs.length; i++) parts.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  parts.push(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R${encId ? ` /Encrypt ${encId} 0 R` : ''} >>\nstartxref\n${xrefOff}\n%%EOF\n`)
  return Buffer.from(parts.join(''), 'latin1')
}

// ================================================================ 1. 纯 Node 出件零 Python 依赖 + 确定性 ZIP
test('#64 pure Node exportDocx & exportNotes succeed with invalid python path and empty pythonProbe; deterministic 1980-01-01 ZIP', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd64-nopy-'))
  try {
    const repo = new DraftRepo(root)
    const body = '# 关于推进公文规范化的通知\n\n各部门：\n\n## 一、主要目标\n\n2026年__月__日前完成 12.5% 降本目标，覆盖 **核心业务** 3 项。\n\n表1 年度指标\n\n| 指标 | 目标值 | 说明 |\n| --- | --- | --- |\n| 响应时间 | 30 分钟 | 全天候响应，确保不延误重要事项处理 |\n\n注：以上数据为试行口径。\n\n办公室\n2026年12月9日\n'
    const { id } = await repo.create({ title: '公文规范化通知', preset: 'blank', start_mode: 'import', import_markdown: body, import_name: 'a.md' })

    const noPyOpts = { python: '/definitely/missing/python3', pythonProbe: { env: {}, searchPath: '', common: false } }
    const r1 = await exportDocx(repo, id, noPyOpts)
    assert.equal(r1.verify.ok, true, JSON.stringify(r1.verify.failed_items))
    assert.equal(r1.verify.fail, 0)
    assert.equal(r1.verify.chars.md, r1.verify.chars.docx)
    assert.equal(r1.preview_fonts, false)
    assert.equal(r1.font_substitutions, undefined)

    // 校验 ZIP 固定时间戳 1980-01-01 00:00:00
    const rawDocx = await readFile(r1.path)
    const zip = openZip(rawDocx)
    assert.ok(zip.names.length >= 9)
    for (const name of zip.names) {
      const st = zip.stat(name)
      assert.equal(st.modDate, ZIP_FIXED_DOS_DATE, `${name} modDate should be 1980-01-01`)
      assert.equal(st.modTime, ZIP_FIXED_DOS_TIME, `${name} modTime should be 00:00:00`)
    }
    // 验证下划线留白未被误吃
    const docXml = (await zip.read('word/document.xml')).toString('utf8')
    assert.match(docXml, /2026年__月__日前/)

    // 同稿同配置再次出件逐字节一致
    const r2 = await exportDocx(repo, id, noPyOpts)
    assert.equal(r2.sha256, r1.sha256)
    assert.equal(r2.commit, '')

    // 纯 Node exportNotes 零 Python 依赖
    const n = await exportNotes(repo, id, noPyOpts)
    assert.equal(n.path, 'out/写作说明.md')
    assert.match(n.markdown, /^# 写作说明\n\n稿件：公文规范化通知/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

// ================================================================ 2. GB/T 9704-2012 版式与 Python 参考脚本对拍
test('#64 GB/T 9704-2012 layout, presets, odd_even footer, list.bullet=dot, and cross-check against retained Python scripts', async t => {
  // 保留 Python 脚本作为参考基线
  for (const f of ['md2docx.py', 'verify_docx.py', 'notes.py', 'fonts.py', 'gw_common.py']) {
    assert.equal(existsSync(join(ROOT, 'scripts', 'export', f)), true, `keep scripts/export/${f}`)
  }

  // 非预览正式件的校验仍独立读取落盘 .docx 与 layout.yaml（与 docx-gen.mjs 解耦）
  const exportSrc = await readFile(new URL('../src/server/export.mjs', import.meta.url), 'utf8')
  assert.match(exportSrc, /const verifyOpts = isPreview[\s\S]*\?\s*\{\s*layoutObj: produced\.effective_layout[\s\S]*:\s*\{\s*layoutPath: layout,\s*preset: usePreset/)
  assert.match(exportSrc, /verifyDocx\(docx, verifyOpts\)/)

  // 测试 odd_even + list.bullet=dot + preset 深合并
  const baseLayout = await loadLayout(LAYOUT)
  const oddLayout = normalizeLayout({ ...baseLayout, footer: { ...baseLayout.footer, odd_even: true }, list: { ...baseLayout.list, bullet: 'dot' } })
  const oddMd = '# 关于奇偶页码的测试\n\n- 第一条\n- 第二条\n\n正文段落。\n'
  const oddGen = await generateDocx({ mdText: oddMd, layoutObj: oddLayout, haveFonts: new Set() })
  const oddVer = await verifyDocx(oddGen.buffer, { layoutObj: oddLayout, mdText: oddMd, haveFonts: new Set() })
  assert.equal(oddVer.ok, true, JSON.stringify(oddVer.rows.filter(r => r.result === 'FAIL')))
  const oddZip = openZip(oddGen.buffer)
  assert.equal(oddZip.has('word/footer1.xml'), true)
  assert.equal(oddZip.has('word/footer2.xml'), true)
  assert.match((await oddZip.read('word/settings.xml')).toString('utf8'), /evenAndOddHeaders/)

  // 样本稿件（draft.md 含图含表，gbt9704.md 含主送/表标题/表注/落款）纯 Node 自检全 PASS
  const tmp = await mkdtemp(join(tmpdir(), 'gd64-cross-'))
  try {
    // 改用候选探测替代写死 /usr/bin/python3；本机无可用 Python 依赖时打印说明（不阻断纯 Node 断言）
    const pyDet = await detectExportPython({ fresh: true })
    const pyBin = pyDet.ok ? pyDet.path : ''
    if (!pyBin) {
      t.diagnostic('跳过 Python 参考脚本双向对拍：本机未探测到同时装有 python-docx 与 PyYAML 的 Python 3.9+（纯 Node 校验照常通过）')
    }
    for (const file of ['draft.md', 'gbt9704.md']) {
      const mdPath = join(SAMPLE_DIR, file)
      const nodeOut = join(tmp, `node-${file}.docx`)
      const gen = await generateDocx({ mdPath, layoutPath: LAYOUT, docDir: SAMPLE_DIR, outPath: nodeOut })
      const ver = await verifyDocx(gen.buffer, { layoutPath: LAYOUT, mdPath })
      assert.equal(ver.ok, true, `${file} fails: ${JSON.stringify(ver.rows.filter(r => r.result === 'FAIL'))}`)
      assert.equal(ver.chars.md, ver.chars.docx)
      // 字符数与独立提取完全一致
      const wantLen = squash(visibleTextIndependent(await readFile(mdPath, 'utf8'))).length
      assert.equal(ver.chars.docx, wantLen)

      if (pyBin) {
        // 双向对拍：① Python verify_docx.py 验纯 Node 生成的 .docx → 0 FAIL
        const pyCheckNode = JSON.parse(execFileSync(pyBin, [join(ROOT, 'scripts/export/verify_docx.py'), '--docx', nodeOut, '--layout', LAYOUT, '--md', mdPath, '--json'], { encoding: 'utf8' }))
        assert.equal(pyCheckNode.ok, true, `verify_docx.py on node ${file}: ${JSON.stringify(pyCheckNode.rows.filter(r => r.result === 'FAIL'))}`)
        assert.equal(pyCheckNode.chars.md, pyCheckNode.chars.docx)

        // ② 纯 Node verifyDocx 验 Python md2docx.py 生成的 .docx → 0 FAIL
        const pyOut = join(tmp, `py-${file}.docx`)
        execFileSync(pyBin, [join(ROOT, 'scripts/export/md2docx.py'), '--in', mdPath, '--layout', LAYOUT, '--out', pyOut, '--doc-dir', SAMPLE_DIR], { stdio: 'pipe' })
        const nodeCheckPy = await verifyDocx(pyOut, { layoutPath: LAYOUT, mdPath })
        assert.equal(nodeCheckPy.ok, true, `docx-verify.mjs on python ${file}: ${JSON.stringify(nodeCheckPy.rows.filter(r => r.result === 'FAIL'))}`)
      }
    }

    // notes.mjs 与 scripts/export/notes.py 逐字节对拍
    const nodeNotes = (await buildNotes(SAMPLE_DIR)).markdown
    assert.match(nodeNotes, /^# 写作说明\n\n稿件：关于文化节相关资源联动合作有关情况的汇报/)
    if (pyBin) {
      const pyNotesPath = join(tmp, 'py-notes.md')
      execFileSync(pyBin, [join(ROOT, 'scripts/export/notes.py'), '--dir', SAMPLE_DIR, '--out', pyNotesPath], { stdio: 'pipe' })
      assert.equal(nodeNotes, await readFile(pyNotesPath, 'utf8'), 'notes.mjs matches notes.py byte-for-byte')
    }
  } finally { await rm(tmp, { recursive: true, force: true }) }
})

// ================================================================ 3. 跨平台字体扫描与 UI 本机预览版
test('#64 pure Node font scanning without fc-list and preview_fonts substitution via export.docx RPC + UI', async () => {
  // 跨平台目录解析
  assert.ok(fontDirs({ platform: 'win32', env: { WINDIR: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' } }).some(d => d.includes('Fonts')))
  assert.ok(fontDirs({ platform: 'linux', env: { XDG_DATA_HOME: '/home/u/.local/share' }, home: '/home/u' }).includes('/usr/share/fonts'))
  assert.ok(fontDirs({ platform: 'darwin', home: '/Users/u' }).includes('/System/Library/Fonts'))
  assert.match(fontInstallHint('darwin'), /本机预览版/)
  assert.match(fontInstallHint('win32'), /Windows/)
  assert.match(fontInstallHint('linux'), /Linux/)

  // 不使用 fc-list 时仅靠纯 Node 目录扫描仍可检测系统字体
  const det = await detectFonts({ useFc: false })
  assert.ok(det.families && det.families.size > 0, 'pure Node font dir scan found families without fc-list')
  assert.match(det.method, /扫描字体目录（\d+ 个文件）/)
  assert.doesNotMatch(det.method, /fc-list/)
  assert.deepEqual(scanFontFamilies(['/no/such/font-dir-xyz']), { names: null, count: 0 })

  // 走打包产物 dist/server.mjs 的 export.docx RPC（带 preview_fonts: true）
  const fakeHave = new Set(['Times New Roman', 'Songti SC', 'STFangsong', 'Heiti SC', 'Kaiti SC'])
  const s = await setupServer({ haveFonts: fakeHave })
  try {
    const { id } = await s.call('doc.create', { title: '预览测试', preset: 'blank', start_mode: 'import', import_markdown: '# 测试标题\n\n## 一、要点\n\n正文内容 123。\n', import_name: 'a.md' })
    // 先出正式件
    const formal = await s.wait((await s.call('export.docx', { id })).task)
    assert.equal(formal.state, 'done', formal.error)
    assert.equal(formal.export.name, '预览测试.docx')
    assert.equal(formal.export.check, 'out/校验.json')
    assert.equal(formal.export.preview_fonts, false)
    assert.equal(formal.export.font_substitutions, undefined)
    const docDir = (await s.call('doc.get', { id })).meta.path
    const formalCheckBefore = await readFile(join(docDir, 'out', '校验.json'), 'utf8')
    const formalStyles = (await openZip(await readFile(formal.export.path)).read('word/styles.xml')).toString('utf8')
    assert.match(formalStyles, /w:eastAsia="仿宋_GB2312"/)
    assert.match(formalStyles, /w:eastAsia="方正小标宋简体"/)

    // 再出本机预览版（不覆盖正式件，也不覆盖正式校验 out/校验.json）
    const prev = await s.wait((await s.call('export.docx', { id, preview_fonts: true })).task)
    assert.equal(prev.state, 'done', prev.error)
    validateModel(contract, 'exportResult', prev.export)
    assert.equal(prev.export.name, '预览测试-本机预览.docx')
    assert.equal(prev.export.check, 'out/校验-本机预览.json')
    assert.equal(prev.export.preview_fonts, true)
    assert.equal(prev.export.verify.ok, true, JSON.stringify(prev.export.verify.failed_items))
    assert.equal(prev.export.verify.fail, 0)
    assert.equal(existsSync(join(docDir, 'out', '校验-本机预览.json')), true, 'preview check JSON written separately')
    assert.equal(await readFile(join(docDir, 'out', '校验.json'), 'utf8'), formalCheckBefore, 'formal 校验.json untouched by preview export')
    const subMap = Object.fromEntries((prev.export.font_substitutions || []).map(x => [x.from, x.to]))
    assert.equal(subMap['方正小标宋简体'], 'Songti SC')
    assert.equal(subMap['仿宋_GB2312'], 'STFangsong')
    assert.equal(subMap['黑体'], 'Heiti SC')
    assert.equal(subMap['楷体_GB2312'], 'Kaiti SC')
    assert.equal(subMap['宋体'], 'Songti SC')
    const prevZip = openZip(await readFile(prev.export.path))
    const prevStyles = (await prevZip.read('word/styles.xml')).toString('utf8')
    assert.match(prevStyles, /w:eastAsia="STFangsong"/)
    assert.match(prevStyles, /w:eastAsia="Songti SC"/)
    assert.doesNotMatch(prevStyles, /w:eastAsia="仿宋_GB2312"/)
    assert.equal(existsSync(formal.export.path), true, 'formal docx preserved alongside preview docx')
  } finally { await s.done() }

  // 前端纯逻辑 + 桌面端导出「本机预览版」开关接线校验
  assert.match(exportTitle({ meta: { stage: 'frozen' }, body: '# 标题\n' }, { previewFonts: true }), /本机预览版/)
  const calls = []
  const fakeCtx = { rpc: { call: async (m, a) => { calls.push([m, a]); return m === 'export.docx' ? { task: 't1', stage: 'draft', draft: true } : { task: 't1', state: 'done', doc_id: 'x', error: '', kind: 'export', export: { doc_id: 'x', name: 'a-本机预览.docx', file: 'out/a-本机预览.docx', path: '/r/out/a-本机预览.docx', bytes: 1000, sha256: 'a'.repeat(64), notes: 'out/写作说明.md', check: 'out/校验-本机预览.json', preset: '', stage: 'draft', draft: true, commit: 'c', downloadable: true, preview_fonts: true, font_substitutions: [{ from: '仿宋_GB2312', to: 'STFangsong' }], verify: { ok: true, total: 20, pass: 20, warn: 0, fail: 0, failed_items: [], warn_items: [] }, warnings: [] } } } } }
  const uiRes = await runExport(fakeCtx, 'x', { previewFonts: true, sleep: async () => {} })
  assert.deepEqual(calls[0], ['export.docx', { id: 'x', preview_fonts: true }])
  const sum = exportSummary(uiRes)
  assert.match(sum.head, /^已导出本机预览版到 out\/a-本机预览\.docx/)
  assert.ok(sum.lines.some(l => l.includes('仿宋_GB2312 → STFangsong')))
  const clientSrc = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  assert.match(clientSrc, /'data-act': 'export-preview'/)
  assert.match(clientSrc, /本机预览版/)
  assert.match(clientSrc, /previewFonts/)
})

// ================================================================ 4. 内置纯 JS PDF 抽取（零外部 CLI）
test('#64 built-in pure JS PDF extraction without any external CLI: real fixture, plain text, scanned, encrypted, broken, abort', async () => {
  // 真实中文夹具（无 anydoc / pdftotext / python）
  const md = await convertToMarkdown(fx('todo58-sample.pdf'), '样稿.pdf', NOTHING)
  assert.match(md, /关于场馆安全检查的通知/)
  assert.match(md, /一、检查范围/)
  assert.match(md, /请于十二月十日前完成消防通道清理，逾期由项目组书面说明。/)
  assert.match(md, /120/)
  assert.match(md, /联系人：张三/)

  // 常规无 ActualText 的英文/数字 PDF
  const plainPdf = makeMinimalPdf('BT /F1 12 Tf 72 720 Td (Annual Report 2026) Tj ET')
  const plainMd = await convertToMarkdown(plainPdf, 'report.pdf', NOTHING)
  assert.match(plainMd, /Annual Report 2026/)

  // 纯扫描件/无文字层 PDF → 清晰中文提示
  const scanPdf = makeMinimalPdf('q 0 0 612 792 re f Q')
  await assert.rejects(convertToMarkdown(scanPdf, 'scan.pdf', NOTHING), /不含可提取的文字层|纯扫描件|OCR/)

  // 加密 PDF → 清晰中文提示
  const encPdf = makeMinimalPdf('BT /F1 12 Tf 72 720 Td (Secret) Tj ET', { encrypt: true })
  await assert.rejects(convertToMarkdown(encPdf, 'enc.pdf', NOTHING), /已加密/)

  // 损坏 PDF → 清晰中文提示
  await assert.rejects(convertToMarkdown(Buffer.from('not a pdf'), 'bad.pdf', NOTHING), /不是有效的 PDF 文档/)

  // AbortSignal 中止
  const ac = new AbortController(); ac.abort()
  await assert.rejects(convertToMarkdown(fx('todo58-sample.pdf'), 'a.pdf', { ...NOTHING, signal: ac.signal }), e => e.name === 'AbortError')

  // /ActualText 防错位：标记数量一致时正常替换；数量不一致（如嵌套 XObject 多出 BDC）时整页放弃补齐，保留原文不发生错位
  const makeItem = (str, x) => ({ str, transform: [12, 0, 0, 12, x, 700], width: 12, height: 12, hasEOL: false })
  const matchedItems = [
    { type: 'beginMarkedContentProps' }, makeItem('A', 10), { type: 'endMarkedContent' },
    { type: 'beginMarkedContentProps' }, makeItem('B', 30), { type: 'endMarkedContent' },
  ]
  assert.equal(pageItemsToText(matchedItems, ['甲', '乙']), '甲 乙')
  const mismatchedItems = [
    { type: 'beginMarkedContentProps' }, makeItem('嵌套页眉', 10), { type: 'endMarkedContent' },
    { type: 'beginMarkedContentProps' }, makeItem('正文一', 60), { type: 'endMarkedContent' },
    { type: 'beginMarkedContentProps' }, makeItem('正文二', 110), { type: 'endMarkedContent' },
  ]
  assert.equal(pageItemsToText(mismatchedItems, ['错位一', '错位二']), '嵌套页眉 正文一 正文二')
})

// ================================================================ 5. 内置纯 JS .doc OLE2 兜底抽取（零外部 CLI）
test('#64 built-in pure JS .doc OLE2 extraction without any external CLI: real fixture, encrypted, disguised RTF, broken', async () => {
  // 真实二进制 .doc 夹具（PATH="" 且 platform:'linux'，完全不走 textutil/antiword/catdoc/soffice/anydoc）
  const md = await convertToMarkdown(fx('todo58-sample.doc'), '旧版.doc', NOTHING)
  assert.match(md, /关于场馆安全检查的通知/)
  assert.match(md, /一、检查范围/)
  assert.match(md, /请于十二月十日前完成消防通道清理，逾期由项目组书面说明。/)
  assert.match(md, /\| 项目 \| 数量 \| 备注 \|/)
  assert.match(md, /\| 展位 \| 120 \| 含\\\|特装 \|/)
  assert.match(md, /联系人：张三/)

  // 加密 .doc（把真实 .doc 的 WordDocument FIB flags fEncrypted 位 0x0100 置 1）
  const encDoc = Buffer.from(fx('todo58-sample.doc'))
  // WordDocument 从扇区 25 开始，文件偏移 = (25 + 1) * 512 = 13312
  const wdOff = (25 + 1) * 512
  assert.equal(encDoc.readUInt16LE(wdOff), 0xa5ec)
  encDoc.writeUInt16LE(encDoc.readUInt16LE(wdOff + 10) | 0x0100, wdOff + 10)
  await assert.rejects(convertToMarkdown(encDoc, '加密.doc', NOTHING), /已加密/)

  // 伪装为 .doc 的 RTF 文件也能内置解析
  const rtfAsDoc = await convertToMarkdown(fx('todo58-sample.rtf'), '伪装.doc', NOTHING)
  assert.match(rtfAsDoc, /关于场馆安全检查的通知/)

  // 损坏 .doc → 清晰中文提示
  await assert.rejects(convertToMarkdown(Buffer.from('broken doc bytes'), '坏.doc', NOTHING), /不是有效的 Word 97-2003/)
})

// ================================================================ 5b. 打包产物 dist/server.mjs 端到端导入 .pdf / .doc（零外部工具）
test('#64 bundled dist/server.mjs doc.import_file handles real .pdf and .doc with zero external CLI', async () => {
  const s = await setupServer()
  try {
    for (const [name, file] of [['公文.pdf', 'todo58-sample.pdf'], ['旧版.doc', 'todo58-sample.doc']]) {
      const { task } = await s.call('doc.import_file', { preset: 'blank', name, data_base64: fx(file).toString('base64') })
      const st = await s.wait(task)
      assert.deepEqual([st.state, st.error], ['done', ''], `${name}: ${st.error}`)
      const doc = await s.call('doc.get', { id: st.doc_id })
      assert.match(doc.body, /关于场馆安全检查的通知/, name)
      assert.match(doc.body, /消防通道清理/, name)
    }
  } finally { await s.done() }
})

// ================================================================ 6. env.info + 运行环境面板 + 开箱引导
test('#64 env.info, settings-env & onboarding show pure Node ready and Python/CLI as optional without blocking warnings', async () => {
  const s = await setupServer()
  try {
    const env = await s.call('env.info', null)
    validateModel(contract, 'envInfo', env)
    assert.deepEqual(env.export_engine, { ok: true, mode: '内置纯 Node（无需安装 Python）', layout_ok: true })
    assert.equal(env.converters.every(c => c.ok), true)
    assert.equal(env.fonts.checked, true)
    assert.doesNotMatch(env.install_hint || '', /【导出 Word】|【\.pdf 转换】|【\.doc 转换】/)

    // settings-env envRows 无误导阻断 bad 状态
    const rows = envRows(env)
    const by = Object.fromEntries(rows.map(r => [r[0], r]))
    assert.equal(by['Word 出件引擎'][2], 'ok')
    assert.equal(by['Python（可选增强）'][2], '')
    assert.match(by['Python（可选增强）'][1], /可选：已内置纯 Node 出件引擎/)
    assert.equal(by['文档转换 .pdf'][2], 'ok')
    assert.equal(by['文档转换 .doc'][2], 'ok')
    assert.notEqual(by['公文字体'][2], 'bad', 'missing GB/T fonts should be warn/ok, never blocking bad')

    // onboarding 第 2 步显示纯 Node 出件已就绪，不再因缺 Python 报 bad
    const steps = guideSteps({
      presets: { ok: true, value: { items: [{ id: 'blank', name: '空白' }, { id: 'tong-zhi', name: '通知' }], root: '/r' } },
      env: { ok: true, value: env },
      roles: { ok: true, value: { roles: [{ id: 'draft', model: { provider: 'ark', model: 'm1' } }] } },
      sources: { ok: true, value: { sources: [] } },
    })
    assert.equal(steps[1].state, 'ok')
    assert.match(steps[1].lines[0].text, /导出 Word：已就绪（内置纯 Node（无需安装 Python））/)

    // mountEnv 烟雾测试（极简假 DOM）：无全装字体时标「可选说明（不阻塞使用）」而非「要补装的东西」
    const mk = (tag, attrs = {}, ...kids) => {
      const e = { tag, attrs, children: [], textContent: '', disabled: false, replaceChildren(...k) { this.children = k.flat().filter(Boolean) } }
      for (const [k, v] of Object.entries(attrs || {})) if (k === 'text') e.textContent = v
      e.children.push(...kids.flat().filter(Boolean))
      return e
    }
    const texts = el => (typeof el === 'string' ? el : `${el.textContent || ''} ${(el.children || []).map(texts).join(' ')}`)
    const box = mk('div')
    await mountEnv(box, { rpc: { call: async () => env } }, { h: mk, errText: String })
    const rendered = texts(box)
    assert.match(rendered, /内置纯 Node（无需安装 Python）/)
    assert.doesNotMatch(rendered, /要补装的东西/)
  } finally { await s.done() }

  // 确认 converterStatus 在零工具与有工具下均 ok: true
  const st = converterStatus({ searchPath: '', platform: 'linux' })
  assert.equal(st.every(r => r.ok), true)
  assert.equal(st.find(r => r.formats === '.pdf').via, '内置纯 JS（无需安装）')
  assert.equal(st.find(r => r.formats === '.doc').via, '内置 OLE2（无需安装）')

  // 样式校验：.gd-env-warn 使用带浅/深色定义的 --gd-warn 主题变量
  const css = await readFile(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  assert.match(css, /--gd-warn:\s*#b26a00;/)
  assert.match(css, /--gd-warn:\s*#f0b429;/)
  assert.match(css, /\.gd-settings td\.gd-env-warn::before\s*\{[^}]*var\(--gd-warn,\s*#b26a00\)/)
})

// ================================================================ 7. 大稿件出件途中 AbortSignal 真实中止
test('#64 large draft mid-export AbortSignal cancels cleanly during pure Node generation without writing or committing out/', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gd64-abort-'))
  try {
    const lines = ['# 关于大型综合专项排查整改方案的通知', '']
    for (let i = 1; i <= 3000; i++) {
      lines.push(`第 ${i} 段：各单位须在 2026 年 12 月 31 日前完成第 ${i} 项重点任务台账核验并形成书面报告。`, '')
    }
    const bigMd = lines.join('\n')

    // (a) 直接测 generateDocx：同步完成解析与前 200 块后，在 bi=200 的 setImmediate 让出点被实时中止，且不写盘
    const baseLayout = await loadLayout(LAYOUT)
    const directOut = join(root, 'never-written.docx')
    const ac1 = new AbortController()
    let abortedAtYield = false
    setImmediate(() => { abortedAtYield = true; ac1.abort() })
    await assert.rejects(
      generateDocx({ mdText: bigMd, layoutObj: baseLayout, outPath: directOut, haveFonts: new Set(), signal: ac1.signal }),
      e => e.message === '出件已中止',
    )
    assert.equal(abortedAtYield, true)
    assert.equal(existsSync(directOut), false, 'mid-loop abort must not write docx to disk')

    // (b) 端到端测 exportDocx：大稿件出件途中触发 AbortSignal，返回 export_failed 且不向 out/ 落盘或提交
    const repo = new DraftRepo(root)
    const { id } = await repo.create({
      title: '大稿件中止测试', preset: 'blank', start_mode: 'import',
      import_markdown: bigMd, import_name: 'big.md',
    })
    const ac2 = new AbortController()
    setImmediate(() => ac2.abort())
    await assert.rejects(
      exportDocx(repo, id, {
        python: '/no/such/python3',
        pythonProbe: { env: {}, searchPath: '', common: false },
        haveFonts: new Set(),
        signal: ac2.signal,
      }),
      e => e.code === 'export_failed' && /出件已中止/.test(e.message),
    )
    const outDir = join(repo.dirOf(id), 'out')
    const producedFiles = existsSync(outDir) ? (await import('node:fs')).readdirSync(outDir).filter(n => !n.startsWith('.')) : []
    assert.deepEqual(producedFiles, [], 'no docx or check files left in out/ after mid-export abort')
  } finally { await rm(root, { recursive: true, force: true }) }
})
