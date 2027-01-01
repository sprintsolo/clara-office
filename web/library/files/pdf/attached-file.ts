import { utf16, withRoom, type Pdfium } from '../../pdf/pdfium'

export const attachedFile = (pdfium: Pdfium, attachment: number) => ({
  name: utf16(pdfium, (start, bytes) => pdfium.FPDFAttachment_GetName(attachment, start, bytes)),
  size: withRoom(pdfium, 4, (start) =>
    pdfium.FPDFAttachment_GetFile(attachment, 0, 0, start) ? pdfium.memory.HEAPU32[start >> 2]! : 0,
  ),
})
