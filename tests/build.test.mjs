// dist/*.mjs is committed and must be byte-identical whatever directory it was built in.
// scripts/build.mjs flattens esbuild's `../…/node_modules/` module labels; this guards that step.
// Both the working-tree file and the committed (HEAD) blob are checked: the host's reload rebuilds the
// working tree clean, so a dirty bundle that was committed would otherwise slip past a working-tree-only check.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const FILES = ['dist/server.mjs', 'dist/client.mjs']
const RELATIVE_DEP_LABEL = /\.\.\/[^"'\s()]*node_modules\//
const ABSOLUTE_HOME = /\/(?:Users|home)\/[^/"'\s]+\//

const assertClean = (label, text) => {
  const rel = text.match(RELATIVE_DEP_LABEL)
  assert.equal(rel, null, `${label} has a ../…node_modules path label: ${rel?.[0]}`)
  const abs = text.match(ABSOLUTE_HOME)
  assert.equal(abs, null, `${label} has an absolute home path: ${abs?.[0]}`)
}

const committed = file => {
  try {
    return execFileSync('git', ['show', `HEAD:${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null // not a git checkout (e.g. packed tarball) or file not committed yet
  }
}

for (const file of FILES) {
  test(`${file} carries no build-machine paths`, async () => {
    assertClean(file, await readFile(new URL(`../${file}`, import.meta.url), 'utf8'))
  })

  test(`committed HEAD:${file} carries no build-machine paths`, t => {
    const text = committed(file)
    if (text === null) return t.skip('no git HEAD copy')
    assertClean(`HEAD:${file}`, text)
  })
}
