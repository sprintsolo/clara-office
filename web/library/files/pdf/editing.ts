import { mayCarrySignature } from '../../../../apps/pdf/src/main/pdf-signatures'
import { isLocked } from '../../../pdf/lock'
import { refusalOf } from '../../pdf/refusal'
import type { Edit, EditAnswer, Refusal } from '../contract'
import { EditFailure, editFile, EditRefused, type EditableFormat, type Editing } from '../editing'
import { problemWith } from '../fields'
import { compare, type Comparison } from './check'
import { ruleOf, whyNotSupported, type Request } from './edits'
import type { Expected } from './effect'
import { locksOnlyAttachments, ONLY_ATTACHMENTS } from './lock-kinds'
import { lookAt } from './look'
import { savedByGenOffice } from './save'
import { unlock } from './unlock'
import { writtenWhole } from './whole-file'

const SIGNED: Refusal = {
  status: 'signed',
  reason: 'The file is signed, and an edit would break the signature.',
}
const MADE_BY_XFA: Refusal = {
  status: 'unsupported',
  edit: null,
  reason: 'The pages are a form of the older kind XFA, which only its own programs show.',
}

const shapeProblem = (edit: Edit) => problemWith(ruleOf(edit)!.shape, edit, '')

function assertShape(edit: Edit, index: number): void {
  const problem = shapeProblem(edit) ?? ruleOf(edit)!.problem?.(edit)
  if (problem) throw new EditFailure('apply', index, `${edit.op}: ${problem}`)
}

const orRefuse = <T extends object>(answer: T | Refusal): T => {
  if ('status' in answer) throw new EditRefused(answer)
  return answer
}

async function open(
  source: Uint8Array,
  edits: readonly Edit[],
  password: string | undefined,
): Promise<Editing & { lost(): Comparison['lost'] }> {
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
  if ((await isLocked(source)) && locksOnlyAttachments(source))
    throw new EditRefused(ONLY_ATTACHMENTS)
  if (before.isMadeByXfa) throw new EditRefused(MADE_BY_XFA)
  const { bytes, lockAsBefore } = orRefuse(await unlock(source, password ?? ''))

  const expected: Expected[] = []
  const requests: Request[] = []
  let comparison: Comparison = { changes: [], lost: [] }
  return {
    async apply(edit, index) {
      const rule = ruleOf(edit)!
      expected.push({ edit: index, effect: rule.effectOf(edit, before.content, expected) })
      requests.push(rule.requestOf(edit, before.content))
    },
    async save() {
      const metadata = requests.flatMap((request) => request.metadata ?? [])
      const appended = await savedByGenOffice(bytes, requests)
      const whole = await writtenWhole(
        appended,
        metadata.length ? Object.assign({}, ...metadata) : undefined,
      )
      return lockAsBefore(whole)
    },
    async problemIn(saved) {
      const after = await lookAt(saved, password, pages).catch((error: unknown) => {
        const refusal = refusalOf(error, password)
        if (refusal.status === 'tooLarge') throw new EditRefused(refusal)
        return refusal
      })
      if ('status' in after)
        return { edit: null, reason: `The new file does not open. ${after.reason}`, places: [] }
      comparison = compare(before, after, expected)
      return comparison.problem
    },
    changes: () => comparison.changes,
    lost: () => comparison.lost,
  }
}

export async function editPdf(
  source: Uint8Array,
  edits: readonly Edit[],
  password: string | undefined,
): Promise<EditAnswer> {
  let editing: Awaited<ReturnType<typeof open>> | undefined
  const PDF: EditableFormat = {
    format: 'pdf',
    whyNotSupported,
    assertShape,
    placesOf: (edit) => (shapeProblem(edit) ? [] : ruleOf(edit)!.placesOf(edit)),
    open: async () => (editing = await open(source, edits, password)),
  }
  const answer = await editFile(PDF, source, edits)
  const lost = editing?.lost() ?? []
  return answer.status === 'done' && lost.length ? { ...answer, lost } : answer
}
