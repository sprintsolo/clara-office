import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { bundle, ourPackage } from '../../scripts/build-cli.mjs'
import { writeNotices } from '../../scripts/notices.mjs'

const ours = (name) => fileURLToPath(new URL(name, import.meta.url))

export function writeTypes(source, out, change = (text) => text) {
  const { outputText, diagnostics } = ts.transpileDeclaration(readFileSync(source, 'utf8'), {
    fileName: source,
    reportDiagnostics: true,
  })
  if (diagnostics?.length)
    throw new Error(ts.flattenDiagnosticMessageText(diagnostics[0].messageText, '\n'))
  writeFileSync(out, change(outputText))
}

const IN_MEMORY = new Map([
  ['node:fs', 'fs.ts'],
  ['node:fs/promises', 'fs-promises.ts'],
  ['node:os', 'os.ts'],
  ['node:readline', 'readline.ts'],
  ['node:child_process', 'child_process.ts'],
])
const FOR_WORKBOOKS =
  /[\\/](?:packages[\\/](?:cli[\\/]src[\\/]formats[\\/](?:xlsx|gated-zip)|xlsx-gateway|electron-utils)|apps[\\/]sheets)/

/** GenOffice's workbook code saves through a file and starts the engine: both stay in this process. */
export const workbooksInMemory = {
  name: 'workbooks-in-memory',
  setup({ onResolve }) {
    onResolve({ filter: /^node:|resources$/ }, ({ path, importer }) => {
      if (!FOR_WORKBOOKS.test(importer)) return
      const module = IN_MEMORY.get(path)
      if (module) return { path: ours(`../../runtime/node/${module}`) }
      if (path === '../resources') return { path: ours('xlsx/resources.ts') }
    })
  },
}

/** JSZip and GenOffice's check of a zip do their work in JavaScript, and again for each reader. */
const zipByNode = {
  name: 'zip-by-node',
  setup({ onResolve }) {
    onResolve({ filter: /^\.{1,2}\/(?:flate|crc32|base64)$/ }, ({ path, importer }) => {
      if (!/[\\/]jszip[\\/]lib[\\/]/.test(importer)) return
      return { path: ours(`zip/${path.slice(path.lastIndexOf('/') + 1)}.cjs`) }
    })
    onResolve({ filter: /^@genoffice\/zip-gate$/ }, () => ({ path: ours('zip/gate.ts') }))
  },
}

export const damageIsNoWrongPassword = {
  name: 'damage-is-no-wrong-password',
  setup({ onResolve }) {
    onResolve({ filter: /^\.\.\/util\/zip$/ }, ({ importer }) => {
      if (/[\\/]officecrypto-tool[\\/]/.test(importer))
        return { path: ours('zip/after-password.cjs') }
    })
  },
}

export async function buildFiles(out) {
  const entryPoints = {
    index: ours('index.ts'),
    'in-process': ours('in-process.ts'),
    jsdom: ours('../../cli/jsdom.ts'),
  }
  const bundled = await bundle(entryPoints, out, {
    plugins: [workbooksInMemory, zipByNode, damageIsNoWrongPassword],
  })
  const notices = writeNotices(bundled, out)
  copyFileSync(ours('../../engine/dist/xlsx-engine.wasm'), join(out, 'xlsx-engine.wasm'))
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
      'Reads and edits Word, Excel and PowerPoint files from a Node.js program, in a process that cannot write files or use the network. A port of GenOffice (https://github.com/genspark-ai/genoffice).',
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
