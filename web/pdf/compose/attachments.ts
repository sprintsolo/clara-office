import { PDFHexString, type PDFDict, type PDFDocument } from 'pdf-lib'
import {
  dictAt,
  dictOf,
  entriesOf,
  freeName,
  itemsAt,
  meaningOf,
  name,
  ownDictAt,
  plainText,
  setItems,
  setNames,
  textAt,
  type Entry,
  type Text,
} from './objects'

const FILES = 'EmbeddedFiles'
const attached = (catalog: PDFDict): Entry[] =>
  entriesOf(dictAt(dictAt(catalog, 'Names'), FILES), 'Names')

export const beforeEnding = (wanted: string, number: number) => {
  const [, stem, ending] = /^(.*?)(\.[^.]*)?$/s.exec(wanted)!
  return `${stem} (${number})${ending ?? ''}`
}

export function addAttachments(
  { catalog, context }: PDFDocument,
  added: PDFDict,
): { before: string; after: string }[] {
  const own = attached(catalog)
  const more = attached(added)
  if (!more.length) return []
  const describedBy = ([, value]: Entry) => dictOf(context.lookup(value))
  const nameOf = (entry: Entry) => {
    const file = describedBy(entry)
    return textAt(file, 'UF') ?? textAt(file, 'F') ?? (entry[0] as Text).decodeText()
  }
  const names = new Set([...own, ...more].map(nameOf))
  const taken = new Set(own.map(nameOf))
  const keys = new Set(own.map(([key]) => meaningOf(key as Text)))
  const renamed: { before: string; after: string }[] = []
  for (const entry of more) {
    const before = nameOf(entry)
    if (taken.has(before)) {
      const after = freeName(before, (text) => names.has(text), beforeEnding)
      names.add(after)
      const file = describedBy(entry)
      for (const key of ['F', 'UF']) file?.set(name(key), PDFHexString.fromText(after))
      renamed.push({ before, after })
    }
    const isUsed = (text: string) => keys.has(meaningOf(plainText(text)))
    const key = keys.has(meaningOf(entry[0] as Text))
      ? plainText(freeName(nameOf(entry), isUsed, beforeEnding))
      : entry[0]
    keys.add(meaningOf(key as Text))
    own.push([key, entry[1]])
  }
  setNames(ownDictAt(catalog, 'Names'), FILES, own)
  setItems(catalog, 'AF', [...itemsAt(catalog, 'AF'), ...itemsAt(added, 'AF')])
  return renamed
}
