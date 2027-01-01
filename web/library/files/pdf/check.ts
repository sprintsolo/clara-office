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
import { compareParts, compareResized, compareSheets, isClose } from './check-file'
import { compareForm } from './check-form'
import { compareOutside } from './check-outside'
import { Difference, differ, onlyEditOf, same } from './difference'
import { PROPERTIES } from './edits'
import { hasOtherColors, type PageOfPictures } from './edited-pictures'
import { ofKind, type EffectOf, type Expected } from './effect'
import { areaOf, hasItsSpaces, isAt, isWithin, lettersOfEach, lettersOfEdits } from './letters'
import type { CloseLook, LetterOnPage, Look } from './look'
import { looksOtherwise } from './pictures'
import { around, distance, rounded } from './rects'

type PagesOfPictures = ReadonlyMap<number, PageOfPictures>
export type EditedPictures = { before: PagesOfPictures; after: PagesOfPictures }
type Drawn = { before: PageOfPictures; after: PageOfPictures }
export type Comparison = { problem?: Problem; changes: Change[]; lost: Loss[] }

const TAGS =
  'The new text or picture has no accessibility tags, or the text beside it has lost them, so a screen reader does not know what it is.'

type OfPage = Expected<'text' | 'picture'>
const isOfText = (expected: OfPage): expected is Expected<'text'> => expected.effect.kind === 'text'
const isOfPicture = (expected: OfPage): expected is Expected<'picture'> => !isOfText(expected)

const cannotChange = (page: number, harm: string, expected: readonly OfPage[]) =>
  expected.some(isOfText)
    ? `The text of page ${page} can not be changed: ${harm}. Leave this text as it is, and say the change in a comment.`
    : `The pictures of page ${page} can not be changed: ${harm}. Leave them as they are, or lay a stamp over the page with "addDrawing".`

const OVERHANG_OF_SLANTED_LETTERS = 0.35
export const withOverhang = ([left, bottom, right, top]: PdfRect): PdfRect => {
  const more = (top - bottom) * OVERHANG_OF_SLANTED_LETTERS
  return [left - more, bottom - more, right + more, top + more]
}

function movedWith({ near, replaces }: EffectOf<'text'>, rect: PdfRect): PdfRect {
  const [x, y] = [near[0] - replaces!.rect[0], near[1] - replaces!.rect[1]]
  return [rect[0] + x, rect[1] + y, rect[2] + x, rect[3] + y]
}

function standsInItsPlace(
  effect: EffectOf<'text'>,
  [first]: readonly LetterOnPage[],
  [former]: readonly LetterOnPage[],
): boolean {
  if (!first || !effect.replaces) return true
  if (isWithin(first.rect, withOverhang(movedWith(effect, effect.replaces.rect)))) return true
  return !!former && isWithin(movedWith(effect, former.rect), withOverhang(first.rect))
}

const SHARE_WITHOUT_INK = 0.25
function isCut([left, bottom, right, top]: PdfRect, page: PdfRect): boolean {
  const [x, y] = [(right - left) * SHARE_WITHOUT_INK, (top - bottom) * SHARE_WITHOUT_INK]
  const [lowest, highest]: [PdfRect, PdfRect] = [
    [left + x, bottom + y, left + x, bottom + y],
    [right - x, top - y, right - x, top - y],
  ]
  return !isWithin(lowest, page) || !isWithin(highest, page)
}

const rotationDue = (page: PdfPage, expected: readonly Expected[]) =>
  ofKind(expected, 'rotation')
    .filter(({ effect }) => effect.pages.includes(page.place.page))
    .reduce((turned, { effect }) => (turned + effect.degrees + 360) % 360, page.rotation as number)

function comparePage(
  before: Look,
  after: Look,
  page: number,
  expected: readonly Expected[],
  drawn: Drawn | undefined,
) {
  const [was, is] = [before.content.pages[page]!, after.content.pages[page]!]
  const place = { page }
  const ofPage = [...ofKind(expected, 'text', page), ...ofKind(expected, 'picture', page)]
  const due = { ...was, rotation: rotationDue(was, expected) }
  const crop = ofKind(expected, 'crop', page)[0]
  if (crop && !isClose(is.box, crop.effect.box))
    differ(`Page ${page} of the new file is not cropped as it should be.`, crop.edit, place)
  for (const part of crop
    ? (['rotation', 'label'] as const)
    : (['box', 'rotation', 'label'] as const))
    if (!same(due[part], is[part]))
      differ(`The new file has another ${part} of page ${page}.`, null, place)
  const pictures = comparePictures(before.pictures[page]!, after.pictures[page]!, page, ofPage)
  if (before.closely.has(page)) {
    const { changes, hasLostTags } = compareClosely(before, after, page, ofPage, drawn)
    if (drawn) compareEditedPictures(page, ofPage.filter(isOfPicture), drawn)
    return { changes: [...pictures, ...changes], hasLostTags }
  }
  if (!same(was.lines, is.lines))
    differ(`The new file has another text on page ${page}.`, null, place)
  return { changes: pictures, hasLostTags: false }
}

