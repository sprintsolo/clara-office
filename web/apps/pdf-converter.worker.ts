import '../runtime/site-request'
import '../runtime/globals'
import {
  convertPdfToDocx,
  convertPdfToPptx,
  convertPdfToXlsx,
  PdfLoadError,
  type ConvertOptions,
  type PdfiumModule,
} from '../../packages/pdf2docx/src'
import { NotLoadedError } from '../runtime/fetch-sync'
import { readFileSync } from '../runtime/node/fs'
import { pathOfWasm } from '../runtime/pdf-wasm'
import {
  asFailure,
  type Converted,
  type ConverterJob,
  type FromConverter,
  type OfficeFormat,
} from './pdf-conversion'

type Convert = (pdf: Uint8Array, options: ConvertOptions) => Promise<Converted>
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

type InitializedPdfium = PdfiumModule & { _PDFiumExt_Init(): void }
async function loadPdfium(): Promise<PdfiumModule> {
  const wasmBinary = readFileSync(pathOfWasm('pdfium')) as Uint8Array
  const { init } = (await import('@embedpdf/pdfium')) as unknown as {
    init(overrides: object): Promise<{ pdfium: InitializedPdfium }>
  }
  const { pdfium } = await init({ wasmBinary, thisProgram: 'clara-office' })
  pdfium._PDFiumExt_Init()
  return pdfium
}

const tell = (message: FromConverter) => postMessage(message)
const reasonOf = (error: unknown) => {
  if (error instanceof NotLoadedError) return 'not-loaded'
  if (!(error instanceof PdfLoadError)) return 'other'
  return error.code === 'unsupported' ? 'unsupported-lock' : 'damaged'
}

const loading = loadPdfium()
loading.then(
  () => tell({ type: 'ready' }),
  (error: unknown) => tell({ type: 'failed', failure: asFailure(error, 'not-loaded') }),
)
addEventListener('message', async ({ data }: MessageEvent<ConverterJob>) => {
  try {
    const result = await CONVERTERS[data.format](data.pdf, {
      pdfium: await loading,
      onProgress: (page, total) => tell({ type: 'progress', done: page / total }),
    })
    tell({ type: 'converted', result })
  } catch (error) {
    tell({ type: 'failed', failure: asFailure(error, reasonOf(error)) })
  }
})
