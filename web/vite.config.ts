import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import { chineseFontsOnDemand } from './chinese-fonts-on-demand'
import { insertMenuButton } from './menu-button'
import { jszipMessageChannel } from './jszip-message-channel'
import { textRecognition } from './ocr/build'
import { ownName } from './own-name'
import {
  certificatesFromFilesOnly,
  koreanLettersOnPictures,
  PDF_BUILT_IN_AI,
  PDF_NODE,
  PDF_REPLACED_MODULES,
  pdfjsFiles,
  countLoadsOfPdf,
  readOnlyWhileViewing,
  textOfAgentsAsSaved,
} from './pdf-build'
import { singleCarlitoFonts } from './single-carlito-fonts'
import { skipProseMirrorSelection } from './skip-prosemirror-selection'
import { splitInterfaceText } from './split-interface-text'
import { withoutBuiltInAi } from './without-built-in-ai'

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
  timers: 'node/timers.ts',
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
]
const OFF = [
  '@genoffice/ai-search',
  '@genoffice/ai-provider/codex-app-server',
  '@genoffice/electron-utils/main-proxy',
  '@genoffice/file-parse',
  'electron-updater',
  'undici',
]

const REPLACED_MODULES = [
  ...['docs', 'sheets', 'slides'].map((editor) => ({
    id: '@genoffice/ui',
    importer: `apps/${editor}/src/renderer/App.tsx`,
    stub: 'stub/auto-save.ts',
  })),
  ...[
    'docs/src/renderer/editor',
    'sheets/src/renderer/components',
    'slides/src/renderer/components',
  ].map((folder) => ({
    id: '@genoffice/ui',
    importer: `apps/${folder}/RedactDialog.tsx`,
    stub: 'stub/redact-dialog.tsx',
  })),
  {
    id: './components/ContextMenu',
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: 'stub/docs-context-menu.tsx',
  },
  {
    id: './redact-menu',
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: 'stub/sheets-redact-menu.ts',
  },
  {
    id: './components/ContextMenu',
    importer: 'apps/slides/src/renderer/App.tsx',
    stub: 'stub/slides-context-menu.tsx',
  },
  {
    id: './font-store',
    importer: 'apps/slides/src/main/slides-main.ts',
    stub: 'stub/slides-font-store.ts',
  },
  {
    id: './updater',
    importer: 'apps/docs/src/main/docs-main.ts',
    stub: 'stub/docs-updater.ts',
  },
  ...[
    'apps/docs/src/main/atomic-write.ts',
    'apps/sheets/src/main/atomic-write.ts',
    'apps/slides/src/main/slides-main.ts',
  ].map((importer) => ({
    id: '@genoffice/electron-utils/atomic-write',
    importer,
    stub: 'stub/atomic-write.ts',
  })),
  { id: './font-scan', importer: 'apps/slides/src/main/fonts.ts', stub: 'stub/font-scan.ts' },
  { id: 'opentype.js', importer: 'apps/slides/src/main/fonts.ts', stub: 'stub/opentype.ts' },
  {
    id: './fonts',
    importer: 'apps/slides/src/main/session-state.ts',
    stub: 'stub/slides-fonts.ts',
  },
  { id: './fonts', importer: 'apps/slides/src/main/slides-main.ts', stub: 'stub/slides-fonts.ts' },
  {
    id: './cell-font-fallback',
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: 'stub/sheets-cell-fonts.ts',
  },
  {
    id: './cell-font-fallback',
    importer: 'apps/sheets/src/renderer/univer-sync.ts',
    stub: 'stub/sheets-cell-fonts.ts',
  },
  {
    id: './file-actions',
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: 'stub/docs-file-actions.ts',
  },
  {
    id: '../../../../packages/doc2docx/src',
    importer: 'apps/docs/src/main/docs-main.ts',
    stub: 'stub/doc2docx-lazy.ts',
  },
  {
    id: '../../../../packages/odf2ooxml/src',
    importer: 'apps/docs/src/main/docs-main.ts',
    stub: 'stub/odf2ooxml-lazy.ts',
  },
  {
    id: '../../../../packages/hwp2docx/src',
    importer: 'apps/docs/src/main/docs-main.ts',
    stub: 'stub/hwp2docx.ts',
  },
  {
    id: '../../../../packages/html2docx/src',
    importer: 'apps/docs/src/main/docs-main.ts',
    stub: 'stub/html2docx.ts',
  },
  {
    id: '../../../../packages/html2docx/src/drivers/electron',
    importer: 'apps/docs/src/main/docs-main.ts',
    stub: 'stub/html2docx-driver.ts',
  },
  {
    id: './pdf-links',
    importer: 'apps/docs/src/main/docs-main.ts',
    stub: 'stub/docs-pdf-links.ts',
  },
  {
    id: './spell-marks',
    importer: 'apps/docs/src/renderer/editor/extensions.ts',
    stub: 'stub/docs-spell-marks.ts',
  },
  {
    id: './system-fonts',
    importer: 'apps/docs/src/renderer/file-actions.ts',
    stub: 'stub/docs-system-fonts.ts',
  },
  {
    id: './parse-off-thread',
    importer: 'apps/docs/src/renderer/file-actions.ts',
    stub: 'stub/docs-parse.ts',
  },
  {
    id: './parse-off-thread',
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: 'stub/docs-parse.ts',
  },
  {
    id: '@genoffice/docx-engine',
    importer: 'apps/docs/src/renderer/file-actions.ts',
    stub: 'stub/docs-template.ts',
  },
  {
    id: './xml-namespaces',
    importer: 'packages/docx-engine/src/patch.ts',
    stub: 'stub/docx-xml-namespaces.ts',
  },
  {
    id: '@genoffice/zip-gate',
    importer: 'packages/docx-engine/src/zip-load.ts',
    stub: 'stub/zip-gate.ts',
  },
  {
    id: './page-layout-actions',
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: 'stub/sheets-page-layout-actions.ts',
  },
  {
    id: './PrintDialog',
    importer: 'apps/sheets/src/renderer/ExcelShell.tsx',
    stub: 'stub/sheets-print-dialog.tsx',
  },
  {
    id: './file-actions',
    importer: 'apps/slides/src/renderer/App.tsx',
    stub: 'stub/slides-file-actions.ts',
  },
  {
    id: './save-actions',
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: 'stub/sheets-save-actions.ts',
  },
  {
    id: './toast-bus',
    importer: 'apps/sheets/src/renderer/save-actions.ts',
    stub: 'stub/sheets-toasts-without-success.ts',
  },
  {
    id: './temp-files',
    importer: 'apps/sheets/src/main/sheets-main.ts',
    stub: 'stub/sheets-temp-files.ts',
  },
  {
    id: '../editor/ai-scope-guard',
    importer: 'apps/docs/src/renderer/ai/tools.ts',
    stub: 'stub/docs-ai-scope-guard.ts',
  },
  {
    id: './lazy-media',
    importer: 'apps/docs/src/main/docs-main.ts',
    stub: 'stub/docs-lazy-media.ts',
  },
  {
    id: './mcp-bridge',
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: 'stub/docs-mcp-bridge.ts',
  },
  {
    id: './ai/tools',
    importer: 'apps/docs/src/renderer/mcp-bridge.ts',
    stub: 'stub/docs-agent-tools.ts',
  },
  {
    id: './file-actions',
    importer: 'apps/docs/src/renderer/mcp-bridge.ts',
    stub: 'stub/docs-file-actions.ts',
  },
  {
    id: './file-actions',
    importer: 'apps/docs/src/renderer/reduce-file-size.ts',
    stub: 'stub/docs-file-actions.ts',
  },
  {
    id: './reduce-pictures',
    importer: 'apps/docs/src/renderer/reduce-file-size.ts',
    stub: 'stub/docs-reduce-pictures.ts',
  },
  {
    id: './components/MenuDialogs',
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: 'stub/docs-menu-dialogs.tsx',
  },
  {
    id: './components/ScreenshotDialog',
    importer: 'apps/slides/src/renderer/App.tsx',
    stub: 'stub/slides-screenshot-dialog.tsx',
  },
  {
    id: './ScreenshotDialog',
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: 'stub/sheets-screenshot-dialog.tsx',
  },
  {
    id: '../shortcuts',
    importer: 'apps/docs/src/renderer/components/ShortcutsDialog.tsx',
    stub: 'stub/docs-shortcuts.ts',
  },
  {
    id: '../keybindings',
    importer: 'apps/docs/src/renderer/components/CustomizeKeyboardDialog.tsx',
    stub: 'stub/docs-keybindings.ts',
  },
  {
    id: './editor/field-switches',
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: 'stub/docs-field-switches.ts',
  },
  {
    id: './components/Ribbon',
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: 'stub/docs-ribbon.tsx',
  },
  ...['App.tsx', 'key-layer.ts'].map((name) => ({
    id: './modal-open',
    importer: `apps/docs/src/renderer/${name}`,
    stub: 'stub/docs-modal-open.ts',
  })),
  {
    id: '../modal-open',
    importer: 'apps/docs/src/renderer/components/Ribbon.tsx',
    stub: 'stub/docs-modal-open.ts',
  },
  {
    id: './components/SpellingDialog',
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: 'stub/docs-spelling-dialog.tsx',
  },
  {
    id: './SpellingDialog',
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: 'stub/sheets-spelling-dialog.tsx',
  },
  {
    id: './spell-check',
    importer: 'apps/sheets/src/renderer/SpellingDialog.tsx',
    stub: 'stub/sheets-spell-check.ts',
  },
  {
    id: './spellcheck-pref',
    importer: 'apps/sheets/src/renderer/SpellingDialog.tsx',
    stub: 'stub/sheets-spellcheck-pref.ts',
  },
  {
    id: '@genoffice/pptx-engine',
    importer: 'apps/slides/src/main/slides-main.ts',
    stub: 'stub/slides-engine.ts',
  },
  ...['components/ContextMenu.tsx', 'components/PasteSpecialDialog.tsx'].map((name) => ({
    id: '../editor/paste-actions',
    importer: `apps/docs/src/renderer/${name}`,
    stub: 'stub/docs-paste-actions.ts',
  })),
  {
    id: '../editor/paste-actions',
    importer: 'apps/docs/src/renderer/commands/menu-commands.ts',
    stub: 'stub/docs-paste-actions.ts',
  },
  {
    id: './paste-actions',
    importer: 'apps/docs/src/renderer/editor/caret-keys.ts',
    stub: 'stub/docs-paste-actions.ts',
  },
  ...['App.tsx', 'ribbon-actions.ts'].map((name) => ({
    id: './visual-arrange-actions',
    importer: `apps/sheets/src/renderer/${name}`,
    stub: 'stub/sheets-visual-arrange-actions.ts',
  })),
  {
    id: './ribbon-actions',
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: 'stub/sheets-ribbon-actions.ts',
  },
  {
    id: './paste-special',
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: 'stub/sheets-paste-special.ts',
  },
  {
    id: './doc-dirty',
    importer: 'apps/docs/src/renderer/file-actions.ts',
    stub: 'stub/docs-unsaved.ts',
  },
  ...['doc-dirty', 'review-actions'].map((name) => ({
    id: `./${name}`,
    importer: 'apps/docs/src/renderer/App.tsx',
    stub: `stub/docs-${name}.ts`,
  })),
  ...['edit-journal', 'formula-view'].map((name) => ({
    id: `./${name}`,
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: `stub/sheets-${name}.ts`,
  })),
  ...[
    ['./op-executor', 'op-executor'],
    ['./mcp-bridge', 'mcp-bridge'],
    ['./ai/workbook-readers', 'workbook-readers'],
  ].map(([id, name]) => ({
    id: id!,
    importer: 'apps/sheets/src/renderer/App.tsx',
    stub: `stub/sheets-${name}.ts`,
  })),
  {
    id: './control',
    importer: 'apps/slides/src/renderer/App.tsx',
    stub: 'stub/slides-control.ts',
  },
  ...['document', 'sheets', 'slides'].map((family) => ({
    id: '../headless-cli',
    importer: `apps/shell/src/main/mcp/tools/${family}-tools.ts`,
    stub: 'stub/headless-cli.ts',
  })),
  {
    id: './edit-journal',
    importer: 'apps/sheets/src/renderer/save-actions.ts',
    stub: 'stub/sheets-late-edits.ts',
  },
  ...PDF_REPLACED_MODULES,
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
      if (id === 'localforage') return at('stub/localforage.ts')
      const replaced = REPLACED_MODULES.find(
        (r) => r.id === id && importer === resolve(repo, r.importer),
      )
      if (replaced) return at(replaced.stub)
      if (side === 'main') {
        const node = id.replace(/^node:/, '')
        if (node === 'buffer' || node === 'events')
          return resolve(here, `node_modules/${node}/${node === 'buffer' ? 'index' : 'events'}.js`)
        if ((!app || app === 'pdf') && PDF_NODE[node]) return at(PDF_NODE[node])
        if (NODE[node]) return at(NODE[node])
        if (NODE_MISC.includes(node)) return at('node/misc.ts')
        if (id === 'jszip') return at('stub/jszip.ts')
      } else if (id === 'events') return resolve(here, 'node_modules/events/events.js')
      else if (id === 'jszip' && (!app || app === 'docs')) return at('stub/jszip-fast.ts')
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
    async renderStart() {
      for (const { id, importer, stub } of REPLACED_MODULES) {
        const from = resolve(repo, importer)
        if (!existsSync(from)) this.error(`${stub} is not used: ${importer} is gone`)
        const module = this.getModuleInfo(from)
        if (!module) continue
        if (![...module.importedIds, ...module.dynamicallyImportedIds].includes(at(stub)))
          this.error(`${stub} is not used: ${importer} no longer imports ${id}`)
        const original = await this.resolve(id, from)
        const exported = this.getModuleInfo(original!.id)?.exports
        const gone =
          exported &&
          this.getModuleInfo(at(stub))!.exports!.filter(
            (name) => name !== '*' && !exported.includes(name),
          )
        if (gone?.length) this.error(`${stub} replaces what ${id} no longer exports: ${gone}`)
      }
    },
  }
}

