import { PDFDict, PDFRawStream, type PDFDocument } from 'pdf-lib'
import { arrayAt, at, keepOnly, name } from '../compose/objects'
import { dropWhatNothingRefersTo } from '../unreferenced'
import { writeLike } from '../write'
import type { Area } from './area'
import { unpacked } from './content'
import { refuseSharedPictures, type Picture } from './copies'
import { cutBehindShapes } from './drawings'
import { drop } from './drop'
import { annotationsOf, isKind } from './file-places'
import { open } from './open'
import { meet } from './rects'
import { writeTitlesAsTexts } from './tag-titles'

function dropCoveredFields(document: PDFDocument, areas: readonly Area[]): void {
  const covered = annotationsOf(document).flatMap(({ dict, page, rect, written }) =>
    isKind(dict, 'Widget') && areas.some((area) => area.page === page && meet(area.rect, rect))
      ? written
      : [],
  )
  drop(document, covered)
}

/** PDFium stops at a comment that is not there. */
function dropMissingComments(document: PDFDocument): void {
  for (const { node } of document.getPages()) {
    const comments = arrayAt(node, 'Annots')
    if (comments) keepOnly(comments, (item) => document.context.lookup(item) instanceof PDFDict)
  }
}

/** PDFium writes packed metadata as it is, and says that it is not packed. */
function unpackMetadata({ context }: PDFDocument): void {
  const packed = context
    .enumerateIndirectObjects()
    .filter(
      ([, object]) =>
        object instanceof PDFRawStream &&
        at(object.dict, 'Type') === name('Metadata') &&
        object.dict.has(name('Filter')),
    )
  for (const [ref, stream] of packed) {
    const { dict } = stream as PDFRawStream
    const content = unpacked(stream)
    for (const key of ['Filter', 'DecodeParms']) dict.delete(name(key))
    context.assign(ref, PDFRawStream.of(dict, content))
  }
}

export async function readyForPdfium(
  bytes: Uint8Array,
  areas: readonly Area[],
): Promise<{ ready: Uint8Array; pictures: Picture[] }> {
  const document = await open(bytes)
  const behind = await cutBehindShapes(document, areas)
  refuseSharedPictures(behind.pictures, document, areas)
  const pictures = behind.pictures.map((picture) => picture.getContents())
  dropMissingComments(document)
  dropCoveredFields(document, areas)
  unpackMetadata(document)
  writeTitlesAsTexts(document)
  dropWhatNothingRefersTo(document)
  return { ready: await writeLike(bytes, document), pictures }
}
