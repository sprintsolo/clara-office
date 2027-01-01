import { getUiLang } from '@genoffice/i18n'
import { PDFDocument } from 'pdf-lib'
import type { SavePdfRequest } from '../../apps/pdf/src/shared/ipc'
import { readFillRecords } from '../pdf/compose/fill-records'
import { dropSignatures } from '../pdf/compose/form'
import type { RedactedPlace } from '../pdf/redact'
import { meet } from '../pdf/redact/rects'
import { pagesThatLookOtherwise, pagesWithLettersSeen } from './pdf-redaction-look'
import { notePartLeftOut } from './pdf-pages'
import { REDACTION_LABELS } from './pdf-redaction-labels'
import type { RedactionReport } from './pdf-redaction-report'

type Regions = NonNullable<SavePdfRequest['redactions']>
type Fills = SavePdfRequest['staticFormFills']

let latest: RedactionReport | null = null
export function takeRedactionReport(): RedactionReport | null {
  const report = latest
  latest = null
  return report
}

const inOrder = (pages: Iterable<number>): number[] => [...new Set(pages)].sort((a, b) => a - b)

function nameOf(place: RedactedPlace): string {
  const { places } = REDACTION_LABELS[getUiLang()]
  if ('page' in place) return places.page.replace('{name}', () => String(place.page + 1))
  if ('field' in place) return places.field.replace('{name}', () => place.field)
  if ('property' in place) return places.property.replace('{name}', () => place.property)
  if ('attachment' in place) return places.attachment.replace('{name}', () => place.attachment)
  const number = place.bookmark.map((index) => index + 1).join('.')
  return places.bookmark.replace('{name}', () => number)
}

function refusal(reason: string, places: readonly RedactedPlace[]): string {
  const { notRedacted, where } = REDACTION_LABELS[getUiLang()]
  const names = [...new Set(places.map(nameOf))]
  const list = new Intl.ListFormat(getUiLang()).format(names)
  const told = names.length
    ? `${notRedacted} ${where.replace('{places}', () => list)}`
    : notRedacted
  return `${told} (${reason})`
}

const isCoveredBy =
  (regions: Regions) =>
  ({ pageIndex, rect }: NonNullable<Fills>[number]): boolean =>
    regions.some((region) => region.pageIndex === pageIndex && meet(region.rect, rect))

export const fillsBeside = (fills: Fills, regions: Regions): Fills =>
  fills?.filter((fill) => !isCoveredBy(regions)(fill))

async function pagesOfFillsThatShow(
  file: Uint8Array,
  regions: Regions,
  fills: NonNullable<Fills>,
): Promise<number[]> {
  const isCovered = isCoveredBy(regions)
  const removed = fills.filter(isCovered).flatMap(({ text }) => text?.trim() || [])
  const left = fills.filter((fill) => fill.text && !isCovered(fill))
  if (!left.length) return []
  const records = readFillRecords(await PDFDocument.load(file, { updateMetadata: false }))
  const textIn = new Map(records.map(({ id, text }) => [id, text]))
  return left
    .filter(({ id, text }) => textIn.get(id) !== text || removed.some((it) => text!.includes(it)))
    .map(({ pageIndex }) => pageIndex)
}

async function withoutSignatures(file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  if (!dropSignatures(document)) return file
  notePartLeftOut('save', 'signatures')
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}

export async function redacted(
  file: Uint8Array,
  regions: Regions,
  fills: Fills = [],
): Promise<Uint8Array> {
  const { LeftoverError, redactForGood } = await import('../pdf/redact')
  const areas = regions.map(({ pageIndex, rect }) => ({ page: pageIndex, rect }))
  try {
    const unsigned = await withoutSignatures(file)
    const { bytes, stillShown, unread, changed } = await redactForGood(unsigned, areas, {
      elsewhere: 'keep',
      unreadableFiles: 'refuse',
    })
    const places = stillShown.flatMap(({ places }) => places)
    const seen = new Set([
      ...(await pagesWithLettersSeen(bytes, places)),
      ...(await pagesOfFillsThatShow(bytes, regions, fills)),
    ])
    latest = {
      seen: inOrder(seen),
      unseen: inOrder(places.map(({ page }) => page).filter((page) => !seen.has(page))),
      unread: inOrder(unread.map(({ page }) => page)),
      lookOtherwise: inOrder(await pagesThatLookOtherwise(unsigned, bytes, areas)),
      removedFiles: changed.filter(({ before, after }) => 'attachment' in before && !after).length,
    }
    return bytes
  } catch (error) {
    if (!(error instanceof LeftoverError)) throw error
    throw new Error(refusal(error.message, error.places), { cause: error })
  }
}
