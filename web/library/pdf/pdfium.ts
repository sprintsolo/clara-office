import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'

type Memory = Record<'HEAPU8', Uint8Array> &
  Record<'HEAP32', Int32Array> &
  Record<'HEAPU32', Uint32Array> &
  Record<'HEAPF32', Float32Array> &
  Record<'HEAPF64', Float64Array> & { UTF8ToString(start: number): string }

export type Pdfium = WrappedPdfiumModule & {
  memory: Memory
  /** Throws once PDFium was refused memory: it goes on without what it wanted to keep there. */
  assertEnoughMemory(): void
}

const MOST_MB = 2_048
const REFUSED_MEMORY = /Cannot enlarge memory|Failed to grow the heap/
/** Emscripten takes it from the path of the running program otherwise, and ends on a Korean one. */
const PROGRAM = 'clara-office'

/** Called for every letter. The wrapper of a function takes several times as long as the function. */
const CALLED_MOST = [
  'FPDFText_GetUnicode',
  'FPDFText_GetTextObject',
  'FPDFText_GetLooseCharBox',
  'FPDFText_GetCharBox',
  'FPDFText_GetCharAngle',
  'FPDFText_GetCharOrigin',
] as const

export class TooLargeForPdfium extends Error {}

const outOfMemory = () =>
  new TooLargeForPdfium(`PDFium needed more than ${MOST_MB} MB, the most that it can use.`)

/** A new instance for each file: PDFium can not be used again after it ran out of memory. */
export async function withPdfium<T>(work: (pdfium: Pdfium) => T): Promise<T> {
  let wasRefused = false
  const module = await init({
    wasmBinary: new Uint8Array(readFileSync(join(__dirname, 'pdfium.wasm'))).buffer,
    thisProgram: PROGRAM,
    printErr: (message: string) => {
      wasRefused ||= REFUSED_MEMORY.test(message)
    },
  })
  const assertEnoughMemory = () => {
    if (wasRefused) throw outOfMemory()
  }
  const memory = module.pdfium as unknown as Memory
  const functions = module.pdfium as unknown as Record<`_${string}`, unknown>
  const unwrapped = Object.fromEntries(CALLED_MOST.map((name) => [name, functions[`_${name}`]]))
  try {
    module.PDFiumExt_Init()
    const result = work(Object.assign(module, unwrapped, { memory, assertEnoughMemory }))
    assertEnoughMemory()
    return result
  } catch (error) {
    assertEnoughMemory()
    throw error
  }
}

export function withRoom<T>({ pdfium }: Pdfium, bytes: number, use: (start: number) => T): T {
  const start = pdfium.wasmExports.malloc(bytes)
  if (!start) throw outOfMemory()
  try {
    return use(start)
  } finally {
    pdfium.wasmExports.free(start)
  }
}

type Write = (start: number, bytes: number) => number

function textWrittenBy(pdfium: Pdfium, write: Write, encoding: BufferEncoding, end: number) {
  const bytes = write(0, 0)
  if (bytes <= end) return ''
  return withRoom(pdfium, bytes, (start) => {
    write(start, bytes)
    const text = pdfium.memory.HEAPU8.subarray(start, start + bytes - end)
    return Buffer.from(text).toString(encoding)
  })
}

export const utf16 = (pdfium: Pdfium, write: Write) => textWrittenBy(pdfium, write, 'utf16le', 2)
export const utf8 = (pdfium: Pdfium, write: Write) => textWrittenBy(pdfium, write, 'utf8', 1)

const TAG_OF_A_SUBSET = /^[A-Z]{6}\+/
export const nameOfFont = (pdfium: Pdfium, font: number): string =>
  utf8(pdfium, (start, bytes) => pdfium.FPDFFont_GetBaseFontName(font, start, bytes)).replace(
    TAG_OF_A_SUBSET,
    '',
  )