const inRepo = (path: string) => resolve(repo, path)
const pageOf = (editor: string) => `${inRepo(`apps/${editor}/src/renderer`)}/`
const builtInAi = {
  docs: withoutBuiltInAi({
    marks: {
      classes: ['ai-dock', 'ribbon-ai-card', 'qa-name-with-ai', 'spelling-check-grammar'],
      components: ['AiAskPopover', 'AiTabRowButton'],
      cmdValues: ['tools-thesaurus', 'view-arrange-all', 'view-merge-windows', 'export-images'],
      buttonIcons: ['ai-feature-icon'],
      messages: ['ribbonSwitchTabsTip', 'ribbonAiCommentsTip'],
      trueOptions: ['ai'],
    },
    buttonWrappers: ['rb-split-wrap', 'ctx-item-wrap'],
    separators: ['ribbon-sep', 'ctx-sep'],
    labels: ['ribbon-group-label'],
  }),
  sheets: withoutBuiltInAi({
    marks: {
      classes: ['ai-entry'],
      components: ['AiChatPanel', 'AiSelectionAsk', 'RibbonAiButton'],
      messages: ['appTranslateTitle'],
    },
  }),
  slides: withoutBuiltInAi({
    marks: {
      classes: ['ai-dock', 'ai-entry'],
      components: [
        'AiAskTrigger',
        'AiAskPopover',
        'TranslateDialog',
        'RibbonAiCard',
        'RibbonAiButton',
      ],
      buttonIcons: ['ai-feature-icon'],
      messages: ['aiNameFile', 'appCtxTranslate'],
      calls: ['openAskPopover'],
    },
    buttonWrappers: ['rb-drop-wrap'],
    separators: ['ribbon-sep'],
  }),
  pdf: withoutBuiltInAi(PDF_BUILT_IN_AI),
}
type Editor = keyof typeof builtInAi
const AI_OUTSIDE_JSX = ['context-menu-items.ts', 'keyboard-actions.ts'].map(
  (name) => pageOf('slides') + name,
)
const aiRemoverFor = (file: string) =>
  file.endsWith('.tsx') || AI_OUTSIDE_JSX.includes(file)
    ? Object.entries(builtInAi)
        .filter(([editor]) => file.startsWith(pageOf(editor)))
        .map(([, { plugin }]) => plugin)
    : []
