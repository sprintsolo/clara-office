import type { PDFDocument } from 'pdf-lib'
import { LeftoverError } from './area'
import { readAsPages } from './as-pages'
import { fold } from './folded'
import { withLettersOfFonts } from './letters-of-fonts'
import { shownOverPages, type Written } from './looks'
import { readContents } from './page-text'
import type { Letter, PageText } from './reading'
import { hasMiddleOf, type Rect } from './rects'

const asPage = (text: string, rect: Rect): PageText => {
  const letter: Letter = { said: text, rect, ink: rect, isReadable: true, isOver: true }
  return {
    letters: [letter],
    readings: [{ text, parts: [{ start: 0, end: text.length, letters: [letter] }] }],
  }
}

function asOver(look: PageText): PageText {
  for (const letter of look.letters) letter.isOver = true
  return look
}

const isWrittenAnew = (look: PageText | undefined, written: Written) => {
  const { text, rect, hasLook, isAlwaysDrawn } = written
  if (!hasLook) return true
  const letters = look?.letters.filter((letter) => hasMiddleOf(rect, letter.rect)) ?? []
  if (!letters.some(({ said }) => said.trim())) return true
  const said = fold(letters.map((letter) => letter.said).join(''))
  return isAlwaysDrawn && !said.letters.includes(fold(text).letters)
}

export async function readPages(
  bytes: Uint8Array,
  document: PDFDocument,
  wanted?: ReadonlySet<number>,
): Promise<PageText[]> {
  const readable = await withLettersOfFonts(bytes, document)
  const { drawings, texts } = shownOverPages(
    readable.document,
    (page) => !wanted || wanted.has(page),
  )
  const drawn = await readAsPages(
    readable.document,
    drawings.map(({ draw }) => draw),
  )
  const looks = new Map(drawings.map(({ page }, index) => [page, asOver(drawn[index]!)]))
  const pages = await readContents(readable.bytes, wanted)
  if (pages.length !== document.getPageCount())
    throw new LeftoverError(
      'The file is damaged, and programs count its pages in different ways',
      [],
    )
  return pages.map((page, index) => {
    const look = looks.get(index)
    const written = texts.filter((each) => each.page === index && isWrittenAnew(look, each))
    const all = [
      page,
      ...(look ? [look] : []),
      ...written.map(({ text, rect }) => asPage(text, rect)),
    ]
    return {
      letters: all.flatMap(({ letters }) => letters),
      readings: all.flatMap(({ readings }) => readings),
    }
  })
}
