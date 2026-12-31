import type {
  AnnotDeleteInput,
  DrawingInput,
  MarkupInput,
  MetadataInput,
  NoteReplyTarget,
  SavePdfRequest,
  TextEditInput,
  TextInsertInput,
} from '../../../../apps/pdf/src/shared/ipc'
import { OP_DOCS } from '../../../../apps/pdf/src/shared/op-docs'
import { editByName, insertByName, OFFERED_FONTS } from '../../../apps/pdf-font-choice'
import type {
  Edit,
  PdfAnnotation,
  PdfContent,
  PdfPage,
  PdfRect,
  PdfTarget,
  Place,
  SavedAnnotation,
  Supported,
} from '../contract'
import { WrongPlace } from '../editing'
import {
  exactly,
  either,
  flag,
  integer,
  like,
  list,
  number,
  object,
  oneOf,
  text,
  word,
} from '../fields'
import { both, own, place, possibleEdits, type Fields, type Rule } from '../rules'
import { ofKind, type Effect, type Expected } from './effect'

export type Request = Partial<Omit<SavePdfRequest, 'path'>>
type PdfRule<Given = Edit> = Omit<Rule, 'problem'> & {
  problem?(edit: Given): string | false | undefined
  /** GenOffice writes the content of the page again, and can harm what no edit names. */
  rewritesPage?: true
  /** The owner of a locked file can forbid it apart from other changes. */
  annotates?: true
  placesOf(edit: Given): Place[]
  /** Throws a WrongPlace when the file does not have what the edit names. */
  effectOf(edit: Given, file: PdfContent, earlier: readonly Expected[]): Effect
  requestOf(edit: Given, file: PdfContent): Request
}

const LONGEST_SIDE_OF_A_PAGE = 14_400
const LARGEST_FONT = 1_000
const THICKEST_LINE = 1_000
const LAST_FOUR_DIGIT_YEAR = Date.UTC(9999, 0)

const page = place('page')
const coordinate = number(-LONGEST_SIDE_OF_A_PAGE, LONGEST_SIDE_OF_A_PAGE)
const point = exactly(2, coordinate)
const rect = exactly(4, coordinate)
const share = exactly(3, number(0, 1))
const color = exactly(3, integer(0, 255))
const fontSize = number(0.1, LARGEST_FONT)
const width = number(0, THICKEST_LINE)
const MARKED = ['highlight', 'underline', 'squiggly', 'strikeout']
const COMMENTS = ['note', ...MARKED]
const ANNOTATIONS = [
  ...COMMENTS,
  ...['line', 'square', 'circle', 'polygon', 'caret', 'ink', 'stamp'],
]
const annotation = (kinds: readonly string[]) =>
  object(
    { pageIndex: page, objNum: place('annotation'), type: oneOf(kinds), rect, contents: text },
    { quadPoints: list(coordinate) },
  )

const rule = <Given>(
  required: Fields,
  optional: Fields,
  how: Omit<PdfRule<Edit & Given>, 'shape'>,
): PdfRule => ({
  shape: object({ op: text, ...required }, optional),
  ...(how as unknown as Omit<PdfRule, 'shape'>),
})

function pageOf(file: PdfContent, index: unknown): PdfPage {
  const found = Number.isInteger(index) && file.pages[index as number]
  if (found) return found
  const last = file.pages.length - 1
  throw new WrongPlace(`The file has no page ${JSON.stringify(index)}: its pages are 0 to ${last}.`)
}

const isTurnedOver = ([left, bottom, right, top]: PdfRect) => left > right || bottom > top
const WRONG_WAY = 'a "rect" is left, bottom, right, top, with the smaller number first.'

function assertOnPage({ place, box }: PdfPage, points: readonly (readonly number[])[]): void {
  const [left, bottom, right, top] = box
  const isRight = Math.min(...points.map(([x]) => x!)) > right
  const isLeft = Math.max(...points.map(([x]) => x!)) < left
  const isAbove = Math.min(...points.map(([, y]) => y!)) > top
  const isBelow = Math.max(...points.map(([, y]) => y!)) < bottom
  if (isRight || isLeft || isAbove || isBelow)
    throw new WrongPlace(`This is outside of page ${place.page}, which is ${box.join(', ')}.`)
}

const inPairs = (numbers: readonly number[]): number[][] =>
  Array.from({ length: numbers.length / 2 }, (_, index) => numbers.slice(index * 2, index * 2 + 2))

