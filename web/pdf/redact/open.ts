import { EncryptedPDFError, PDFDocument } from 'pdf-lib'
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

export async function open(bytes: Uint8Array): Promise<PDFDocument> {
  const document = await parsed(bytes)
  if (document.isEncrypted) throw new EncryptedPDFError()
  return document
}

/** Where each version of the file ends. The first part of a file for the web ends in the same way, with no place to start from. */
const ENDS = /startxref\s+[1-9]\d*\s+%%EOF/g

export const versionsOf = (bytes: Uint8Array): Uint8Array[] =>
  Array.from(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('latin1').matchAll(ENDS),
    ({ 0: end, index }) => bytes.subarray(0, index + end.length),
  )
