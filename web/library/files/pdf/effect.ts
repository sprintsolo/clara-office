import type { MetadataInput } from '../../../../apps/pdf/src/shared/ipc'
import type { PdfRect, PdfTarget } from '../contract'

/** An annotation of the file by its index in the list of the page, or a new one by the name that its edit gave it. */
type Answered = number | string

/** What the new file has to show of an edit, and the only thing in which it may differ. */
export type Effect =
  | { kind: 'text'; page: number; text: string; replaces?: { rect: PdfRect; text: string } }
  | {
      kind: 'annotation'
      page: number
      annotation: string
      text: string
      name?: string
      answers?: Answered
    }
  | { kind: 'link'; page: number; target: PdfTarget }
  | { kind: 'deletion'; page: number; annotation: number; withAnswers: readonly number[] }
  | { kind: 'comment'; page: number; annotation: number; text: string }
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
