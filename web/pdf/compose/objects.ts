import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'

export type Text = PDFString | PDFHexString
export type Entry = [key: PDFObject, value: PDFObject]
export type Refs = ReadonlySet<PDFObject>

export const name = (text: string) => PDFName.of(text)
export const isText = (object: unknown): object is Text =>
  object instanceof PDFString || object instanceof PDFHexString

export const dictOf = (object: PDFObject | undefined): PDFDict | undefined =>
  object instanceof PDFStream ? object.dict : object instanceof PDFDict ? object : undefined

export const at = (dict: PDFDict | undefined, key: string) => dict?.lookup(name(key))
export const dictAt = (dict: PDFDict | undefined, key: string) => {
  const value = at(dict, key)
  return value instanceof PDFDict ? value : undefined
}
export const arrayAt = (dict: PDFDict | undefined, key: string) => {
  const value = at(dict, key)
  return value instanceof PDFArray ? value : undefined
}
export const itemsAt = (dict: PDFDict | undefined, key: string): PDFObject[] =>
  arrayAt(dict, key)?.asArray() ?? []
export const textAt = (dict: PDFDict | undefined, key: string): string | undefined => {
  const value = at(dict, key)
  return isText(value) ? value.decodeText() : undefined
}

/** A page and a field take from those above them what they do not have themselves. */
export function withParents(dict: PDFDict | undefined): PDFDict[] {
  const all = new Set<PDFDict>()
  for (let above = dict; above && !all.has(above); above = dictAt(above, 'Parent')) all.add(above)
  return [...all]
}

export function ownDictAt(dict: PDFDict, key: string): PDFDict {
  const found = dictAt(dict, key)
  if (found) return found
  const made = dict.context.obj({})
  dict.set(name(key), made)
  return made
}

export function setItems(dict: PDFDict, key: string, items: readonly PDFObject[]): void {
  if (items.length) dict.set(name(key), dict.context.obj([...items]))
  else dict.delete(name(key))
}

export function keepOnly(array: PDFArray, isKept: (item: PDFObject) => boolean): void {
  for (let index = array.size() - 1; index >= 0; index--)
    if (!isKept(array.get(index))) array.remove(index)
}

/** pdf-lib can not decompress a stream without a byte. */
export const bytesIn = (stream: PDFRawStream): Uint8Array =>
  stream.contents.length ? decodePDFRawStream(stream).decode() : stream.contents

export const keyOf = (object: PDFName | Text): string =>
  Array.from(object.asBytes(), (byte) => String.fromCharCode(byte)).join('')

const isWide = ([first, second]: Uint8Array) =>
  (first === 0xfe && second === 0xff) || (first === 0xff && second === 0xfe)
const isPlain = (text: string) => /^\p{ASCII}*$/u.test(text)
const ofBytes = (bytes: string) => PDFHexString.of(Buffer.from(bytes, 'latin1').toString('hex'))

/** Some programs look for a name by its bytes, and others by its text. */
export const meaningOf = (key: PDFName | Text): string =>
  isText(key) && isWide(key.asBytes()) ? key.decodeText() : keyOf(key)
export const plainText = (text: string): Text =>
  isPlain(text) ? ofBytes(text) : PDFHexString.fromText(text)
export const isPlainText = (key: Text) => isPlain(meaningOf(key))
export const isWideText = (key: Text) => isWide(key.asBytes())
export const withEnding = (key: Text, ending: string, isAllPlain: boolean): Text => {
  if (!isAllPlain && (isWideText(key) || isPlainText(key)))
    return PDFHexString.fromText(key.decodeText() + ending)
  return isWideText(key) ? plainText(key.decodeText() + ending) : ofBytes(keyOf(key) + ending)
}

export function* containersIn({ context }: PDFDocument): Generator<PDFDict | PDFArray> {
  const left: PDFObject[] = [
    ...context.enumerateIndirectObjects().map(([, object]) => object),
    ...Object.values(context.trailerInfo).filter((object) => object !== undefined),
  ]
  while (left.length > 0) {
    const next = left.pop()!
    const container = next instanceof PDFArray ? next : dictOf(next)
    if (!container) continue
    yield container
    const parts = container instanceof PDFArray ? container.asArray() : container.values()
    for (const part of parts) if (!(part instanceof PDFRef)) left.push(part)
  }
}

export function* dictsIn(document: PDFDocument): Generator<PDFDict> {
  for (const container of containersIn(document)) if (container instanceof PDFDict) yield container
}

/** The entries of a name tree or a number tree (ISO 32000-2, 7.9.6 and 7.9.7). */
export function entriesOf(tree: PDFDict | undefined, leaf: 'Names' | 'Nums'): Entry[] {
  const seen = new Set<PDFDict>()
  const under = (node: PDFObject | undefined): Entry[] => {
    if (!(node instanceof PDFDict) || seen.has(node)) return []
    seen.add(node)
    const items = itemsAt(node, leaf)
    const own = items.flatMap((key, index): Entry[] =>
      index % 2 || index + 1 >= items.length
        ? []
        : [[node.context.lookup(key) ?? key, items[index + 1]!]],
    )
    return own.concat(itemsAt(node, 'Kids').flatMap((kid) => under(node.context.lookup(kid))))
  }
  return under(tree)
}

/** Its keys have to be in the order of their bytes. */
export function setNames(parent: PDFDict, key: string, entries: readonly Entry[]): void {
  if (!entries.length) return void parent.delete(name(key))
  const keyed = entries.map(([text, value]) => ({ key: keyOf(text as Text), text, value }))
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  const names = keyed.flatMap(({ text, value }) => [text, value])
  parent.set(name(key), parent.context.obj({ Names: names }))
}

export function freeName(
  wanted: string,
  isTaken: (name: string) => boolean,
  numbered: (wanted: string, number: number) => string = (text, number) => `${text}_${number}`,
): string {
  if (!isTaken(wanted)) return wanted
  let number = 2
  while (isTaken(numbered(wanted, number))) number++
  return numbered(wanted, number)
}

function cutReferences(document: PDFDocument, isCut: (part: PDFObject) => boolean): void {
  for (const container of containersIn(document))
    if (container instanceof PDFArray)
      container.asArray().forEach((item, index) => isCut(item) && container.set(index, PDFNull))
    else for (const [key, value] of container.entries()) if (isCut(value)) container.delete(key)
}

export const cutReferencesTo = (document: PDFDocument, gone: Refs): void =>
  cutReferences(document, (part) => gone.has(part))

export const cutReferencesToNothing = (document: PDFDocument): void =>
  cutReferences(document, (part) => part instanceof PDFRef && !document.context.lookup(part))
