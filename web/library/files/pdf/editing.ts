import { composePdf, type Composed, type PagePick } from '../../../pdf/compose'
import { isLocked } from '../../../pdf/lock'
import { refusalOf } from '../../pdf/refusal'
import type {
  Edit,
  EditAnswer,
  EditRefusal,
  EditRequest,
  Loss,
  PdfContent,
  PdfSignature,
} from '../contract'
import {
  EditFailure,
  editFile,
  EditRefused,
  type EditableFormat,
  type Editing,
  type Problem,
} from '../editing'
import { problemWith } from '../fields'
import { MADE_BY_XFA_REASON, openAdded } from './added'
import { compare, type Comparison, type EditedPictures } from './check'
import { compareRedacted } from './check-redaction'
import {
  placeOfSameBookmark,
  changesOfPages,
  lossesOf,
  NewPlaces,
  problemWithPages,
  type Input,
} from './check-pages'
import { pagesOfPictures } from './edited-pictures'
import { ruleOf, whyNotSupported } from './edits'
import { ofKind, type Expected } from './effect'
import { assertNotCroppedAndRewritten } from './file-edits'
import { locksOnlyAttachments, ONLY_ATTACHMENTS } from './lock-kinds'
import { lookAt, type Look } from './look'
import { lossesOfNewFile } from './losses-of-new-file'
import { assertGoesWith, planOf } from './page-plan'
import { isOwner, lockedWith, permitsExactly } from './protection'
import type { Turns } from './read'
import { assertHoldSomething, redacted, type Redacted } from './redaction'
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
const MADE_BY_XFA: EditRefusal = { status: 'unsupported', edit: null, reason: MADE_BY_XFA_REASON }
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
  const inputs: [Input, ...Input[]] = [{ look: before, edit: null, bytes }]
  let plan: PagePick[] | undefined
  let composed: Composed | undefined
  let edited = bytes
  let contentOnly = source
  let comparison: Comparison = { changes: [], lost: [] }
  let cleaned: Redacted | undefined
  let signatures: readonly PdfSignature[] = []

  const protectionAfter = () => ofKind(expected, 'protection')[0]?.effect.protection
  const passwordAfter = () => {
    const protection = protectionAfter()
    return protection === undefined ? password : protection?.ownerPassword
  }
  const lockAsDue = async (file: Uint8Array): Promise<Uint8Array> => {
    const protection = protectionAfter()
    if (protection === null) return file
    return protection ? lockedWith(protection, file) : lockAsBefore(file)
  }
  const isLockedAsDue = async (file: Uint8Array, found: Look): Promise<boolean> => {
    const protection = protectionAfter()
    if ((await isLocked(file)) !== (protection === undefined ? wasLocked : protection !== null))
      return false
    if (protection === undefined) return before.opensWithoutPassword || !found.opensWithoutPassword
    return !protection || (!found.opensWithoutPassword && (await permitsExactly(file, protection)))
  }
  const turnsBefore = (placeNow: (page: number) => number | undefined): Turns => {
    const turned = ofKind(expected, 'rotation').flatMap(({ effect }) => effect.pages)
    return new Map(
      turned.flatMap((page) => {
        const now = placeNow(page)
        return now === undefined ? [] : [[now, before.content.pages[page]!.rotation]]
      }),
    )
  }
  const look = async (file: Uint8Array, turns: Turns): Promise<Look | Problem> => {
    const found = await lookAt(file, passwordAfter(), pages, turns).catch((error: unknown) => {
      const refusal = refusalOf(error, passwordAfter())
      if (refusal.status === 'tooLarge') throw new EditRefused(refusal)
      return refusal
    })
    if ('status' in found)
      return { edit: null, reason: `The new file does not open. ${found.reason}`, places: [] }
    if (!(await isLockedAsDue(file, found)))
      return { edit: null, reason: NOT_LOCKED_AS_DUE, places: [] }
    return found
  }
  const picturesOfEdits = async (turns: Turns): Promise<EditedPictures | undefined> => {
    const effectsOf = new Map(
      [...pages].flatMap((page) => {
        const effects = ofKind(expected, 'picture', page).map(({ effect }) => effect)
        return effects.length ? [[page, effects]] : []
      }),
    )
    if (!effectsOf.size) return
    return {
      before: await pagesOfPictures(source, password, effectsOf, 'before'),
      after: await pagesOfPictures(contentOnly, passwordAfter(), effectsOf, 'after', turns),
    }
  }

  return {
    async apply(edit, index) {
      const rule = ruleOf(edit)!
      const given = await prepared(edit, index, before.content)
      const effects = [rule.effectOf(given, before.content, expected)].flat()
      const now = effects.map((effect) => ({ edit: index, effect }))
      for (const each of now) {
        assertNotCroppedAndRewritten(each.effect, expected)
        assertGoesWith(each, expected, before.content)
      }
      expected.push(...now)
      for (const effect of effects)
        if (effect.kind === 'redaction') assertHoldSomething(before, effect.areas)
      requests.push(rule.requestOf(given, before.content))
      const brought = rule.brings?.(given)
      if (brought) inputs.push({ ...(await openAdded(brought, index)), edit: index })
    },
    async save() {
      const reason = signed?.whyNeverAllowed(expected)
      if (reason) throw new EditRefused(refusedAsSigned(signaturesBefore, reason))
      const [redaction] = ofKind(expected, 'redaction')
      if (redaction) {
        cleaned = await redacted(bytes, redaction)
        return lockAsBefore(cleaned.bytes)
      }
      const [, ...added] = inputs
      plan = planOf(
        expected,
        before.content.pages.length,
        added.map((each) => each.look.content.pages.length),
      )
      const isLeftToGenOffice = !plan || requests.some((request) => Object.keys(request).length)
      edited = isLeftToGenOffice
        ? await savedByGenOffice(bytes, requests, { whole: !signed })
        : bytes
      contentOnly = isLeftToGenOffice ? await lockAsDue(edited) : source
      if (!plan) return contentOnly
      composed = await composePdf([edited, ...added.map((each) => each.bytes)], plan)
      return lockAsDue(composed.bytes)
    },
    async problemIn(saved) {
      if (ofKind(expected, 'smaller').length && saved.length >= source.length)
        return {
          edit: 0,
          reason: wasLocked ? `${NOT_SMALLER} ${PACKS_LESS}` : NOT_SMALLER,
          places: [],
        }
      if (cleaned) {
        const after = await look(saved, new Map())
        if ('reason' in after) return after
        comparison = compareRedacted(before, after, cleaned)
        return comparison.problem
      }
      const turns = turnsBefore((page) => page)
      const content = contentOnly === source ? before : await look(contentOnly, turns)
      if ('reason' in content) return content
      if (signed && !signed.isKeptIn(contentOnly, content.content.signatures))
        throw new EditRefused(refusedAsSigned(signaturesBefore, WOULD_BREAK))
      comparison = compare(before, content, expected, await picturesOfEdits(turns))
      if (comparison.problem) return comparison.problem
      if (ofKind(expected, 'sheets').length || ofKind(expected, 'parts').length)
        comparison.lost = await lossesOfNewFile(
          { content: before.content, bytes },
          { content: content.content, bytes: edited },
        )
      if (signed && !allowChangeAfterSigning)
        throw new EditRefused(refusedAsSigned(signaturesBefore))
      signatures = content.content.signatures
      const now = new NewPlaces(
        plan ?? content.content.pages.map((_, page) => ({ input: 0, page })),
      )
      const files = [{ look: content, edit: null, bytes: edited }, ...inputs.slice(1)] as const
      const changes = [
        ...comparison.changes.map((change) => ({ ...change, after: now.of(change.after) })),
        ...changesOfPages(expected, now, files),
      ].sort((a, b) => a.edit! - b.edit!)
      comparison = { ...comparison, changes }
      if (!plan) return
      const after = await look(
        saved,
        turnsBefore((page) => now.pageOf(0, page)),
      )
      if ('reason' in after) return after
      comparison = {
        changes: changes.map((change) =>
          change.after && 'bookmark' in change.after
            ? {
                ...change,
                after: placeOfSameBookmark(change.after, content.content, after.content, now),
              }
            : change,
        ),
        lost: [...stillThere(comparison.lost, after.content), ...lossesOf(composed!, files)],
      }
      return problemWithPages(files, after, now, composed!.renamed)
    },
    changes: () => comparison.changes,
    lost: () => comparison.lost,
    stillShown: () => cleaned?.stillShown,
    renamed: () =>
      (composed?.renamed ?? []).map(({ input, ...name }) => ({
        edit: inputs[input]!.edit!,
        ...name,
      })),
    signatures: () => signatures,
  }
}

function stillThere(lost: readonly Loss[], { fields }: PdfContent): Loss[] {
  const names = new Set(fields.map(({ place }) => place.field))
  return lost.flatMap((loss) => {
    const places = loss.places.filter((place) => !('field' in place) || names.has(place.field))
    return places.length || !loss.places.length ? { ...loss, places } : []
  })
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
