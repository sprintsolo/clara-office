import type { PDFDocument } from 'pdf-lib'
import type { SavePdfRequest } from '../../../../apps/pdf/src/shared/ipc'
import type { Edit, PdfContent, PdfPage, PdfRect, Place } from '../contract'
import { WrongPlace } from '../editing'
import { exactly, integer, number, object, text } from '../fields'
import { place, type Fields, type Rule } from '../rules'
import type { Effect, Expected } from './effect'

export type Request = Partial<Omit<SavePdfRequest, 'path'>> & {
  /** What GenOffice does outside of its save. */
  changeDocument?(document: PDFDocument): void
  /** Makes another file of the whole one, for an edit that stands alone. */
  remake?(file: Uint8Array): Promise<Uint8Array>
}
export type PdfRule<Given = Edit> = Omit<Rule, 'problem'> & {
  /** What it takes, for an edit that GenOffice has in a panel and does not describe. */
  usage?: string
  problem?(edit: Given): string | false | undefined
  /** GenOffice writes the content of the page again, and can harm what no edit names. */
  rewritesPage?: true
  annotates?: true
  /** Behind it, no place that another edit names is where it was. */
  standsAlone?: true
  /** What the older form of the kind XFA says as well, and would go on to say. */
  changesForm?: true
  placesOf(edit: Given): Place[]
  /** Makes of the given pictures and texts what GenOffice's screen would hand to its save. */
  prepare?(edit: Given, file: PdfContent): Promise<Given>
  /** Throws a WrongPlace when the file does not have what the edit names. */
  effectOf(edit: Given, file: PdfContent, earlier: readonly Expected[]): Effect | Effect[]
  requestOf(edit: Given, file: PdfContent): Request
}

const LONGEST_SIDE_OF_A_PAGE = 14_400

export const page = place('page')
export const coordinate = number(-LONGEST_SIDE_OF_A_PAGE, LONGEST_SIDE_OF_A_PAGE)
export const point = exactly(2, coordinate)
export const rect = exactly(4, coordinate)
export const share = exactly(3, number(0, 1))
export const color = exactly(3, integer(0, 255))

export const rule = <Given>(
  required: Fields,
  optional: Fields,
  how: Omit<PdfRule<Edit & Given>, 'shape'>,
): PdfRule => ({
  shape: object({ op: text, ...required }, optional),
  ...(how as unknown as Omit<PdfRule, 'shape'>),
})

export function pageOf(file: PdfContent, index: unknown): PdfPage {
  const found = Number.isInteger(index) && file.pages[index as number]
  if (found) return found
  const last = file.pages.length - 1
  throw new WrongPlace(`The file has no page ${JSON.stringify(index)}: its pages are 0 to ${last}.`)
}

export const isTurnedOver = ([left, bottom, right, top]: PdfRect) => left > right || bottom > top
export const WRONG_WAY = 'a "rect" is left, bottom, right, top, with the smaller number first.'

export function assertOnPage(
  { place, box }: PdfPage,
  points: readonly (readonly number[])[],
): void {
  const [left, bottom, right, top] = box
  const isRight = Math.min(...points.map(([x]) => x!)) > right
  const isLeft = Math.max(...points.map(([x]) => x!)) < left
  const isAbove = Math.min(...points.map(([, y]) => y!)) > top
  const isBelow = Math.max(...points.map(([, y]) => y!)) < bottom
  if (isRight || isLeft || isAbove || isBelow)
    throw new WrongPlace(`This is outside of page ${place.page}, which is ${box.join(', ')}.`)
}

/** GenOffice takes the content of a file as text, and an edit gives it as bytes, as text or as a data address. */
export const inBase64 = (given: Uint8Array | string): string =>
  typeof given === 'string'
    ? given.replace(/^data:[^,]*,/, '').replace(/\s/g, '')
    : Buffer.from(given.buffer, given.byteOffset, given.length).toString('base64')

export const placeOf = ({ pageIndex, rect }: { pageIndex: number; rect?: PdfRect }): Place => ({
  page: pageIndex,
  ...(rect && { rect }),
})
