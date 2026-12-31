import { utf8, type Pdfium } from '../../pdf/pdfium'
import type { PdfTarget } from '../contract'

/** The numbers of actions in fpdf_doc.h. */
const [GO_TO, GO_TO_OTHER_FILE, ADDRESS, START] = [1, 2, 3, 4]

function pageOf(pdfium: Pdfium, document: number, destination: number): PdfTarget | undefined {
  const page = destination ? pdfium.FPDFDest_GetDestPageIndex(document, destination) : -1
  return page < 0 ? undefined : { page }
}

/** Where a link or a bookmark leads. Nothing when it runs a script or a command of the viewer. */
export function targetOf(
  pdfium: Pdfium,
  document: number,
  { action, destination }: { action: number; destination: number },
): PdfTarget | undefined {
  if (!action) return pageOf(pdfium, document, destination)
  const kind = pdfium.FPDFAction_GetType(action)
  if (kind === GO_TO) return pageOf(pdfium, document, pdfium.FPDFAction_GetDest(document, action))
  if (kind === ADDRESS)
    return utf8(pdfium, (start, bytes) =>
      pdfium.FPDFAction_GetURIPath(document, action, start, bytes),
    )
  if (kind === GO_TO_OTHER_FILE || kind === START)
    return utf8(pdfium, (start, bytes) => pdfium.FPDFAction_GetFilePath(action, start, bytes))
}
