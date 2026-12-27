import { audiencePresenterId } from '../../apps/slides/src/main/presenter-show'
import type { ShowInkEvent } from '../../apps/slides/src/shared/ipc'
import { BrowserWindow, ipcMain, wrapHandler, type WebContents } from '../runtime/electron-main'

interface Stroke {
  tool?: 'pen' | 'highlighter'
  color: string
  points: number[]
}

const activePresenters = new Set<number>()
const presenterStrokes = new Map<number, Stroke[]>()

function recordInk(presenterId: number, ev: ShowInkEvent): void {
  if (ev.type === 'clear') {
    presenterStrokes.set(presenterId, [])
  } else if (ev.type === 'set') {
    presenterStrokes.set(presenterId, [...ev.strokes])
  } else if (ev.type === 'stroke-start') {
    const strokes = presenterStrokes.get(presenterId) ?? []
    strokes.push({ tool: ev.tool ?? 'pen', color: ev.color, points: [ev.x, ev.y] })
    presenterStrokes.set(presenterId, strokes)
  } else if (ev.type === 'stroke-move') {
    const strokes = presenterStrokes.get(presenterId)
    const last = strokes?.at(-1)
    if (last) last.points = [...last.points, ev.x, ev.y]
  }
}

export function enableSlidesPresentation(): void {
  ipcMain.on('slides:presenter-ink', (event: { sender: WebContents }, ev: ShowInkEvent) => {
    recordInk(event.sender.id, ev)
  })

  wrapHandler('slides:presenter-start', (start) => async (event, ...args) => {
    const sender = (event as { sender: WebContents }).sender
    const wasActive = activePresenters.has(sender.id)
    const before = new Set(BrowserWindow.getAllWindows())
    const result = (await start(event, ...args)) as { audience: boolean }
    activePresenters.add(sender.id)
    const created = BrowserWindow.getAllWindows().find((win) => !before.has(win))
    if (!created) return result
    const opened = await created.waitForOpen()
    if (!opened) return { audience: false }
    if (wasActive && !sender.isDestroyed()) sender.send('slides:presenter-audience-changed', true)
    return { audience: true }
  })

  wrapHandler('slides:audience-ready', (ready) => async (event, ...args) => {
    const state = await ready(event, ...args)
    const sender = (event as { sender: WebContents }).sender
    const presenterId = audiencePresenterId(sender.id)
    const strokes = presenterId === undefined ? undefined : presenterStrokes.get(presenterId)
    if (strokes && strokes.length > 0 && !sender.isDestroyed()) {
      sender.send('slides:show-ink', { type: 'set', strokes })
    }
    return state
  })

  wrapHandler('slides:presenter-end', (end) => async (event, ...args) => {
    const sender = (event as { sender: WebContents }).sender
    activePresenters.delete(sender.id)
    presenterStrokes.delete(sender.id)
    return end(event, ...args)
  })
}
