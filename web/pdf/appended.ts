import type { PDFDocument, PDFObject, PDFRef } from 'pdf-lib'

/** GenOffice appends what changed to a file that it reads object by object. */
export const willBeAppended = ({ context }: PDFDocument): boolean => {
  const { indirectObjects } = context as unknown as { indirectObjects: Map<PDFRef, PDFObject> }
  return Object.getPrototypeOf(indirectObjects) !== Map.prototype
}
