import { PDFArray, PDFName, type PDFDocument } from 'pdf-lib'
import { flattenPrintableAnnotations } from '../../apps/pdf/src/main/print-imposition'
import { drawPresentValues } from './draw-fields'

/** GenOffice adds the drawing to the list of contents, which pages can share. */
function giveEachPageItsContents(document: PDFDocument): void {
  for (const { node } of document.getPages()) {
    const contents = node.Contents()
    if (contents instanceof PDFArray) node.set(PDFName.Contents, contents.clone())
  }
}

/** GenOffice embeds a page as if its lower left corner were at 0, 0. */
async function moveCornersToZero(document: PDFDocument): Promise<void> {
  for (const [index, page] of document.getPages().entries()) {
    const { x, y, width, height } = page.getMediaBox()
    if (!page.node.Contents() || (x === 0 && y === 0)) continue
    const corners = { left: x, bottom: y, right: x + width, top: y + height }
    const whole = await document.embedPage(page, corners)
    await whole.embed()
    document.removePage(index)
    const moved = document.insertPage(index, [width, height])
    moved.setRotation(page.getRotation())
    moved.drawPage(whole)
  }
}

export async function withDrawnAnnotations(document: PDFDocument): Promise<Uint8Array> {
  await drawPresentValues(document)
  giveEachPageItsContents(document)
  flattenPrintableAnnotations(document)
  await moveCornersToZero(document)
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}
