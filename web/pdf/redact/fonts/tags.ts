import { PDFDict, PDFName, PDFRawStream, type PDFDocument } from 'pdf-lib'
import { at, name } from '../../compose/objects'
import { changeNames } from './names-in-program'

export const TAG_OF_SUBSET = /^[A-Z]{6}(?=\+)/
const TAGS = /[A-Z]{6}(?=\+)/g
const TAG_IN_BYTES = /(?:\0?[A-Z]){6}\0?\+/
const NAMES = ['BaseFont', 'FontName']

const tagsIn = (dict: PDFDict): string[] =>
  NAMES.flatMap((key) => {
    const called = at(dict, key)
    return called instanceof PDFName ? (TAG_OF_SUBSET.exec(called.decodeText()) ?? []) : []
  })

const [LETTERS, LENGTH] = [26, 6]
const tagOf = (count: number): string =>
  Array.from({ length: LENGTH }, (_, place) =>
    String.fromCharCode(65 + (Math.floor(count / LETTERS ** (LENGTH - 1 - place)) % LETTERS)),
  ).join('')

/**
 * Each subset of a font has a tag of its own in front of its name (ISO 32000-2, 9.9.2). Programs work it out from the
 * letters that the text uses, and a guess at the text can be tried against it.
 */
export function* freeTags({ context }: PDFDocument): Generator<string, never> {
  const objects = context.enumerateIndirectObjects()
  const used = new Set(
    objects.flatMap(([, object]) => (object instanceof PDFDict ? tagsIn(object) : [])),
  )
  for (let count = 0; ; count++) if (!used.has(tagOf(count))) yield tagOf(count)
}

export function setTag(dict: PDFDict, tag: string): void {
  for (const key of NAMES) {
    const called = at(dict, key)
    if (called instanceof PDFName)
      dict.set(name(key), name(called.decodeText().replace(TAG_OF_SUBSET, tag)))
  }
}

export const setTagInProgram = (program: PDFRawStream, tag: string): boolean =>
  changeNames(
    program,
    (text) => text.replace(TAGS, tag),
    (table) => TAG_IN_BYTES.test(Buffer.from(table).toString('latin1')),
  )
