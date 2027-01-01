import {
  chainPdfium,
  loadPdfium,
  withDocument,
  type Pdfium as PdfiumOfGenOffice,
} from '../../../apps/pdf/src/main/text-edit'
import { FROM_THE_RIGHT } from '../letters-of-page'
import { LeftoverError } from './area'
import { closedUp } from './closed-up'
import { hasInk, type Letter, type PageText, type Reading } from './reading'
import type { Rect } from './rects'
import { readingsOf } from './text-bytes'

export type Pdfium = PdfiumOfGenOffice & {
  _FPDFText_GetCharBox(
    text: number,
    index: number,
    left: number,
    right: number,
    bottom: number,
    top: number,
  ): number
  _FPDFText_GetUnicode(text: number, index: number): number
  _FPDFText_IsHyphen(text: number, index: number): number
  _FPDFText_HasUnicodeMapError(text: number, index: number): number
  _FPDFTextObj_GetFont(object: number): number
  _FPDFText_GetCharAngle(text: number, index: number): number
  _FPDFPageObj_CountMarks(object: number): number
  _FPDFPageObj_GetMark(object: number, index: number): number
  _FPDFPageObjMark_RemoveParam(object: number, mark: number, key: number): number
  _FPDFPageObjMark_GetParamBlobValue(
    mark: number,
    key: number,
    into: number,
    bytes: number,
    length: number,
  ): number
}
const [TEXT, FORM] = [1, 5]
const DOUBLE = 8
const KEY = new TextEncoder().encode('ActualText\0')
const [HIGHEST_LETTER, NO_LETTER] = [0x10ffff, 0xfffd]
const SAYS_NOTHING = /[\p{Co}\p{Cc}]/u
const NOTHING: PageText = { letters: [], readings: [] }

function textUnder(m: Pdfium, mark: number, key: number, room: number): string | undefined {
  if (!m._FPDFPageObjMark_GetParamBlobValue(mark, key, 0, 0, room)) return undefined
  const bytes = m.HEAP32[room >> 2]!
  const start = m._malloc(bytes)
  try {
    m._FPDFPageObjMark_GetParamBlobValue(mark, key, start, bytes, room)
    return readingsOf(m.HEAPU8.slice(start, start + bytes))[0]
  } finally {
    m._free(start)
  }
}

type Spoken = { text: string }

function* textObjectsOf(m: Pdfium, page: number): Generator<number> {
  const forms: number[] = []
  const sort = function* (object: number) {
    const type = m._FPDFPageObj_GetType(object)
    if (type === TEXT) yield object
    if (type === FORM) forms.push(object)
  }
  for (let index = 0; index < m._FPDFPage_CountObjects(page); index++)
    yield* sort(m._FPDFPage_GetObject(page, index))
  while (forms.length > 0) {
    const form = forms.pop()!
    for (let index = 0; index < m._FPDFFormObj_CountObjects(form); index++)
      yield* sort(m._FPDFFormObj_GetObject(form, index))
  }
}

/** PDFium gives these texts in place of the letters, so they are taken out before it reads the letters. */
function takeSpoken(m: Pdfium, page: number, key: number, room: number) {
  const byMark = new Map<number, Spoken | undefined>()
  const byObject = new Map<number, Spoken>()
  const marks: { object: number; mark: number }[] = []
  for (const object of textObjectsOf(m, page))
    for (let index = 0; index < m._FPDFPageObj_CountMarks(object); index++) {
      const mark = m._FPDFPageObj_GetMark(object, index)
      if (!byMark.has(mark)) {
        const text = textUnder(m, mark, key, room)
        byMark.set(mark, text === undefined ? undefined : { text })
      }
      const spoken = byMark.get(mark)
      if (!spoken) continue
      byObject.set(object, spoken)
      marks.push({ object, mark })
    }
  for (const { object, mark } of marks) m._FPDFPageObjMark_RemoveParam(object, mark, key)
  return byObject
}

export const INVISIBLE = 3
const QUARTER = Math.PI / 2
const NEARLY = 0.01
function axisAcrossLinesOf(
  m: Pdfium,
  words: number,
  index: number,
  object: number,
): 0 | 1 | undefined {
  if (m._FPDFTextObj_GetTextRenderMode(object) === INVISIBLE) return undefined
  const turns = m._FPDFText_GetCharAngle(words, index) / QUARTER
  if (Math.abs(turns - Math.round(turns)) > NEARLY) return undefined
  return Math.round(turns) % 2 ? 0 : 1
}

