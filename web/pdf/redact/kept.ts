import type { PDFDict, PDFDocument } from 'pdf-lib'
import { withParents } from '../compose/objects'
import type { Area } from './area'
import { annotationsOf, isKind } from './file-places'
import { meet } from './rects'
import type { Place } from './said'

export type ShownPlace = { page: number; rect?: Area['rect'] }
export type Kept = ReadonlyMap<PDFDict, ReadonlySet<string>>

export const isKept = (kept: Kept, { dict, under }: Place): boolean =>
  kept.get(dict)?.has(under) ?? false

export const isShownAt = (shown: readonly ShownPlace[], at: Area | undefined): boolean =>
  !!at && shown.some(({ page, rect }) => page === at.page && !!rect && meet(rect, at.rect))

const OF_TEXT_BOX = new Set(['Contents', 'RC'])
const OF_FIELD = new Set(['V', 'RV', 'Opt'])

export function keptIn(document: PDFDocument, shown: readonly ShownPlace[]): Kept {
  const kept = new Map<PDFDict, ReadonlySet<string>>()
  for (const { dict, page, rect } of annotationsOf(document)) {
    if (!isShownAt(shown, { page, rect })) continue
    if (isKind(dict, 'FreeText')) kept.set(dict, OF_TEXT_BOX)
    if (isKind(dict, 'Widget')) for (const field of withParents(dict)) kept.set(field, OF_FIELD)
  }
  return kept
}
