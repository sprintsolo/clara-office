import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFName,
  PDFPageLeaf,
  PDFRawStream,
  PDFRef,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { at, dictAt, dictOf, name } from './objects'

const [SLASH, SPACE, HIGHEST_ASCII] = [0x2f, 0x20, 0x7f]
const DELIMITERS = new Set(Array.from('()<>[]{}/%', (sign) => sign.charCodeAt(0)))
const endsName = (byte: number | undefined) =>
  byte === undefined || byte <= SPACE || byte === HIGHEST_ASCII || DELIMITERS.has(byte)

/** Whatever looks like a name, also in a text: one name too many keeps a font, one too few loses it. */
function namesIn(stream: PDFRawStream): Set<PDFName> {
  const bytes = decodePDFRawStream(stream).decode()
  const names = new Set<string>()
  for (let at = bytes.indexOf(SLASH); at >= 0; at = bytes.indexOf(SLASH, at + 1)) {
    let end = at + 1
    while (!endsName(bytes[end])) end++
    names.add(Array.from(bytes.subarray(at + 1, end), (byte) => String.fromCharCode(byte)).join(''))
  }
  return new Set(Array.from(names, name))
}

const RESOURCES = 'Resources'
/** Content takes these colour spaces without a name (ISO 32000-2, 8.6.5.6). */
const USED_WITHOUT_NAME = ['DefaultGray', 'DefaultRGB', 'DefaultCMYK'].map(name)
/** What draws nothing on the page, and can lead to other pages. */
const NOT_DRAWN = new Set(['Parent', 'P', 'Kids', 'Dest', 'A', 'AA', 'PA', 'B', 'IRT'].map(name))

/**
 * Takes out of the lists of fonts, pictures and forms what the pages do not use. Pages can share a
 * list, and it would bring what only another page shows. Gives back all that the pages show.
 */
export function keepOnlyShown({ context }: PDFDocument, pages: Iterable<PDFRef>): Set<PDFObject> {
  const known = new Map<PDFRawStream, Set<PDFName>>()
  const namesOf = (stream: PDFRawStream) => {
    const names = known.get(stream) ?? namesIn(stream)
    known.set(stream, names)
    return names
  }

  const isContent = ({ dict }: PDFRawStream) =>
    at(dict, 'Subtype') === name('Form') || dict.has(name('PatternType'))
  const contentOf = (owner: PDFObject): PDFRawStream[] => {
    const content = at(dictOf(owner), 'Contents')
    const parts = [
      ...(content instanceof PDFArray ? content.asArray() : content ? [content] : []),
      ...(dictAt(dictOf(owner), 'CharProcs')?.values() ?? []),
    ].map((part) => context.lookup(part))
    if (owner instanceof PDFRawStream && isContent(owner)) parts.push(owner)
    return parts.filter((part) => part instanceof PDFRawStream)
  }
  const withoutResources = (part: PDFObject | undefined): PDFRawStream[] => {
    const mask = at(dictAt(dictOf(part), 'SMask'), 'G')
    return [part, mask].flatMap((each) =>
      each && !dictAt(dictOf(each), RESOURCES) ? contentOf(each) : [],
    )
  }

  const prune = (owner: PDFObject, dict: PDFDict, resources: PDFDict): void => {
    const kinds = resources.entries().map(([kind, list]) => ({ kind, list: context.lookup(list) }))
    const used = new Set(USED_WITHOUT_NAME)
    const left = contentOf(owner)
    while (left.length > 0) {
      for (const each of namesOf(left.pop()!)) {
        if (used.has(each)) continue
        used.add(each)
        for (const { list } of kinds)
          if (list instanceof PDFDict) left.push(...withoutResources(list.lookup(each)))
      }
    }
    const kept = context.obj({})
    for (const { kind, list } of kinds) {
      if (!(list instanceof PDFDict)) {
        if (list) kept.set(kind, list)
        continue
      }
      const items = context.obj({})
      for (const [key, value] of list.entries()) if (used.has(key)) items.set(key, value)
      if (items.keys().length) kept.set(kind, items)
    }
    dict.set(name(RESOURCES), kept)
  }

  const shown = new Set<PDFObject>()
  const left: PDFObject[] = []
  const follow = (object: PDFObject) => {
    const dict = dictOf(object)
    if (!dict) {
      if (object instanceof PDFArray) left.push(...object.asArray())
      return
    }
    const resources = dictAt(dict, RESOURCES)
    if (resources) prune(object, dict, resources)
    for (const [key, value] of dict.entries()) if (!NOT_DRAWN.has(key)) left.push(value)
  }
  for (const page of pages) follow(context.lookup(page, PDFDict))
  while (left.length > 0) {
    const next = left.pop()!
    if (next instanceof PDFRef) {
      if (shown.has(next)) continue
      shown.add(next)
    }
    const object = context.lookup(next)
    if (object && !(object instanceof PDFPageLeaf)) follow(object)
  }
  return shown
}
