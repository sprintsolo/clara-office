import { decryptDocument as unlock } from '../../pdf/lock'
import { loadPdfium } from '../pdf-wasm'

export * from '../../../apps/pdf/src/main/pdf-crypt'
export { encryptDocument, encryptDocumentWithOriginalProtection } from '../../pdf/lock'

export const decryptDocument = (bytes: Uint8Array, password: string) =>
  unlock(bytes, password, loadPdfium)
