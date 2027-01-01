import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { RECOGNITION_MODULES } from './ocr/build'
import type { BuiltInAi } from './without-built-in-ai'

/** What only the PDF editor asks of Node stays out of the other editors, whose packages load these modules whole. */
export const PDF_NODE: Record<string, string> = {
  crypto: 'pdf-node/crypto.ts',
  fs: 'pdf-node/fs.ts',
  child_process: 'pdf-node/child_process.ts',
  tls: 'pdf-node/tls.ts',
}

export const PDF_REPLACED_MODULES = [
  ...['text-edit', 'font-subset'].map((name) => ({
    id: './wasm-path',
    importer: `apps/pdf/src/main/${name}.ts`,
    stub: 'stub/pdf-wasm-path.ts',
  })),
  {
    id: '../../../../apps/pdf/src/main/wasm-path',
    importer: 'web/pdf/redact/fonts/harfbuzz.ts',
    stub: 'stub/pdf-wasm-path.ts',
  },
  ...['atomic-write', 'incremental-save', 'pdf-main'].map((name) => ({
    id: '@genoffice/electron-utils/atomic-write',
    importer: `apps/pdf/src/main/${name}.ts`,
    stub: 'stub/atomic-write.ts',
  })),
  ...['save-pdf', 'pdf-main'].map((name) => ({
    id: './pdf-crypt',
    importer: `apps/pdf/src/main/${name}.ts`,
    stub: 'stub/pdf-crypt.ts',
  })),
  ...['text-edit', 'image-edit'].flatMap((name) =>
    ['save-pdf', 'pdf-main'].map((importer) => ({
      id: `./${name}`,
      importer: `apps/pdf/src/main/${importer}.ts`,
      stub: `stub/pdf-${name}.ts`,
    })),
  ),
  ...['App', 'PdfThumb'].map((importer) => ({
    id: './text-edit-preview',
    importer: `apps/pdf/src/renderer/${importer}.tsx`,
    stub: 'stub/pdf-text-edit-preview.ts',
  })),
  {
    id: './save-pdf',
    importer: 'apps/pdf/src/main/pdf-main.ts',
    stub: 'stub/pdf-save-pdf.ts',
  },
  ...['fontmap', 'fit'].map((name) => ({
    id: '../../../font-metrics/src/index',
    importer: `packages/pdf2docx/src/rebuild/${name}.ts`,
    stub: 'stub/pdf-font-metrics.ts',
  })),
  {
    id: './font-locate',
    importer: 'apps/pdf/src/main/text-edit.ts',
    stub: 'stub/pdf-font-locate.ts',
  },
  {
    id: './App',
    importer: 'apps/pdf/src/renderer/main.tsx',
    stub: 'stub/pdf-app.tsx',
  },
  {
    id: './search',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: 'stub/pdf-search.ts',
  },
  {
    id: '../search',
    importer: 'apps/pdf/src/renderer/ai/tools.ts',
    stub: 'stub/pdf-search.ts',
  },
  ...RECOGNITION_MODULES,
  {
    id: './useAutosave',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: 'stub/pdf-autosave.ts',
  },
  ...['App.tsx', 'DrawLayer.tsx'].map((name) => ({
    id: './modal-open',
    importer: `apps/pdf/src/renderer/${name}`,
    stub: 'stub/pdf-modal-open.ts',
  })),
  {
    id: './ai/AiPanel',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: 'stub/pdf-ai-panel.tsx',
  },
  {
    id: './ribbon/PdfRibbon',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: 'stub/pdf-ribbon.tsx',
  },
  ...['App.tsx', 'usePrintJob.ts'].map((name) => ({
    id: './open-document',
    importer: `apps/pdf/src/renderer/${name}`,
    stub: 'stub/pdf-open-document.ts',
  })),
  {
    id: './usePrintJob',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: 'stub/pdf-print-job.ts',
  },
  {
    id: './print',
    importer: 'apps/pdf/src/renderer/usePrintJob.ts',
    stub: 'stub/pdf-print.ts',
  },
  {
    id: './PrintDialog',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: 'stub/pdf-print-dialog.tsx',
  },
  {
    id: './PageSetupDialog',
    importer: 'apps/pdf/src/renderer/PrintDialog.tsx',
    stub: 'stub/pdf-page-setup-dialog.tsx',
  },
  {
    id: './PasswordDialog',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: 'stub/pdf-password-dialog.tsx',
  },
  {
    id: './ProtectionDialog',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: 'stub/pdf-protection-dialog.tsx',
  },
  ...['pdf-main', 'pdf-sign', 'system-certificates'].map((name) => ({
    id: './pdf-signatures',
    importer: `apps/pdf/src/main/${name}.ts`,
    stub: '../pdf/signatures.ts',
  })),
  {
    id: './pdf-attachments',
    importer: 'apps/pdf/src/main/save-pdf.ts',
    stub: '../pdf/attachments.ts',
  },
  {
    id: './cert-sign-strings',
    importer: 'apps/pdf/src/renderer/i18n/strings.ts',
    stub: 'stub/pdf-cert-sign-strings.ts',
  },
]

