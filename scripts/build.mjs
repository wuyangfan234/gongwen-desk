// Bundles the plugin into two self-contained ES modules:
//   dist/server.mjs  Node, only node:* built-ins stay external
//   dist/client.mjs  browser, CSS inlined as text, zero relative imports
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { readFile, stat, writeFile } from 'node:fs/promises'

const root = fileURLToPath(new URL('../', import.meta.url))
const common = { absWorkingDir: root, bundle: true, format: 'esm', legalComments: 'none', logLevel: 'warning', charset: 'utf8' }

await build({
  ...common,
  entryPoints: ['src/server/index.mjs'],
  outfile: 'dist/server.mjs',
  platform: 'node',
  target: 'node22',
  packages: 'bundle',
  external: ['node:*'],
  // CommonJS dependencies call require('process') etc.; give the ESM bundle a real require.
  banner: { js: "import { createRequire as __gdCreateRequire } from 'node:module'; const require = __gdCreateRequire(import.meta.url);" },
})

// Bundle the editor CSS first so nested @import chains are resolved at build time.
const css = await build({
  absWorkingDir: root, entryPoints: ['src/client/editor.css'], bundle: true, write: false, minify: true,
  outfile: 'editor.css', logLevel: 'warning', loader: { '.svg': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
})
const editorCss = css.outputFiles.find(f => f.path.endsWith('.css')).text
if (/@import/.test(editorCss)) throw new Error('editor CSS still contains @import')
const virtualCss = {
  name: 'virtual-editor-css',
  setup(b) {
    b.onResolve({ filter: /^virtual:editor-css$/ }, () => ({ path: 'editor-css', namespace: 'virtual' }))
    b.onLoad({ filter: /.*/, namespace: 'virtual' }, () => ({ contents: `export default ${JSON.stringify(editorCss)}`, loader: 'js' }))
  },
}

await build({
  ...common,
  plugins: [virtualCss],
  entryPoints: ['src/client/index.mjs'],
  outfile: 'dist/client.mjs',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  loader: { '.css': 'text', '.svg': 'text', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
})

// esbuild labels each bundled module with the path it was read from, relative to absWorkingDir. When
// node_modules is a symlink (e.g. a git worktree links it to the main checkout) or nested, that label becomes
// a chain of `../` through the build machine's directories, e.g.
//   // ../../../../../../../projects/gongwen-desk/node_modules/yaml/dist/visit.js
// so the same source yields different bytes per checkout, the host's reload rebuild dirties the worktree,
// and the maintainer's directory names ship to every installer. The labels are only comments and
// CommonJS wrapper keys (each key is written and read via the same literal), never filesystem lookups,
// so flattening them to `node_modules/…` changes no behaviour and makes dist reproducible.
// tests/build.test.mjs guards the result.
const DEP_PATH_LABEL = /(?:\.\.\/)+[^"'\s()]*?node_modules\//g
for (const file of ['dist/server.mjs', 'dist/client.mjs']) {
  const url = new URL(`../${file}`, import.meta.url)
  const before = await readFile(url, 'utf8')
  const after = before.replace(DEP_PATH_LABEL, 'node_modules/')
  if (after !== before) await writeFile(url, after)
}

for (const file of ['dist/server.mjs', 'dist/client.mjs']) {
  const { size } = await stat(new URL(`../${file}`, import.meta.url))
  console.log(`${file} ${(size / 1024).toFixed(1)} KB`)
}
