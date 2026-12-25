import type {
  DeckPropertiesInfo,
  ExportPdfOp,
  PrintSlidesOp,
} from '../../apps/slides/src/shared/ipc'
import { buildPrintDocumentHtml } from '../../apps/slides/src/shared/print-html'
import { ipcRenderer } from '../runtime/electron-renderer'
import { printDocument } from '../runtime/print'
import { SLIDES_PDF_HTML } from './slides-pdf-html'
import './slides-print.css'

const addressOfPng = (base64: string): string =>
  URL.createObjectURL(
    new Blob([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], {
      type: 'image/png',
    }),
  )

async function nameOfDeck(): Promise<string> {
  const deck = (await ipcRenderer.invoke('slides:get-properties')) as DeckPropertiesInfo | null
  const file = deck?.file?.path.split('/').pop()
  return file?.replace(/\.[^.]+$/, '') ?? document.title
}

ipcRenderer.answerInPage('slides:print', async (op: PrintSlidesOp) => {
  const srcs: string[] = []
  try {
    for (const png of op.pngsBase64) srcs.push(addressOfPng(png))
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
  await printDocument(html, op.filePath.replace(/\.pdf$/, ''))
  return { ok: true, path: op.filePath }
})
