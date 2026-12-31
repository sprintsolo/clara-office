import { PDFDocument } from 'pdf-lib'
import { writePdfAtomically } from '../../apps/pdf/src/main/atomic-write'
import { shrinkDocument, type ShrinkResult } from '../../apps/pdf/src/main/pdf-shrink'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { dialog, wrapHandler } from '../runtime/electron-main'
import { readFileSync } from '../runtime/node/fs'
import { basename } from '../runtime/node/path'
import { shownPdf } from './pdf-document'
import { lockedAsBefore } from './pdf-locked-again'
import { passwordOfShownPdf } from './pdf-password'

async function writeSmallerCopy(path: string, targetPath: string) {
  const file = readFileSync(path) as Uint8Array
  let changes: ShrinkResult | undefined
  const smaller = await lockedAsBefore(file, async (unlocked) => {
    const document = await PDFDocument.load(unlocked, { updateMetadata: false })
    changes = shrinkDocument(document)
    return document.save()
  })
  if (smaller.length < file.length) await writePdfAtomically(targetPath, smaller)
  return { targetPath, bytesBefore: file.length, bytesAfter: smaller.length, ...changes }
}

/** GenOffice makes no smaller copy of a locked PDF. */
export function makeLockedPdfsSmaller(): void {
  wrapHandler(PDF_CHANNELS.reduceFileSize, (reduce) => async (event, path) => {
    if (passwordOfShownPdf() === null || path !== shownPdf().path) return reduce(event, path)
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: basename(path as string).replace(/(\.pdf)?$/i, '-small.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    try {
      return { ok: true, ...(await writeSmallerCopy(path as string, filePath)) }
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) }
    }
  })
}
