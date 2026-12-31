import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import type { LostPart } from '../pdf/compose'
import { post, wrapHandler, wrapHandlers } from '../runtime/electron-main'
import { PARTS_LEFT_OUT } from '../runtime/pdf-channels'
import { takePartsLeftOut } from './pdf-pages'

const COMPOSE_PAGES: string[] = [
  PDF_CHANNELS.save,
  PDF_CHANNELS.insertPdf,
  PDF_CHANNELS.replacePages,
  PDF_CHANNELS.extractPages,
  PDF_CHANNELS.splitPdf,
  PDF_CHANNELS.mergePdf,
]
const tell = (parts: readonly LostPart[]): void =>
  post({ type: 'event', channel: PARTS_LEFT_OUT, args: [parts] })

const tellThatAllIsBack = (): void => tell([])

export function tellWhatPageEditsLeaveOut(): void {
  wrapHandlers(
    (channel) => COMPOSE_PAGES.includes(channel),
    (_channel, handler) =>
      async (...args) => {
        const result = (await handler(...args)) as { ok: boolean }
        const parts = takePartsLeftOut()
        if (result.ok && parts.length) tell(parts)
        return result
      },
  )
  wrapHandler(PDF_CHANNELS.restoreFile, (restore) => async (...args) => {
    const result = (await restore(...args)) as { ok: boolean }
    if (result.ok) tellThatAllIsBack()
    return result
  })
}
