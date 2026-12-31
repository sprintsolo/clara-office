import { isLocked } from '../../../pdf/lock'
import { refusalOf } from '../../pdf/refusal'
import type {
  Edit,
  EditAnswer,
  EditRefusal,
  EditRequest,
  PdfContent,
  PdfSignature,
} from '../contract'
import { EditFailure, editFile, EditRefused, type EditableFormat, type Editing } from '../editing'
import { problemWith } from '../fields'
import { compare, type Comparison } from './check'
import { pagesOfPictures } from './edited-pictures'
import { ruleOf, whyNotSupported } from './edits'
import { ofKind, type Expected } from './effect'
import { assertNotCroppedAndRewritten } from './file-edits'
import { locksOnlyAttachments, ONLY_ATTACHMENTS } from './lock-kinds'
import { lookAt } from './look'
import { isOwner, permitsExactly, lockedWith } from './protection'
import { Unusable, type Request } from './rule'
import { savedByGenOffice } from './save'
import { refusedAsSigned, signedFile } from './signed'
import { unlock } from './unlock'

const NEEDS_OWNER =
  'The edit needs the password of the owner, and not the one that only opens the file.'
const needsOwnerFor = (forbidden: string): EditRefusal => ({
  status: 'locked',
  password: 'owner',
  reason: `The owner of the file forbids ${forbidden}. ${NEEDS_OWNER}`,
})
const ONLY_OWNER_SETS_PASSWORD: EditRefusal = {
  status: 'locked',
  password: 'owner',
  reason: `Only the owner of the file changes or removes its password. ${NEEDS_OWNER}`,
}
const ALSO_LOCKED = 'It has a password as well, and a locked file is written anew as a whole.'
const WOULD_BREAK =
  'The signature would break, because an edit touches it, or because nothing can be added behind what is signed in a file that is built like this one.'
const NOT_SMALLER =
  'The file is as small already as this makes it, or smaller. Keep the one that you have.'
const PACKS_LESS = 'A file with a password can not be packed as tightly as one without.'
const NOT_LOCKED_AS_DUE = 'The new file is not locked as it should be.'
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

function assertAlone(edits: readonly Edit[]): void {
  const alone = edits.findIndex((edit) => ruleOf(edit)!.standsAlone)
  if (alone < 0 || edits.length === 1) return
  throw new EditFailure(
    'address',
    alone,
    `"${edits[alone]!.op}" makes the file anew, and a place that another edit names would mean nothing, so it stands alone in its list. Pass the other edits in a call of their own.`,
    alone > 0 ? alone - 1 : null,
  )
}

type Options = Pick<EditRequest, 'password' | 'allowChangeAfterSigning'>

