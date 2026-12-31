import { imposePrintPdf } from '../../../apps/pdf/src/main/print-imposition'
import * as original from '../../../apps/pdf/src/main/save-pdf'
import { DEFAULT_PRINT_LAYOUT } from '../../../apps/pdf/src/shared/print-layout'
import { lockedAsBefore } from '../../apps/pdf-locked-again'
import { assertOpensWith } from '../../pdf/lock'
import { readFile, rename, rm } from '../node/fs-promises'
import { loadPdfium } from '../pdf-wasm'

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

export const extractPagesBytes: typeof original.extractPagesBytes = (file, pages) =>
  lockedAsBefore(file, (unlocked) => original.extractPagesBytes(unlocked, pages))

export const splitPagesBytes: typeof original.splitPagesBytes = (file, perPage) =>
  lockedAsBefore(file, (unlocked) => original.splitPagesBytes(unlocked, perPage))

/** Pages that are put on a sheet lose their form fields and comments, unless these are drawn as for printing. */
export const mergePagesBytes: typeof original.mergePagesBytes = (file, options) =>
  lockedAsBefore(file, async (unlocked) =>
    original.mergePagesBytes(
      await imposePrintPdf(unlocked, undefined, DEFAULT_PRINT_LAYOUT),
      options,
    ),
  )
