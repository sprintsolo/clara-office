import type {
  DeckPropertiesInfo,
  ExportPdfOp,
  PrintSlidesOp,
} from '../../apps/slides/src/shared/ipc'
import { buildPrintDocumentHtml } from '../../apps/slides/src/shared/print-html'
import { ipcRenderer } from '../runtime/electron-renderer'
import { printDocument } from '../runtime/print'
import { SLIDES_PDF_HTML } from './slides-pdf-html'

const addressOfPng = (base64: string): string =>
  URL.createObjectURL(
    new Blob([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], {
      type: 'image/png',
    }),
  )

async function nameOfDeck(): Promise<string> {
  const deck = (await ipcRenderer.invoke('slides:get-properties')) as DeckPropertiesInfo | null
  return deck?.file?.path.split('/').pop() ?? document.title
}

ipcRenderer.answerInPage('slides:print', async (op: PrintSlidesOp) => {
  const srcs = op.pngsBase64.map(addressOfPng)
  try {
    const html = buildPrintDocumentHtml({
      ...op,
      srcs,
      ratio: op.widthPx / op.heightPx,
      layout: op.layout ?? 'full',
    })
    await printDocument(html, await nameOfDeck())
    return { ok: true }
  } catch (error) {
    return { ok: false, error: String(error) }
  } finally {
    srcs.forEach(URL.revokeObjectURL)
  }
})

ipcRenderer.answerInPage('slides:export-pdf', async (op: ExportPdfOp) => {
  const html = (await ipcRenderer.invoke(SLIDES_PDF_HTML, op)) as string
  await printDocument(html, op.filePath)
  return { ok: true, path: op.filePath }
})
