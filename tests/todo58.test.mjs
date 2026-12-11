// #58 解除本机强依赖：内置文档转换（convert.mjs，免 anydoc）、导出 Python 自动探测（export.mjs）、
// env.info 与设置页「运行环境」（settings-env.mjs）。外部工具与 Python 一律用假脚本 / 空 PATH 隔离本机环境。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, chmod, mkdir, symlink } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { AsyncLocalStorage } from 'node:async_hooks'
import { execFileSync } from 'node:child_process'
import {
  convertToMarkdown, convertBuiltin, extractPlainText, converterStatus, decodeText, parseCsv, rtfToText, formatNumber,
  markdownTable, missingToolHint, openZip, pdfTextToMarkdown, BUILTIN_EXTS, TOOL_CHAIN,
} from '../src/server/convert.mjs'
import { pythonCandidates, detectExportPython, probePython, pythonInstallHint, resetPythonCache, noPythonError, exportDocx, PYTHON_CACHE_MS } from '../src/server/export.mjs'
import { DraftRepo } from '../src/server/repo.mjs'
import { envRows, hintCommands } from '../src/client/settings-env.mjs'
import { IMPORT_ACCEPT } from '../src/client/newdoc.mjs'
import { SAMPLE_ACCEPT } from '../src/client/presets.mjs'
import { exportSummary } from '../src/client/export.mjs'

const contract = JSON.parse(await readFile(new URL('../contracts/plugin.json', import.meta.url), 'utf8'))
const entry = existsSync(new URL('../dist/server.mjs', import.meta.url)) ? '../dist/server.mjs' : '../src/server/index.mjs'
const { apply } = await import(entry)
const { validateModel } = await import('../sdk/harness/contracts.mjs')
const fx = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url))
const ROOT = new URL('../', import.meta.url).pathname
/** 「什么都没装」：外部工具 PATH 为空目录，Python 候选不看本机任何位置。 */
const NOTHING = { searchPath: '', python: { env: {}, searchPath: '', common: false } }

// ---------------------------------------------------------------- 造 zip（存储方式，不压缩）
function makeZip(files, { encrypt = [] } = {}) {
  const locals = [], centrals = []
  let off = 0
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text)
    const nb = Buffer.from(name)
    const flags = 0x800 | (encrypt.includes(name) ? 1 : 0)
    const crc = crc32(data)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(0, 8)
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8)
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42)
    locals.push(lh, nb, data); centrals.push(ch, nb)
    off += 30 + nb.length + data.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
  return Buffer.concat([...locals, cd, end])
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
const p = (text, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`

/** 一个可执行假脚本。 */
async function script(dir, name, body) {
  const f = join(dir, name)
  await writeFile(f, `#!/bin/sh\n${body}\n`)
  await chmod(f, 0o755)
  return f
}
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const waitFile = async file => { for (let i = 0; i < 250 && !existsSync(file); i++) await new Promise(r => setTimeout(r, 20)); return Number((await readFile(file, 'utf8')).trim()) }

// ================================================================ 内置转换
test('#58 builtin .docx without anydoc: Title → #, headings shift one level, numbering, bullets, table with escaped |', async () => {
  const md = await convertToMarkdown(fx('todo58-sample.docx'), '样稿.docx', NOTHING)
  assert.equal(md, [
    '# 关于场馆安全检查的通知', '## 一、检查范围', '请于十二月十日前完成消防通道清理，逾期由项目组书面说明。', '1. 第一项要点', '2. 第二项要点', '- 圆点条目',
    '| 项目 | 数量 | 备注 |\n| --- | --- | --- |\n| 展位 | 120 | 含\\|特装 |\n| 通道 | 8 |   |', '联系人：张三',
  ].join('\n\n') + '\n')
  // 旧夹具（只有 document.xml、没有样式表）照样读得出
  assert.match(await convertToMarkdown(fx('attach-sample.docx'), 'a.docx', NOTHING), /^关于场馆安全检查的意见\n\n请于十二月十日前完成消防通道清理，逾期由项目组书面说明。\n$/)
})

