import { decryptDocument as unlock } from '../../pdf/lock'
import { fetchWasm } from '../pdf-wasm'

export * from '../../../apps/pdf/src/main/pdf-crypt'
export { encryptDocument, encryptDocumentWithOriginalProtection } from '../../pdf/lock'

export const decryptDocument = (bytes: Uint8Array, password: string) =>
  unlock(bytes, password, async () => {
    await fetchWasm()
    return (await import('../../../apps/pdf/src/main/text-edit')).loadPdfium()
  })
