import type {
  Change,
  Loss,
  PagePlace,
  PdfAnnotation,
  PdfContent,
  PdfPage,
  PdfRect,
  Place,
} from '../contract'
import type { Problem } from '../editing'
import { PROPERTIES } from './edits'
import { ofKind, type Expected } from './effect'
import { isWithin, lettersOfEdits, placesOfTexts } from './letters'
import type { Look } from './look'
import { looksOtherwise } from './pictures'
import { rounded } from './rects'

export type Comparison = { problem?: Problem; changes: Change[]; lost: Loss[] }

class Difference extends Error {
  constructor(readonly problem: Problem) {
    super(problem.reason)
  }
}

const TAGS =
  'The new text has no accessibility tags, or the text beside it has lost them, so a screen reader does not know what it is.'
const XFA = 'The older form of the kind XFA is gone, and the fields are still there.'

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const differ = (reason: string, edit: number | null, ...places: Place[]): never => {
  throw new Difference({ reason, edit, places })
}
/** The edit that is to blame, when there is only one that it can be. */
const only = (expected: readonly { edit: number }[]) =>
  expected.length === 1 ? expected[0]!.edit : null

const cannotChange = (page: number, harm: string) =>
  `The text of page ${page} can not be changed: elsewhere on the page ${harm}. Leave this text as it is, and say the change in a comment.`

/** GenOffice draws letters that stand out of their boxes, such as slanted ones. */
const OVERHANG = 0.35
const withOverhang = ([left, bottom, right, top]: PdfRect): PdfRect => {
  const more = (top - bottom) * OVERHANG
  return [left - more, bottom - more, right + more, top + more]
}

function comparePage(before: Look, after: Look, page: number, expected: readonly Expected[]) {
  const [was, is] = [before.content.pages[page]!, after.content.pages[page]!]
  const place = { page }
  const texts = ofKind(expected, 'text', page)
  for (const part of ['box', 'rotation', 'label'] as const)
    if (!same(was[part], is[part]))
      differ(`The new file has another ${part} of page ${page}.`, null, place)
  if (before.pictures[page] !== after.pictures[page])
    differ(`The new file has other pictures on page ${page}.`, only(texts), place)
  if (texts.length) return compareTexts(before, after, page, texts)
  if (!same(was.lines, is.lines))
    differ(`The new file has another text on page ${page}.`, null, place)
  return { changes: [], hasLostTags: false }
}

function compareTexts(
  before: Look,
  after: Look,
  page: number,
  expected: readonly Expected<'text'>[],
): { changes: Change[]; hasLostTags: boolean } {
  const [was, is] = [before.closely.get(page)!, after.closely.get(page)!]
  const effects = expected.map(({ effect }) => effect)
  const { lost, replaced, added } = lettersOfEdits(was.letters, is.letters, effects)
  if (lost.length) {
    const letters = lost
      .map(({ text }) => text)
      .join('')
      .slice(0, 40)
      .toWellFormed()
    differ(cannotChange(page, `the letters "${letters}" are lost or move`), only(expected), {
      page,
      rect: rounded(lost[0]!.rect),
    })
  }
  const places = placesOfTexts(added, effects)
  if (!places)
    return differ(`Page ${page} of the new file does not show the new text.`, only(expected), {
      page,
    })
  const box = after.content.pages[page]!.box
  for (const { edit, effect } of expected) {
    const rect = places.get(effect)
    const isCut = added.some((letter) => !isWithin(letter.rect, box))
    if (isCut && rect)
      differ(`The new text runs over the edge of page ${page}.`, edit, { page, rect })
  }
  const areas = [...replaced, ...added].map(({ rect }) => withOverhang(rect))
  if (looksOtherwise(was.picture, is.picture, areas))
    differ(
      cannotChange(page, 'a colour, a line or a picture becomes another one'),
      only(expected),
      { page },
    )
  const changes = expected.map(({ edit, effect }): Change => {
    const rect = places.get(effect)
    return {
      edit,
      before: effect.replaces ? { page, rect: effect.replaces.rect } : null,
      after: rect ? { page, rect } : null,
    }
  })
  const inserted = effects.every(({ replaces }) => !replaces) ? added.length : 0
  const hasLostTags =
    was.untagged !== null && (is.untagged === null || is.untagged - inserted > was.untagged)
  return { changes, hasLostTags }
}

