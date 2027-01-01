import {
  PDFArray,
  PDFDict,
  PDFInvalidObject,
  PDFRef,
  PDFStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'

/** pdf-lib keeps the bytes of an object that it cannot read, and writes them as they are. */
function namedInBytesOf(object: PDFInvalidObject): PDFRef[] {
  const bytes = Buffer.alloc(object.sizeInBytes())
  object.copyBytesInto(bytes, 0)
  const references = bytes.toString('latin1').matchAll(/(\d+)\s+(\d+)\s+R\b/g)
  return Array.from(references, ([, number, generation]) =>
    PDFRef.of(Number(number), Number(generation)),
  )
}

function partsOf(object: PDFObject): PDFObject[] {
  if (object instanceof PDFInvalidObject) return namedInBytesOf(object)
  if (object instanceof PDFStream) return object.dict.values()
  if (object instanceof PDFDict) return object.values()
  return object instanceof PDFArray ? object.asArray() : []
}

type IsGone = (ref: PDFRef, object: PDFObject | undefined) => boolean

export function* partsInUse(
  { context }: PDFDocument,
  isGone: IsGone = () => false,
): Generator<PDFObject> {
  const found = new Set<PDFRef>()
  const left: (PDFObject | undefined)[] = Object.values(context.trailerInfo)
  while (left.length > 0) {
    const next = left.pop()
    if (!next) continue
    if (next instanceof PDFRef) {
      if (found.has(next)) continue
      const object = context.lookup(next)
      if (isGone(next, object)) continue
      found.add(next)
      left.push(object)
    } else for (const part of partsOf(next)) left.push(part)
    yield next
  }
}

export function partsThatNothingRefersTo(document: PDFDocument, isGone?: IsGone): PDFRef[] {
  const found = new Set<PDFRef>()
  for (const part of partsInUse(document, isGone)) if (part instanceof PDFRef) found.add(part)
  return document.context.enumerateIndirectObjects().flatMap(([ref]) => (found.has(ref) ? [] : ref))
}

export function dropWhatNothingRefersTo(document: PDFDocument, isGone?: IsGone): void {
  for (const ref of partsThatNothingRefersTo(document, isGone)) document.context.delete(ref)
}