export const PDF_BUILT_IN_AI: BuiltInAi = {
  marks: {
    classes: ['ai-entry', 'pdf-sel-ask', 'pdf-sel-popup-sep'],
    components: ['RibbonAiButton', 'AiCard', 'AiAskPopover', 'AiRegionLayer'],
    messages: ['aiRegionToolTip', 'aiRegionTool'],
  },
  separators: ['ribbon-sep'],
}

const WHERE_THE_DOCUMENT_CHANGES = [
  ['const readOnly =\n', 'const readOnly = useReadOnly() ||\n'],
  ['const undo = () => {\n', 'const undo = () => {\n    if (readOnly) return\n'],
  ['const redo = () => {\n', 'const redo = () => {\n    if (readOnly) return\n'],
] as const

export function readOnlyWhileViewing(repo: string): Plugin {
  const editor = resolve(repo, 'apps/pdf/src/renderer/App.tsx')
  const answer = resolve(repo, 'web/apps/pdf-viewing.ts')
  let isApplied = false
  return {
    name: 'read-only-while-viewing',
    enforce: 'pre',
    transform(code, id) {
      if (id !== editor) return null
      let changed = `import { useReadOnly } from ${JSON.stringify(answer)}\n${code}`
      for (const [original, replacement] of WHERE_THE_DOCUMENT_CHANGES) {
        if (code.split(original).length !== 2)
          this.error(`the PDF editor refuses edits in another way: ${original.trim()}`)
        changed = changed.replace(original, replacement)
      }
      isApplied = true
      return { code: changed, map: null }
    },
    renderStart() {
      if (!isApplied)
        this.error('the PDF editor can still change a document that is open for viewing')
    },
  }
}

const LOADS_IN_FLIGHT = 'const loadsInFlightRef = useRef(0)'

export function countLoadsOfPdf(repo: string): Plugin {
  const editor = resolve(repo, 'apps/pdf/src/renderer/App.tsx')
  const counter = resolve(repo, 'web/apps/pdf-file-changes.ts')
  let isApplied = false
  return {
    name: 'count-loads-of-pdf',
    enforce: 'pre',
    transform(code, id) {
      if (id !== editor) return null
      if (code.split(LOADS_IN_FLIGHT).length !== 2)
        this.error('the PDF editor counts the loads of its file in another way')
      isApplied = true
      const counted = code.replace(LOADS_IN_FLIGHT, 'const loadsInFlightRef = loadsInFlight')
      return {
        code: `import { loadsInFlight } from ${JSON.stringify(counter)}\n${counted}`,
        map: null,
      }
    },
    renderStart() {
      if (!isApplied) this.error('the dialog for protection does not know when the file is loaded')
    },
  }
}

const WHERE_NEW_TEXT_IS_SHOWN = [
  ['probe: textEraseProbe(pageIndex, rect, oldText, fontSize),', '...textOnPage(te),'],
  [
    'if (res.textErased[i]) erased.add(textEraseKey(t.probe))',
    'if (res.textErased[i]) erased.add(textEraseKey(t.probe))\n else showPreviewInstead(t)',
  ],
  ['{ png: res.png, clip, erased }', '{ png: res.png, clip: res.clip ?? clip, erased }'],
  ['style.zIndex = 6\n', 'style.zIndex = 6\n showWhileDragged(te, style)\n'],
  ['edits: [input] }', 'edits: [besideOthers(input, textEditsRef.current, replaces)] }'],
] as const

