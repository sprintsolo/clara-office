import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

const FONT_OF_RECOGNIZED = [
  ["const OCR_FONT_CJK = 'SimSun'", "const OCR_FONT_CJK = 'Malgun Gothic'"],
  [
    'fontFamily: cjkLine ? OCR_FONT_CJK : OCR_FONT_LATIN',
    "fontFamily: cjkLine || scriptOf(code) === 'hangul' ? OCR_FONT_CJK : OCR_FONT_LATIN",
  ],
] as const

export function textRecognition(repo: string): Plugin {
  const packageOfRuntime = resolve(repo, 'web/node_modules/onnxruntime-web/dist')
  const recognized = resolve(repo, 'packages/pdf2docx/src/ocr.ts')
  return {
    name: 'text-recognition',
    enforce: 'pre',
    resolveId: (id) => (id === 'recognition:runtime' ? PACKED : null),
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
      // The engine is given the packed runtime, so the build need not also carry the whole one.
      if (id.startsWith(packageOfRuntime)) {
        if (!code.includes(ADDRESS_OF_RUNTIME)) this.error('the runtime names its file differently')
        return { code: code.replaceAll(ADDRESS_OF_RUNTIME, 'new URL(location.href)'), map: null }
      }
      if (id !== recognized) return null
      // GenOffice names a Chinese font, which has no Korean letters.
      let changed = code
      for (const [original, replacement] of FONT_OF_RECOGNIZED) {
        if (changed.split(original).length !== 2)
          this.error(`the converter names the font of recognized text differently: ${original}`)
        changed = changed.replace(original, replacement)
      }
      return { code: changed, map: null }
    },
  }
}
