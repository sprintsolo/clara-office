import {
  attachedIds,
  buildAllRenderSlides,
  resetFontMetrics,
  sessions,
} from '../../apps/slides/src/main/session-state'
import { ipcMain, webContents } from '../runtime/electron-main'
import { addFilesOf, loadLocalFace, type NotFound } from './slides-fonts'

let waiting: NotFound[] = []

export function askPageFor(font: NotFound): void {
  if (waiting.length === 0)
    queueMicrotask(() => {
      for (const view of webContents.getAllWebContents()) view.send('fonts:not-found', waiting)
      waiting = []
    })
  waiting.push(font)
}

ipcMain.handle('fonts:other-name', (_event, name, family) => {
  if (addFilesOf(name as string, family as string)) layOutAgain()
})
ipcMain.handle('fonts:local-face', async (_event, name) => {
  await loadLocalFace(name as string)
  if (addFilesOf(name as string)) layOutAgain()
})

/** What GenOffice does after the user installs a font. */
function layOutAgain(): void {
  resetFontMetrics()
  for (const session of new Set(sessions.values())) {
    const { size } = session.opened.deck
    const slides = buildAllRenderSlides(session.opened, session.fitWidthPx)
    for (const id of attachedIds(session))
      webContents.fromId(id)?.send('slides:deck-changed', {
        slides,
        size: { cx: size.cx, cy: size.cy },
      })
  }
}
