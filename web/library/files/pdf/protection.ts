import { PDFDocument } from 'pdf-lib'
import type { PdfProtection } from '../../../../apps/pdf/src/main/pdf-crypt'
import { encryptDocument, isPasswordOfOwner } from '../../../pdf/lock'
import { withPdf } from '../../pdf/open'
import { withPdfium } from '../../pdf/pdfium'
import { readAllowed } from './outside-pages'

export async function isOwner(file: Uint8Array, password: string): Promise<boolean> {
  for (const way of new Set([password, password.normalize('NFKC')]))
    if (await isPasswordOfOwner(file, way)) return true
  return false
}

export async function lockedWith(protection: PdfProtection, file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  encryptDocument(document, protection)
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}

/** Whether somebody with the password that opens the file may do in it what they were given, and no more. */
export async function limitsItsReaders(
  file: Uint8Array,
  { userPassword, permissions }: PdfProtection,
): Promise<boolean> {
  const { change, annotate, copy, print } = await withPdfium((pdfium) =>
    withPdf(pdfium, file, userPassword, (pdf) => readAllowed(pdfium, pdf)),
  )
  const { modifying, annotating, copying, printing } = permissions
  return change === modifying && annotate === annotating && copy === copying && print === printing
}
