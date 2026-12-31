import {
  PDFArray,
  PDFDict,
  PDFInvalidObject,
  PDFNull,
  PDFPageLeaf,
  PDFRawStream,
  PDFRef,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'

/** pdf-lib keeps the bytes of an object that it can not read, and writes them as they are. */
function withRefs(object: PDFInvalidObject, refs: ReadonlyMap<PDFRef, PDFRef>): PDFInvalidObject {
  const bytes = Buffer.alloc(object.sizeInBytes())
  object.copyBytesInto(bytes, 0)
  const written = bytes
    .toString('latin1')
    .replace(/(\d+)\s+(\d+)\s+R\b/g, (_, number, generation) =>
      String(refs.get(PDFRef.of(Number(number), Number(generation))) ?? PDFNull),
    )
  return PDFInvalidObject.of(new Uint8Array(Buffer.from(written, 'latin1')))
}

/** Puts every object of one file into another. Gives back what each is called there. */
export function moveObjects(
  { context: from }: PDFDocument,
  { context: into }: PDFDocument,
): <Entry extends PDFObject>(entry: Entry) => Entry {
  const objects = from.enumerateIndirectObjects()
  const refs = new Map(objects.map(([ref]) => [ref, into.nextRef()]))
  const mapOf = (dict: PDFDict) =>
    new Map(dict.entries().map(([key, value]) => [key, moved(value)] as const))
  const moved = (object: PDFObject): PDFObject => {
    if (object instanceof PDFRef) return refs.get(object) ?? PDFNull
    if (object instanceof PDFRawStream)
      return PDFRawStream.of(PDFDict.fromMapWithContext(mapOf(object.dict), into), object.contents)
    if (object instanceof PDFPageLeaf) return PDFPageLeaf.fromMapWithContext(mapOf(object), into)
    if (object instanceof PDFDict) return PDFDict.fromMapWithContext(mapOf(object), into)
    if (object instanceof PDFArray) return into.obj(object.asArray().map(moved))
    if (object instanceof PDFInvalidObject) return withRefs(object, refs)
    return object
  }
  for (const [ref, object] of objects) into.assign(refs.get(ref)!, moved(object))
  return moved as <Entry extends PDFObject>(entry: Entry) => Entry
}
