import type {
  Change,
  Done,
  Edit,
  EditAnswer,
  EditRefusal,
  Failed,
  Format,
  Loss,
  PdfSignature,
  Place,
  Refusal,
  Renamed,
} from './contract'

export type Problem = { reason: string; edit: number | null; places: Place[] }

export class WrongPlace extends Error {
  constructor(
    message: string,
    readonly earlierEdit: number | null = null,
    readonly places?: readonly Place[],
  ) {
    super(message)
  }
}

export class EditFailure extends Error {
  constructor(
    readonly step: Failed['step'],
    readonly edit: number | null,
    reason: string,
    readonly earlierEdit: number | null = null,
    readonly places?: readonly Place[],
  ) {
    super(reason)
  }
}

export class EditRefused extends Error {
  constructor(readonly answer: EditRefusal) {
    super(answer.reason)
  }
}

export type NameOf = (edit: number) => string

export type Editing = {
  apply(edit: Edit, index: number): Promise<void>
  save(): Promise<Uint8Array>
  problemIn(saved: Uint8Array): Promise<Problem | undefined>
  changes(): Change[]
  lost?(): Loss[]
  renamed?(): Renamed[]
  signatures?(): readonly PdfSignature[]
  stillShown?(): Done['stillShown']
  close?(): void
}

export type EditableFormat = {
  format: Format
  whyNotSupported(edit: Edit): string | undefined
  assertShape(edit: Edit, index: number): void
  placesOf(edit: Edit): Place[]
  open(source: Uint8Array, nameOf: NameOf, edits: readonly Edit[]): Promise<Editing>
}

const OVER_SIZE_LIMIT =
  /^(?:zip|pptx|document) rejected: .*(?:exceeds the \d+ limit|\(limit(?: \d+)?\))$/
const UNSUPPORTED_ARCHIVE = /^zip: .* are not supported$/

export function refusalOf(error: unknown, step: Failed['step']): Refusal {
  const reason = error instanceof Error ? error.message : String(error)
  if ((step === 'open' || step === 'check') && OVER_SIZE_LIMIT.test(reason))
    return { status: 'tooLarge', limit: 'size', reason }
  if (step === 'open' && UNSUPPORTED_ARCHIVE.test(reason))
    return { status: 'unsupported', edit: null, reason }
  return { status: 'failed', edit: null, step, earlierEdit: null, reason, places: [] }
}

export async function editFile(
  { format, whyNotSupported, assertShape, placesOf, open }: EditableFormat,
  source: Uint8Array,
  edits: readonly Edit[],
): Promise<EditAnswer> {
  for (const [edit, each] of edits.entries()) {
    const reason = whyNotSupported(each)
    if (reason) return { status: 'unsupported', edit, reason }
  }
  let step: Failed['step'] = 'open'
  let editing: Editing | undefined
  try {
    edits.forEach(assertShape)
    editing = await open(source, (index) => `Edit ${index} (${edits[index]!.op})`, edits)
    step = 'apply'
    for (const [index, edit] of edits.entries())
      try {
        await editing.apply(edit, index)
      } catch (error) {
        if (!(error instanceof WrongPlace)) throw error
        throw new EditFailure('address', index, error.message, error.earlierEdit, error.places)
      }
    step = 'save'
    const bytes = await editing.save()
    step = 'check'
    const problem = await editing.problemIn(bytes)
    if (problem) return { status: 'failed', step, earlierEdit: null, ...problem }
    const lost = editing.lost?.()
    const renamed = editing.renamed?.()
    const signatures = editing.signatures?.()
    const stillShown = editing.stillShown?.()
    return {
      ...{ status: 'done', format, bytes, changes: editing.changes() },
      ...(lost?.length && { lost }),
      ...(renamed?.length && { renamed }),
      ...(signatures?.length && { signatures }),
      ...(stillShown?.length && { stillShown }),
    }
  } catch (error) {
    if (error instanceof EditRefused) return error.answer
    if (!(error instanceof EditFailure)) return refusalOf(error, step)
    const { edit, earlierEdit, message: reason } = error
    const meant = error.places ?? (edit === null ? [] : placesOf(edits[edit]!))
    const once = new Map(meant.map((place) => [JSON.stringify(place), place]))
    const places = [...once.values()]
    return { status: 'failed', edit, step: error.step, earlierEdit, reason, places }
  } finally {
    editing?.close?.()
  }
}
