import { geomDispSize } from '../../apps/pdf/src/renderer/annotations'
import type * as original from '../../apps/pdf/src/renderer/ocr-layer'
import { runAutoOcr as recognizeScans } from '../../apps/pdf/src/renderer/ocr-layer'
import { drawPageOnce } from '../../apps/pdf/src/renderer/render-turns'
import { ipcRenderer } from '../runtime/electron-renderer'
import { MAY_RECOGNIZE } from '../runtime/pdf-channels'

export * from '../../apps/pdf/src/renderer/ocr-layer'

const LONGEST_SIDE = 2048

/** GenOffice draws like for the screen, and that stands still in a tab behind another one. */
export const renderPageForOcr: typeof original.renderPageForOcr = async (doc, index, geom) => {
  const { width, height } = geomDispSize(geom)
  try {
    const page = await doc.getPage(index + 1)
    const viewport = page.getViewport({
      scale: Math.min(4, Math.max(1.5, LONGEST_SIDE / Math.max(width, height, 1))),
      rotation: ((geom.rot % 360) + 360) % 360,
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    await drawPageOnce(page, { canvas, viewport, intent: 'print' })
    return canvas.toDataURL('image/png').split(',')[1] || null
  } catch {
    return null
  }
}

const NOT_ASKED_FOR: original.AutoOcrResult = {
  stop: 'complete',
  done: 0,
  total: 0,
  remaining: 0,
  pending: null,
}

type Pass = Parameters<typeof original.runAutoOcr>[0]
const readBeforeStop = new WeakMap<Pass['doc'], Set<number>>()
let isDocumentReplaced = false

/** GenOffice reads every scan by itself. Here that only goes on with a pass that a save interrupted. */
export const runAutoOcr: typeof original.runAutoOcr = async (pass) => {
  const { doc, signal } = pass
  if (pass.limit === undefined && !isDocumentReplaced) return NOT_ASKED_FOR

  let end = () => {}
  const ended = new Promise<null>((resolve) => {
    end = () => {
      resolve(null)
      // GenOffice ends the pass of a replaced document and starts the next one in the same task.
      isDocumentReplaced = true
      queueMicrotask(() => (isDocumentReplaced = false))
    }
  })
  signal.addEventListener('abort', end)

  const read = readBeforeStop.get(doc) ?? new Set<number>()
  const unread = Array.from({ length: doc.numPages }, (_, index) => index).filter(
    (index) => !read.has(index),
  )
  let failures = 0
  let isAllowed: Promise<unknown> | undefined
  try {
    const result = await recognizeScans({
      ...pass,
      limit: Infinity,
      candidates: async () => (read.size > 0 ? unread : null),
      async render(...page) {
        isAllowed ??= ipcRenderer.invoke(MAY_RECOGNIZE)
        const answer = await Promise.race([isAllowed, ended])
        if (answer === false) throw new Error('text recognition was declined or did not start')
        return answer === null ? null : pass.render(...page)
      },
      async ocrPage(png) {
        try {
          return (await Promise.race([pass.ocrPage(png), ended])) ?? []
        } catch (error) {
          failures++
          throw error
        }
      },
      onPage(index, page) {
        read.add(index)
        pass.onPage(index, page)
      },
    })
    if (result.stop === 'cancelled') readBeforeStop.set(doc, read)
    else readBeforeStop.delete(doc)
    return result.done === 0 && failures > 0 ? { ...result, stop: 'noEngine' } : result
  } finally {
    signal.removeEventListener('abort', end)
  }
}
