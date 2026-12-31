import { PDFArray, PDFDict, PDFName, PDFRef, type PDFDocument, type PDFObject } from 'pdf-lib'
import { applyAttachments as changeAttachments } from '../../apps/pdf/src/main/pdf-attachments'
import { UnsupportedPdfStructure } from '../../apps/pdf/src/main/pdf-file-reader'
import type { PdfAttachmentOps } from '../../apps/pdf/src/shared/ipc'
import { collectSignatureFields } from './signatures'
import { dropWhatNothingRefersTo } from './unreferenced'

const isSigned = (pdf: PDFDocument): boolean =>
  pdf.catalog.has(PDFName.of('Perms')) ||
  collectSignatureFields(pdf).some(({ value }) => value.has(PDFName.of('ByteRange')))

/** GenOffice appends what changed to a file that it reads object by object. */
const willBeAppended = ({ context }: PDFDocument): boolean => {
  const { indirectObjects } = context as unknown as { indirectObjects: Map<PDFRef, PDFObject> }
  return Object.getPrototypeOf(indirectObjects) !== Map.prototype
}

const attached = ({ catalog }: PDFDocument): PDFObject[] =>
  catalog
    .lookupMaybe(PDFName.of('Names'), PDFDict)
    ?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
    ?.lookupMaybe(PDFName.of('Names'), PDFArray)
    ?.asArray() ?? []

function dropFromAssociatedFiles({ catalog }: PDFDocument, removed: PDFObject[]): void {
  const files = catalog.lookupMaybe(PDFName.of('AF'), PDFArray)
  for (let index = (files?.size() ?? 0) - 1; index >= 0; index--)
    if (removed.includes(files!.get(index))) files!.remove(index)
}

export function applyAttachments(pdf: PDFDocument, changes: PdfAttachmentOps): void {
  const before = attached(pdf)
  changeAttachments(pdf, changes)
  if (!changes.remove?.length || isSigned(pdf)) return
  if (willBeAppended(pdf))
    throw new UnsupportedPdfStructure('a removed file would stay in the part that is kept')
  const after = attached(pdf)
  dropFromAssociatedFiles(
    pdf,
    before.filter((each) => each instanceof PDFRef && !after.includes(each)),
  )
  dropWhatNothingRefersTo(pdf)
}
