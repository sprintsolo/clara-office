import { fontCoversText } from '../../apps/pdf/src/main/font-cmap'
import {
  PDF_CHANNELS,
  type SavePdfRequest,
  type ValidateTextEditsRequest,
} from '../../apps/pdf/src/shared/ipc'
import { drawFieldsWithFonts } from '../pdf/draw-fields'
import { inWholeSyllables } from '../pdf/drawn-letters'
import { wrapHandler } from '../runtime/electron-main'
import {
  loadKoreanFont,
  loadStandIn,
  noticingFailedFonts,
  noticingFailure,
  stopIfFontFailed,
} from '../runtime/pdf-fonts'
import { pathOfWasm } from '../runtime/pdf-wasm'
import { byName, editByName, insertByName, OFFERED_FONTS } from './pdf-font-choice'

function fontForField(text: string): Buffer | null {
  noticingFailure(() => pathOfWasm('harfbuzz'))
  const drawn = text.replace(/[\n\r]/g, ' ')
  const fonts = [loadKoreanFont, () => loadStandIn('arial', 'Regular')]
  for (const load of fonts) {
    const font = load()
    if (font && fontCoversText(font, drawn)) return font
  }
  return null
}

export function drawFieldsWithOwnFonts(): void {
  drawFieldsWithFonts(fontForField, stopIfFontFailed)
}

export function writeTextWithOwnFonts(): void {
  wrapHandler(PDF_CHANNELS.listEditFonts, () => () => OFFERED_FONTS)
  wrapHandler(
    PDF_CHANNELS.canDrawText,
    (answer) =>
      (event, text, font, ...style) =>
        answer(
          event,
          inWholeSyllables(text as string),
          byName(font as string | undefined),
          ...style,
        ),
  )
  wrapHandler(PDF_CHANNELS.validateTextEdits, (validate) => (event, given) => {
    const request = given as ValidateTextEditsRequest
    return validate(event, { ...request, edits: request.edits.map(editByName) })
  })
  wrapHandler(PDF_CHANNELS.save, (save) => async (event, given) => {
    const request = given as SavePdfRequest
    try {
      return await noticingFailedFonts(async () =>
        save(event, {
          ...request,
          textEdits: request.textEdits?.map(editByName),
          textInserts: request.textInserts?.map(insertByName),
        }),
      )
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  })
}