export function signAt(m: Pdfium, words: number, index: number) {
  const code = m._FPDFText_GetUnicode(words, index) >>> 0
  const isLetter = code > 0 && code <= HIGHEST_LETTER && (code & 0xfffe) !== 0xfffe
  return { said: String.fromCodePoint(isLetter ? code : NO_LETTER), isLetter }
}

export function boxesAt(
  m: Pdfium,
  words: number,
  index: number,
  room: number,
): { rect: Rect; ink: Rect } | undefined {
  if (!m._FPDFText_GetLooseCharBox(words, index, room)) return undefined
  const [left, top, right, bottom] = m.HEAPF32.subarray(room >> 2, (room >> 2) + 4)
  const rect = [left!, bottom!, right!, top!] as const
  const sides = [room, room + DOUBLE, room + 2 * DOUBLE, room + 3 * DOUBLE] as const
  m._FPDFText_GetCharBox(words, index, ...sides)
  const [inkLeft, inkRight, inkBottom, inkTop] = sides.map((side) => m.HEAPF64[side / DOUBLE]!)
  return { rect, ink: [inkLeft!, inkBottom!, inkRight!, inkTop!] }
}

export function originAt(
  m: Pdfium,
  words: number,
  index: number,
  room: number,
): readonly [x: number, y: number] {
  m._FPDFText_GetCharOrigin(words, index, room, room + DOUBLE)
  return [m.HEAPF64[room / DOUBLE]!, m.HEAPF64[room / DOUBLE + 1]!]
}

type Piece = { said: string; letter?: Letter; spoken?: Spoken; font?: number }

function withLettersPutRight(pieces: readonly Piece[]): Piece[] {
  const counts = new Map<Spoken, number>()
  for (const { spoken } of pieces) if (spoken) counts.set(spoken, (counts.get(spoken) ?? 0) + 1)
  return pieces.map((piece) => {
    const { letter, spoken } = piece
    if (!letter || !spoken || counts.get(spoken) !== 1 || !spoken.text.trim()) return piece
    const said = spoken.text
    return { said, letter: { ...letter, said, isReadable: true } }
  })
}

function withUnnamedSpaces(pieces: readonly Piece[]): Piece[] {
  const drawn = new Set(pieces.map(({ letter, font }) => letter && hasInk(letter) && font))
  const isSpace = ({ letter, font }: Piece) =>
    letter && !letter.isReadable && !hasInk(letter) && drawn.has(font)
  return pieces.map((piece) => (isSpace(piece) ? { said: ' ' } : piece))
}

function* piecesOf(
  m: Pdfium,
  words: number,
  spokenFor: ReadonlyMap<number, Spoken>,
  room: number,
): Generator<Piece> {
  const count = m._FPDFText_CountChars(words)
  for (let index = 0; index < count; index++) {
    if (m._FPDFText_IsHyphen(words, index) === 1) {
      yield { said: '-\n' }
      continue
    }
    const { said, isLetter } = signAt(m, words, index)
    const boxes = said.trim() ? boxesAt(m, words, index, room) : undefined
    if (!boxes) {
      yield { said }
      continue
    }
    const isReadable =
      isLetter && !SAYS_NOTHING.test(said) && m._FPDFText_HasUnicodeMapError(words, index) !== 1
    const drawn = { said, ...boxes, isReadable }
    const [x, y] = originAt(m, words, index, room)
    const object = m._FPDFText_GetTextObject(words, index)
    const axisAcrossLines = axisAcrossLinesOf(m, words, index, object)
    const ink = hasInk(drawn) ? drawn.ink : ([x, y, x, y] as const)
    const letter = { ...drawn, ink, axisAcrossLines }
    yield { said, letter, spoken: spokenFor.get(object), font: m._FPDFTextObj_GetFont(object) }
  }
}

/**
 * PDFium turns a line from the right around letter by letter, and so also the letters that are drawn as one. It does
 * not turn those of a sign that Unicode has for both, and does not tell which of the two it was.
 */
function withJoinedTurned(pieces: readonly Piece[]): Piece[] | undefined {
  const groups: Piece[][] = []
  for (const piece of pieces) {
    const last = groups.at(-1)?.at(-1)
    const isJoined =
      FROM_THE_RIGHT.test(piece.said) &&
      last?.letter?.rect.every((side, index) => side === piece.letter?.rect[index])
    if (isJoined) groups.at(-1)!.push(piece)
    else groups.push([piece])
  }
  if (groups.length === pieces.length) return undefined
  return groups.flatMap((group) => group.reverse())
}

