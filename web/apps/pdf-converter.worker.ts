import '../runtime/site-request'
import '../runtime/globals'
import {
  convertPdfToDocx,
  convertPdfToPptx,
  convertPdfToXlsx,
  extract,
  PdfLoadError,
  type ConvertOptions,
  type PdfiumModule,
} from '../../packages/pdf2docx/src'
import { hadSavedWords, keepSavedWords } from '../ocr/saved-words'
import { NotLoadedError } from '../runtime/fetch-sync'
import { readFileSync } from '../runtime/node/fs'
import { pathOfWasm } from '../runtime/pdf-wasm'
import {
  asFailure,
  ConversionError,
  type Converted,
  type ConverterJob,
  type FromConverter,
  type OfficeFormat,
} from './pdf-conversion'

type Convert = (
  pdf: Uint8Array,
  options: ConvertOptions,
) => Promise<Omit<Converted, 'scans' | 'hasSavedWords'>>
const CONVERTERS: Record<OfficeFormat, Convert> = {
  docx: async (...args) => {
    const { docx: file, ...pages } = await convertPdfToDocx(...args)
    return { file, ...pages }
  },
  pptx: async (...args) => {
    const { pptx: file, ...pages } = await convertPdfToPptx(...args)
    return { file, ...pages }
  },
  xlsx: async (...args) => {
    const { xlsx: file, ...pages } = await convertPdfToXlsx(...args)
    return { file, ...pages }
  },
}

type InitializedPdfium = PdfiumModule & {
  _PDFiumExt_Init(): void
  _FPDF_GetSecurityHandlerRevision(document: number): number
}
async function loadPdfium(): Promise<InitializedPdfium> {
  const wasmBinary = readFileSync(pathOfWasm('pdfium')) as Uint8Array
  const { init } = (await import('@embedpdf/pdfium')) as unknown as {
    init(overrides: object): Promise<{ pdfium: InitializedPdfium }>
  }
  const { pdfium } = await init({ wasmBinary, thisProgram: 'clara-office' })
  pdfium._PDFiumExt_Init()
  return pdfium
}

const NO_LOCK = -1
function assertUnlocked(pdf: Uint8Array, pdfium: InitializedPdfium): void {
  const lock = extract.withPdfDocument(pdfium, pdf, pdfium._FPDF_GetSecurityHandlerRevision)
  if (lock !== NO_LOCK)
    throw new ConversionError({ reason: 'unsupported-lock', message: 'the PDF is still locked' })
}

const tell = (message: FromConverter) => postMessage(message)
const reasonOf = (error: unknown) => {
  if (error instanceof NotLoadedError) return 'not-loaded'
  if (!(error instanceof PdfLoadError)) return 'other'
  return error.code === 'corrupt' ? 'damaged' : 'unsupported-lock'
}

const loading = loadPdfium()
loading.then(
  () => tell({ type: 'ready' }),
  (error: unknown) => tell({ type: 'failed', failure: asFailure(error, 'not-loaded') }),
)
addEventListener('message', async ({ data }: MessageEvent<ConverterJob>) => {
  try {
    const pdfium = await loading
    assertUnlocked(data.pdf, pdfium)
    const scans: Blob[] = []
    keepSavedWords(data.keepsSavedWords ?? false)
    const result = await CONVERTERS[data.format](data.pdf, {
      pdfium,
      onProgress: (page, total) => tell({ type: 'progress', done: page / total }),
      ocr(png) {
        if (data.recognized) return data.recognized.shift() ?? null
        scans.push(new Blob([png as Uint8Array<ArrayBuffer>]))
        return null
      },
    })
    tell({ type: 'converted', result: { ...result, scans, hasSavedWords: hadSavedWords() } })
  } catch (error) {
    tell({ type: 'failed', failure: asFailure(error, reasonOf(error)) })
  }
})
