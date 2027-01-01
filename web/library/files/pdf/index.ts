import { withPdf } from '../../pdf/open'
import { withPdfium } from '../../pdf/pdfium'
import { refusalOf } from '../../pdf/refusal'
import type { ReadAnswer, ReadRequest } from '../contract'
import { locksOnlyAttachments, ONLY_ATTACHMENTS } from './lock-kinds'
import { readContent } from './read'
import { signaturesOf } from './signatures'

export { pdfEdits } from './edits'
export { editPdf } from './editing'

export async function readPdf(
  source: Uint8Array,
  { password, find }: Omit<ReadRequest, 'source'>,
): Promise<ReadAnswer> {
  try {
    const signatures = await signaturesOf(source)
    return await withPdfium((pdfium) =>
      withPdf(pdfium, source, password, (pdf): ReadAnswer => {
        if (pdfium.EPDF_IsEncrypted(pdf.document) && locksOnlyAttachments(source))
          return ONLY_ATTACHMENTS
        const content = readContent(pdfium, pdf, { signatures, find })
        return { status: 'done', format: 'pdf', content }
      }),
    )
  } catch (error) {
    return refusalOf(error, password)
  }
}