const isClose = (a: PdfRect, b: PdfRect) => a.every((side, index) => Math.abs(side - b[index]!) < 1)

function indexOf(file: PdfContent, named: SavedAnnotation): number {
  const { annotations } = pageOf(file, named.pageIndex)
  const index = annotations.findIndex(
    ({ annot }) =>
      annot?.objNum === named.objNum &&
      annot.type === named.type &&
      annot.contents === named.contents &&
      isClose(annot.rect, named.rect),
  )
  if (index >= 0) return index
  throw new WrongPlace(
    `Page ${named.pageIndex} has no such ${named.type}. Pass the "annot" that \`read\` gives for this file.`,
  )
}

/** GenOffice deletes first and changes last, and finds an annotation by what it was before. */
function assertFree(
  page: number,
  index: number,
  earlier: readonly Expected[],
  { isDeletion = false } = {},
): void {
  const isIn = ({ effect }: Expected) =>
    (effect.kind === 'deletion' && !isDeletion && effect.withAnswers.includes(index)) ||
    (effect.kind === 'comment' && effect.annotation === index) ||
    (isDeletion && effect.kind === 'annotation' && effect.answers === index)
  const other = earlier.find(
    (each) => 'page' in each.effect && each.effect.page === page && isIn(each),
  )
  if (other)
    throw new WrongPlace(
      `Edit ${other.edit} already ${other.effect.kind === 'deletion' ? 'deletes' : 'changes or answers'} this annotation.`,
      other.edit,
    )
}

function withAnswers(annotations: readonly PdfAnnotation[], first: number): number[] {
  const all = new Set([first])
  for (const index of all)
    annotations.forEach(({ answerTo }, answer) => answerTo === index && all.add(answer))
  return [...all]
}

const placeOf = ({ pageIndex, rect }: { pageIndex: number; rect?: PdfRect }): Place => ({
  page: pageIndex,
  ...(rect && { rect }),
})

