import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundle, ourPackage } from '../../scripts/build-cli.mjs'
import { writeNotices } from '../../scripts/notices.mjs'
import { damageIsNoWrongPassword, pack, workbooksInMemory, writeTypes } from '../files/build.mjs'

const ours = (name) => fileURLToPath(new URL(name, import.meta.url))
const require = createRequire(import.meta.url)
const DIST = ours('../../dist')
const PAGE_SOURCES = ours('../../page-sources.json')
const EDITORS = ['docs', 'sheets', 'slides']
const TEXT = /\.(?:css|html|m?js)$/
/** Vite puts eight characters of a hash into the name of each file that it writes. */
const BUILT_NAME = /[\w.-]+-[\w-]{8}\.[a-z\d]+\b/g
const DRIVER = 'playwright-core'
const SPELLING_DICTIONARY = /\/node_modules\/dictionary-\w+\//

function filesReachableFrom(pages) {
  const all = [
    ...readdirSync(DIST),
    ...readdirSync(join(DIST, 'assets')).map((name) => `assets/${name}`),
  ]
  const byName = new Map(all.map((file) => [basename(file), file]))
  const found = new Set(pages)
  for (const file of found) {
    if (!TEXT.test(file)) continue
    const text = readFileSync(join(DIST, file), 'utf8')
    for (const [name] of text.matchAll(BUILT_NAME))
      if (byName.has(name)) found.add(byName.get(name))
  }
  return [...found]
}

function copyPages(out) {
  if (!existsSync(PAGE_SOURCES))
    throw new Error('The editors are not built yet. Run `npm run build` in web/ first.')
  const sources = JSON.parse(readFileSync(PAGE_SOURCES, 'utf8'))
  mkdirSync(join(out, 'pages/assets'), { recursive: true })
  const files = filesReachableFrom(EDITORS.map((editor) => `${editor}.html`))
  for (const name of files) copyFileSync(join(DIST, name), join(out, 'pages', name))
  const used = EDITORS.flatMap((editor) => sources[editor])
  return { files, sources: used.filter((file) => !SPELLING_DICTIONARY.test(file)) }
}

export async function buildRender(out) {
  const entryPoints = {
    index: ours('index.ts'),
    child: ours('child.ts'),
    guard: ours('guard.ts'),
    'pdf-child': ours('pdf-child.ts'),
  }
  const used = await bundle(entryPoints, out, {
    external: [DRIVER],
    plugins: [workbooksInMemory(), damageIsNoWrongPassword()],
  })
  const pages = copyPages(out)
  const pdfium = require.resolve('@embedpdf/pdfium/pdfium.wasm')
  copyFileSync(pdfium, join(out, 'pdfium.wasm'))
  const koreanFont = ours('../../pdf/ClaraSansKR-Regular.ttf.gz')
  copyFileSync(koreanFont, join(out, basename(koreanFont)))
  copyFileSync(ours('../../engine/dist/xlsx-engine.wasm'), join(out, 'xlsx-engine.wasm'))
  const driver = dirname(require.resolve(`${DRIVER}/package.json`))
  cpSync(driver, join(out, 'node_modules', DRIVER), { recursive: true })
  const notices = writeNotices(
    [...used, ...pages.sources, pdfium, koreanFont, join(driver, 'package.json')],
    out,
    { withEngine: pages.files.some((name) => name.endsWith('.wasm')) },
  )
  writeTypes(ours('../files/contract.ts'), join(out, 'places.d.ts'))
  writeTypes(ours('contract.ts'), join(out, 'contract.d.ts'), (text) =>
    text.replaceAll("'../files/contract'", "'./places'"),
  )
  for (const name of ['node-version', 'index'])
    writeTypes(ours(`${name}.ts`), join(out, `${name}.d.ts`))
  copyFileSync(ours('README.md'), join(out, 'README.md'))
  const { version, license } = ourPackage()
  const manifest = {
    name: 'clara-office-render',
    version,
    private: true,
    description:
      'Makes a PDF or pictures of PowerPoint, Word and Excel files from a Node.js program, with a Chromium that is installed on the server, and pictures of PDFs without one. A port of GenOffice (https://github.com/genspark-ai/genoffice).',
    license,
    repository: 'github:sprintsolo/clara-office',
    exports: { '.': { types: './index.d.ts', default: './index.cjs' } },
    dependencies: { [DRIVER]: require(`${DRIVER}/package.json`).version },
    bundleDependencies: [DRIVER],
    engines: { node: '>=26' },
    os: ['darwin', 'linux'],
  }
  writeFileSync(join(out, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return notices
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = ours('dist')
  const { packages, engine, copied } = await buildRender(out)
  const { size, unpackedSize } = pack(out, out)
  const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`
  console.log(
    `clara-office-render: ${megabytes(size)} packed, ${megabytes(unpackedSize)} installed; ` +
      `notices: ${packages.length} npm packages, ${engine.length} Rust crates, ${copied.length} copied parts`,
  )
}
