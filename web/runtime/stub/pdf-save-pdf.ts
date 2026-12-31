import * as original from '../../../apps/pdf/src/main/save-pdf'
import { passwordOfShownPdf } from '../../apps/pdf-password'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { assertOpensWith, lockAgain } from '../../pdf/lock'
import { readFile, rename, rm } from '../node/fs-promises'
import { decryptDocument } from './pdf-crypt'

export * from '../../../apps/pdf/src/main/save-pdf'

export const savePdfToPath: typeof original.savePdfToPath = async (source, target, request) => {
  const { encryption, decryption, protectionDirty } = request
  if (!encryption) return original.savePdfToPath(source, target, request)
  const keepsItsLock = protectionDirty === false && decryption
  const { userPassword } = keepsItsLock ? decryption : encryption
  const beside = `${target}.${crypto.randomUUID()}.tmp`
  try {
    const skips = await original.savePdfToPath(source, beside, request)
    await assertOpensWith(userPassword, (await readFile(beside)) as Uint8Array, loadPdfium)
    await rename(beside, target)
    return skips
  } finally {
    await rm(beside, { force: true })
  }
}

export async function extractPagesBytes(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const password = passwordOfShownPdf() ?? ''
  const opened = await decryptDocument(bytes, password)
  const extracted = await original.extractPagesBytes(opened.bytes, pages)
  if (!opened.protection) return extracted
  const locked = await lockAgain(extracted, opened.protection)
  await assertOpensWith(password, locked, loadPdfium)
  return locked
}
