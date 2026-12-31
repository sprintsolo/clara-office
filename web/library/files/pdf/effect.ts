import type { MetadataInput } from '../../../../apps/pdf/src/shared/ipc'
import type { PdfRect, PdfTarget } from '../contract'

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
      name?: string
      answers?: IndexOnPage | NameByItsEdit
    }
  | { kind: 'link'; page: number; target: PdfTarget }
  | { kind: 'deletion'; page: number; annotation: IndexOnPage; withAnswers: readonly IndexOnPage[] }
  | { kind: 'comment'; page: number; annotation: IndexOnPage; text: string }
  | { kind: 'properties'; values: MetadataInput }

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
