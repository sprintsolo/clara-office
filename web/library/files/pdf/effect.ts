import type { PdfProtection } from '../../../../apps/pdf/src/main/pdf-crypt'
import type { MetadataInput } from '../../../../apps/pdf/src/shared/ipc'
import type { RedactOptions } from '../../../pdf/redact'
import type { PagePlace, PdfBookmark, PdfField, PdfRect, PdfTarget } from '../contract'

type IndexOnPage = number
type NameByItsEdit = string

export type Effect =
  | {
      kind: 'text'
      page: number
      text: string
      near: readonly [x: number, y: number]
      replaces?: { rect: PdfRect; text: string }
    }
  | {
      kind: 'annotation'
      page: number
      annotation: string
      text: string
      rect?: PdfRect
      name?: string
      answers?: IndexOnPage | NameByItsEdit
    }
  | { kind: 'link'; page: number; target: PdfTarget }
  | { kind: 'deletion'; page: number; annotation: IndexOnPage; withAnswers: readonly IndexOnPage[] }
  | { kind: 'comment'; page: number; annotation: IndexOnPage; text: string }
  | { kind: 'move'; page: number; annotation: IndexOnPage; rect: PdfRect }
  | { kind: 'properties'; values: MetadataInput }
  | {
      kind: 'picture'
      page: number
      before: PdfRect | null
      after: PdfRect | null
      layer?: 'belowText' | 'aboveText'
      /** Of a picture that stays the same one. */
      quarterTurns?: number
    }
  | { kind: 'stamps' }
  | { kind: 'value'; field: string; value: PdfField['value'] }
  | { kind: 'newField'; field: PdfField }
  | {
      kind: 'widget'
      field: string
      index: number
      change: { rect?: PdfRect; required?: boolean } | 'removal'
    }
  | { kind: 'bookmarks'; bookmarks: readonly PdfBookmark[] }
  | { kind: 'attachment'; name: string; added?: { size: number; description?: string } }
  | { kind: 'rotation'; pages: readonly number[]; degrees: number }
  | { kind: 'removal'; page: number }
  | { kind: 'order'; pages: readonly number[]; isExtract: boolean }
  | {
      kind: 'insertion'
      after: number | null | 'last'
      replaces: readonly number[]
    }
  | { kind: 'crop'; page: number; box: PdfRect }
  | { kind: 'size'; width: number; height: number }
  | { kind: 'sheets'; perSheet: number }
  | { kind: 'parts'; perPage: number }
  | { kind: 'smaller' }
  | { kind: 'protection'; protection: PdfProtection | null }
  | ({ kind: 'redaction'; areas: readonly Required<PagePlace>[] } & RedactOptions)

export type EffectOf<Kind extends Effect['kind']> = Extract<Effect, { kind: Kind }>
export type Expected<Kind extends Effect['kind'] = Effect['kind']> = {
  edit: number
  effect: EffectOf<Kind>
}

export const ofKind = <Kind extends Effect['kind']>(
  all: readonly Expected[],
  kind: Kind,
  page?: number,
) =>
  all.filter(
    ({ effect }) =>
      effect.kind === kind && (page === undefined || !('page' in effect) || effect.page === page),
  ) as { edit: number; effect: Effect }[] as Expected<Kind>[]
