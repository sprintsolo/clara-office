import { PDFArray, PDFDict, PDFRef, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'

function partsOf(object: PDFObject | undefined): PDFObject[] {
  if (object instanceof PDFStream) return object.dict.values()
  if (object instanceof PDFDict) return object.values()
  return object instanceof PDFArray ? object.asArray() : []
}

type IsGone = (ref: PDFRef, object: PDFObject | undefined) => boolean

export function dropWhatNothingRefersTo(
  { context }: PDFDocument,
  isGone: IsGone = () => false,
): void {
  const { Root, Info, ID } = context.trailerInfo
  const found = new Set<PDFRef>()
  const left = [Root, Info, ID]
  while (left.length > 0) {
    const next = left.pop()
    if (!(next instanceof PDFRef)) {
      left.push(...partsOf(next))
      continue
    }
    if (found.has(next)) continue
    const object = context.lookup(next)
    if (isGone(next, object)) continue
    found.add(next)
    left.push(object)
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!found.has(ref)) context.delete(ref)
}