const aiIsGone = (editor: Editor): Plugin => ({
  name: 'ai-is-gone',
  renderStart() {
    const { unused } = builtInAi[editor]
    if (unused.size)
      this.error(
        `nothing in apps/${editor} carries these marks of its built-in AI: ${[...unused].join(', ')}`,
      )
  },
})

const ROW_OF_TABS = [
  `${pageOf('docs')}components/Ribbon.tsx`,
  `${pageOf('sheets')}ExcelShell.tsx`,
  `${pageOf('slides')}components/Ribbon.tsx`,
  `${pageOf('pdf')}ribbon/PdfRibbon.tsx`,
]
const applicationMenuButton = insertMenuButton(at('menu-button.tsx'))
const menuButtonIsPlaced = (): Plugin => ({
  name: 'menu-button-is-placed',
  renderStart() {
    if (!applicationMenuButton.isPlaced())
      this.error('the ribbon has no quick action to put the menu button in front of')
  },
})

const wordText = splitInterfaceText({
  page: [
    ...['app', 'ribbon', 'table', 'editor', 'ai', 'zotero'].map(
      (name) => `apps/docs/src/renderer/i18n/strings-${name}.ts`,
    ),
    'packages/ui/src/strings-image-viewer.ts',
  ].map(inRepo),
  worker: [
    'apps/docs/src/main/docs-main.ts',
    'packages/electron-utils/src/app-menu.ts',
    'packages/electron-utils/src/context-menu.ts',
  ].map(inRepo),
})