const ROUNDING_OF_A_PICTURE = 0.5
const isNear = (a: PdfRect, b: PdfRect) => distance(a, b) < ROUNDING_OF_A_PICTURE

function comparePictures(
  was: readonly PdfRect[],
  is: readonly PdfRect[],
  page: number,
  expected: readonly OfPage[],
): Change[] {
  const effects = expected.filter(isOfPicture)
  const removed = effects.map(({ effect }) => effect.before)
  const left = [...is]
  const take = (rect: PdfRect) => {
    const index = left.findIndex((each) => isNear(each, rect))
    return index < 0 ? undefined : left.splice(index, 1)[0]
  }
  const areKept = was.every((rect) => {
    const change = removed.findIndex((each) => each && same(each, rect))
    return change >= 0 ? removed.splice(change, 1) : take(rect)
  })
  const changes = effects.map(({ edit, effect }): Change => {
    const found = effect.after && take(effect.after)
    if (effect.after && !found)
      return differ(`Page ${page} of the new file does not have the new picture.`, edit, {
        page,
        rect: effect.after,
      })
    return {
      edit,
      before: effect.before && { page, rect: effect.before },
      after: found ? { page, rect: found } : null,
    }
  })
  if (!areKept || left.length)
    differ(`The new file has other pictures on page ${page}.`, onlyEditOf(expected), { page })
  return changes
}

function compareEditedPictures(
  page: number,
  expected: readonly Expected<'picture'>[],
  drawn: Drawn,
): void {
  for (const { edit, effect } of expected) {
    const [was, is] = [drawn.before.seen.get(effect), drawn.after.seen.get(effect)]
    if (!is) continue
    const place = { page, rect: effect.after! }
    if (!is.isSeen && was?.isSeen !== false)
      differ(
        `The picture would not be seen on page ${page}: something lies over it, or it has no color of its own. Lay it over the page with "layer": "aboveText".`,
        edit,
        place,
      )
    const coversMore = {
      aboveText: false,
      belowText: is.lettersUnderIt > 0,
      asBefore:
        !!was && (is.lettersUnderIt > was.lettersUnderIt || is.shapesUnderIt > was.shapesUnderIt),
    }
    if (coversMore[effect.layer ?? 'asBefore'])
      differ(
        `The picture would cover what is to stay over it on page ${page}. Pass "layer": "aboveText" when it may.`,
        edit,
        place,
      )
    if (was && hasOtherColors(was.colors, is.colors, effect.quarterTurns ?? 0))
      differ(
        `The picture on page ${page} would look otherwise at its new place, because a mask or an effect stays behind.`,
        edit,
        place,
      )
  }
}

