import { PDFName, type PDFDocument, type PDFObject, type PDFRef } from 'pdf-lib'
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

/** A file that is removed leaves the PDF, unless a signature covers it. */
export function applyAttachments(pdf: PDFDocument, changes: PdfAttachmentOps): void {
  changeAttachments(pdf, changes)
  if (!changes.remove?.length || isSigned(pdf)) return
  if (willBeAppended(pdf))
    throw new UnsupportedPdfStructure('a removed file would stay in the part that is kept')
  dropWhatNothingRefersTo(pdf)
}