const SPELLING_ASSETS: Record<string, { source: string; fileName: string }> = Object.fromEntries(
  ['en', 'ko'].flatMap((language) =>
    ['aff', 'dic'].map((part) => [
      `spelling:${language}.${part}`,
      {
        source: resolve(here, `node_modules/dictionary-${language}/index.${part}`),
        fileName: `spelling/${language}.${part}.gz`,
      },
    ]),
  ),
)

function spellingAssets(): Plugin {
  const bySource = new Map(Object.values(SPELLING_ASSETS).map((entry) => [entry.source, entry]))
  let isBuild = false
  return {
    name: 'spelling-assets',
    configResolved(config) {
      isBuild = config.command === 'build'
    },
    resolveId(id) {
      const entry = SPELLING_ASSETS[id]
      return entry ? `\0gz:${entry.source}` : null
    },
    load(id) {
      if (!id.startsWith('\0gz:')) return null
      const source = id.slice('\0gz:'.length)
      const entry = bySource.get(source)
      if (!entry) return null
      const compressed = gzipSync(readFileSync(source), { level: 9 })
      if (!isBuild)
        return `export default ${JSON.stringify(`data:application/gzip;base64,${compressed.toString('base64')}`)}`
      const ref = this.emitFile({ type: 'asset', fileName: entry.fileName, source: compressed })
      return `export default import.meta.ROLLUP_FILE_URL_${ref}`
    },
  }
}