function compareClosely(
  before: Look,
  after: Look,
  page: number,
  ofPage: readonly OfPage[],
  drawn: Drawn | undefined,
): { changes: Change[]; hasLostTags: boolean } {
  const [was, is] = [before.closely.get(page)!, after.closely.get(page)!]
  const expected = ofPage.filter(isOfText)
  const effects = expected.map(({ effect }) => effect)
  const { lost, replaced, added } = lettersOfEdits(was.letters, is.letters, effects)
  if (lost.length) {
    const letters = lost
      .map(({ text }) => text)
      .join('')
      .slice(0, 40)
      .toWellFormed()
    differ(
      cannotChange(page, `elsewhere on the page the letters "${letters}" are lost or move`, ofPage),
      onlyEditOf(ofPage),
      {
        page,
        rect: rounded(lost[0]!.rect),
      },
    )
  }
  const lettersOf = lettersOfEach(added, effects)
  if (!lettersOf)
    return differ(
      expected.length
        ? `Page ${page} of the new file does not show the new text.`
        : `The new file has another text on page ${page}.`,
      onlyEditOf(ofPage),
      { page },
    )
  const box = after.content.pages[page]!.box
  for (const { edit, effect } of expected) {
    const letters = lettersOf.get(effect)!
    const room = around([box, ...(replaced.get(effect) ?? []).map(({ rect }) => rect)])
    if (letters.some(({ rect }) => isCut(rect, room)))
      differ(`The new text runs over the edge of page ${page}.`, edit, {
        page,
        rect: areaOf(letters),
      })
  }
  for (const { edit, effect } of expected) {
    if (!standsInItsPlace(effect, lettersOf.get(effect)!, replaced.get(effect) ?? []))
      differ(
        cannotChange(page, 'the new text does not stand in the place of the old one', ofPage),
        edit,
        { page, rect: effect.replaces!.rect },
      )
  }
  for (const { edit, effect } of expected) {
    const letters = lettersOf.get(effect)!
    if (!hasItsSpaces(letters, effect.text))
      differ(
        `The new text on page ${page} loses a space between its words. Pass "newFont" to write the text in another font. If that loses it as well, leave this text as it is, and say the change in a comment.`,
        edit,
        { page, rect: areaOf(letters) },
      )
  }
  const gap = is.unreadable.find((rect) => !was.unreadable.some((other) => isAt(other, rect)))
  if (gap) {
    const itsText = expected.find(({ effect }) => {
      const letters = lettersOf.get(effect)!
      return letters.length && isWithin(gap, areaOf(letters))
    })
    differ(
      'The font of the text has no space, or another letter of the new text, that can be written again. Pass "newFont" to write the text in another font.',
      itsText?.edit ?? onlyEditOf(expected),
      { page, rect: rounded(gap) },
    )
  }
  const allReplaced = [...replaced.values()].flat()
  const areas = [...allReplaced, ...added].map(({ rect }) => withOverhang(rect))
  const [pageBefore, pageAfter] = [
    drawn?.before.withoutThem ?? was.picture,
    drawn?.after.withoutThem ?? is.picture,
  ]
  if (looksOtherwise(pageBefore, pageAfter, areas))
    differ(
      cannotChange(
        page,
        'elsewhere on the page a colour, a line or a picture becomes another one',
        ofPage,
      ),
      onlyEditOf(ofPage),
      { page },
    )
  const changes = expected.map(({ edit, effect }): Change => {
    const letters = lettersOf.get(effect)!
    return {
      edit,
      before: effect.replaces ? { page, rect: effect.replaces.rect } : null,
      after: letters.length ? { page, rect: areaOf(letters) } : null,
    }
  })
  const hadNoTags = ({ rect }: LetterOnPage) =>
    !!was.untagged?.letters.some((letter) => isWithin(letter, rect))
  const newWithoutTags = effects.flatMap((effect) =>
    (replaced.get(effect) ?? []).every(hadNoTags) ? lettersOf.get(effect)! : [],
  )
  return {
    changes,
    hasLostTags: hasLostTags(was.untagged, is.untagged, { newWithoutTags, allReplaced }),
  }
}

type TextWithoutTags = CloseLook['untagged']
export function hasLostTags(
  was: TextWithoutTags,
  is: TextWithoutTags,
  {
    newWithoutTags,
    allReplaced,
  }: Record<'newWithoutTags' | 'allReplaced', readonly LetterOnPage[]>,
): boolean {
  if (!was) return false
  const countBeside = (letters: readonly PdfRect[], named: readonly LetterOnPage[]) =>
    letters.filter((letter) => !named.some(({ rect }) => isWithin(letter, rect))).length
  if (!is || is.others > was.others) return true
  return countBeside(is.letters, newWithoutTags) > countBeside(was.letters, allReplaced)
}

export const shown = ({ kind, text }: { kind: string; text?: string }) =>
  text ? `the ${kind} "${text.slice(0, 40)}"` : `a ${kind}`

function compareAnnotations(was: PdfPage, is: PdfPage, expected: readonly Expected[]): Change[] {
  const { page } = was.place
  const deletions = ofKind(expected, 'deletion', page)
  const comments = ofKind(expected, 'comment', page)
  const moves = ofKind(expected, 'move', page)
  const additions = ofKind(expected, 'annotation', page)
  const editOf = new Map([
    ...deletions.flatMap(({ edit, effect }) =>
      effect.withAnswers.map((index): [number, number] => [index, edit]),
    ),
    ...deletions.map(({ edit, effect }): [number, number] => [effect.annotation, edit]),
  ])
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
    const move = moves.find(({ effect }) => effect.annotation === index)
    const isMoved = !!move && !!after.place && isNear(after.place.rect!, move.effect.rect)
    const due = {
      ...before,
      ...(isMoved && { place: after.place }),
      ...(comment && { text: comment.effect.text || undefined, date: after.date }),
      ...(parent !== undefined && { answerTo: parent }),
    }
    if (move && !isMoved)
      differ(`The stamp is not at its new place on page ${page}.`, move.edit, before.place)
    if (!isSameAnnotation(due, after))
      differ(
        `The new file has lost or changed ${shown(before)} on page ${page}.`,
        comment?.edit ?? onlyEditOf(deletions),
        before.place,
      )
    for (const { edit } of [comment, move].filter((each) => each !== undefined))
      changes.push({ edit, before: before.place, after: after.place as Place })
  }
  const isOnPage = ({ rect }: PagePlace) =>
    rect![0] < is.box[2] && rect![2] > is.box[0] && rect![1] < is.box[3] && rect![3] > is.box[1]
  const left = new Map(
    is.annotations.flatMap((each, index) => (index < kept.length ? [] : [[index, each]])),
  )
  const named = new Map<string, number>()
  for (const { edit, effect } of additions) {
    const { answers } = effect
    const parent = typeof answers === 'string' ? named.get(answers) : newIndexOf.get(answers!)
    const [index, found] =
      [...left].find(
        ([, { kind, text = '', answerTo, place }]) =>
          kind === effect.annotation &&
          sameWords(text, effect.text) &&
          answerTo === parent &&
          (!effect.rect || isNear(place.rect, effect.rect)),
      ) ?? []
    if (!found)
      return differ(
        `Page ${page} of the new file does not have the new ${effect.annotation}.`,
        edit,
        {
          page,
        },
      )
    if (!isOnPage(found.place))
      differ(`The new ${effect.annotation} is outside of page ${page}.`, edit, found.place)
    left.delete(index!)
    if (effect.name !== undefined) named.set(effect.name, index!)
    changes.push({ edit, before: null, after: found.place })
  }
  if (left.size)
    differ(
      `Page ${page} of the new file has an annotation that should not be there.`,
      onlyEditOf(deletions),
      { page },
    )
  return changes
}

