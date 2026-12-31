import { PDFDocument } from 'pdf-lib'
import { NotStarted, type Office } from './browser'
import type { Place, RenderAnswer, RenderRequest } from './contract'
import { printDocument } from './docx'
import { drawPages } from '../pdf/draw'
import { TooLargeForPdfium } from '../pdf/pdfium'
import { refusalOf } from '../pdf/refusal'
import { printDeck } from './pptx'
import {
  allDifferent,
  failed,
  namesSomethingCreated,
  Refusal,
  unsupported,
  type Printed,
} from './printed'
import { unlock } from '../files/lock'
import { recognise } from '../files/recognise'
import { whyTooLarge } from './size'
import { printWorkbook } from './xlsx'

const ONLY_IN_A_LIST_OF_EDITS =
  'A name in "created" has a meaning only inside a list of edits. Pass the place that the answer of the edit gives as "after".'

const PRINT = { docx: printDocument, xlsx: printWorkbook, pptx: printDeck }

export type DrawRequest = RenderRequest & { memoryMb: number }

export async function draw(
  { source: given, password, as, memoryMb }: DrawRequest,
  openOffice: (onCrash: (reason: Error) => void) => Promise<Office>,
): Promise<RenderAnswer> {
  const file = await unlock(given, password)
  if ('status' in file) return file
  const { bytes: source } = file
  const tooLarge = whyTooLarge(source, memoryMb)
  if (tooLarge) return tooLarge
  const found = recognise(source)
  if ('reason' in found) return unsupported(found.reason)
  const { format } = found
  if (format === 'pdf') throw new Error('A PDF is drawn without a browser.')
  const places = as === 'pdf' || as.pictures === 'all' ? [] : as.pictures
  const created = places.filter(namesSomethingCreated)
  if (created.length) return failed('address', ONLY_IN_A_LIST_OF_EDITS, created)
  let office: Office | undefined
  const crash = Promise.withResolvers<never>()
  try {
    const { pdf, shows, pagesOf, substitutedFonts, leftOut } = await Promise.race([
      PRINT[format](source, async () => (office = await openOffice(crash.reject))),
      crash.promise,
    ])
    if (as === 'pdf') {
      const bytes = await withoutTitle(pdf)
      const files = [{ bytes, page: null, shows: allDifferent(shows.flat()) }]
      return { status: 'done', format, files, substitutedFonts, leftOut }
    }
    const pagesOfPlaces = pagesOfEach(places, pagesOf)
    const wanted = as.pictures === 'all' ? [...shows.keys()] : allDifferentPages(pagesOfPlaces)
    const pictures = await drawPages(pdf, undefined, () => wanted)
    const files = pictures.map(({ page, bytes }) => ({ bytes, page, shows: shows[page]! }))
    const heldByNoPage = places
      .filter((place, index) => 'part' in place && !pagesOfPlaces[index]!.length)
      .map((place) => ({ place, what: 'part that no page holds' }))
    return {
      status: 'done',
      format,
      files,
      substitutedFonts,
      leftOut: [...leftOut, ...heldByNoPage],
    }
  } catch (error) {
    if (!(error instanceof Error) || error instanceof NotStarted) throw error
    if (await office?.hasCrashed()) return failed('crash', error.message)
    if (error instanceof TooLargeForPdfium) return refusalOf(error, undefined)
    return error instanceof Refusal ? error.answer : failed('save', error.message)
  }
}

/** Chromium writes the title or the address of the page that it prints as the title of the PDF. */
async function withoutTitle(pdf: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false })
  document.setTitle('')
  return document.save()
}

function pagesOfEach(places: readonly Place[], pagesOf: Printed['pagesOf']) {
  const found = places.map(pagesOf)
  const missing = places.filter((_, index) => !found[index])
  if (missing.length)
    throw new Refusal(
      failed('address', 'The file does not have every place that was asked for.', missing),
    )
  return found.map((pages) => pages!)
}

const allDifferentPages = (pages: readonly (readonly number[])[]) =>
  [...new Set(pages.flat())].sort((a, b) => a - b)