const sources = new Set<string>()
const listSources = (): Plugin => ({
  name: 'list-sources',
  generateBundle(_, bundle) {
    for (const id of this.getModuleIds()) {
      if (!this.getModuleInfo(id)?.isIncluded) continue
      const file = id.replace(/^\0(?:\w+:)?/, '').replace(/\?.*$/, '')
      sources.add(isAbsolute(file) ? file : require.resolve('vite/package.json'))
    }
    for (const output of Object.values(bundle))
      if (output.type === 'asset')
        for (const name of output.originalFileNames) sources.add(resolve(here, 'apps', name))
    if (process.env.WEB_SOURCE_LIST)
      writeFileSync(process.env.WEB_SOURCE_LIST, JSON.stringify([...sources]))
  },
})

const app = process.env.WEB_APP as Editor | undefined
const version = (
  JSON.parse(readFileSync(resolve(here, 'package.json'), 'utf8')) as { version: string }
).version
const brandName = ownName(repo, app)
const react = require('@vitejs/plugin-react').default

export default defineConfig({
  root: resolve(here, 'apps'),
  base: './',
  publicDir: false,
  plugins: [
    desktop('renderer'),
    singleCarlitoFonts(repo, app),
    spellingAssets(),
    brandName.page(),
    app === 'pdf' && readOnlyWhileViewing(repo),
    app === 'pdf' && countLoadsOfPdf(repo),
    app === 'pdf' && textOfAgentsAsSaved(repo),
    react({
      babel: (id: string) => ({
        plugins: [
          ...aiRemoverFor(id),
          ...(ROW_OF_TABS.includes(id) ? [applicationMenuButton.plugin] : []),
        ],
      }),
    }),
    app && [aiIsGone(app), menuButtonIsPlaced()],
    app === 'docs' && [
      wordText.page(),
      chineseFontsOnDemand(pageOf('docs')),
      skipProseMirrorSelection(),
      jszipMessageChannel(repo),
    ],
    app === 'pdf' && [
      pdfjsFiles(require),
      certificatesFromFilesOnly(repo),
      koreanLettersOnPictures(repo),
    ],
    listSources(),
  ],
  worker: {
    format: 'es',
    plugins: () => [
      desktop('main'),
      app === 'docs' && wordText.worker(),
      app === 'pdf' && textRecognition(repo),
      brandName.worker(),
      listSources(),
    ],
  },
  define: {
    'process.env.GENOFFICE_DEBUG_HOOKS': 'undefined',
    'process.env.GENOFFICE_TEST_EXPORT_DIR': JSON.stringify('/work'),
    __CLARA_OFFICE_VERSION__: JSON.stringify(version),
  },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: false,
    target: 'esnext',
    // GenOffice reads GenOfficePUABlank's address out of the style sheet and resolves it against the page.
    assetsInlineLimit: (file) =>
      file.endsWith('/GenOfficePUABlank.woff2') || file.endsWith('/GenOfficeBalancedSpace.woff2'),
    rollupOptions: {
      input: app && { [app]: resolve(here, `apps/${app}.html`) },
      output: {
        // GenOffice reads the addresses of fonts out of a style sheet and fetches them from the page.
        // Not every server knows that `.mjs`, the ending of the worker of PDF.js, is JavaScript.
        assetFileNames: ({ names }) =>
          names.some((name) => name.endsWith('.css'))
            ? '[name]-[hash][extname]'
            : names.some((name) => name.endsWith('.mjs'))
              ? 'assets/[name]-[hash].js'
              : 'assets/[name]-[hash][extname]',
      },
    },
  },
})
