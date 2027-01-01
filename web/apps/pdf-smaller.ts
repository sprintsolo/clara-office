import { PDFDocument } from 'pdf-lib'
import { writePdfAtomically } from '../../apps/pdf/src/main/atomic-write'
import { shrinkDocument, type ShrinkResult } from '../../apps/pdf/src/main/pdf-shrink'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { mayCarrySignature } from '../pdf/signatures'
import { dialog, wrapHandler } from '../runtime/electron-main'
import { readFileSync } from '../runtime/node/fs'
import { basename } from '../runtime/node/path'
import { shownPdf } from './pdf-document'
import { lockedAsBefore } from './pdf-locked-again'
import { notePartLeftOut, removeSignatures } from './pdf-pages'
import { passwordOfShownPdf } from './pdf-password'

async function writeSmallerCopy(file: Uint8Array, targetPath: string) {
  let changes: ShrinkResult | undefined
  let wasSigned = false
  const shrink = async (unlocked: Uint8Array) => {
    const document = await PDFDocument.load(unlocked, { updateMetadata: false })
    wasSigned = removeSignatures(document)
    changes = shrinkDocument(document)
    return document.save()
  }
  const smaller = await (isShownPdfLocked() ? lockedAsBefore(file, shrink) : shrink(file))
  if (smaller.length < file.length) {
    await writePdfAtomically(targetPath, smaller)
    if (wasSigned) notePartLeftOut('reduceFileSize', 'signatures')
  }
  return { targetPath, bytesBefore: file.length, bytesAfter: smaller.length, ...changes }
}

const isShownPdfLocked = () => passwordOfShownPdf() !== null

/** GenOffice makes no smaller copy of a locked PDF, and leaves a broken signature in that of a signed one. */
export function makeLockedAndSignedPdfsSmaller(): void {
  wrapHandler(PDF_CHANNELS.reduceFileSize, (reduce) => async (event, path) => {
    if (path !== shownPdf().path) return reduce(event, path)
    const file = readFileSync(path) as Uint8Array
    if (!isShownPdfLocked() && !mayCarrySignature(file)) return reduce(event, path)
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: basename(path).replace(/(\.pdf)?$/i, '-small.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    try {
      return { ok: true, ...(await writeSmallerCopy(file, filePath)) }
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) }
    }
  })
}
