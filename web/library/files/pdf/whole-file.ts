import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib'
import type { SavePdfRequest } from '../../../../apps/pdf/src/shared/ipc'
import '../../../pdf/names'
import { setPropertiesAsGiven } from '../../../pdf/properties-in-xmp'
import { dropWhatNothingRefersTo } from '../../../pdf/unreferenced'
import { changeAttachments } from './attach'
import { changeForm } from './fill'
import type { Request } from './rule'

const name = (text: string) => PDFName.of(text)
const [ANNOTATIONS, SUBTYPE] = [name('Annots'), name('Subtype')]
const [POPUP, PARENT] = [name('Popup'), name('Parent')]
const [CONTENTS, FORMATTED_CONTENTS] = [name('Contents'), name('RC')]
const COPIES_OF_THE_PAGE = [name('Thumb'), name('PieceInfo')]
const WITHOUT_LIMIT = Infinity

type Changes = Pick<SavePdfRequest, 'metadata' | 'annotDeletes' | 'noteEdits' | 'textEdits'>

function listsOfAnnotations(document: PDFDocument): PDFArray[] {
  return document.getPages().flatMap(({ node }) => node.lookupMaybe(ANNOTATIONS, PDFArray) ?? [])
}

function dropWindowsOf(document: PDFDocument, isDeleted: (ref: PDFRef) => boolean): void {
  for (const list of listsOfAnnotations(document))
    for (let index = list.size() - 1; index >= 0; index--) {
      const annotation = document.context.lookup(list.get(index))
      if (!(annotation instanceof PDFDict) || annotation.get(SUBTYPE) !== POPUP) continue
      const parent = annotation.get(PARENT)
      if (parent instanceof PDFRef && isDeleted(parent)) list.remove(index)
    }
}

function dropWhatIsGone(
  document: PDFDocument,
  { annotDeletes = [], noteEdits = [], textEdits = [] }: Changes,
  gone: ReadonlySet<PDFRef>,
): (ref: PDFRef) => boolean {
  const { context } = document
  const listed = new Set(listsOfAnnotations(document).flatMap((list) => list.asArray()))
  const changed = new Set(noteEdits.map(({ objNum }) => objNum))
  for (const ref of listed)
    if (ref instanceof PDFRef && changed.has(ref.objectNumber)) {
      const comment = context.lookup(ref, PDFDict)
      comment.delete(FORMATTED_CONTENTS)
      comment.lookupMaybe(POPUP, PDFDict)?.delete(CONTENTS)
    }
  for (const { pageIndex } of textEdits)
    for (const copy of COPIES_OF_THE_PAGE) document.getPage(pageIndex).node.delete(copy)
  const deleted = new Set(annotDeletes.map(({ objNum }) => objNum))
  const isDeleted = (ref: PDFRef) =>
    gone.has(ref) || (deleted.has(ref.objectNumber) && !listed.has(ref))
  dropWindowsOf(document, isDeleted)
  return isDeleted
}

const VERSION = /^%PDF-\d\.\d/
/** pdf-lib writes that each file is of version 1.7. */
function keepVersion(written: Uint8Array, { context }: PDFDocument): Uint8Array {
  const [version] = VERSION.exec(String(context.header)) ?? []
  if (version) written.set(Buffer.from(version))
  return written
}

/** What GenOffice's save leaves to do, in a file that is written whole or in one that is only added to. */
export function finish(
  document: PDFDocument,
  changes: Changes,
  requests: readonly Request[],
): (ref: PDFRef) => boolean {
  if (changes.metadata) setPropertiesAsGiven(document, changes.metadata)
  changeAttachments(document, requests)
  const isGone = dropWhatIsGone(document, changes, changeForm(document, requests))
  for (const { changeDocument } of requests) changeDocument?.(document)
  return isGone
}

export async function writtenWhole(
  appended: Uint8Array,
  changes: Changes,
  requests: readonly Request[],
): Promise<Uint8Array> {
  const document = await PDFDocument.load(appended, {
    updateMetadata: false,
    parseSpeed: WITHOUT_LIMIT,
  })
  const { trailerInfo } = document.context
  if (trailerInfo.Info instanceof PDFDict)
    trailerInfo.Info = document.context.register(trailerInfo.Info)
  dropWhatNothingRefersTo(document, finish(document, changes, requests))
  const written = await document.save({
    useObjectStreams: Buffer.from(appended.buffer, appended.byteOffset, appended.length).includes(
      '/ObjStm',
    ),
    updateFieldAppearances: false,
    objectsPerTick: WITHOUT_LIMIT,
  })
  return keepVersion(written, document)
}
