import { PDFArray, PDFDict, PDFName, PDFRawStream, type PDFDocument } from 'pdf-lib'
import { at, dictAt, dictsIn, isText, name } from '../compose/objects'
import { LeftoverError } from './area'
import { fill, unpacked } from './content'
import { drop } from './drop'
import { knownPlacesIn, pagesThatUse } from './file-places'
import type { Finder } from './finder'
import { PROGRAMS } from './fonts'
import { withoutWordsInNames } from './fonts/names-in-program'
import { descendantOf } from './fonts/open-type'
import { pictureWithoutNotes } from './picture-notes'
import { saidByName } from './said'
import type { Changed } from './scrub'
import { readingsAmid } from './text-bytes'

const NAMES = ['BaseFont', 'FontName'].map(name)

function refuseFontsThatAreOnlyNamed(document: PDFDocument, finder: Finder): void {
  for (const dict of dictsIn(document)) {
    const isNamedSo = NAMES.map((key) => dict.lookup(key)).some(
      (each) => each instanceof PDFName && saidByName(each).some((text) => finder.isIn(text)),
    )
    const descriptor = dictAt(descendantOf(dict) ?? dict, 'FontDescriptor') ?? dict
    if (isNamedSo && !PROGRAMS.some((key) => descriptor.has(key)))
      throw new LeftoverError(
        'What was removed is in the name of a font that the file does not hold',
        pagesThatUse(document, new Set([dict])),
      )
  }
}

const bytesAt = (dict: PDFDict, key: string): Uint8Array[] => {
  const value = at(dict, key)
  const all = value instanceof PDFArray ? value.asArray() : [value]
  return all.flatMap((each) => {
    const text = each && dict.context.lookup(each)
    return isText(text) ? text.asBytes() : []
  })
}

const isSigned = (dict: PDFDict) => dict.has(name('ByteRange'))
const certificatesIn = (signature: PDFDict) =>
  ['Contents', 'Cert'].flatMap((key) => bytesAt(signature, key))
export const textsOfSignatures = (document: PDFDocument): string[] =>
  [...dictsIn(document)].filter(isSigned).flatMap(certificatesIn).flatMap(readingsAmid)

export function dropNotes(
  document: PDFDocument,
  finder: Finder,
): { count: number; changed: Changed[] } {
  const { context } = document
  const isUnwanted = (bytes: Uint8Array) => readingsAmid(bytes).some((text) => finder.isIn(text))
  refuseFontsThatAreOnlyNamed(document, finder)

  const signatures = [...dictsIn(document)].filter(
    (dict) => isSigned(dict) && certificatesIn(dict).some(isUnwanted),
  )
  const changed = [...knownPlacesIn(document)].flatMap(([dict, place]) =>
    signatures.includes(dictAt(dict, 'V')!) ? { before: place, after: place } : [],
  )
  const written = context.enumerateIndirectObjects()
  drop(document, [
    ...signatures,
    ...written.flatMap(([ref, object]) => (signatures.includes(object as PDFDict) ? ref : [])),
  ])

  let count = signatures.length
  for (const [ref, object] of written) {
    const left = object instanceof PDFRawStream && pictureWithoutNotes(object, isUnwanted)
    if (!left) continue
    context.assign(ref, left)
    count++
  }
  const programs = new Set(
    [...dictsIn(document)].flatMap((dict) => PROGRAMS.map((key) => dict.lookup(key))),
  )
  for (const program of programs) {
    if (!(program instanceof PDFRawStream)) continue
    const bytes = Buffer.from(unpacked(program))
    const left = withoutWordsInNames(bytes, finder, isUnwanted)
    if (left.equals(bytes)) continue
    fill(program, left)
    if (program.dict.has(name('Length1')) && left.length !== bytes.length)
      program.dict.set(name('Length1'), context.obj(left.length))
    count++
  }
  return { count, changed }
}
