import { mayCarrySignature } from '../../../../apps/pdf/src/main/pdf-signatures'
import { isLocked } from '../../../pdf/lock'
import { refusalOf } from '../../pdf/refusal'
import type { Edit, EditAnswer, EditRefusal, PdfContent } from '../contract'
import { EditFailure, editFile, EditRefused, type EditableFormat, type Editing } from '../editing'
import { problemWith } from '../fields'
import { compare, type Comparison } from './check'
import { pagesOfPictures } from './edited-pictures'
import { ruleOf, whyNotSupported } from './edits'
import { ofKind, type Expected } from './effect'
import { locksOnlyAttachments, ONLY_ATTACHMENTS } from './lock-kinds'
import { lookAt } from './look'
import { Unusable, type Request } from './rule'
import { savedByGenOffice } from './save'
import { unlock } from './unlock'

const SIGNED: EditRefusal = {
  status: 'signed',
  reason: 'The file is signed, and an edit would break the signature.',
}
const needsOwnerFor = (forbidden: 'changes' | 'comments and forms'): EditRefusal => ({
  status: 'locked',
  password: 'owner',
  reason: `The owner of the file forbids ${forbidden}. The edit needs the password of the owner, and not the one that only opens the file.`,
})
const MADE_BY_XFA: EditRefusal = {
  status: 'unsupported',
  edit: null,
  reason: 'The pages are a form of the older kind XFA, which only its own programs show.',
}
const ALSO_XFA =
  'The file holds its form a second time, of the older kind XFA, which would go on to say what the form said before.'

const shapeProblem = (edit: Edit) => problemWith(ruleOf(edit)!.shape, edit, '')

function assertShape(edit: Edit, index: number): void {
  const problem = shapeProblem(edit) ?? ruleOf(edit)!.problem?.(edit)
  if (problem) throw new EditFailure('apply', index, `${edit.op}: ${problem}`)
}

async function prepared(edit: Edit, index: number, file: PdfContent): Promise<Edit> {
  try {
    return (await ruleOf(edit)!.prepare?.(edit, file)) ?? edit
  } catch (error) {
    if (!(error instanceof Unusable)) throw error
    throw new EditFailure('apply', index, `${edit.op}: ${error.message}`)
  }
}

const orRefuse = <T extends object>(answer: T | EditRefusal): T => {
  if ('status' in answer) throw new EditRefused(answer)
  return answer
}

async function open(
  source: Uint8Array,
  edits: readonly Edit[],
  password: string | undefined,
): Promise<Editing> {
  const pages = new Set(
    edits.flatMap((edit) => {
      const rule = ruleOf(edit)!
      const places = rule.rewritesPage ? rule.placesOf(edit) : []
      return places.flatMap((place) => ('page' in place ? place.page : []))
    }),
  )
  const before = await lookAt(source, password, pages).catch((error: unknown) => {
    throw new EditRefused(refusalOf(error, password))
  })
  if (mayCarrySignature(source)) throw new EditRefused(SIGNED)
  const wasLocked = await isLocked(source)
  if (wasLocked && locksOnlyAttachments(source)) throw new EditRefused(ONLY_ATTACHMENTS)
  if (before.isMadeByXfa) throw new EditRefused(MADE_BY_XFA)
  const ofForm = edits.findIndex((edit) => ruleOf(edit)!.changesForm)
  if (before.content.hasXfa && ofForm >= 0)
    throw new EditRefused({ status: 'unsupported', edit: ofForm, reason: ALSO_XFA })
  const { change, annotate } = before.content.allowed
  if (!change) throw new EditRefused(needsOwnerFor('changes'))
  if (!annotate && edits.some((edit) => ruleOf(edit)!.annotates))
    throw new EditRefused(needsOwnerFor('comments and forms'))
  const { bytes, lockAsBefore } = orRefuse(await unlock(source, password ?? ''))

  const expected: Expected[] = []
  const requests: Request[] = []
  let comparison: Comparison = { changes: [], lost: [] }
  return {
    async apply(edit, index) {
      const rule = ruleOf(edit)!
      const given = await prepared(edit, index, before.content)
      const effects = [rule.effectOf(given, before.content, expected)].flat()
      expected.push(...effects.map((effect) => ({ edit: index, effect })))
      requests.push(rule.requestOf(given, before.content))
    },
    save: async () => lockAsBefore(await savedByGenOffice(bytes, requests)),
    async problemIn(saved) {
      const after = await lookAt(saved, password, pages).catch((error: unknown) => {
        const refusal = refusalOf(error, password)
        if (refusal.status === 'tooLarge') throw new EditRefused(refusal)
        return refusal
      })
      if ('status' in after)
        return { edit: null, reason: `The new file does not open. ${after.reason}`, places: [] }
      if (wasLocked && !(await isLocked(saved)))
        return { edit: null, reason: 'The new file is not locked.', places: [] }
      const edited = new Map(
        [...pages].flatMap((page) => {
          const effects = ofKind(expected, 'picture', page).map(({ effect }) => effect)
          return effects.length ? [[page, effects]] : []
        }),
      )
      const pictures = edited.size
        ? {
            before: await pagesOfPictures(source, password, edited, 'before'),
            after: await pagesOfPictures(saved, password, edited, 'after'),
          }
        : undefined
      comparison = compare(before, after, expected, pictures)
      return comparison.problem
    },
    changes: () => comparison.changes,
    lost: () => comparison.lost,
  }
}

export function editPdf(
  source: Uint8Array,
  edits: readonly Edit[],
  password: string | undefined,
): Promise<EditAnswer> {
  const PDF: EditableFormat = {
    format: 'pdf',
    whyNotSupported,
    assertShape,
    placesOf: (edit) => (shapeProblem(edit) ? [] : ruleOf(edit)!.placesOf(edit)),
    open: () => open(source, edits, password),
  }
  return editFile(PDF, source, edits)
}