/** GenOffice lays its own picture of a new word over a line whose other words have moved. */
export function textOfAgentsAsSaved(repo: string): Plugin {
  const editor = resolve(repo, 'apps/pdf/src/renderer/App.tsx')
  const shown = resolve(repo, 'web/apps/pdf-shown-as-saved.ts')
  const names = 'besideOthers, showPreviewInstead, showWhileDragged, textOnPage'
  let isApplied = false
  return {
    name: 'text-of-agents-as-saved',
    enforce: 'pre',
    transform(code, id) {
      if (id !== editor) return null
      let changed = `import { ${names} } from ${JSON.stringify(shown)}\n${code}`
      for (const [original, replacement] of WHERE_NEW_TEXT_IS_SHOWN) {
        if (code.split(original).length !== 2)
          this.error(`the PDF editor shows new text in another way: ${original.trim()}`)
        changed = changed.replace(original, replacement)
      }
      isApplied = true
      return { code: changed, map: null }
    },
    renderStart() {
      if (!isApplied) this.error('the text that an agent changed lies over the old one')
    },
  }
}

const OFFERS_CERTIFICATES_OF_SYSTEM =
  "const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)"

/** A page cannot reach the certificates of the operating system. GenOffice leaves them out on a Mac. */
export function certificatesFromFilesOnly(repo: string): Plugin {
  const dialog = resolve(repo, 'apps/pdf/src/renderer/CertSignDialog.tsx')
  let isApplied = false
  return {
    name: 'certificates-from-files-only',
    enforce: 'pre',
    transform(code, id) {
      if (id !== dialog) return null
      if (!code.includes(OFFERS_CERTIFICATES_OF_SYSTEM))
        this.error('the dialog for signing decides in another way whose certificates it offers')
      isApplied = true
      return { code: code.replace(OFFERS_CERTIFICATES_OF_SYSTEM, 'const IS_MAC = true'), map: null }
    },
    renderStart() {
      if (!isApplied) this.error('the dialog for signing still offers certificates of the system')
    },
  }
}

const GENERIC_FONT_LAST = /(?<=")(, (?:cursive|sans-serif|serif))(?=[`'])/g
const DRAWING_SOURCES = ['SignatureDialog.tsx', 'stamps.ts', 'static-form-fill.ts']

/** Text that GenOffice draws as a picture asks the computer for Korean letters, and not every computer has them. */
export function koreanLettersOnPictures(repo: string): Plugin {
  const left = new Set(DRAWING_SOURCES.map((name) => resolve(repo, 'apps/pdf/src/renderer', name)))
  return {
    name: 'korean-letters-on-pictures',
    enforce: 'pre',
    transform(code, id) {
      if (!left.has(id)) return null
      const changed = code.replace(GENERIC_FONT_LAST, ', "Clara Sans KR"$1')
      if (changed === code) this.error(`${id} names its fonts in another way`)
      left.delete(id)
      return { code: changed, map: null }
    },
    renderStart() {
      if (left.size > 0) this.error(`no Korean letters for ${[...left].join(', ')}`)
    },
  }
}

/** PDF.js also publishes a sandbox for scripts in a document, which GenOffice does not run. */
const SANDBOX = /^quickjs-/

/** GenOffice reads these from `pdfjs/` next to the page. */
export function pdfjsFiles(require: NodeJS.Require): Plugin {
  const root = dirname(require.resolve('pdfjs-dist/package.json'))
  return {
    name: 'pdfjs-files',
    apply: 'build',
    buildStart() {
      for (const folder of ['cmaps', 'standard_fonts', 'wasm'])
        for (const name of readdirSync(resolve(root, folder)).filter((each) => !SANDBOX.test(each)))
          this.emitFile({
            type: 'asset',
            fileName: `pdfjs/${folder}/${name}`,
            originalFileName: resolve(root, folder, name),
            source: readFileSync(resolve(root, folder, name)),
          })
    },
  }
}
