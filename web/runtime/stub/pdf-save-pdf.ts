import { getUiLang } from '@genoffice/i18n'
import { PDFDocument } from 'pdf-lib'
import * as original from '../../../apps/pdf/src/main/save-pdf'
import { lockedAsBefore } from '../../apps/pdf-locked-again'
import { PDF_MENU_LABELS } from '../../apps/pdf-menu-labels'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { withDrawnAnnotations } from '../../pdf/drawn-annotations'
import { hasHiddenLayers } from '../../pdf/layers'
import { assertOpensWith } from '../../pdf/lock'
import { readFile, rename, rm } from '../node/fs-promises'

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

async function withoutHiddenLayers(file: Uint8Array): Promise<PDFDocument> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  if (hasHiddenLayers(document)) throw new Error(PDF_MENU_LABELS[getUiLang()].hiddenLayers)
  return document
}

export const splitPagesBytes: typeof original.splitPagesBytes = (file, perPage) =>
  lockedAsBefore(file, async (unlocked) => {
    await withoutHiddenLayers(unlocked)
    return original.splitPagesBytes(unlocked, perPage)
  })

export const mergePagesBytes: typeof original.mergePagesBytes = (file, options) =>
  lockedAsBefore(file, async (unlocked) => {
    const document = await withoutHiddenLayers(unlocked)
    return original.mergePagesBytes(await withDrawnAnnotations(document), options)
  })
