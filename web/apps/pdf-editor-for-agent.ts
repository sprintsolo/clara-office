import type { PdfAppDeps } from '../../apps/pdf/src/renderer/ai/tools'
import type { PdfRibbonHost } from '../../apps/pdf/src/renderer/ribbon/host'
import { isFileChanging } from './pdf-file-changes'

interface Panel {
  api: PdfAppDeps
  drawAgain(): void
}

let panel: Panel | null = null
let ribbon: PdfRibbonHost | null = null
let whenDrawn: (() => void)[] = []

export function showPanel(shown: Panel): () => void {
  panel = shown
  return () => {
    panel = null
    whenDrawn.forEach((tell) => tell())
    whenDrawn = []
  }
}
type Document = NonNullable<ReturnType<PdfAppDeps['doc']>>
let protection: { of: Document; willBeLocked: boolean } | null = null
export function noteProtection(willBeLocked: boolean): void {
  const of = panel?.api.doc()
  if (of) protection = { of, willBeLocked }
}
/** GenOffice opens the file again after a save, so what is noted for this document is not in the file yet. */
export async function isLockedOnceSaved(): Promise<boolean> {
  const shown = present().api.doc()!
  if (protection?.of === shown) return protection.willBeLocked
  return (await shown.getPermissions()) !== null
}
export const showRibbon = (shown: PdfRibbonHost): void => void (ribbon = shown)

const LONGEST_OPENING_MS = 5_000
const LONGEST_COUNTING_MS = 10_000
const LONGEST_WAIT_MS = 60_000
const POLL_MS = 50
async function becomes(isSo: () => boolean, longest: number): Promise<boolean> {
  const start = performance.now()
  while (!isSo()) {
    if (performance.now() - start > longest) return false
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  return true
}
async function until(isSo: () => boolean, longest: number, reason: string): Promise<void> {
  if (!(await becomes(isSo, longest))) throw new Error(reason)
}

export const untilOpen = () =>
  until(
    () => panel?.api.doc() != null && ribbon !== null,
    LONGEST_OPENING_MS,
    'the PDF is not open yet: it is still being read, or the user has to enter its password. Retry in a moment.',
  )
export const untilFileRests = () =>
  until(
    () => !isFileChanging(),
    LONGEST_WAIT_MS,
    'the PDF is still being saved or changed. Retry in a moment.',
  )
export const untilRibbonShows = (isSo: (shown: PdfRibbonHost) => boolean, reason: string) =>
  until(() => isSo(present().ribbon), LONGEST_WAIT_MS, reason)

export function present(): { api: PdfAppDeps; ribbon: PdfRibbonHost } {
  if (!panel || !ribbon) throw new Error('the PDF was closed or opened again. Read it again.')
  return { api: panel.api, ribbon }
}

/** GenOffice counts them in the background from the first question on, and says until then that it does not know. */
export const commentsAreCounted = () =>
  becomes(
    () => !present().api.annotationSummary().includes('has not been determined'),
    LONGEST_COUNTING_MS,
  )

/** React shows what a command changed only with the next drawing. */
export const untilDrawn = () =>
  new Promise<void>((resolve) => {
    if (!panel) return resolve()
    whenDrawn.push(resolve)
    panel.drawAgain()
  })