const MUCH_SMALLER = 0.8
/** PDFium reads the raised sign of a footnote as the last letter of the word before it. */
function withRaisedApart(pieces: readonly Piece[]): Piece[] | undefined {
  const heightOf = ({ rect, axisAcrossLines: axis = 1 }: Letter) => rect[axis + 2]! - rect[axis]
  const parted = pieces.flatMap((piece, index): Piece[] => {
    const [letter, last] = [piece.letter, pieces[index - 1]?.letter]
    const isRaised = letter && last && heightOf(letter) < MUCH_SMALLER * heightOf(last)
    return isRaised ? [{ said: ' ' }, piece] : [piece]
  })
  return parted.length > pieces.length ? parted : undefined
}

function byLetters(pieces: readonly Piece[]): Reading {
  const parts: Reading['parts'][number][] = []
  let text = ''
  for (const { said, letter } of pieces) {
    const start = text.length
    text += said
    if (letter) parts.push({ start, end: text.length, letters: [letter] })
  }
  return { text, parts }
}

function asSpoken(pieces: readonly Piece[]): Reading {
  const parts: Reading['parts'][number][] = []
  const lettersOf = new Map<Spoken, Letter[]>()
  let text = ''
  let gap = ''
  for (const { said, letter, spoken } of pieces) {
    if (!letter) {
      gap += said
      continue
    }
    const known = spoken && lettersOf.get(spoken)
    if (known) known.push(letter)
    else {
      text += gap
      const start = text.length
      const letters = [letter]
      if (spoken) lettersOf.set(spoken, letters)
      text += spoken ? spoken.text : said
      parts.push({ start, end: text.length, letters, isSpoken: !!spoken })
    }
    gap = ''
  }
  return { text, parts }
}

function readPage(m: Pdfium, page: number, key: number, room: number): PageText {
  const spokenFor = takeSpoken(m, page, key, room)
  const words = m._FPDFText_LoadPage(page)
  if (!words) return NOTHING
  const pieces = withUnnamedSpaces(withLettersPutRight([...piecesOf(m, words, spokenFor, room)]))
  m._FPDFText_ClosePage(words)
  const readings = [byLetters(pieces)]
  if (pieces.some(({ spoken }) => spoken)) readings.push(asSpoken(pieces))
  const turned = withJoinedTurned(pieces)
  if (turned) readings.push(byLetters(turned))
  const parted = withRaisedApart(pieces)
  if (parted) readings.push(byLetters(parted))
  const closed = closedUp(pieces)
  if (closed) readings.push(closed)
  return { letters: pieces.flatMap(({ letter }) => letter ?? []), readings }
}

type ReadPage<T> = (m: Pdfium, page: number, key: number, room: number) => T

export const readDrawnLetters =
  <T>(read: (m: Pdfium, words: number, room: number) => T): ReadPage<T | undefined> =>
  (m, page, key, room) => {
    takeSpoken(m, page, key, room)
    const words = m._FPDFText_LoadPage(page)
    if (!words) return undefined
    const answer = read(m, words, room)
    m._FPDFText_ClosePage(words)
    return answer
  }

export function readPagesWith<T, N>(
  bytes: Uint8Array,
  read: ReadPage<T>,
  isWanted: (page: number) => boolean,
  nothing: N,
): Promise<(T | N)[]> {
  return chainPdfium(async () => {
    const m = (await loadPdfium()) as Pdfium
    return withDocument(m, bytes, async (document) => {
      const room = m._malloc(4 * DOUBLE + KEY.length)
      const key = room + 4 * DOUBLE
      m.HEAPU8.set(KEY, key)
      try {
        return Array.from({ length: m._FPDF_GetPageCount(document) }, (_, index) => {
          if (!isWanted(index)) return nothing
          const page = m._FPDF_LoadPage(document, index)
          if (!page) throw new LeftoverError(`Page ${index} cannot be read`, [{ page: index }])
          const answer = read(m, page, key, room)
          m._FPDF_ClosePage(page)
          return answer
        })
      } finally {
        m._free(room)
      }
    })
  })
}

export const readContents = (
  bytes: Uint8Array,
  wanted?: ReadonlySet<number>,
): Promise<PageText[]> =>
  readPagesWith(bytes, readPage, (page) => !wanted || wanted.has(page), NOTHING)
