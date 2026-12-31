import type { Pdfium } from '../../apps/pdf/src/main/text-edit'
import { fetchWasm } from '../runtime/pdf-wasm'

const pdfiumOfGenOffice = () => import('../../apps/pdf/src/main/text-edit')

export async function loadPdfium() {
  await fetchWasm()
  return (await pdfiumOfGenOffice()).loadPdfium()
}

type PdfiumThatKnowsLocks = Pdfium & { _FPDF_GetSecurityHandlerRevision(document: number): number }
const NO_LOCK = -1

/** Fails when the PDF needs a password. */
export async function pdfiumFindsLock(pdf: Uint8Array): Promise<boolean> {
  const { chainPdfium, withDocument } = await pdfiumOfGenOffice()
  return chainPdfium(async () => {
    const pdfium = (await loadPdfium()) as PdfiumThatKnowsLocks
    return withDocument(
      pdfium,
      pdf,
      async (document) => pdfium._FPDF_GetSecurityHandlerRevision(document) !== NO_LOCK,
    )
  })
}
