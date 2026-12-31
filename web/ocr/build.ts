import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Plugin } from 'vite'

export const RECOGNITION_MODULES = [
  {
    id: './ocr-layer',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: '../ocr/ocr-layer.ts',
  },
  {
    id: './ocr-bake',
    importer: 'apps/pdf/src/renderer/App.tsx',
    stub: '../ocr/ocr-bake.ts',
  },
  {
    id: './ocr',
    importer: 'apps/pdf/src/main/pdf-main.ts',
    stub: '../ocr/main-ocr.ts',
  },
]

const RUNTIME = 'ort-wasm-simd-threaded.wasm'
const PACKED = `\0recognition:${RUNTIME}`
const ADDRESS_OF_RUNTIME = `new URL("${RUNTIME}",import.meta.url)`

const RECOVER_SAVED_WORDS =
  'const ocrTextRecovered = recoverOcrOverlay(m, page, chars, widthPt, heightPt)'
const SAVED_WORDS = 'recognition:saved-words'
const HAS_ONLY_SAVED_WORDS = `chars.some((c) => c.invisible) && chars.every(
  (c) => c.isGenerated || isWhitespaceCode(c.code) || (c.invisible && c.color === 'FFFFFF'),
) && pageCoveringImageStats(m, page, widthPt, heightPt).count > 0`

type Changes = readonly (readonly [original: string, replacement: string])[]
const CHANGES_OF_CONVERTER: Record<string, Changes> = {
  // GenOffice names a Chinese font, which has no Korean letters.
  'packages/pdf2docx/src/ocr.ts': [
    ["const OCR_FONT_CJK = 'SimSun'", "const OCR_FONT_CJK = 'Malgun Gothic'"],
    [
      'fontFamily: cjkLine ? OCR_FONT_CJK : OCR_FONT_LATIN',
      "fontFamily: cjkLine || scriptOf(code) === 'hangul' ? OCR_FONT_CJK : OCR_FONT_LATIN",
    ],
  ],
  // GenOffice takes the words that it saved on a scan where they lie, and a tilted table falls apart.
  'packages/pdf2docx/src/extract/index.ts': [
    [
      RECOVER_SAVED_WORDS,
      `if (${HAS_ONLY_SAVED_WORDS} && areSavedWordsReadAgain()) chars = []
    ${RECOVER_SAVED_WORDS}`,
    ],
    [
      'function recoverOcrOverlay(',
      `import { areSavedWordsReadAgain } from '${SAVED_WORDS}'\nfunction recoverOcrOverlay(`,
    ],
  ],
}

export function textRecognition(repo: string): Plugin {
  const packageOfRuntime = resolve(repo, 'web/node_modules/onnxruntime-web/dist')
  return {
    name: 'text-recognition',
    enforce: 'pre',
    resolveId(id) {
      if (id === SAVED_WORDS) return resolve(repo, 'web/ocr/saved-words.ts')
      return id === 'recognition:runtime' ? PACKED : null
    },
    load(id) {
      if (id !== PACKED) return null
      const file = resolve(packageOfRuntime, RUNTIME)
      const asset = this.emitFile({
        type: 'asset',
        name: `${RUNTIME}.gz`,
        originalFileName: file,
        source: gzipSync(readFileSync(file), { level: 9 }),
      })
      return `export default import.meta.ROLLUP_FILE_URL_${asset}`
    },
    transform(code, id) {
      if (id.startsWith(packageOfRuntime)) {
        if (!code.includes(ADDRESS_OF_RUNTIME)) this.error('the runtime names its file differently')
        return { code: code.replaceAll(ADDRESS_OF_RUNTIME, 'new URL(location.href)'), map: null }
      }
      const changes = CHANGES_OF_CONVERTER[relative(repo, id)]
      if (!changes) return null
      let changed = code
      for (const [original, replacement] of changes) {
        if (changed.split(original).length !== 2)
          this.error(`the converter treats recognized text differently: ${original}`)
        changed = changed.replace(original, replacement)
      }
      return { code: changed, map: null }
    },
  }
}
