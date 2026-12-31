import { PDF_CHANNELS, type SavePdfRequest } from '../../apps/pdf/src/shared/ipc'
import { wrapHandler } from '../runtime/electron-main'
import { fetchWasm } from '../runtime/pdf-wasm'

const READ_CONTENT = [
  PDF_CHANNELS.validateTextEdits,
  PDF_CHANNELS.listPageImages,
  PDF_CHANNELS.pageImagePng,
  PDF_CHANNELS.pagePreviewPng,
  PDF_CHANNELS.savedStampPicture,
  PDF_CHANNELS.compareReadPdf,
  PDF_CHANNELS.compareReadOpen,
]
const editsContent = ({ textEdits, textInserts, imageEdits, redactions }: SavePdfRequest) =>
  [textEdits, textInserts, imageEdits, redactions].some((edits) => edits?.length)

export function fetchPdfiumWhenContentIsEdited(): void {
  for (const channel of READ_CONTENT)
    wrapHandler(channel, (read) => async (...args) => {
      await fetchWasm()
      return read(...args)
    })
  wrapHandler(PDF_CHANNELS.save, (save) => async (event, request) => {
    if (editsContent(request as SavePdfRequest))
      try {
        await fetchWasm()
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    return save(event, request)
  })
}
