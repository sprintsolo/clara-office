/** Builds ../cli into one npm package, ../cli/dist. It needs the engine of `npm run build:engine`. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire, isBuiltin } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { isText, ourText } from '../cli/text.mjs'
import { writeNotices } from './notices.mjs'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repo = resolve(web, '..')
const require = createRequire(join(repo, 'package.json'))
const ours = (name) => join(web, 'cli', name)
const ourPackage = () => JSON.parse(readFileSync(join(web, 'package.json'), 'utf8'))
const inRepo = (path) => relative(repo, path).replaceAll('\\', '/')

const NETWORK =
  /^(?:node:)?(?:https?|http2|net|tls|dns|dgram)(?:\/|$)|^(?:undici|https?-proxy-agent)(?:\/|$)/
/** GenOffice's modules for its application, the network and Hancom documents. */
const OFF = new RegExp(
  `^packages/cli/src/(?:${[
    'cloud',
    'commands/(?:capabilities|image|install|mcp|media|open|render|search|selection|skill|whiteboard)',
    'formats/(?:app-export|deck-images|hwp|render|whiteboard)',
    'mcp/files',
  ].join('|')})\\.ts$`,
)
const PACKAGES = {
  '@genoffice/ai-provider': 'off.ts',
  '@genoffice/ai-search': 'off.ts',
  '@genoffice/electron-utils/remote-image': 'remote-image.ts',
}
/** [the importing file, what it imports, what it gets] */
const REPLACED = [
  ['apps/sheets/src/main/xlsx-sidecar-client.ts', 'node:child_process', 'engine-process.ts'],
  ['packages/cli/src/dom.ts', 'node:module', 'jsdom-location.ts'],
]

/** Reached only by a diagram on a page and by jsdom's canvas, which it does without. */
const NOT_BUNDLED = ['mermaid', 'canvas']

const offline = {
  name: 'offline',
  setup({ onResolve, onLoad, resolve: find }) {
    onResolve({ filter: /.*/ }, async ({ path, importer, kind, resolveDir, pluginData }) => {
      if (kind === 'entry-point' || pluginData === 'found') return
      if (NETWORK.test(path)) return { path: ours('no-network.cjs') }
      if (path in PACKAGES) return { path: ours(PACKAGES[path]) }
      const from = inRepo(importer)
      const swap = REPLACED.find(([file, module]) => file === from && module === path)
      if (swap) return { path: ours(swap[2]) }
      if (path.endsWith('?raw'))
        return { path: resolve(resolveDir, path.slice(0, -4)), suffix: '?raw' }
      if (!path.startsWith('.') || !from.startsWith('packages/cli/src/')) return
      const found = await find(path, { importer, kind, resolveDir, pluginData: 'found' })
      if (OFF.test(inRepo(found.path))) return { path: ours('off.ts') }
      if (inRepo(found.path) === 'packages/cli/src/resources.ts')
        return { path: ours('resources.ts') }
      return found
    })
    onLoad({ filter: /\.(?:tsx?|md)$/ }, ({ path, suffix }) => {
      const loader = suffix === '?raw' ? 'text' : path.endsWith('x') ? 'tsx' : 'ts'
      const name = inRepo(path)
      if (suffix !== '?raw' && !isText(name)) return
      const source = readFileSync(path, 'utf8')
      return { contents: isText(name) ? ourText(name, source) : source, loader }
    })
    // jsdom reads its style sheet and starts a worker script from its own folder.
    onLoad(
      { filter: /[\\/]jsdom[\\/]lib[\\/].*[\\/](?:style-rules|XMLHttpRequest-impl)\.js$/ },
      ({ path }) => {
        const css = join(dirname(path), '../../browser/default-stylesheet.css')
        const [from, to] = path.endsWith('style-rules.js')
          ? [/fs\.readFileSync\([\s\S]*?\n\)/, () => JSON.stringify(readFileSync(css, 'utf8'))]
          : ['require.resolve("./xhr-sync-worker.js")', '""']
        const source = readFileSync(path, 'utf8')
        const contents = source.replace(from, to)
        if (contents === source)
          throw new Error(`${inRepo(path)} changed: look at its assets again`)
        return { contents, loader: 'js' }
      },
    )
  },
}

/** Bundles the command into `out` and returns the folders of the npm packages in it. */
export async function bundleCli(out) {
  const { version } = ourPackage()
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const { metafile } = await build({
    entryPoints: {
      'clara-office': ours('main.ts'),
      engine: ours('engine.ts'),
      jsdom: ours('jsdom.ts'),
    },
    outdir: out,
    absWorkingDir: repo,
    bundle: true,
    outExtension: { '.js': '.cjs' },
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    charset: 'utf8',
    metafile: true,
    logLevel: 'warning',
    logOverride: { 'import-is-undefined': 'error' },
    define: {
      __GENOFFICE_VERSION__: JSON.stringify(version),
      'process.env.NODE_ENV': '"production"',
      'import.meta.url': 'bundleUrl',
      'import.meta.env': '{}',
      // GenOffice's cli.ts runs itself when it is the main module; main.ts runs it here.
      'require.main': 'undefined',
    },
    banner: {
      js: "const bundleUrl = require('node:url').pathToFileURL(__filename).href;",
    },
    jsx: 'automatic',
    external: NOT_BUNDLED,
    loader: Object.fromEntries(
      ['.css', '.ttf', '.woff', '.woff2', '.svg', '.png'].map((name) => [name, 'empty']),
    ),
    plugins: [offline],
  })
  copyFileSync(join(web, 'engine/dist/xlsx-engine.wasm'), join(out, 'xlsx-engine.wasm'))
  copyFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm'), join(out, 'pdfium.wasm'))
  const outside = Object.values(metafile.outputs).flatMap(({ imports }) => imports)
  for (const { path } of outside)
    if (!isBuiltin(path) && !NOT_BUNDLED.includes(path))
      throw new Error(`the command needs "${path}" at run time`)
  const used = Object.values(metafile.outputs).flatMap(({ inputs }) =>
    Object.keys(inputs).filter((path) => inputs[path].bytesInOutput > 0),
  )
  const folders = used.map((path) => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(path)?.[1])
  return [...new Set(folders.filter(Boolean))].map((path) => join(repo, path))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = ours('dist')
  const folders = await bundleCli(out)
  const { packages, engine } = writeNotices(folders, out, ['Icon sets drawn inline in the source'])
  copyFileSync(ours('README.md'), join(out, 'README.md'))
  const { version, license } = ourPackage()
  const manifest = {
    name: 'clara-office',
    version,
    private: true,
    description:
      'Reads, changes and checks Word, Excel and PowerPoint files from the command line. A port of GenOffice (https://github.com/genspark-ai/genoffice).',
    license,
    repository: 'github:sprintsolo/clara-office',
    bin: { 'clara-office': 'clara-office.cjs' },
    engines: { node: '>=22.12.0' },
  }
  writeFileSync(join(out, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  const [{ size, unpackedSize, files }] = JSON.parse(
    execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: out,
      encoding: 'utf8',
    }),
  )
  const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`
  console.log(
    `command line: ${files.length} files, ${megabytes(size)} packed, ${megabytes(unpackedSize)} installed; ` +
      `notices: ${packages.length} npm packages, ${engine.length} Rust crates`,
  )
}
