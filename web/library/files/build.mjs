import { execFileSync } from 'node:child_process'
import { copyFileSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { bundle, ourPackage } from '../../scripts/build-cli.mjs'
import { writeNotices } from '../../scripts/notices.mjs'

const ours = (name) => fileURLToPath(new URL(name, import.meta.url))
const require = createRequire(import.meta.url)

export function writeTypes(source, out, change = (text) => text) {
  const { outputText, diagnostics } = ts.transpileDeclaration(readFileSync(source, 'utf8'), {
    fileName: source,
    reportDiagnostics: true,
  })
  if (diagnostics?.length)
    throw new Error(ts.flattenDiagnosticMessageText(diagnostics[0].messageText, '\n'))
  writeFileSync(out, change(outputText))
}

export const inThePlaceOf = (name, importers, modules) => ({
  name,
  setup({ onResolve, onEnd }) {
    const unused = new Set(modules.keys())
    onResolve({ filter: /./ }, ({ path, importer }) => {
      if (!modules.has(path) || !importers.test(importer)) return
      unused.delete(path)
      return { path: ours(modules.get(path)) }
    })
    onEnd(() => ({
      errors: [...unused].map((path) => ({
        text: `${name}: nothing imports "${path}" any more, so ${modules.get(path)} takes the place of nothing`,
      })),
    }))
  },
})

/** GenOffice's workbook code saves through a file and starts the engine: both stay in this process. */
export const workbooksInMemory = () =>
  inThePlaceOf(
    'workbooks-in-memory',
    /[\\/](?:packages[\\/](?:cli[\\/]src[\\/]formats[\\/](?:xlsx|gated-zip)|xlsx-gateway|electron-utils)|apps[\\/]sheets)/,
    new Map([
      ['node:fs', '../../runtime/node/fs.ts'],
      ['node:fs/promises', '../../runtime/node/fs-promises.ts'],
      ['node:os', '../../runtime/node/os.ts'],
      ['node:readline', '../../runtime/node/readline.ts'],
      ['node:child_process', '../../runtime/node/child_process.ts'],
      ['../resources', 'xlsx/resources.ts'],
    ]),
  )

/** GenOffice edits a PDF on disk with fonts of the computer: here with the fonts of the package, and in memory. */
const pdfsInMemory = () => [
  inThePlaceOf(
    'pdfs-in-memory',
    /[\\/]apps[\\/]pdf[\\/]src[\\/]main[\\/](?!text-edit|font-subset)/,
    new Map([
      ['node:fs', '../../runtime/node/fs.ts'],
      ['node:fs/promises', '../../runtime/node/fs-promises.ts'],
      ['node:tls', '../../runtime/pdf-node/tls.ts'],
      ['electron', 'pdf/electron.ts'],
    ]),
  ),
  inThePlaceOf(
    'own-files-for-pdfs',
    /[\\/]apps[\\/]pdf[\\/]src[\\/]main[\\/](?:text-edit|font-subset)/,
    new Map([
      ['node:fs', 'pdf/own-files.ts'],
      ['./wasm-path', 'pdf/wasm-path.ts'],
      ['./font-locate', '../../runtime/stub/pdf-font-locate.ts'],
    ]),
  ),
  inThePlaceOf(
    'own-files-for-redaction',
    /[\\/]web[\\/]pdf[\\/]redact[\\/]/,
    new Map([['../../../../apps/pdf/src/main/wasm-path', 'pdf/wasm-path.ts']]),
  ),
  inThePlaceOf(
    'own-fonts-for-pdfs',
    /[\\/]web[\\/](?:runtime[\\/]stub[\\/]pdf-font-locate|apps[\\/]pdf-font-choice)/,
    new Map([
      ['../pdf-fonts', 'pdf/own-fonts.ts'],
      ['../runtime/pdf-fonts', 'pdf/own-fonts.ts'],
    ]),
  ),
]

/** JSZip and GenOffice's check of a zip do their work in JavaScript, and again for each reader. */
const zipByNode = () => [
  inThePlaceOf(
    'jszip-by-node',
    /[\\/]jszip[\\/]lib[\\/]/,
    new Map([
      ['./flate', 'zip/flate.cjs'],
      ['./crc32', 'zip/crc32.cjs'],
      ['../crc32', 'zip/crc32.cjs'],
      ['./base64', 'zip/base64.cjs'],
      ['../base64', 'zip/base64.cjs'],
    ]),
  ),
  inThePlaceOf('zip-gate-once', /./, new Map([['@genoffice/zip-gate', 'zip/gate.ts']])),
]

export const damageIsNoWrongPassword = () =>
  inThePlaceOf(
    'damage-is-no-wrong-password',
    /[\\/]officecrypto-tool[\\/]/,
    new Map([['../util/zip', 'zip/after-password.cjs']]),
  )

const FONTS = [
  'web/pdf/ClaraSansKR-Regular.ttf.gz',
  'apps/docs/src/renderer/fonts/Liberation{Sans,Serif,Mono}-*.ttf',
  'apps/docs/src/renderer/fonts/Caladea-*.ttf',
  'packages/ui/src/fonts/Carlito-*.ttf',
]

function copyFonts(out) {
  const repo = ours('../../..')
  const fonts = FONTS.flatMap((pattern) => globSync(pattern, { cwd: repo })).map((font) =>
    join(repo, font),
  )
  mkdirSync(join(out, 'fonts'))
  for (const font of fonts) copyFileSync(font, join(out, 'fonts', basename(font)))
  return fonts
}

export async function buildFiles(out) {
  const entryPoints = {
    index: ours('index.ts'),
    'in-process': ours('in-process.ts'),
    jsdom: ours('../../cli/jsdom.ts'),
  }
  const bundled = await bundle(entryPoints, out, {
    plugins: [workbooksInMemory(), ...pdfsInMemory(), ...zipByNode(), damageIsNoWrongPassword()],
  })
  const pdfium = require.resolve('@embedpdf/pdfium/pdfium.wasm')
  const subsetter = join(dirname(require.resolve('harfbuzzjs')), 'harfbuzz-subset.wasm')
  const notices = writeNotices([...bundled, pdfium, subsetter, ...copyFonts(out)], out)
  copyFileSync(ours('../../engine/dist/xlsx-engine.wasm'), join(out, 'xlsx-engine.wasm'))
  copyFileSync(ours('../../engine/dist/image-codec.wasm'), join(out, 'image-codec.wasm'))
  copyFileSync(pdfium, join(out, 'pdfium.wasm'))
  copyFileSync(subsetter, join(out, 'hb-subset.wasm'))
  for (const name of ['contract', 'node-version', 'index', 'in-process'])
    writeTypes(ours(`${name}.ts`), join(out, `${name}.d.ts`))
  for (const name of ['child.cjs', 'in-process.mjs', 'README.md'])
    copyFileSync(ours(name), join(out, name))
  const { version, license } = ourPackage()
  const manifest = {
    name: 'clara-office-files',
    version,
    private: true,
    description:
      'Reads and edits Word, Excel, PowerPoint and PDF files from a Node.js program, in a process that cannot write files or use the network. A port of GenOffice (https://github.com/genspark-ai/genoffice).',
    license,
    repository: 'github:sprintsolo/clara-office',
    exports: {
      '.': { types: './index.d.ts', default: './index.cjs' },
      './in-process': {
        types: './in-process.d.ts',
        import: './in-process.mjs',
        default: './in-process.cjs',
      },
    },
    engines: { node: '>=26' },
    os: ['darwin', 'linux'],
  }
  writeFileSync(join(out, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return notices
}

export function pack(folder, destination) {
  const [{ filename, size, unpackedSize }] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', destination], {
      cwd: folder,
      encoding: 'utf8',
    }),
  )
  return { file: join(destination, filename), size, unpackedSize }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = ours('dist')
  const { packages, engine, copied } = await buildFiles(out)
  const { size, unpackedSize } = pack(out, out)
  const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`
  console.log(
    `clara-office-files: ${megabytes(size)} packed, ${megabytes(unpackedSize)} installed; ` +
      `notices: ${packages.length} npm packages, ${engine.length} Rust crates, ${copied.length} copied parts`,
  )
}