const shown = ({ kind, text }: { kind: string; text?: string }) =>
  text ? `the ${kind} "${text.slice(0, 40)}"` : `a ${kind}`

function compareAnnotations(was: PdfPage, is: PdfPage, expected: readonly Expected[]): Change[] {
  const { page } = was.place
  const deletions = ofKind(expected, 'deletion', page)
  const comments = ofKind(expected, 'comment', page)
  const additions = ofKind(expected, 'annotation', page)
  const editOf = new Map(
    deletions.flatMap(({ edit, effect }) => effect.withAnswers.map((index) => [index, edit])),
  )
  const kept = was.annotations.flatMap((_, index) => (editOf.has(index) ? [] : index))
  const newIndexOf = new Map(kept.map((index, now) => [index, now]))
  const changes: Change[] = [...editOf].map(([index, edit]) => ({
    edit,
    before: was.annotations[index]!.place,
    after: null,
  }))
  for (const [now, index] of kept.entries()) {
    const { annot: _, ...before } = was.annotations[index]!
    const comment = comments.find(({ effect }) => effect.annotation === index)
    const { annot: __, ...after } = is.annotations[now] ?? ({} as Partial<PdfAnnotation>)
    const parent = before.answerTo === undefined ? undefined : newIndexOf.get(before.answerTo)
    const due = {
      ...before,
      ...(comment && { text: comment.effect.text || undefined, date: after.date }),
      ...(parent !== undefined && { answerTo: parent }),
    }
    if (!isSameAnnotation(due, after))
      differ(
        `The new file has lost or changed ${shown(before)} on page ${page}.`,
        comment?.edit ?? only(deletions),
        before.place,
      )
    if (comment)
      changes.push({ edit: comment.edit, before: before.place, after: after.place as Place })
  }
  const left = new Map(
    is.annotations.flatMap((each, index) => (index < kept.length ? [] : [[index, each]])),
  )
  const named = new Map<string, number>()
  for (const { edit, effect } of additions) {
    const { answers } = effect
    const parent = typeof answers === 'string' ? named.get(answers) : newIndexOf.get(answers!)
    const [index, found] =
      [...left].find(
        ([, { kind, text = '', answerTo }]) =>
          kind === effect.annotation && sameWords(text, effect.text) && answerTo === parent,
      ) ?? []
    if (!found)
      return differ(
        `Page ${page} of the new file does not have the new ${effect.annotation}.`,
        edit,
        {
          page,
        },
      )
    left.delete(index!)
    if (effect.name !== undefined) named.set(effect.name, index!)
    changes.push({ edit, before: null, after: found.place })
  }
  if (left.size)
    differ(
      `Page ${page} of the new file has an annotation that should not be there.`,
      only(deletions),
      { page },
    )
  return changes
}

const oneLineEnd = (text: string) => text.replace(/\r\n?/g, '\n')
const sameWords = (a: string, b: string) => oneLineEnd(a) === oneLineEnd(b)

function isSameAnnotation(
  { place, text = '', ...due }: Partial<PdfAnnotation>,
  { place: foundPlace, text: foundText = '', ...found }: Partial<PdfAnnotation>,
): boolean {
  const keys = new Set([...Object.keys(due), ...Object.keys(found)]) as Set<keyof typeof due>
  return (
    same(place, foundPlace) &&
    sameWords(text, foundText) &&
    [...keys].every((key) => same(due[key], found[key]))
  )
}

