import { geomDispSize } from '../../apps/pdf/src/renderer/annotations'
import type * as original from '../../apps/pdf/src/renderer/ocr-layer'
import { runAutoOcr as recognizeScans } from '../../apps/pdf/src/renderer/ocr-layer'
import { drawPageOnce } from '../../apps/pdf/src/renderer/render-turns'
import { ipcRenderer } from '../runtime/electron-renderer'
import { MAY_RECOGNIZE } from '../runtime/pdf-channels'
import type { SearchIndexCache } from '../runtime/stub/pdf-search'
import { goOn, isSaveUnderWay, passBegins, wasSavedDuringPass } from './interrupted-pass'
import { noteUnsavedWords } from './recognized-words'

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
const pagesRead = new WeakMap<Pass['doc'], Set<number>>()
let isDocumentReplaced = false

/** GenOffice reads every scan by itself. */
export const runAutoOcr: typeof original.runAutoOcr = async (pass) => {
  const { doc, signal } = pass
  if (pass.limit === undefined) {
    if (isDocumentReplaced) goOn()
    return NOT_ASKED_FOR
  }

  passBegins()
  let end = () => {}
  const ended = new Promise<null>((resolve) => {
    end = () => {
      resolve(null)
      // GenOffice ends the pass of a replaced document and starts the next one in the same task.
      isDocumentReplaced = wasSavedDuringPass()
      queueMicrotask(() => (isDocumentReplaced = false))
    }
  })
  signal.addEventListener('abort', end)

  const read = pagesRead.get(doc) ?? new Set<number>()
  pagesRead.set(doc, read)
  const readBefore = read.size
  const unread = Array.from({ length: doc.numPages }, (_, index) => index).filter(
    (index) => !read.has(index),
  )
  let failures = 0
  let isPageCut = false
  let isAllowed: Promise<unknown> | undefined
  try {
    const result = await recognizeScans({
      ...pass,
      cache: (pass.cache as SearchIndexCache).withoutLetters,
      limit: Infinity,
      candidates: async () => (readBefore > 0 ? unread : null),
      async render(...page) {
        isAllowed ??= ipcRenderer.invoke(MAY_RECOGNIZE)
        const answer = await Promise.race([isAllowed, ended])
        if (answer === false) throw new Error('text recognition was declined or did not start')
        return answer === null ? null : pass.render(...page)
      },
      async ocrPage(png) {
        try {
          const lines = await Promise.race([pass.ocrPage(png), ended])
          isPageCut = lines === null
          return lines ?? []
        } catch (error) {
          failures++
          throw error
        }
      },
      onPage(index, page) {
        read.add(index)
        if (page.words.length) noteUnsavedWords(doc)
        pass.onPage(index, page)
      },
      onProgress: (done, total) => pass.onProgress(readBefore + done, readBefore + total),
    })
    const [done, total] = [readBefore + result.done, readBefore + result.total]
    if (isPageCut) return { ...result, done, total, stop: 'cancelled' }
    const isBroken = result.done === 0 && failures > 0
    return { ...result, done, total, ...(isBroken && { stop: 'noEngine' }) }
  } finally {
    if (!isSaveUnderWay()) signal.removeEventListener('abort', end)
  }
}