async function open(
  source: Uint8Array,
  edits: readonly Edit[],
  { password, allowChangeAfterSigning }: Options,
): Promise<Editing> {
  assertAlone(edits)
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
  const signaturesBefore = before.content.signatures
  const wasLocked = await isLocked(source)
  if (wasLocked && signaturesBefore.length)
    throw new EditRefused(refusedAsSigned(signaturesBefore, ALSO_LOCKED))
  if (wasLocked && locksOnlyAttachments(source)) throw new EditRefused(ONLY_ATTACHMENTS)
  if (before.isMadeByXfa) throw new EditRefused(MADE_BY_XFA)
  const ofForm = edits.findIndex((edit) => ruleOf(edit)!.changesForm)
  if (before.content.hasXfa && ofForm >= 0)
    throw new EditRefused({ status: 'unsupported', edit: ofForm, reason: ALSO_XFA })
  const { change, annotate } = before.content.allowed
  if (!change) throw new EditRefused(needsOwnerFor('changes'))
  if (!annotate && edits.some((edit) => ruleOf(edit)!.annotates))
    throw new EditRefused(needsOwnerFor('comments and forms'))
  const lock = edits.findIndex(({ op }) => op === 'setProtection' || op === 'removeProtection')
  if (!wasLocked && edits[lock]?.op === 'removeProtection')
    throw new EditFailure('apply', lock, 'The file has no password that could be removed.')
  const { bytes, lockAsBefore } = orRefuse(await unlock(source, password ?? ''))
  if (lock >= 0 && wasLocked && !(await isOwner(source, password ?? '')))
    throw new EditRefused(ONLY_OWNER_SETS_PASSWORD)
  const signed = await signedFile(bytes, signaturesBefore)
  if (signed && wasLocked) throw new EditRefused(refusedAsSigned(signaturesBefore, ALSO_LOCKED))

  const expected: Expected[] = []
  const requests: Request[] = []
  let comparison: Comparison = { changes: [], lost: [] }
  let signatures: readonly PdfSignature[] = []
  const protectionAfter = () => ofKind(expected, 'protection')[0]?.effect.protection
  return {
    async apply(edit, index) {
      const rule = ruleOf(edit)!
      const given = await prepared(edit, index, before.content)
      const effects = [rule.effectOf(given, before.content, expected)].flat()
      for (const effect of effects) assertNotCroppedAndRewritten(effect, expected)
      expected.push(...effects.map((effect) => ({ edit: index, effect })))
      requests.push(rule.requestOf(given, before.content))
    },
    async save() {
      const reason = signed?.whyNeverAllowed(expected)
      if (reason) throw new EditRefused(refusedAsSigned(signaturesBefore, reason))
      const saved = await savedByGenOffice(bytes, requests, { whole: !signed })
      const protection = protectionAfter()
      if (protection === null) return saved
      return protection ? lockedWith(protection, saved) : lockAsBefore(saved)
    },
    async problemIn(saved) {
      if (ofKind(expected, 'smaller').length && saved.length >= source.length)
        return {
          edit: 0,
          reason: wasLocked ? `${NOT_SMALLER} ${PACKS_LESS}` : NOT_SMALLER,
          places: [],
        }
      const protection = protectionAfter()
      const newPassword =
        protection === undefined ? password : (protection?.ownerPassword ?? undefined)
      const after = await lookAt(saved, newPassword, pages).catch((error: unknown) => {
        const refusal = refusalOf(error, newPassword)
        if (refusal.status === 'tooLarge') throw new EditRefused(refusal)
        return refusal
      })
      if ('status' in after)
        return { edit: null, reason: `The new file does not open. ${after.reason}`, places: [] }
      if (signed && !signed.isKeptIn(saved, after.content.signatures))
        throw new EditRefused(refusedAsSigned(signaturesBefore, WOULD_BREAK))
      const isLockedNow = await isLocked(saved)
      if (isLockedNow !== (protection === undefined ? wasLocked : protection !== null))
        return { edit: null, reason: NOT_LOCKED_AS_DUE, places: [] }
      if (protection && (after.opensWithoutPassword || !(await permitsExactly(saved, protection))))
        return { edit: null, reason: NOT_LOCKED_AS_DUE, places: [] }
      const edited = new Map(
        [...pages].flatMap((page) => {
          const effects = ofKind(expected, 'picture', page).map(({ effect }) => effect)
          return effects.length ? [[page, effects]] : []
        }),
      )
      const pictures = edited.size
        ? {
            before: await pagesOfPictures(source, password, edited, 'before'),
            after: await pagesOfPictures(saved, newPassword, edited, 'after'),
          }
        : undefined
      comparison = compare(before, after, expected, pictures)
      if (comparison.problem) return comparison.problem
      if (signed && !allowChangeAfterSigning)
        throw new EditRefused(refusedAsSigned(signaturesBefore))
      signatures = after.content.signatures
    },
    changes: () => comparison.changes,
    lost: () => comparison.lost,
    signatures: () => signatures,
  }
}

export function editPdf(
  source: Uint8Array,
  edits: readonly Edit[],
  options: Options,
): Promise<EditAnswer> {
  const PDF: EditableFormat = {
    format: 'pdf',
    whyNotSupported,
    assertShape,
    placesOf: (edit) => (shapeProblem(edit) ? [] : ruleOf(edit)!.placesOf(edit)),
    open: () => open(source, edits, options),
  }
  return editFile(PDF, source, edits)
}
