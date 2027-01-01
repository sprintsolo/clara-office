import {
  PDFArray,
  PDFInvalidObject,
  PDFNull,
  PDFRef,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { withRefs } from './move'
import { containersIn } from './objects'

/** qpdf reads no object whose number is above a third of the bytes of the file. */
const BYTES_FOR_EACH_NUMBER = 3
export const hasTooHighNumbers = ({ context }: PDFDocument, written: Uint8Array): boolean =>
  context.largestObjectNumber * BYTES_FOR_EACH_NUMBER > written.length

export function numberFromOne(document: PDFDocument): void {
  const { context } = document
  const objects = context.enumerateIndirectObjects()
  const refs = new Map(objects.map(([ref], index) => [ref, PDFRef.of(index + 1)]))
  const now = (part: PDFObject) => (part instanceof PDFRef ? refs.get(part) : part)
  for (const container of new Set(containersIn(document))) {
    if (container instanceof PDFArray)
      container.asArray().forEach((item, index) => container.set(index, now(item) ?? PDFNull))
    else
      for (const [key, value] of container.entries()) {
        const there = now(value)
        if (there) container.set(key, there)
        else container.delete(key)
      }
  }
  const { Root, Info, ID } = context.trailerInfo
  context.trailerInfo = { Root: Root && now(Root), Info: Info && now(Info), ID: ID && now(ID) }
  for (const [ref] of objects) context.delete(ref)
  context.largestObjectNumber = 0
  for (const [ref, object] of objects)
    context.assign(
      refs.get(ref)!,
      object instanceof PDFInvalidObject ? withRefs(object, refs) : (now(object) ?? PDFNull),
    )
}
