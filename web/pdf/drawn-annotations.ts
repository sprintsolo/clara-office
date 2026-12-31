import { PDFArray, PDFDocument, PDFName } from 'pdf-lib'
import { flattenPrintableAnnotations } from '../../apps/pdf/src/main/print-imposition'
import { drawPresentValues } from './draw-fields'

/** GenOffice adds the drawing to the list of contents, which pages can share. */
function giveEachPageItsContents(document: PDFDocument): void {
  for (const { node } of document.getPages()) {
    const contents = node.Contents()
    if (contents instanceof PDFArray) node.set(PDFName.Contents, contents.clone())
  }
}

export async function withDrawnAnnotations(file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  await drawPresentValues(document)
  giveEachPageItsContents(document)
  flattenPrintableAnnotations(document)
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}