test('#58 docx numbering: chineseCounting「%1、」, style-linked numbering, lvlOverride start; deleted text, field codes and mc:Fallback are skipped', async () => {
  const numbering = `<w:numbering ${W}>
    <w:abstractNum w:abstractNumId="7"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="chineseCounting"/><w:lvlText w:val="%1、"/></w:lvl>
      <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="chineseCounting"/><w:lvlText w:val="（%2）"/></w:lvl>
      <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%3."/><w:suff w:val="nothing"/></w:lvl></w:abstractNum>
    <w:num w:numId="3"><w:abstractNumId w:val="7"/></w:num>
    <w:num w:numId="4"><w:abstractNumId w:val="7"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="9"/></w:lvlOverride></w:num></w:numbering>`
  const styles = `<w:styles ${W}><w:style w:type="paragraph" w:styleId="ZhengWenH1"><w:name w:val="公文一级"/><w:pPr><w:numPr><w:numId w:val="3"/></w:numPr></w:pPr></w:style>
    <w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style></w:styles>`
  const body = [
    p('总体要求', '<w:pStyle w:val="ZhengWenH1"/>'),
    p('分项', '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="3"/></w:numPr>'),
    p('细目', '<w:numPr><w:ilvl w:val="2"/><w:numId w:val="3"/></w:numPr>'),
    p('分项二', '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="3"/></w:numPr>'),
    p('保障措施', '<w:pStyle w:val="ZhengWenH1"/>'),
    p('从九开始', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="4"/></w:numPr>'),
    p('标题样式按名字认', '<w:pStyle w:val="1"/>'),
    '<w:p><w:r><w:t>保留</w:t></w:r><w:del><w:r><w:delText>删掉的</w:delText></w:r></w:del><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:t>文字</w:t></w:r></w:p>',
    '<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><w:txbxContent>' + p('文本框里一句') + '</w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>' + p('文本框里一句') + '</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>',
  ].join('')
  const docx = makeZip({ 'word/document.xml': `<w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`, 'word/styles.xml': styles, 'word/numbering.xml': numbering })
  assert.equal(await convertBuiltin(docx, 'n.docx'), ['一、总体要求', '（一）分项', '1.细目', '（二）分项二', '二、保障措施', '九、从九开始', '# 标题样式按名字认', '保留文字', '文本框里一句'].join('\n\n') + '\n')
})

test('#58 formatNumber: 中文计数、带圈、全角、字母、罗马', () => {
  assert.deepEqual([1, 10, 11, 20, 21, 99, 100, 105, 110].map(n => formatNumber(n, 'chineseCounting')), ['一', '十', '十一', '二十', '二十一', '九十九', '一百', '一百零五', '一百一十'])
  assert.deepEqual([formatNumber(3, 'decimalEnclosedCircle'), formatNumber(12, 'decimalFullWidth'), formatNumber(28, 'lowerLetter'), formatNumber(14, 'upperRoman'), formatNumber(5, 'decimal'), formatNumber(2026, 'ideographDigital')],
    ['③', '１２', 'ab', 'XIV', '5', '二〇二六'])
})

test('#58 builtin .xlsx / .pptx / .odt / .rtf / .csv / GBK .txt — no external command needed', async () => {
  assert.equal(await convertToMarkdown(fx('todo58-sample.xlsx'), 'a.xlsx', NOTHING), '## s\n\n| 项目 | 数量 | 备注 |\n| --- | --- | --- |\n| 展位 | 120 | 含,特装 |\n| 通道 | 8 |   |\n')
  // 演示文稿按 sldIdLst 顺序（夹具里第 2 个文件排第 1 页），表格成 Markdown 表，&amp; 解码
  assert.equal(await convertToMarkdown(fx('todo58-sample.pptx'), 'a.pptx', NOTHING), '## 第 1 页\n\n动漫节总结汇报\n\n主办：会展中心 & 合作方\n\n## 第 2 页\n\n第二页标题\n\n| 指标 | 数值 |\n| --- | --- |\n| 观众 | 3.2 万人次 |\n')
  const odt = await convertToMarkdown(fx('todo58-sample.odt'), 'a.odt', NOTHING)
  assert.match(odt, /^# 关于场馆安全检查的通知\n\n## 一、检查范围\n\n请于十二月十日前完成消防通道清理，逾期由项目组书面说明。\n\n- 第一项要点\n\n- 第二项要点\n\n- 圆点条目\n\n\| 项目 \| 数量 \| 备注 \|/)
  const rtf = await convertToMarkdown(fx('todo58-sample.rtf'), 'a.rtf', NOTHING)
  assert.match(rtf, /^关于场馆安全检查的通知\n\n一、检查范围\n\n请于十二月十日前完成消防通道清理，逾期由项目组书面说明。\n\n/)
  assert.match(rtf, /联系人：张三\n$/)
  assert.equal(await convertToMarkdown(Buffer.from('名称,数量\n"展位,特装","1""2"\n'), 'a.csv', NOTHING), '| 名称 | 数量 |\n| --- | --- |\n| 展位,特装 | 1"2 |\n')
  const gbk = Buffer.from([0xc4, 0xe3, 0xba, 0xc3, 0xa3, 0xac, 0xca, 0xc0, 0xbd, 0xe7]) // 「你好，世界」GBK
  assert.equal(await convertToMarkdown(gbk, '记事本.txt', NOTHING), '你好，世界')
  assert.equal(decodeText(Buffer.from('\ufeff# 标题\n')), '# 标题\n')
  assert.deepEqual(BUILTIN_EXTS, ['docx', 'xlsx', 'pptx', 'odt', 'rtf', 'md', 'markdown', 'txt', 'csv'])
})

test('#58 rtf: \\uN with \\uc skip, \\\'hh in the declared code page, skipped destinations', () => {
  const rtf = "{\\rtf1\\ansi\\ansicpg936{\\fonttbl{\\f0 SimSun;}}{\\*\\generator x;}\\uc1\\u20013?\\u25991? \\'c4\\'e3\\'ba\\'c3\\par \\'b5\\'da\\'b6\\'fe\\'b6\\'ce\\tab \\'ce\\'b2{\\info{\\title nope}}}"
  assert.equal(rtfToText(Buffer.from(rtf, 'latin1')), '中文 你好\n\n第二段 尾\n')
  assert.throws(() => rtfToText(Buffer.from('not rtf')), /不是有效的 RTF/)
})

test('#58 broken / encrypted / wrong-type office files: Chinese reason, anydoc only as a fallback', async () => {
  await assert.rejects(convertToMarkdown(Buffer.from('这不是一个 zip'), '坏件.docx', NOTHING), /^Error: Word 文档转换失败：不是有效的 zip 文档/)
  const enc = makeZip({ 'word/document.xml': `<w:document ${W}><w:body>${p('x')}</w:body></w:document>` }, { encrypt: ['word/document.xml'] })
  await assert.rejects(convertToMarkdown(enc, 'a.docx', NOTHING), /文档已加密/)
  await assert.rejects(convertToMarkdown(makeZip({ 'a.txt': 'x' }), 'a.xlsx', NOTHING), /不是 Excel 文档/)
  // 内置失败、装了 anydoc：交给 anydoc
  const dir = await mkdtemp(join(tmpdir(), 'gd58-any-'))
  try {
    await script(dir, 'anydoc', 'printf "# 由 anydoc 兜底\\n" > "$3"')
    assert.equal(await convertToMarkdown(Buffer.from('坏'), 'a.docx', { ...NOTHING, searchPath: dir }), '# 由 anydoc 兜底\n')
    // 内置成功时不调用 anydoc（anydoc 会写标记文件）
    await script(dir, 'anydoc', `touch "${dir}/called"; printf "x" > "$3"`)
    await convertToMarkdown(fx('attach-sample.docx'), 'a.docx', { ...NOTHING, searchPath: dir })
    assert.equal(existsSync(join(dir, 'called')), false, 'built-in first: anydoc not called for a good .docx')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('#58/#64 .pdf / .doc with no external tool: built-in pure JS parses valid fixtures and gives Chinese error on broken input', async () => {
  await assert.rejects(convertToMarkdown(Buffer.from('%PDF-1.4'), 'a.pdf', { ...NOTHING, platform: 'darwin' }), /PDF 文档转换失败：不是有效的 PDF 文档/)
  await assert.rejects(convertToMarkdown(Buffer.from('x'), 'a.doc', { ...NOTHING, platform: 'linux' }), /Word 97-2003 文档转换失败：不是有效的 Word 97-2003/)
  assert.match(missingToolHint('pdf', 'win32'), /py -m pip install pypdf/)
  assert.match(missingToolHint('pdf', 'linux'), /apt install poppler-utils/)
  await assert.rejects(convertToMarkdown(Buffer.from('x'), 'a.wps', NOTHING), /不支持的格式 \.wps/)
  assert.deepEqual(TOOL_CHAIN, { pdf: ['anydoc', 'pdftotext', 'python'], doc: ['anydoc', 'textutil', 'antiword', 'catdoc', 'soffice'] })
})

test('#58 .pdf tool chain: anydoc failure falls through to pdftotext; Python fallback uses the probed candidates', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd58-pdf-'))
  try {
    await script(dir, 'anydoc', 'echo "boom" >&2; exit 2')
    await script(dir, 'pdftotext', 'printf "第一段文字排版折\\n行接回去。\\n短标题\\n\\n第二段\\n" > "$4"')
    assert.equal(await convertToMarkdown(Buffer.from('%PDF'), 'a.pdf', { ...NOTHING, searchPath: dir }), '第一段文字排版折行接回去。\n\n短标题\n\n第二段\n')
    // 只有 Python：假解释器打印文字（PDF 抽取脚本跑通）
    const py = await mkdtemp(join(tmpdir(), 'gd58-py-'))
    await script(py, 'python3', 'printf "由 pypdf 抽出"')
    assert.equal(await convertToMarkdown(Buffer.from('%PDF'), 'a.pdf', { searchPath: '', python: { env: { GONGWEN_PYTHON: join(py, 'python3') }, searchPath: '', common: false } }), '由 pypdf 抽出\n')
    // Python 没装任何 PDF 库（退出码 3）：#64 起自动回退到内置纯 JS，坏 PDF 报清晰中文原因
    await script(py, 'python3', 'exit 3')
    await assert.rejects(convertToMarkdown(Buffer.from('%PDF'), 'a.pdf', { searchPath: '', python: { env: { GONGWEN_PYTHON: join(py, 'python3') }, searchPath: '', common: false } }), /PDF 文档转换失败：不是有效的 PDF 文档/)
    await rm(py, { recursive: true, force: true })
  } finally { await rm(dir, { recursive: true, force: true }) }
  assert.equal(pdfTextToMarkdown('一行很长很长很长很长的文字\n接着\n\f下一页'), '一行很长很长很长很长的文字接着\n\n下一页\n')
})

test('#58 AbortSignal: pre-aborted → AbortError; abort kills the running tool and the next tool is never tried', async () => {
  const ac = new AbortController(); ac.abort()
  await assert.rejects(convertToMarkdown(fx('todo58-sample.docx'), 'a.docx', { ...NOTHING, signal: ac.signal }), e => e.name === 'AbortError')
  await assert.rejects(openZip(fx('todo58-sample.docx'), { signal: ac.signal }).read('word/document.xml'), e => e.name === 'AbortError')
  const dir = await mkdtemp(join(tmpdir(), 'gd58-abort-'))
  try {
    await script(dir, 'anydoc', `echo $$ > "${dir}/pid"; exec sleep 30`)
    await script(dir, 'pdftotext', `touch "${dir}/next"; printf x > "$4"`)
    const live = new AbortController()
    const job = convertToMarkdown(Buffer.from('%PDF'), 'a.pdf', { ...NOTHING, searchPath: dir, signal: live.signal })
    const pid = await waitFile(join(dir, 'pid'))
    assert.equal(alive(pid), true)
    live.abort()
    await assert.rejects(job, e => e.name === 'AbortError' && e.message === '转换已中止')
    await new Promise(r => setTimeout(r, 100))
    assert.equal(alive(pid), false, 'tool child killed')
    assert.equal(existsSync(join(dir, 'next')), false, 'no further tool after abort')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('#58 extractPlainText (for P3A full-text index): no heading marks, bullets or table pipes', async () => {
  const text = await extractPlainText(fx('todo58-sample.docx'), 'a.docx', NOTHING)
  assert.doesNotMatch(text, /^#|\| ---|^- /m)
  assert.match(text, /^关于场馆安全检查的通知\n\n一、检查范围\n/)
  assert.match(text, /展位  120  含\|特装/)
  assert.equal(markdownTable([['a'], []]), '| a |\n| --- |')
})

test('#58/#64 converterStatus: all formats ok with built-in pure JS; optional external tools shown as priority', async () => {
  const none = converterStatus({ searchPath: '', platform: 'linux' })
  assert.deepEqual(none.map(r => [r.formats, r.via, r.ok]), [
    ['.docx .xlsx .pptx .odt .rtf .md .txt .csv', '内置（无需安装）', true],
    ['.pdf', '内置纯 JS（无需安装）', true],
    ['.doc', '内置 OLE2（无需安装）', true],
  ])
  const dir = await mkdtemp(join(tmpdir(), 'gd58-st-'))
  try {
    await script(dir, 'pdftotext', 'exit 0')
    await script(dir, 'catdoc', 'exit 0')
    assert.deepEqual(converterStatus({ searchPath: dir, platform: 'linux' }).slice(1).map(r => [r.via, r.ok]), [['pdftotext（优先） / 内置纯 JS', true], ['catdoc（优先） / 内置 OLE2', true]])
    assert.equal(converterStatus({ searchPath: '', platform: 'linux', pythonHasPdf: true })[1].via, 'Python（fitz / pdfplumber / pypdf）（优先） / 内置纯 JS')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

// ================================================================ 导出 Python 探测
/** 假解释器：忽略参数，打印探测 JSON（missing 可控）；count 文件记被调了几次。 */
async function fakePython(dir, name, { missing = [], version = '3.11.4' } = {}) {
  const json = JSON.stringify({ python: version, missing, ...(missing.includes('python-docx') ? {} : { docx: '1.1.2' }), ...(missing.includes('PyYAML') ? {} : { yaml: '6.0.1' }), pdf: '' })
  return script(dir, name, `echo x >> "${dir}/${name}.count"\necho '${json}'`)
}

test('#58 pythonCandidates order: GONGWEN_PYTHON → plugin venv → PATH python3 / python → common locations; symlinks deduped', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd58-cand-'))
  try {
    const bin = join(dir, 'bin'); await mkdir(bin)
    const envPy = await fakePython(dir, 'envpy')
    await mkdir(join(dir, 'data', 'venv', 'bin'), { recursive: true })
    const venvPy = await fakePython(join(dir, 'data', 'venv', 'bin'), 'python3')
    const p3 = await fakePython(bin, 'python3')
    await symlink(p3, join(bin, 'python')) // 同一个文件，只留一次
    const list = pythonCandidates({ env: { GONGWEN_PYTHON: envPy }, dataDir: join(dir, 'data'), searchPath: bin, platform: 'darwin' })
    assert.deepEqual(list.slice(0, 3).map(c => [c.path, c.source]), [[envPy, '环境变量 GONGWEN_PYTHON'], [venvPy, '插件数据目录 venv'], [p3, 'PATH python3']])
    assert.equal(list.filter(c => c.source === 'PATH python').length, 0, 'python → same file as python3, deduped')
    // explicit 排第一；common=false 不列常见位置；不存在的 venv 也列出（给界面看查过哪里）
    const l2 = pythonCandidates({ explicit: '/x/py', env: {}, dataDir: join(dir, 'nodata'), searchPath: '', common: false, platform: 'linux' })
    assert.deepEqual(l2.map(c => [c.path, c.want, c.source]), [['', '/x/py', '插件配置'], ['', join(dir, 'nodata', 'venv', 'bin', 'python3'), '插件数据目录 venv'], ['', 'python3', 'PATH python3'], ['', 'python', 'PATH python']])
    // Windows：venv 在 Scripts\python.exe，PATH 先找 python
    const lw = pythonCandidates({ env: {}, dataDir: 'D:\\data', searchPath: '', common: false, platform: 'win32' })
    assert.deepEqual(lw.map(c => c.want), [join('D:\\data', 'venv', 'Scripts', 'python.exe'), 'python', 'python3'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('#58 detectExportPython: skips a candidate missing python-docx, picks the next; caches success, never caches failure', async () => {
  resetPythonCache()
  const dir = await mkdtemp(join(tmpdir(), 'gd58-det-'))
  try {
    const bad = await fakePython(dir, 'bad', { missing: ['python-docx'] })
    const old = await fakePython(dir, 'old', { missing: ['Python 3.9+'], version: '3.8.10' })
    await mkdir(join(dir, 'data', 'venv', 'bin'), { recursive: true })
    const good = await fakePython(join(dir, 'data', 'venv', 'bin'), 'python3')
    const probe = { env: { GONGWEN_PYTHON: bad }, searchPath: '', common: false, dataDir: join(dir, 'data') }
    const r = await detectExportPython({ ...probe, now: 1000 })
    assert.deepEqual([r.ok, r.path, r.source, r.version, r.docx, r.yaml], [true, good, '插件数据目录 venv', '3.11.4', '1.1.2', '6.0.1'])
    assert.deepEqual(r.tried.map(t => [t.path, t.ok, t.missing.join()]), [[bad, false, 'python-docx'], [good, true, '']])
    const count = () => readFileSync(join(dir, 'data', 'venv', 'bin', 'python3.count'), 'utf8').split('\n').filter(Boolean).length
    assert.equal(count(), 1)
    await detectExportPython({ ...probe, now: 1000 + PYTHON_CACHE_MS - 1 })
    assert.equal(count(), 1, 'cached within PYTHON_CACHE_MS')
    await detectExportPython({ ...probe, now: 1000 + PYTHON_CACHE_MS + 1 })
    assert.equal(count(), 2, 're-probed after the cache expires')
    await detectExportPython({ ...probe, now: 1000 + PYTHON_CACHE_MS + 2, fresh: true })
    assert.equal(count(), 3, 'fresh: true bypasses the cache')
    // 都不行：ok=false，失败不缓存（装好后马上能用）
    const none = { env: { GONGWEN_PYTHON: old }, searchPath: '', common: false, dataDir: join(dir, 'empty') }
    const f = await detectExportPython({ ...none, now: 5 })
    assert.deepEqual([f.ok, f.tried.map(t => t.missing.join() || t.error)], [false, ['Python 3.9+', '没有这个解释器', '没有这个解释器', '没有这个解释器']])
    // 同一份候选清单（缓存键不变），把那个解释器原地「装好」：马上探到，说明失败没进缓存
    await fakePython(dir, 'old')
    assert.equal((await detectExportPython({ ...none, now: 6 })).ok, true, 'failure was not cached')
    // explicit：不探测，原样用
    assert.deepEqual(await detectExportPython({ explicit: '/opt/x/python3' }), { ok: true, path: '/opt/x/python3', source: '插件配置', version: '', docx: '', yaml: '', tried: [] })
  } finally { await rm(dir, { recursive: true, force: true }); resetPythonCache() }
})

test('#58 probePython: real interpreter reports versions; garbage output and missing file are reasons, not crashes', async () => {
  assert.deepEqual(await probePython(''), { ok: false, path: '', missing: [], error: '没有这个解释器' })
  assert.equal((await probePython('/no/such/python3')).error, '没有这个解释器')
  const dir = await mkdtemp(join(tmpdir(), 'gd58-pp-'))
  try {
    const junk = await script(dir, 'py', 'echo hello')
    assert.match((await probePython(junk)).error, /看不懂/)
  } finally { await rm(dir, { recursive: true, force: true }) }
  if (existsSync('/usr/bin/python3')) {
    const r = await probePython('/usr/bin/python3')
    assert.match(r.version, /^3\.\d+\.\d+$/)
  }
})

test('#58 install hints per platform; export with no usable Python fails with what was checked and how to install', async () => {
  assert.match(pythonInstallHint({ platform: 'darwin', dataDir: '/d' }), /python3 -m pip install --user python-docx pyyaml[\s\S]*uv pip install --system python-docx pyyaml[\s\S]*python3 -m venv "\/d\/venv" && "\/d\/venv\/bin\/python3" -m pip install python-docx pyyaml[\s\S]*GONGWEN_PYTHON/)
  assert.match(pythonInstallHint({ platform: 'win32', dataDir: 'C:\\d', hasPython: false }), /python\.org[\s\S]*py -m pip install --user python-docx pyyaml[\s\S]*Scripts/)
  assert.match(pythonInstallHint({ platform: 'linux', hasPython: false }), /apt install python3 python3-pip python3-venv/)
  assert.doesNotMatch(pythonInstallHint({ platform: 'linux' }), /先装 Python/)
  const err = noPythonError({ tried: [{ path: '/usr/bin/python3', source: '系统 Python', ok: false, missing: ['python-docx', 'PyYAML'] }] }, { platform: 'darwin' })
  assert.equal(err.code, 'export_failed')
  assert.match(err.message, /^export_failed: 没有找到可用于导出 Word 的 Python（需要 3\.9 及以上，并装有 python-docx 与 PyYAML）。装法：终端运行 python3 -m pip install --user python-docx pyyaml，或到设置页「运行环境」复制安装命令。已检查：\/usr\/bin\/python3（缺 python-docx、PyYAML）。\n安装出件依赖/)
  // 界面通知只显示前 300 字：最短装法必须落在前 300 字里
  assert.ok(err.message.indexOf('pip install') < 150)
  assert.match(noPythonError({ tried: [{ path: '', want: 'python3', source: 'PATH python3', ok: false, missing: [], error: '没有这个解释器' }] }, { platform: 'win32' }).message, /本机还没有 Python 3\.9\+，先装 Python[\s\S]*python\.org/)
  // #64 真 exportDocx：无 Python 仍通过纯 Node 引擎成功出件并写入 out/
  const root = await mkdtemp(join(tmpdir(), 'gd58-exp-'))
  try {
    const repo = new DraftRepo(root)
    const { id } = await repo.create({ title: '无 Python', preset: 'blank', start_mode: 'import', import_markdown: '# 标题\n\n正文。\n', import_name: 'a.md' })
    const res = await exportDocx(repo, id, { python: '/no/such/python3', pythonProbe: { env: {}, searchPath: '', common: false } })
    assert.equal(res.verify.ok, true)
    assert.equal(res.verify.fail, 0)
    assert.ok((await import('node:fs')).readdirSync(join(repo.dirOf(id), 'out')).includes(res.name))
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('#58 export.mjs no longer hard-codes /usr/bin/python3 as the interpreter', async () => {
  const src = await readFile(new URL('../src/server/export.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /EXPORT_PYTHON/)
  const code = src.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*\*)/.test(l))
  assert.deepEqual(code.filter(l => l.includes('/usr/bin/python3')).map(l => l.trim().startsWith("for (const [p, source] of [['/usr/bin/python3', '系统 Python']")), [true], 'only as one entry of the common-location candidates')
  assert.match(src, /export async function exportDocx\(repo, id, \{ preset, previewFonts = false, pluginRoot = findPluginRoot\(\)/)
})

// ================================================================ 宿主 RPC：无 anydoc、无工具的机器上开箱即用
async function setup(extra = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gd58-srv-'))
  const data = await mkdtemp(join(tmpdir(), 'gd58-data-'))
  const rpc = new Map(), emitted = [], disposers = []
  const als = new AsyncLocalStorage()
  const ctx = {
    config: {}, log: { warn() {}, info() {} },
    get signal() { return als.getStore()?.controller.signal },
    get lifecycle() { const sc = als.getStore(); return sc ? { add(fn) { sc.disposers.push(fn) } } : { add(fn) { disposers.push(fn) } } },
    extensions: { rpc: { register(name, fn) { rpc.set(name, fn) } }, tools: { register() {} } },
  }
  apply(ctx, { root, dataDir: data, convertPath: '', pythonProbe: { env: {}, searchPath: '', common: false }, ...extra })
  const run = { identity: { userId: 1 }, messages: { emit: (type, d) => emitted.push({ type, data: d }) }, host: { sessions: {} } }
  const call = async (name, input) => {
    const scope = { controller: new AbortController(), disposers: [] }
    try { return await als.run(scope, () => rpc.get(name)(input, run)) } finally {
      scope.controller.abort(new Error('This operation was aborted'))
      for (const fn of scope.disposers) await fn()
    }
  }
  const wait = async task => { for (let i = 0; i < 500; i++) { const s = await call('task.get', { task }); if (s.state !== 'running') return s; await new Promise(r => setTimeout(r, 20)) } throw new Error('task timeout') }
  const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { cwd: root, encoding: 'utf8' }).trim()
  return { root, data, call, wait, git, emitted, disposers, done: async () => { for (const fn of [...disposers].reverse()) await fn(); await rm(root, { recursive: true, force: true }); await rm(data, { recursive: true, force: true }) } }
}

test('#58 doc.import_file without anydoc: .docx / .xlsx / .pptx / .odt / .csv / GBK .txt become drafts; .pdf gives the install hint', async () => {
  const s = await setup()
  try {
    const cases = [['样稿.docx', fx('todo58-sample.docx'), /## 一、检查范围/], ['表.xlsx', fx('todo58-sample.xlsx'), /\| 展位 \| 120 \|/], ['汇报.pptx', fx('todo58-sample.pptx'), /## 第 1 页/],
      ['开放.odt', fx('todo58-sample.odt'), /消防通道清理/], ['清单.csv', Buffer.from('名称,数量\n展位,3\n'), /\| 展位 \| 3 \|/], ['旧.txt', Buffer.from([0xc4, 0xe3, 0xba, 0xc3]), /^你好$/]]
    for (const [name, buf, re] of cases) {
      const { task } = await s.call('doc.import_file', { preset: 'blank', name, data_base64: buf.toString('base64') })
      const st = await s.wait(task)
      assert.deepEqual([st.state, st.error], ['done', ''], `${name}: ${st.error}`)
      const doc = await s.call('doc.get', { id: st.doc_id })
      assert.match(doc.body, re, name)
      assert.equal(existsSync(join(doc.meta.path, 'origin', name)), true, `${name} original kept`)
    }
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '扫描.pdf', data_base64: Buffer.from('%PDF-1.4').toString('base64') })
    const st = await s.wait(task)
    assert.equal(st.state, 'failed')
    assert.match(st.error, /PDF 文档转换失败：不是有效的 PDF 文档/)
    assert.doesNotMatch(st.error, /导入已中止/)
  } finally { await s.done() }
})

test('#58 doc.import_file follows the plugin signal with a slow converter: abort kills it and reports 导入已中止', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gd58-slow-'))
  await script(dir, 'pdftotext', `echo $$ > "${dir}/pid"; exec sleep 30`)
  const s = await setup({ convertPath: dir })
  try {
    const { task } = await s.call('doc.import_file', { preset: 'blank', name: '慢.pdf', data_base64: Buffer.from('%PDF').toString('base64') })
    const pid = await waitFile(join(dir, 'pid'))
    assert.equal((await s.call('task.get', { task })).state, 'running', 'outlives the RPC call')
    const [hook] = [...s.disposers].reverse()
    await hook()
    const st = await s.call('task.get', { task })
    assert.deepEqual([st.state, st.error], ['failed', '导入已中止'])
    await new Promise(r => setTimeout(r, 100))
    assert.equal(alive(pid), false)
    assert.equal((await s.call('doc.list', { limit: 10 })).items.length, 0)
  } finally { await s.done(); await rm(dir, { recursive: true, force: true }) }
})

test('#58 doc.attach and preset.add_samples without anydoc: .docx / .pptx / .xlsx converted in the same commit', async () => {
  const s = await setup()
  try {
    const { id } = await s.call('doc.create', { title: '附件稿', preset: 'blank', start_mode: 'import', import_markdown: '正文\n', import_name: 'a.md' })
    const out = await s.call('doc.attach', { id, name: '领导改稿.docx', media_base64: fx('attach-sample.docx').toString('base64') })
    assert.deepEqual([out.path, out.markdown, out.convert_error], ['origin/领导改稿.docx', 'origin/领导改稿.docx.md', undefined])
    const dir = (await s.call('doc.get', { id })).meta.path
    assert.match(await readFile(join(dir, out.markdown), 'utf8'), /消防通道清理/)
    const ppt = await s.call('doc.attach', { id, name: '汇报.pptx', media_base64: fx('todo58-sample.pptx').toString('base64') })
    assert.match(await readFile(join(dir, ppt.markdown), 'utf8'), /3\.2 万人次/)
    const pdf = await s.call('doc.attach', { id, name: '扫描.pdf', media_base64: Buffer.from('%PDF').toString('base64') })
    assert.equal(pdf.markdown, undefined)
    assert.match(pdf.convert_error, /PDF 文档转换失败：不是有效的 PDF 文档/)

    await s.call('preset.save', { id: 'huibao', create: true, name: '汇报' })
    const { task } = await s.call('preset.add_samples', { id: 'huibao', files: [{ name: '范文.docx', data_base64: fx('todo58-sample.docx').toString('base64') }, { name: '数据.xlsx', data_base64: fx('todo58-sample.xlsx').toString('base64') }] })
    const t = await s.wait(task)
    assert.equal(t.state, 'done', t.error)
    assert.deepEqual(t.samples.added.map(a => a.path), ['samples/范文.docx.md', 'samples/数据.xlsx.md'])
    assert.deepEqual(t.samples.errors, [])
    assert.ok(s.git('show', '--name-only', '--format=', 'HEAD').split('\n').includes('presets/huibao/samples/范文.docx'))
  } finally { await s.done() }
})

test('#58/#64 env.info on a bare machine: contract-valid, pure Node export/converters/fonts ready without Python or external CLI', async () => {
  const s = await setup()
  try {
    const env = await s.call('env.info', null)
    validateModel(contract, 'envInfo', env)
    assert.deepEqual(env.export_engine, { ok: true, mode: '内置纯 Node（无需安装 Python）', layout_ok: true })
    assert.equal(env.export_python.ok, false)
    assert.deepEqual(env.export_python.candidates.map(c => [c.source, c.ok, c.note]), [['插件数据目录 venv', false, '没有这个解释器'], ['PATH python3', false, '没有这个解释器'], ['PATH python', false, '没有这个解释器']])
    assert.match(env.python3, /^未安装（可选：已内置纯 Node 出件引擎）/)
    assert.match(env.anydoc, /^未安装（可选：已内置/)
    assert.deepEqual(env.converters.map(c => [c.formats, c.ok]), [['.docx .xlsx .pptx .odt .rtf .md .txt .csv', true], ['.pdf', true], ['.doc', true]])
    assert.equal(env.fonts.checked, true)
    assert.equal(env.fonts.installed.length + env.fonts.missing.length, 6)
    assert.doesNotMatch(env.install_hint || '', /【导出 Word】|【\.pdf 转换】|【\.doc 转换】/)
    assert.equal(env.platform, process.platform)
  } finally { await s.done() }
})

const sysOk = existsSync('/usr/bin/python3') && (await probePython('/usr/bin/python3')).ok
test('#58 env.info with a working Python: picks it, runs the font check (fonts.py) and reports fonts', { skip: sysOk ? false : '/usr/bin/python3 没有 python-docx' }, async () => {
  const s = await setup({ pythonProbe: { env: { GONGWEN_PYTHON: '/usr/bin/python3' }, searchPath: '', common: false } })
  try {
    const env = await s.call('env.info', null)
    validateModel(contract, 'envInfo', env)
    assert.deepEqual([env.export_python.ok, env.export_python.path, env.export_python.source], [true, '/usr/bin/python3', '环境变量 GONGWEN_PYTHON'])
    assert.match(env.python_docx, /^ok:python-docx \S+；PyYAML \S+$/)
    assert.equal(env.fonts.checked, true)
    assert.match(env.fonts.method, /扫描字体目录|fc-list/)
    assert.equal(env.fonts.installed.length + env.fonts.missing.length, 6)
  } finally { await s.done() }
})

// ================================================================ 页面：运行环境
test('#58/#64 settings「运行环境」rows: pure Node export engine, converters, fonts, optional Python/anydoc; copyable commands from the hint', () => {
  const env = {
    root: '/r', node: 'v22', sqlite: 'ok:3.4', python3: 'x', python_docx: 'y', anydoc: 'error:未安装（可选）', git: 'git version 2.4',
    platform: 'darwin',
    export_engine: { ok: true, mode: '内置纯 Node（无需安装 Python）', layout_ok: true },
    export_python: { ok: true, path: '/usr/bin/python3', source: '系统 Python', version: '3.9.6', docx: '1.1.2', yaml: '6.0.2', candidates: [{ path: '/opt/homebrew/bin/python3', source: 'PATH python3', ok: false, note: '缺 python-docx' }, { path: '/usr/bin/python3', source: '系统 Python', ok: true, note: 'Python 3.9.6' }] },
    converters: [{ formats: '.docx .xlsx', via: '内置（无需安装）', ok: true }, { formats: '.pdf', via: '内置纯 JS（无需安装）', ok: true }],
    fonts: { checked: true, method: '扫描字体目录（428 个文件）', installed: ['Times New Roman'], missing: [{ name: '仿宋_GB2312', preview: 'STFangsong' }, { name: '方正小标宋简体' }] },
  }
  const rows = envRows(env)
  const by = Object.fromEntries(rows.map(r => [r[0], r]))
  assert.deepEqual(by['Word 出件引擎'], ['Word 出件引擎', '内置纯 Node（无需安装 Python）', 'ok'])
  assert.deepEqual(by['Python（可选增强）'], ['Python（可选增强）', '/usr/bin/python3（Python 3.9.6，来源：系统 Python；python-docx 1.1.2，PyYAML 6.0.2）', 'ok'])
  assert.deepEqual(by['已检查的其他 Python 候选'][1], '/opt/homebrew/bin/python3（PATH python3）：缺 python-docx')
  assert.equal(envRows({ ...env, export_python: { ...env.export_python, candidates: [...env.export_python.candidates, { path: 'python', source: 'PATH python', ok: false, note: '没有这个解释器' }] } }).find(r => r[0] === '已检查的其他 Python 候选')[1], '/opt/homebrew/bin/python3（PATH python3）：缺 python-docx\npython（PATH python）：没有这个解释器', 'one candidate per line')
  assert.deepEqual(by['文档转换 .pdf'].slice(1), ['内置纯 JS（无需安装）', 'ok'])
  assert.deepEqual(by['公文字体'].slice(1), ['已装 1/3：Times New Roman；缺：仿宋_GB2312（本机预览用 STFangsong）、方正小标宋简体（无可用替代）（检测方式：扫描字体目录（428 个文件））', 'warn'])
  assert.deepEqual(by['anydoc（可选增强）'][1], '未安装（可选）')
  assert.deepEqual(envRows({ ...env, export_python: { ...env.export_python, ok: false, candidates: [] } }).find(r => r[0] === 'Python（可选增强）')[2], '')
  assert.deepEqual(hintCommands([
    '【导出 Word】没有找到…', '先装 Python 3.9 或以上：终端运行 xcode-select --install（系统自带 python3），或 brew install python。', '① python3 -m pip install --user python-docx pyyaml',
    '② 用 uv：uv pip install --system python-docx pyyaml', '③ 专用环境（不动系统 Python，写作台自动识别）：python3 -m venv "/d/venv" && "/d/venv/bin/python3" -m pip install python-docx pyyaml',
    '【.pdf 转换】本机没有可转 PDF 的工具。任选其一安装后重试：① pdftotext（brew install poppler）；② Python 库 pypdf（python3 -m pip install pypdf）。',
  ].join('\n')), ['xcode-select --install', 'brew install python', 'python3 -m pip install --user python-docx pyyaml', 'uv pip install --system python-docx pyyaml', 'python3 -m venv "/d/venv" && "/d/venv/bin/python3" -m pip install python-docx pyyaml', 'brew install poppler', 'python3 -m pip install pypdf'])
})

test('#58 page wiring: settings view mounts 运行环境 first; import / sample pickers accept .xlsx .pptx .csv', async () => {
  const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  assert.match(src, /h\('h2', \{ text: '写作工作台设置' \}\), envBox\)\n {2}root\.append\(box\)\n {2}await mountEnv\(envBox, ctx, \{ h, errText \}\)\n {2}return mountSettingSections\(box, ctx\)/)
  for (const e of ['.xlsx', '.pptx', '.csv', '.docx', '.odt', '.rtf']) {
    assert.ok(IMPORT_ACCEPT.split(',').includes(e), `import ${e}`)
    assert.ok(SAMPLE_ACCEPT.split(',').includes(e), `samples ${e}`)
  }
  assert.ok(existsSync(join(ROOT, 'scripts', 'export', 'fonts.py')))
})

test('#58 export result bar carries the 【字体指引】 line (official GB/T 9704 font names kept, how to install)', () => {
  const base = { file: 'out/a.docx', notes: 'out/写作说明.md', downloadable: true, draft: false, verify: { pass: 9, warn: 1, fail: 0 } }
  const hint = '【字体指引】正式件仍按 GB/T 9704 写规定字体名，装了这些字体的电脑打开即显示正确；…'
  const sum = exportSummary({ ...base, warnings: ['【字体告警】本机未安装字体：黑体。…', hint] })
  assert.equal(sum.lines.at(-1), '字体：正式件仍按 GB/T 9704 写规定字体名，装了这些字体的电脑打开即显示正确；…')
  assert.equal(sum.lines[0], 'XML 校验 PASS 9 / WARN 1 / FAIL 0')
  assert.equal(exportSummary({ ...base, warnings: ['【字体】本机字体可用性：已装 6/6'] }).lines.some(l => l.startsWith('字体：')), false)
})
