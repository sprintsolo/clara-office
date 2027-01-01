import { EncryptedPDFError, PDFDict, PDFDocument } from 'pdf-lib'
import { dictAt, dictsIn } from '../compose/objects'
import { LeftoverError } from './area'

async function parsed(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    const document = await PDFDocument.load(bytes, {
      updateMetadata: false,
      parseSpeed: Infinity,
      ignoreEncryption: true,
    })
    if (!document.isEncrypted) document.getPages()
    return document
  } catch (cause) {
    const damaged = new LeftoverError('The file is damaged, and not all of it can be read', [])
    damaged.cause = cause
    throw damaged
  }
}

/** PDFium writes a font without a number again under a new one, which nobody can tell from a new font. */
function numberFonts(document: PDFDocument): void {
  for (const dict of dictsIn(document)) {
    const fonts = dictAt(dict, 'Font')
    for (const [key, font] of fonts?.entries() ?? [])
      if (font instanceof PDFDict) fonts!.set(key, document.context.register(font))
  }
}

/** The same bytes always give the same numbers. */
export async function open(bytes: Uint8Array): Promise<PDFDocument> {
  const document = await parsed(bytes)
  if (document.isEncrypted) throw new EncryptedPDFError()
  numberFonts(document)
  return document
}

/** Where each version of the file ends. The first part of a file for the web ends in the same way, with no place to start from. */
const ENDS = /startxref\s+[1-9]\d*\s+%%EOF/g

export const versionsOf = (bytes: Uint8Array): Uint8Array[] =>
  Array.from(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('latin1').matchAll(ENDS),
    ({ 0: end, index }) => bytes.subarray(0, index + end.length),
  )
