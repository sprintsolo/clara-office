import { mayCarrySignature } from '../../../../apps/pdf/src/main/pdf-signatures'
import { composePdf, type Composed, type PagePick } from '../../../pdf/compose'
import { isLocked } from '../../../pdf/lock'
import { refusalOf } from '../../pdf/refusal'
import type { Edit, EditAnswer, EditRefusal, Loss, PdfContent } from '../contract'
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
import { locksOnlyAttachments, ONLY_ATTACHMENTS } from './lock-kinds'
import { lookAt, type Look } from './look'
import { assertGoesWith, planOf } from './page-plan'
import type { Turns } from './read'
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
  const inputs: [Input, ...Input[]] = [{ look: before, edit: null, bytes }]
  let plan: PagePick[] | undefined
  let composed: Composed | undefined
  let edited = bytes
  let contentOnly = source
  let comparison: Comparison = { changes: [], lost: [] }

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
    const found = await lookAt(file, password, pages, turns).catch((error: unknown) => {
      const refusal = refusalOf(error, password)
      if (refusal.status === 'tooLarge') throw new EditRefused(refusal)
      return refusal
    })
    if ('status' in found)
      return { edit: null, reason: `The new file does not open. ${found.reason}`, places: [] }
    if (wasLocked && !(await isLocked(file)))
      return { edit: null, reason: 'The new file is not locked.', places: [] }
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
      after: await pagesOfPictures(contentOnly, password, effectsOf, 'after', turns),
    }
  }

  return {
    async apply(edit, index) {
      const rule = ruleOf(edit)!
      const given = await prepared(edit, index, before.content)
      const effects = [rule.effectOf(given, before.content, expected)].flat()
      const now = effects.map((effect) => ({ edit: index, effect }))
      for (const each of now) assertGoesWith(each, expected, before.content)
      expected.push(...now)
      requests.push(rule.requestOf(given, before.content))
      const brought = rule.brings?.(given)
      if (brought) inputs.push({ ...(await openAdded(brought, index)), edit: index })
    },
    async save() {
      const [, ...added] = inputs
      plan = planOf(
        expected,
        before.content.pages.length,
        added.map((each) => each.look.content.pages.length),
      )
      const isLeftToGenOffice = !plan || requests.some((request) => Object.keys(request).length)
      edited = isLeftToGenOffice ? await savedByGenOffice(bytes, requests) : bytes
      contentOnly = isLeftToGenOffice ? await lockAsBefore(edited) : source
      if (!plan) return contentOnly
      composed = await composePdf([edited, ...added.map((each) => each.bytes)], plan)
      return lockAsBefore(composed.bytes)
    },
    async problemIn(saved) {
      const turns = turnsBefore((page) => page)
      const content = contentOnly === source ? before : await look(contentOnly, turns)
      if ('reason' in content) return content
      comparison = compare(before, content, expected, await picturesOfEdits(turns))
      if (comparison.problem) return comparison.problem
      const now = new NewPlaces(plan ?? before.content.pages.map((_, page) => ({ input: 0, page })))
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
    renamed: () =>
      (composed?.renamed ?? []).map(({ input, ...name }) => ({
        edit: inputs[input]!.edit!,
        ...name,
      })),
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
