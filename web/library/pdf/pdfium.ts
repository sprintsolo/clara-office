import { isUtf8 } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'

type Memory = Record<'HEAPU8', Uint8Array> &
  Record<'HEAP32', Int32Array> &
  Record<'HEAPU32', Uint32Array> &
  Record<'HEAPF32', Float32Array> &
  Record<'HEAPF64', Float64Array> & {
    _FPDF_LoadMemDocument(file: number, length: number, password: number): number
  }

export type Pdfium = WrappedPdfiumModule & {
  memory: Memory
  /** Throws once PDFium was refused memory: it goes on without what it wanted to keep there. */
  assertEnoughMemory(): void
}

const MOST_MB = 2_048
export const MOST_BYTES = MOST_MB * 2 ** 20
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
  const start = bytes < MOST_BYTES && pdfium.wasmExports.malloc(bytes)
  if (!start) throw outOfMemory()
  try {
    return use(start)
  } finally {
    pdfium.wasmExports.free(start)
  }
}

type Write = (start: number, bytes: number) => number

function writtenBy<T>(pdfium: Pdfium, write: Write, end: number, read: (text: Buffer) => T) {
  const bytes = write(0, 0)
  if (bytes <= end) return read(Buffer.alloc(0))
  return withRoom(pdfium, bytes, (start) => {
    write(start, bytes)
    return read(Buffer.from(pdfium.memory.HEAPU8.subarray(start, start + bytes - end)))
  })
}

export const utf16 = (pdfium: Pdfium, write: Write) =>
  writtenBy(pdfium, write, 2, (text) => text.toString('utf16le'))
export const utf8 = (pdfium: Pdfium, write: Write) =>
  writtenBy(pdfium, write, 1, (text) => text.toString())

const TAG_OF_A_SUBSET = /^[A-Z]{6}\+/
/** Older Korean programs write the name of a font in the code page of Windows. */
const nameIn = (bytes: Buffer) =>
  new TextDecoder(isUtf8(bytes) ? 'utf-8' : 'euc-kr').decode(bytes).replace(TAG_OF_A_SUBSET, '')
export const nameOfFont = (pdfium: Pdfium, font: number): string =>
  writtenBy(
    pdfium,
    (start, bytes) => pdfium.FPDFFont_GetBaseFontName(font, start, bytes),
    1,
    nameIn,
  )
