import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { assertContracts, validateModel } from '../sdk/harness/contracts.mjs'
import { PLUGIN_LOCALES, validatePluginI18n } from '../sdk/src/localization.mjs'

const read = async p => JSON.parse(await readFile(new URL(`../${p}`, import.meta.url), 'utf8'))
const contract = assertContracts(await read('contracts/plugin.json'))
const plugin = await read('plugin.json')
const pkg = await read('package.json')

test('manifest: id, entries, permissions, mcp name and all locales', () => {
  assert.equal(plugin.id, 'gongwen-desk')
  assert.equal(plugin.version, pkg.version)
  assert.deepEqual(plugin.views.map(v => [v.id, v.slot]), [['desk', 'page'], ['settings', 'settings']])
  assert.deepEqual(plugin.mcp, { name: 'gongwen-desk' })
  assert.deepEqual(plugin.permissions, ['api.read', 'api.write', 'tools', 'ui'])
  assert.deepEqual(Object.keys(plugin.i18n).sort(), [...PLUGIN_LOCALES].sort())
  validatePluginI18n(plugin, { required: true })
  // Chinese-only plugin: the host requires every locale key, so each one carries the same Chinese text.
  for (const locale of PLUGIN_LOCALES) assert.deepEqual(plugin.i18n[locale], plugin.i18n.zh, `${locale} must equal zh`)
  assert.equal(plugin.i18n.zh.name, '公文写作台')
  assert.deepEqual(plugin.views.map(v => v.title), [plugin.i18n.zh.views.desk, plugin.i18n.zh.views.settings])
  assert.match(contract.description, new RegExp(`v${pkg.version}`))
  assert.match(contract.description, new RegExp(`${Object.keys(contract.tools).length} 个 MCP tools`))
})

test('version: package-lock root and MCP clientInfo follow package.json (#61)', async () => {
  const lock = await read('package-lock.json')
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages[''].version, pkg.version)
  const zzk = await readFile(new URL('../src/server/zzk.mjs', import.meta.url), 'utf8')
  assert.deepEqual([...zzk.matchAll(/clientInfo: \{ name: 'gongwen-desk', version: '([^']+)' \}/g)].map(m => m[1]), [pkg.version])
})

test('contract models accept valid data and reject invalid data', () => {
  assert.deepEqual(validateModel(contract, 'docListInput', { limit: 10 }), { limit: 10 })
  assert.throws(() => validateModel(contract, 'docListInput', { limit: 0 }), /outside range/)
  assert.throws(() => validateModel(contract, 'proposeChangesInput', { doc_id: 'a', base_hash: 'b', items: [{ para: 1, quote: 'x', after: 'y' }] }), /missing reason/)
  assert.throws(() => validateModel(contract, 'changeDecideInput', { id: 'a', round: 1, item_ids: ['c1'], decision: 'maybe' }), /not in enum/)
  assert.throws(() => validateModel(contract, 'toolResult', { ok: true }), /missing content/)
})

test('body size limits agree between RPC contract and the 2 MB host JSON limit', () => {
  const max = contract.models.docSaveInput.properties.body.maxLength
  assert.equal(max, contract.models.docGetOutput.properties.body.maxLength)
  assert.equal(max, contract.models.docCreateInput.properties.import_markdown.maxLength)
  assert.ok(max * 3 < 2000000, 'worst-case UTF-8 body must fit the host JSON limit')
})

test('client bundle is a single self-contained module under the host JSON limit', async () => {
  const url = new URL('../dist/client.mjs', import.meta.url)
  const source = await readFile(url, 'utf8')
  assert.doesNotMatch(source, /\bfrom\s*["']\.\.?\//, 'no relative imports')
  assert.doesNotMatch(source, /\bimport\(\s*["']\.\.?\//, 'no relative dynamic imports')
  assert.match(source, /export\s*\{[^}]*\bmount\b/)
  assert.doesNotMatch(source, /@import/, 'CSS must be fully bundled; inlined @import would hit the host URL')
  const wrapped = Buffer.byteLength(JSON.stringify({ source }))
  assert.ok(wrapped < 2000000, `client JSON payload ${wrapped} bytes`)
  assert.ok((await stat(new URL('../dist/server.mjs', import.meta.url))).size > 0)
})

test('doc.updated reason enum lists exactly the reasons the server emits, including reject', async () => {
  const reason = contract.models.docUpdatedEvent.properties.reason
  assert.ok(reason.enum.includes('reject'))
  assert.match(reason.description, /reject/)
  const src = await readFile(new URL('../src/server/index.mjs', import.meta.url), 'utf8')
  // Every quoted value after `reason:` on a doc.updated emit line (line 151 carries both accept and reject).
  const emitted = new Set(src.split('\n').filter(l => l.includes("'doc.updated'")).flatMap(l => [...l.slice(l.indexOf('reason:')).matchAll(/'([a-z]+)'/g)].map(m => m[1])))
  assert.deepEqual([...reason.enum].sort(), [...emitted].sort(), 'contract enum and emitted reasons drifted apart')
  assert.deepEqual(validateModel(contract, 'docUpdatedEvent', { doc_id: 'a', body_hash: 'b', reason: 'reject' }).reason, 'reject')
  assert.throws(() => validateModel(contract, 'docUpdatedEvent', { doc_id: 'a', body_hash: 'b', reason: 'bogus' }), /not in enum/)
})