const oneLineEnd = (text: string) => text.replace(/\r\n?/g, '\n')
const sameWords = (a: string, b: string) => oneLineEnd(a) === oneLineEnd(b)

export function isSameAnnotation(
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
  const due: Properties = Object.assign({}, was, ...expected.map(({ effect }) => effect.values))
  const names = new Set([...Object.keys(due), ...Object.keys(is)]) as Set<keyof Properties>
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
    allowed: 'what the file allows',
    hasTags: 'the accessibility tags',
    hasXfa: 'the older form of the kind XFA',
  } as const
  for (const [part, called] of Object.entries(parts))
    if (!same(before[part as keyof typeof parts], after[part as keyof typeof parts]))
      differ(`The new file has lost or changed ${called}.`, null)
}

const isUnlocked = (expected: readonly Expected[]) =>
  ofKind(expected, 'protection').some(({ effect }) => effect.protection === null)

export function compared(
  before: Look,
  after: Look,
  expected: readonly Expected[],
  pictures?: EditedPictures,
): Comparison {
  const [was, is] = [before.content, after.content]
  const [size] = ofKind(expected, 'size')
  if (size) return compareResized(was, is, size)
  const [sheets] = ofKind(expected, 'sheets')
  if (sheets) return compareSheets(was, is, sheets)
  const [parts] = ofKind(expected, 'parts')
  if (parts) return compareParts(was, is, parts)
  if (was.pages.length !== is.pages.length)
    differ(`The new file has ${is.pages.length} pages, and had ${was.pages.length}.`, null)
  if (!before.opensWithoutPassword && after.opensWithoutPassword && !isUnlocked(expected))
    differ('The new file opens without its password.', null)
  compareRest(was, is)
  const form = compareForm(before.widgets, after.widgets, expected)
  const properties = ofKind(expected, 'properties')
  const changes = [
    ...form.changes,
    ...compareOutside(was, is, expected),
    ...compareProperties(was.properties, is.properties, properties),
    ...ofKind(expected, 'crop').map(({ edit, effect: { page, box } }): Change => ({
      edit,
      before: { page, rect: was.pages[page]!.box },
      after: { page, rect: box },
    })),
  ]
  const pagesWithoutTags: PagePlace[] = []
  for (const [page, old] of was.pages.entries()) {
    const now = is.pages[page]!
    const [drawnBefore, drawnAfter] = [pictures?.before.get(page), pictures?.after.get(page)]
    const drawn = drawnBefore && drawnAfter && { before: drawnBefore, after: drawnAfter }
    const texts = comparePage(before, after, page, expected, drawn)
    changes.push(
      ...texts.changes,
      ...compareAnnotations(old, now, expected),
      ...compareLinks(old, now, expected),
    )
    if (texts.hasLostTags) pagesWithoutTags.push({ page })
  }
  const lost: Loss[] = [
    ...(pagesWithoutTags.length
      ? [{ what: 'tags' as const, reason: TAGS, places: pagesWithoutTags }]
      : []),
    ...form.lost,
  ]
  return { changes: changes.sort((a, b) => a.edit! - b.edit!), lost }
}

export const compare = (
  before: Look,
  after: Look,
  expected: readonly Expected[],
  pictures?: EditedPictures,
): Comparison => orProblem(() => compared(before, after, expected, pictures))

export function orProblem(comparison: () => Comparison): Comparison {
  try {
    return comparison()
  } catch (error) {
    if (!(error instanceof Difference)) throw error
    return { problem: error.problem, changes: [], lost: [] }
  }
}
