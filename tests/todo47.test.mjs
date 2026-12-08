// #47 全量 bug 围剿的小修用例。
// 小修 1：归档要等宿主输入框与写盘，这期间人可能已切到别的稿——成功 / 失败通知都写明是哪一篇（真机证据 docs/evidence/todo47-log-fix1-*.json）。
// 做法同 todo34.test.mjs：把 index.mjs 里真的 archiveDoc 切出来，接假宿主跑。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const src = await readFile(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
const slice = (from, to) => {
  const s = src.indexOf(from); const e = src.indexOf(to, s)
  assert.ok(s > 0 && e > s, `block not found: ${from}`)
  assert.equal(src.indexOf(from, s + 1), -1, `block start not unique: ${from}`)
  return src.slice(s, e)
}
const arch = slice('  async function archiveDoc() {', '  function openSamplePick() {')

async function run({ switchTo = '', fail = null } = {}) {
  const notes = []
  const state = { id: 'A', doc: { meta: { id: 'A', title: '甲稿', stage: 'frozen' } }, archiving: false }
  const ctx = {
    ui: { prompt: async () => '', notify: (m, kind) => notes.push([kind, m]) },
    rpc: { call: async () => { if (switchTo) { state.id = switchTo; state.doc = { meta: { id: switchTo, title: '乙稿', stage: 'draft' } } } if (fail) throw new Error(fail); return {} } },
  }
  const archiveDoc = new Function('state', 'ctx', 'archiveBtn', 'loadList', 'setLeftView', 'openDoc', 'saveError', `${arch}\nreturn archiveDoc`)(
    state, ctx, {}, async () => {}, async () => {}, async id => { state.id = id }, e => e.message)
  await archiveDoc()
  return { notes, id: state.id, archiving: state.archiving }
}

test('#47 小修1：归档写盘期间切到乙稿 → 成功通知写明归档的是《甲稿》，当前稿仍是乙稿', async () => {
  const r = await run({ switchTo: 'B' })
  assert.equal(r.id, 'B')
  assert.deepEqual(r.notes, [['success', '已归档《甲稿》，可在左栏「归档」里找到']])
})

test('#47 小修1：没切稿也写明篇名（同一句话，不分两套文案）', async () => {
  const r = await run()
  assert.deepEqual(r.notes, [['success', '已归档《甲稿》，可在左栏「归档」里找到']])
})

test('#47 小修1：归档失败 → 失败通知也写明是哪一篇，并解锁', async () => {
  const r = await run({ switchTo: 'B', fail: '已经归档' })
  assert.deepEqual(r.notes, [['error', '《甲稿》归档失败：已经归档']])
  assert.equal(r.archiving, false)
})