function compareLinks(was: PdfPage, is: PdfPage, expected: readonly Expected[]): Change[] {
  const { page } = was.place
  const left = [...is.links]
  const take = (isIt: (link: PdfPage['links'][number]) => boolean) => {
    const index = left.findIndex(isIt)
    return index < 0 ? undefined : left.splice(index, 1)[0]
  }
  for (const link of was.links)
    if (!take((other) => same(other, link)))
      differ(`The new file has lost or changed a link of page ${page}.`, null, link.place)
  const changes = ofKind(expected, 'link', page).map(({ edit, effect }): Change => {
    const added = take(({ target }) => same(target, effect.target))
    if (!added)
      return differ(`Page ${page} of the new file does not have the new link.`, edit, { page })
    return { edit, before: null, after: added.place }
  })
  if (left.length)
    differ(`Page ${page} of the new file has a link that no edit adds.`, null, { page })
  return changes
}

type Properties = PdfContent['properties']
function compareProperties(
  was: Properties,
  is: Properties,
  expected: readonly Expected<'properties'>[],
): Change[] {
  const names = new Set([...Object.keys(was), ...Object.keys(is)]) as Set<keyof Properties>
  const due: Properties = Object.assign({}, was, ...expected.map(({ effect }) => effect.values))
  const editOf = (name: string) =>
    expected.findLast(({ effect }) => Object.hasOwn(effect.values, name))?.edit ?? null
  for (const name of names)
    if ((due[name] ?? '') !== (is[name] ?? ''))
      differ(`The new file has another ${name}.`, editOf(name))
  return expected.flatMap(({ edit, effect }) =>
    PROPERTIES.filter((name) => effect.values[name] !== undefined).map((property): Change => {
      const place = { property }
      return { edit, before: was[property] ? place : null, after: is[property] ? place : null }
    }),
  )
}

function compareRest(before: PdfContent, after: PdfContent): void {
  const parts = {
    fields: 'the fields',
    bookmarks: 'the bookmarks',
    attachments: 'the attached files',
    allowed: 'what the file allows',
    hasTags: 'the accessibility tags',
  } as const
  for (const [part, called] of Object.entries(parts))
    if (!same(before[part as keyof typeof parts], after[part as keyof typeof parts]))
      differ(`The new file has lost or changed ${called}.`, null)
}

function compared(before: Look, after: Look, expected: readonly Expected[]): Comparison {
  const [was, is] = [before.content, after.content]
  if (was.pages.length !== is.pages.length)
    differ(`The new file has ${is.pages.length} pages, and had ${was.pages.length}.`, null)
  if (!before.opensWithoutPassword && after.opensWithoutPassword)
    differ('The new file opens without its password.', null)
  compareRest(was, is)
  const properties = ofKind(expected, 'properties')
  const changes = compareProperties(was.properties, is.properties, properties)
  const pagesWithoutTags: PagePlace[] = []
  for (const [page, old] of was.pages.entries()) {
    const now = is.pages[page]!
    const texts = comparePage(before, after, page, expected)
    changes.push(
      ...texts.changes,
      ...compareAnnotations(old, now, expected),
      ...compareLinks(old, now, expected),
    )
    if (texts.hasLostTags) pagesWithoutTags.push({ page })
  }
  const hasLostXfa = was.hasXfa && !is.hasXfa
  const lost: Loss[] = [
    ...(pagesWithoutTags.length
      ? [{ what: 'tags' as const, reason: TAGS, places: pagesWithoutTags }]
      : []),
    ...(hasLostXfa ? [{ what: 'xfa' as const, reason: XFA, places: [] }] : []),
  ]
  return { changes: changes.sort((a, b) => a.edit! - b.edit!), lost }
}

/** The new file as it was opened again, against the file that was passed in and what the edits ask for. */
export function compare(before: Look, after: Look, expected: readonly Expected[]): Comparison {
  try {
    return compared(before, after, expected)
  } catch (error) {
    if (!(error instanceof Difference)) throw error
    return { problem: error.problem, changes: [], lost: [] }
  }
}
