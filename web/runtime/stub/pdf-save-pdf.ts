import * as original from '../../../apps/pdf/src/main/save-pdf'
import { passwordOfShownPdf } from '../../apps/pdf-password'
import { lockAgain } from '../../pdf/lock'
import { decryptDocument } from './pdf-crypt'

export * from '../../../apps/pdf/src/main/save-pdf'

export async function extractPagesBytes(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const opened = await decryptDocument(bytes, passwordOfShownPdf() ?? '')
  const extracted = await original.extractPagesBytes(opened.bytes, pages)
  return opened.protection ? lockAgain(extracted, opened.protection) : extracted
}
