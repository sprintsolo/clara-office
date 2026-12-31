import { PDFDocument } from 'pdf-lib'
import { loadCertificate, signPdf, type SignPdfOptions } from '../../apps/pdf/src/main/pdf-sign'
import { certificateFile, PASSWORD, type Identity } from './certificates'

export async function contract(change?: (pdf: PDFDocument) => void): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.addPage([400, 300]).drawText('The price is 1000 won.', { x: 40, y: 200, size: 18 })
  change?.(pdf)
  return pdf.save({ useObjectStreams: false })
}

export const signedBy = async (
  signer: Identity,
  pdf: Uint8Array | Promise<Uint8Array> = contract(),
  options: SignPdfOptions = {},
): Promise<Buffer> =>
  Buffer.from(
    await signPdf(new Uint8Array(await pdf), {
      loaded: loadCertificate(certificateFile(signer), PASSWORD),
      ...options,
    }),
  )

export function overwrittenInPlace(pdf: Buffer, old: string, next: string, from = 0): Buffer {
  const at = pdf.indexOf(old, from, 'latin1')
  if (at < 0 || old.length !== next.length) throw new Error(`cannot write ${next} over ${old}`)
  const changed = Buffer.from(pdf)
  changed.write(next, at, 'latin1')
  return changed
}
