import { withPdf } from '../../pdf/open'
import { withPdfium } from '../../pdf/pdfium'
import { refusalOf } from '../../pdf/refusal'
import type { ReadAnswer, ReadRequest } from '../contract'
import { locksOnlyAttachments, ONLY_ATTACHMENTS } from './lock-kinds'
import { readContent } from './read'

export { pdfEdits } from './edits'
export { editPdf } from './editing'

export async function readPdf(
  source: Uint8Array,
  { password, find }: Omit<ReadRequest, 'source'>,
): Promise<ReadAnswer> {
  try {
    return await withPdfium((pdfium) =>
      withPdf(pdfium, source, password, (pdf): ReadAnswer => {
        if (pdfium.EPDF_IsEncrypted(pdf.document) && locksOnlyAttachments(source))
          return ONLY_ATTACHMENTS
        return { status: 'done', format: 'pdf', content: readContent(pdfium, pdf, { find }) }
      }),
    )
  } catch (error) {
    return refusalOf(error, password)
  }
}