/** A PDF keeps an address in ASCII, and ends it at a bracket without its other half. */
function addressOf(url: string): string | undefined {
  if (!URL.canParse(url)) return
  return new URL(url).href.replace(/[()\\]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`)
}

type Markup = { markup: MarkupInput }
type Note = Omit<Extract<DrawingInput, { kind: 'note' }>, 'replyToSaved'> & {
  replyToSaved?: SavedAnnotation
}
type Drawing = { drawing: Exclude<DrawingInput, { kind: 'note' | 'image' }> | Note }
type Saved = { annot: SavedAnnotation }

const drawn = (kind: string, required: Fields, optional: Fields = {}) =>
  object({ kind: oneOf([kind]), pageIndex: page, ...required }, optional)
const DRAWINGS = [
  drawn('ink', { color: share, width, paths: list(list(coordinate, 4), 1) }),
  drawn('rect', { color: share, width, rect }),
  drawn('ellipse', { color: share, width, rect }),
  drawn('line', { color: share, width, from: point, to: point }),
  drawn('arrow', { color: share, width, from: point, to: point }),
  drawn('polygon', { color: share, width, vertices: list(point, 3) }),
  drawn('caret', { color: share, point }),
  drawn('measure', {
    ...{ color: share, width, from: point, to: point },
    label: like('^[\\s\\S]{1,64}$'),
  }),
  drawn('link', { rect }, { url: word, destPage: place('pageNumber') }),
  drawn(
    'note',
    { color: share, at: point, contents: text },
    {
      author: word,
      createdMs: integer(0, LAST_FOUR_DIGIT_YEAR),
      localId: word,
      replyToLocalId: word,
      replyToSaved: annotation(COMMENTS),
    },
  ),
]
const KIND_IN_FILE: Readonly<Record<string, string>> = {
  rect: 'square',
  ellipse: 'circle',
  arrow: 'line',
  measure: 'line',
}

function pointsOf(drawing: Drawing['drawing']): readonly (readonly number[])[] {
  switch (drawing.kind) {
    case 'ink':
      return drawing.paths.flatMap(inPairs)
    case 'polygon':
      return drawing.vertices
    case 'caret':
      return [drawing.point]
    case 'note':
      return [drawing.at]
    case 'line':
    case 'arrow':
    case 'measure':
      return [drawing.from, drawing.to]
    default:
      return inPairs(drawing.rect)
  }
}

const SAME_BYTE_IN_WINANSI = /^[ -~\u00a0-\u00ff]*$/

function wrongDrawing({ drawing }: Drawing): string | false | undefined {
  if (drawing.kind === 'measure' && !SAME_BYTE_IN_WINANSI.test(drawing.label))
    return 'the "label" of a measure takes Latin letters only. Write another language in a note.'
  if ('rect' in drawing && isTurnedOver(drawing.rect)) return WRONG_WAY
  if (drawing.kind === 'ink' && drawing.paths.some((path) => path.length % 2))
    return 'each of "paths" has an x and a y for every point.'
  if (drawing.kind === 'link') {
    if ((drawing.url === undefined) === (drawing.destPage === undefined))
      return 'pass "url" or "destPage", and not both.'
    if (drawing.url !== undefined && !addressOf(drawing.url))
      return '"url" must be a whole address, such as https://example.com.'
  }
  if (drawing.kind === 'note') return both(drawing, 'replyToSaved', 'replyToLocalId')
}

function targetOfLink(
  { url, destPage }: Extract<DrawingInput, { kind: 'link' }>,
  file: PdfContent,
): PdfTarget {
  if (url !== undefined) return addressOf(url)!
  if (Number.isInteger(destPage) && file.pages[destPage! - 1]) return { page: destPage! - 1 }
  throw new WrongPlace(
    `The file has no page ${JSON.stringify(destPage)} for "destPage", which counts from 1 to ${file.pages.length}.`,
  )
}

const identityOf = ({ objNum, type, rect, quadPoints, contents }: SavedAnnotation) => ({
  objNum,
  subtype: type as AnnotDeleteInput['subtype'],
  rect: [...rect] as [number, number, number, number],
  ...(quadPoints && { quadPoints: [...quadPoints] }),
  contents,
})

const commentOf = (annot: SavedAnnotation) => identityOf(annot) as NoteReplyTarget

function answeredBy(note: Note, file: PdfContent, earlier: readonly Expected[]) {
  const { pageIndex, replyToSaved, replyToLocalId } = note
  if (replyToSaved) {
    if (replyToSaved.pageIndex !== pageIndex)
      throw new WrongPlace('An answer goes on the page of the comment that it answers.')
    const index = indexOf(file, replyToSaved)
    assertFree(pageIndex, index, earlier)
    return index
  }
  if (replyToLocalId === undefined) return
  const isNamed = ofKind(earlier, 'annotation', pageIndex).some(
    ({ effect }) => effect.name === replyToLocalId,
  )
  if (isNamed) return replyToLocalId
  throw new WrongPlace(
    `No earlier edit adds a note to page ${pageIndex} with "localId" "${replyToLocalId}".`,
  )
}

function effectOfNote(note: Note, file: PdfContent, earlier: readonly Expected[]): Effect {
  const { pageIndex, localId, contents } = note
  const twin =
    localId !== undefined &&
    ofKind(earlier, 'annotation').find(({ effect }) => effect.name === localId)
  if (twin) throw new WrongPlace(`Edit ${twin.edit} has this "localId" as well.`, twin.edit)
  const answers = answeredBy(note, file, earlier)
  return {
    kind: 'annotation',
    page: pageIndex,
    annotation: 'note',
    text: contents,
    ...(localId !== undefined && { name: localId }),
    ...(answers !== undefined && { answers }),
  }
}

function asGenOfficeTakesIt(drawing: Drawing['drawing']): DrawingInput {
  if (drawing.kind === 'note') {
    const { replyToSaved, ...note } = drawing
    return { ...note, ...(replyToSaved && { replyToSaved: commentOf(replyToSaved) }) }
  }
  const isAddress = drawing.kind === 'link' && drawing.url !== undefined
  return isAddress ? { ...drawing, url: addressOf(drawing.url!) } : drawing
}

export const PROPERTIES = ['title', 'author', 'subject', 'keywords'] as const
const FONT_FOR_KOREAN =
  'Korean letters are in Clara Sans KR, which has one weight and no italic, and new text is in one font.'
const TEXT_DOES_NOT_FLOW =
  'The other text of the page stays where it is, also when the new text is longer. "newText" has \\n where a new line starts.'

function wrongTextEdit({ input }: { input: TextEditInput }): string | false {
  if (isTurnedOver(input.rect)) return WRONG_WAY
  const { translate, newText, styleRuns = [] } = input
  const ends = [0, ...styleRuns.flatMap(({ start, end }) => [start, end]), newText.length]
  if (ends.some((end, index) => end > (ends[index + 1] ?? end)))
    return '"styleRuns" are pieces of "newText", in its order, that do not overlap.'
  const looks = ['newFontSize', 'newColor', 'newFont', 'newBold', 'newItalic', 'styleRuns'] as const
  const look = translate && looks.find((name) => input[name] !== undefined)
  return !!look && `"${look}" does not go with "translate", which moves the text as it is.`
}

const definedIn = (metadata: MetadataInput): MetadataInput =>
  Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== undefined))

const font = oneOf(OFFERED_FONTS)
const looks = {
  color,
  font,
  size: fontSize,
  bold: flag,
  italic: flag,
}

const PDF_EDITS: Readonly<Record<string, PdfRule>> = {
  putTextEdit: rule<{ input: TextEditInput }>(
    {
      input: object(
        { pageIndex: page, rect, oldText: word, newText: text, fontSize: number(0) },
        {
          newFontSize: fontSize,
          newColor: color,
          newFont: font,
          newBold: flag,
          newItalic: flag,
          styleRuns: list(object({ start: integer(0), end: integer(1) }, looks), 1),
          translate: point,
        },
      ),
    },
    {},
    {
      rewritesPage: true,
      limits: `${TEXT_DOES_NOT_FLOW} ${FONT_FOR_KOREAN}`,
      problem: wrongTextEdit,
      placesOf: ({ input }) => [placeOf(input)],
      effectOf({ input }, file) {
        const { pageIndex, rect, oldText, newText, translate = [0, 0] } = input
        pageOf(file, pageIndex)
        const [left, bottom] = rect
        const [x, y] = translate
        return {
          kind: 'text',
          page: pageIndex,
          text: newText,
          near: [left + x, bottom + y],
          replaces: { rect, text: oldText },
        }
      },
      requestOf: ({ input }) => ({ textEdits: [editByName(input)] }),
    },
  ),
  addTextInsert: rule<{ input: TextInsertInput }>(
    {
      input: object(
        { pageIndex: page, origin: point, text: word, fontSize, color },
        {
          font,
          bold: flag,
          italic: flag,
          lineLeading: number(0),
          lineXOffsets: list(coordinate),
          rotate: oneOf([0, 90, 180, 270]),
          invisible: flag,
        },
      ),
    },
    {},
    {
      rewritesPage: true,
      limits:
        '"origin" is where the first line starts, on the line that its letters stand on. "text" has \\n where a new line starts. The text stands upright on a page that is turned. ' +
        FONT_FOR_KOREAN,
      placesOf: ({ input }) => [placeOf(input)],
      effectOf({ input }, file) {
        assertOnPage(pageOf(file, input.pageIndex), [input.origin])
        return { kind: 'text', page: input.pageIndex, text: input.text, near: input.origin }
      },
      requestOf: ({ input }, file) => ({
        textInserts: [
          insertByName({ ...input, rotate: input.rotate ?? file.pages[input.pageIndex]!.rotation }),
        ],
      }),
    },
  ),
  addMarkup: rule<Markup>(
    {
      markup: object({
        pageIndex: page,
        type: oneOf(MARKED),
        color: share,
        quads: list(exactly(8, coordinate), 1),
      }),
    },
    {},
    {
      limits:
        'Each of "quads" is a piece of a line: left, top, right, top, left, bottom, right, bottom.',
      annotates: true,
      placesOf: ({ markup }) => [placeOf({ pageIndex: markup.pageIndex })],
      effectOf({ markup: { pageIndex, quads, type } }, file) {
        assertOnPage(pageOf(file, pageIndex), quads.flatMap(inPairs))
        return { kind: 'annotation', page: pageIndex, annotation: type, text: '' }
      },
      requestOf: ({ markup }) => ({ markups: [markup] }),
    },
  ),
  addDrawing: rule<Drawing>(
    { drawing: either(...DRAWINGS) },
    {},
    {
      limits:
        'The "label" of a measure has Latin letters only. "destPage" of a link counts from 1, as in GenOffice.',
      problem: wrongDrawing,
      annotates: true,
      placesOf: ({ drawing }) => [
        placeOf({
          pageIndex: drawing.pageIndex,
          ...('rect' in drawing && { rect: drawing.rect }),
        }),
      ],
      effectOf({ drawing }, file, earlier) {
        const { kind, pageIndex } = drawing
        assertOnPage(pageOf(file, pageIndex), pointsOf(drawing))
        if (kind === 'link') return { kind, page: pageIndex, target: targetOfLink(drawing, file) }
        if (kind === 'note') return effectOfNote(drawing, file, earlier)
        return {
          kind: 'annotation',
          page: pageIndex,
          annotation: KIND_IN_FILE[kind] ?? kind,
          text: kind === 'measure' ? drawing.label : '',
        }
      },
      requestOf: ({ drawing }) => ({ drawings: [asGenOfficeTakesIt(drawing)] }),
    },
  ),
  deleteSavedAnnot: rule<Saved>(
    { annot: annotation(ANNOTATIONS) },
    {},
    {
      limits: 'The answers to a comment go with it.',
      annotates: true,
      placesOf: ({ annot }) => [placeOf(annot)],
      effectOf({ annot }, file, earlier) {
        const annotation = indexOf(file, annot)
        const all = withAnswers(pageOf(file, annot.pageIndex).annotations, annotation)
        for (const index of all) assertFree(annot.pageIndex, index, earlier, { isDeletion: true })
        const twin = ofKind(earlier, 'deletion', annot.pageIndex).find(
          ({ effect }) => effect.annotation === annotation,
        )
        if (twin)
          throw new WrongPlace(`Edit ${twin.edit} already deletes this annotation.`, twin.edit)
        return { kind: 'deletion', page: annot.pageIndex, annotation, withAnswers: all }
      },
      requestOf({ annot }, file) {
        const { annotations } = pageOf(file, annot.pageIndex)
        const all = withAnswers(annotations, indexOf(file, annot))
        return {
          annotDeletes: all.flatMap((index) => {
            const saved = annotations[index]!.annot
            return saved ? { pageIndex: annot.pageIndex, ...identityOf(saved) } : []
          }),
        }
      },
    },
  ),
  editSavedNote: rule<Saved & { contents: string }>(
    { annot: annotation(COMMENTS), contents: text },
    {},
    {
      annotates: true,
      placesOf: ({ annot }) => [placeOf(annot)],
      effectOf({ annot, contents }, file, earlier) {
        const annotation = indexOf(file, annot)
        assertFree(annot.pageIndex, annotation, earlier)
        return { kind: 'comment', page: annot.pageIndex, annotation, text: contents }
      },
      requestOf({ annot, contents }) {
        const { contents: oldContents, ...identity } = commentOf(annot)
        return {
          noteEdits: [{ ...identity, pageIndex: annot.pageIndex, oldContents, contents }],
        }
      },
    },
  ),
  setMetadata: rule<{ metadata: MetadataInput }>(
    { metadata: object({}, Object.fromEntries(PROPERTIES.map((name) => [name, text]))) },
    {},
    {
      limits: 'An empty text clears a property.',
      problem: ({ metadata }) =>
        !Object.keys(definedIn(metadata)).length && 'name at least one property.',
      placesOf: ({ metadata }) =>
        PROPERTIES.filter((name) => metadata[name] !== undefined).map((property) => ({ property })),
      effectOf: ({ metadata }) => ({ kind: 'properties', values: definedIn(metadata) }),
      requestOf: ({ metadata }) => ({ metadata: definedIn(metadata) }),
    },
  ),
}

const UNSAVED = 'It changes an edit that is not saved yet. Pass the edit as it is meant to be.'
const LATER = 'This version does not edit forms, pictures and pages.'
const ON_UNSAVED = new Set([
  ...['removeMarkup', 'removeDrawing', 'setNoteContents', 'moveDrawing', 'setDrawingRect'],
  ...['removeTextEdit', 'removeTextInsert', 'patchTextInsert', 'setImageEditRect'],
  ...['bakeImageEdit', 'patchImageEdit', 'removeImageEdit', 'patchFormField', 'removeFormField'],
])
const reasonAgainst = (op: string) => (ON_UNSAVED.has(op) ? UNSAVED : LATER)

export const ruleOf = (edit: Edit) => own(PDF_EDITS, edit?.op)
export function whyNotSupported(edit: Edit): string | undefined {
  if (ruleOf(edit)) return
  const isKnown = typeof edit?.op === 'string' && Object.hasOwn(OP_DOCS, edit.op)
  return `"${edit?.op}" is not supported in a PDF. ${isKnown ? reasonAgainst(edit.op) : 'GenOffice has no such edit.'}`
}

const usageWithoutAdviceOnTools = (op: string) => OP_DOCS[op]!.sig.split(' — ')[0]!

export const pdfEdits = (): Supported[] => {
  const names = Object.keys(OP_DOCS)
  const reasons = Object.fromEntries(names.map((op) => [op, reasonAgainst(op)]))
  return possibleEdits(names, PDF_EDITS, reasons, usageWithoutAdviceOnTools)
}
