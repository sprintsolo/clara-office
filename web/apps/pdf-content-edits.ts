import { PDF_CHANNELS, type SavePdfRequest } from '../../apps/pdf/src/shared/ipc'
import imageCodecUrl from '../engine/dist/image-codec.wasm?url'
import { wrapHandler } from '../runtime/electron-main'
import { loadImageCodec } from '../runtime/image-codec'
import { fetchWasm } from '../runtime/pdf-wasm'

const READ_CONTENT = [
  PDF_CHANNELS.validateTextEdits,
  PDF_CHANNELS.listPageImages,
  PDF_CHANNELS.savedStampPicture,
  PDF_CHANNELS.compareReadPdf,
  PDF_CHANNELS.compareReadOpen,
]
const DRAW_PICTURES = [PDF_CHANNELS.pageImagePng, PDF_CHANNELS.pagePreviewPng]
const fetchForPictures = () => Promise.all([fetchWasm(), loadImageCodec(imageCodecUrl)])
const editsContent = ({ textEdits, textInserts, imageEdits, redactions }: SavePdfRequest) =>
  [textEdits, textInserts, imageEdits, redactions].some((edits) => edits?.length)

export function fetchPdfiumWhenContentIsEdited(): void {
  for (const channel of READ_CONTENT)
    wrapHandler(channel, (read) => async (...args) => {
      await fetchWasm()
      return read(...args)
    })
  for (const channel of DRAW_PICTURES)
    wrapHandler(channel, (draw) => async (...args) => {
      await fetchForPictures()
      return draw(...args)
    })
  wrapHandler(PDF_CHANNELS.save, (save) => async (event, given) => {
    const request = given as SavePdfRequest
    if (editsContent(request))
      try {
        await (request.imageEdits?.length ? fetchForPictures() : fetchWasm())
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    return save(event, request)
  })
}
