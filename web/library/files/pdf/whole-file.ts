import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFObject,
} from 'pdf-lib'
import type { MetadataInput } from '../../../../apps/pdf/src/shared/ipc'
import { withProperties } from './xmp'

const name = (text: string) => PDFName.of(text)
const [ANNOTATIONS, SUBTYPE, RECT] = [name('Annots'), name('Subtype'), name('Rect')]
const [POPUP, PARENT, WIDGET] = [name('Popup'), name('Parent'), name('Widget')]
const WITHOUT_LIMIT = Infinity

const isAnnotation = (object: PDFObject | undefined): object is PDFDict =>
  object instanceof PDFDict &&
  object.has(RECT) &&
  object.has(SUBTYPE) &&
  object.get(SUBTYPE) !== WIDGET

function listsOfAnnotations(document: PDFDocument): PDFArray[] {
  return document.getPages().flatMap(({ node }) => node.lookupMaybe(ANNOTATIONS, PDFArray) ?? [])
}

function dropWindowsWithoutComment(document: PDFDocument, listed: ReadonlySet<PDFObject>): void {
  for (const list of listsOfAnnotations(document))
    for (let index = list.size() - 1; index >= 0; index--) {
      const annotation = document.context.lookup(list.get(index))
      if (!(annotation instanceof PDFDict) || annotation.get(SUBTYPE) !== POPUP) continue
      const parent = annotation.get(PARENT)
      if (parent instanceof PDFRef && !listed.has(parent)) list.remove(index)
    }
}

function dropUnreachable(document: PDFDocument): void {
  const { context } = document
  const { trailerInfo } = context
  if (trailerInfo.Info instanceof PDFDict) trailerInfo.Info = context.register(trailerInfo.Info)
  const listed = new Set(listsOfAnnotations(document).flatMap((list) => list.asArray()))
  dropWindowsWithoutComment(document, listed)
  const { Root, Info, ID } = trailerInfo
  const reached = new Set<PDFObject>()
  const next: (PDFObject | undefined)[] = [Root, Info, ID]
  while (next.length) {
    const object = next.pop()
    if (object instanceof PDFRef) {
      if (reached.has(object)) continue
      const target = context.lookup(object)
      if (isAnnotation(target) && !listed.has(object)) continue
      reached.add(object)
      next.push(target)
    } else if (object instanceof PDFDict) next.push(...object.values())
    else if (object instanceof PDFStream) next.push(...object.dict.values())
    else if (object instanceof PDFArray) next.push(...object.asArray())
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(ref)) context.delete(ref)
}

function writeProperties(document: PDFDocument, metadata: MetadataInput): void {
  const { context, catalog } = document
  const { keywords } = metadata
  const info = context.lookup(context.trailerInfo.Info, PDFDict)
  if (keywords !== undefined) info.set(name('Keywords'), PDFHexString.fromText(keywords))
  const at = catalog.get(name('Metadata'))
  const packet = context.lookup(at)
  if (!(at instanceof PDFRef) || !(packet instanceof PDFRawStream)) return
  const text = Buffer.from(decodePDFRawStream(packet).decode()).toString()
  const written = Buffer.from(withProperties(text, metadata, new Date()))
  context.assign(at, context.stream(written, { Type: 'Metadata', Subtype: 'XML' }))
}

/** The new file does not hold what an edit replaced or deleted. */
export async function writtenWhole(
  appended: Uint8Array,
  metadata: MetadataInput | undefined,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(appended, {
    updateMetadata: false,
    parseSpeed: WITHOUT_LIMIT,
  })
  if (metadata) writeProperties(document, metadata)
  dropUnreachable(document)
  return document.save({
    useObjectStreams: true,
    updateFieldAppearances: false,
    objectsPerTick: WITHOUT_LIMIT,
  })
}
