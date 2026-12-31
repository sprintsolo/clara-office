import { PDFDict, PDFName, PDFNumber, type PDFDocument, type PDFObject } from 'pdf-lib'
import { at, dictAt, entriesOf, isText, name, type Text } from './objects'

/** What a page is called, such as `iv` or `A-3` (ISO 32000-2, 12.4.2). */
export type Label = { style?: PDFName; prefix?: Text; number: number }

const numberOf = (object: PDFObject | undefined, otherwise: number) =>
  object instanceof PDFNumber ? object.asNumber() : otherwise

/** The labels of all pages, when the file has any. */
export function labelsOf({ catalog, context }: PDFDocument, pages: number): Label[] | undefined {
  const starts = entriesOf(dictAt(catalog, 'PageLabels'), 'Nums').flatMap(([key, value]) => {
    const dict = context.lookup(value)
    return key instanceof PDFNumber && dict instanceof PDFDict
      ? { first: key.asNumber(), dict }
      : []
  })
  if (!starts.length) return
  return Array.from({ length: pages }, (_, page) => {
    const start = starts.findLast(({ first }) => first <= page)
    if (!start) return { style: name('D'), number: page + 1 }
    const [style, prefix] = [at(start.dict, 'S'), at(start.dict, 'P')]
    return {
      ...(style instanceof PDFName && { style }),
      ...(isText(prefix) && { prefix }),
      number: numberOf(at(start.dict, 'St'), 1) + page - start.first,
    }
  })
}

export function writeLabels(
  { catalog, context }: PDFDocument,
  labels: readonly (Label | undefined)[],
): void {
  if (!labels.some(Boolean)) return void catalog.delete(name('PageLabels'))
  const called = labels.map((label, page) => label ?? { style: name('D'), number: page + 1 })
  const continues = ({ style, prefix, number }: Label, before: Label | undefined) =>
    before !== undefined &&
    before.style === style &&
    before.prefix?.decodeText() === prefix?.decodeText() &&
    (!style || before.number + 1 === number)
  const ranges = called.flatMap((label, page): PDFObject[] => {
    if (continues(label, called[page - 1])) return []
    const { style, prefix, number } = label
    return [PDFNumber.of(page), context.obj({ S: style, P: prefix, St: style && number })]
  })
  catalog.set(name('PageLabels'), context.obj({ Nums: ranges }))
}
