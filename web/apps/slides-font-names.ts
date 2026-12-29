import {
  attachedIds,
  buildAllRenderSlides,
  resetFontMetrics,
  sessions,
} from '../../apps/slides/src/main/session-state'
import { ipcMain, webContents } from '../runtime/electron-main'
import { addFiles } from './slides-fonts'

const waiting = new Set<string>()

export function askPageForOtherName(family: string): void {
  if (waiting.size === 0)
    queueMicrotask(() => {
      for (const view of webContents.getAllWebContents()) view.send('fonts:not-found', [...waiting])
      waiting.clear()
    })
  waiting.add(family)
}

ipcMain.handle('fonts:other-names', (_event, families) => {
  const added = Object.entries(families as Record<string, string>).filter(([name, installedAs]) =>
    addFiles(name, installedAs),
  )
  if (added.length > 0) layOutAgain()
})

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
