import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const require = createRequire(resolve(repo, 'package.json'))
const at = (path: string) => resolve(here, 'runtime', path)

const NODE: Record<string, string> = {
  fs: 'node/fs.ts',
  'fs/promises': 'node/fs-promises.ts',
  path: 'node/path.ts',
  crypto: 'node/crypto.ts',
  zlib: 'node/zlib.ts',
  os: 'node/os.ts',
  child_process: 'node/child_process.ts',
  readline: 'node/readline.ts',
  stream: 'node/stream.ts',
  'stream/promises': 'node/stream-promises.ts',
}
const NODE_MISC = [
  'http',
  'net',
  'dns/promises',
  'module',
  'url',
  'string_decoder',
  'util',
  'assert',
  'timers',
]
const OFF = [
  '@genoffice/ai-search',
  '@genoffice/ai-provider/codex-app-server',
  '@genoffice/electron-utils/main-proxy',
  '@genoffice/file-parse',
  'undici',
]

/** Swaps what the desktop provides (Electron, Node) for ../runtime; the app sources stay as they are. */
function desktop(side: 'main' | 'renderer'): Plugin {
  return {
    name: `desktop:${side}`,
    enforce: 'pre',
    async resolveId(id, importer) {
      if (id === 'electron') return at(`electron-${side}.ts`)
      if (id === 'jszip-real') return resolve(repo, 'node_modules/jszip/dist/jszip.min.js')
      if (OFF.includes(id)) return at('stub/off.ts')
      if (side === 'main') {
        const node = id.replace(/^node:/, '')
        if (node === 'buffer' || node === 'events')
          return resolve(here, `node_modules/${node}/${node === 'buffer' ? 'index' : 'events'}.js`)
        if (NODE[node]) return at(NODE[node])
        if (NODE_MISC.includes(node)) return at('node/misc.ts')
        if (id === 'jszip') return at('stub/jszip.ts')
        if (id === './font-scan' && importer?.endsWith('/apps/slides/src/main/fonts.ts'))
          return at('stub/font-scan.ts')
      } else if (id === 'events') return resolve(here, 'node_modules/events/events.js')
      if (id.endsWith('?asset') && importer) {
        const bare = id.slice(0, -'?asset'.length)
        const file = bare.startsWith('.')
          ? resolve(dirname(importer), bare)
          : (await this.resolve(bare, importer))?.id
        if (!file || !existsSync(file)) this.error(`asset not found: ${id}`)
        return `\0asset:${file}`
      }
      return null
    },
    load(id) {
      if (!id.startsWith('\0asset:')) return null
      const file = id.slice('\0asset:'.length)
      return `import url from ${JSON.stringify(`${file}?url`)}\nimport { asset } from ${JSON.stringify(at('asset.ts'))}\nexport default await asset(${JSON.stringify(basename(file))}, url)`
    },
  }
}

/** `WEB_APPS=slides` builds one editor. */
const apps = (process.env.WEB_APPS ?? 'sheets,slides').split(',')
const react = require('@vitejs/plugin-react').default

export default defineConfig({
  root: resolve(here, 'apps'),
  base: './',
  publicDir: resolve(here, 'public'),
  plugins: [desktop('renderer'), react()],
  worker: { format: 'es', plugins: () => [desktop('main')] },
  define: { 'process.env.GENOFFICE_DEBUG_HOOKS': 'undefined' },
  server: { fs: { allow: [repo] } },
  build: {
    outDir: resolve(here, process.env.WEB_OUT ?? 'dist'),
    emptyOutDir: true,
    target: 'esnext',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: Object.fromEntries(apps.map((app) => [app, resolve(here, `apps/${app}.html`)])),
    },
  },
})
