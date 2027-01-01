import type { PdfApi } from '../../apps/pdf/src/shared/ipc'
import type { PdfRibbonHost } from '../../apps/pdf/src/renderer/ribbon/host'
import { NOT_CHANGEABLE } from './pdf-agent-answers'
import { present, untilDrawn, untilRibbonShows } from './pdf-editor-for-agent'

type Restoring = ReturnType<PdfApi['restoreFile']>
type ChangeInFile = { in: 'file'; copyBefore: string | undefined; copyAfter: string }
type Change =
  | { in: 'edits'; step: PdfRibbonHost['undoStack'][number] }
  | { in: 'marks'; ids: readonly string[] }
  | ChangeInFile

const NOTHING_OF_YOURS =
  'there is no change of yours to undo: you made none, it was undone already, the user undid it and did it again, or the PDF was saved or opened again since'
const USER_EDITED_SINCE =
  'the user has edited since your last change, and undoing would take that back too. Nothing was undone. ' +
  'Read the PDF again and correct your change with another one.'
const NOTHING_CHANGED = 'nothing was changed. Read the PDF again.'
const NOT_UNDONE = 'the change could not be undone. Read the PDF again.'

let changes: Change[] = []

/** GenOffice copies the file before and after each change that it writes at once, whoever makes it, and drops the copy when nothing was written. */
let copies: string[] = []
let restored = 0
let restoring: Restoring | null = null
const { snapshotFile, restoreFile, dropSnapshots } = window.pdfApi
window.pdfApi.snapshotFile = async (path) => {
  const result = await snapshotFile(path)
  if (result.ok) copies.push(result.snapshot)
  return result
}
window.pdfApi.dropSnapshots = (dropped) => {
  copies = copies.filter((copy) => !dropped.includes(copy))
  return dropSnapshots(dropped)
}
window.pdfApi.restoreFile = (request) => {
  copies.push(`restored ${(restored += 1)}`)
  return (restoring = restoreFile(request))
}

function isKept(change: Change, ribbon: PdfRibbonHost): boolean {
  if (change.in === 'edits') return ribbon.undoStack.includes(change.step)
  if (change.in === 'file') return ribbon.written.undo > 0 && copies.includes(change.copyAfter)
  return ribbon.redactions.some(({ id }) => change.ids.includes(id))
}
function isLatest(change: Change, { undoStack, dirty }: PdfRibbonHost): boolean {
  if (change.in === 'edits') return undoStack.at(-1) === change.step
  if (change.in === 'file') return !dirty && copies.at(-1) === change.copyAfter
  return true
}

export interface Done {
  output: string
  isChange: boolean
  marked: PdfRibbonHost['redactions'][number]['rect'][]
}
export async function noteChange(run: () => Promise<Done>): Promise<string> {
  const { undoStack } = present().ribbon
  const copyBefore = copies.at(-1)
  const { output, isChange, marked } = await run()
  await untilDrawn()
  const { ribbon } = present()
  if (marked.length > 0) {
    const marks = ribbon.redactions.filter(({ rect }) => marked.includes(rect))
    changes.push({ in: 'marks', ids: marks.map(({ id }) => id) })
    return output
  }
  if (!isChange) return output
  const steps = ribbon.undoStack.filter((step) => !undoStack.includes(step))
  const copyAfter = copies.at(-1)
  const isInFile = copyAfter !== undefined && copyAfter !== copyBefore
  if (steps.length === 0 && !isInFile)
    throw new Error(present().api.readOnly() ? NOT_CHANGEABLE : NOTHING_CHANGED)
  if (steps.length === 1) changes.push({ in: 'edits', step: steps[0]! })
  if (steps.length === 0 && isInFile) changes.push({ in: 'file', copyBefore, copyAfter })
  return output
}

async function undoInFile({ copyBefore }: ChangeInFile, ribbon: PdfRibbonHost): Promise<void> {
  restoring = null
  ribbon.undo()
  const result = await (restoring as Restoring | null)
  if (!result) throw new Error(NOT_UNDONE)
  if (!result.ok) throw new Error(result.error)
  await untilRibbonShows(({ written }) => written.redo > ribbon.written.redo, NOT_UNDONE)
  const before = changes.at(-2)
  if (before?.in === 'file' && before.copyAfter === copyBefore) before.copyAfter = copies.at(-1)!
}

export async function undoLatestChange(): Promise<void> {
  const { ribbon } = present()
  changes = changes.filter((change) => isKept(change, ribbon))
  const latest = changes.at(-1)
  if (!latest) throw new Error(NOTHING_OF_YOURS)
  if (!isLatest(latest, ribbon)) throw new Error(USER_EDITED_SINCE)
  if (latest.in === 'file') await undoInFile(latest, ribbon)
  else {
    if (latest.in === 'edits') ribbon.undo()
    else ribbon.setRedactions((marks) => marks.filter(({ id }) => !latest.ids.includes(id)))
    await untilDrawn()
    if (isKept(latest, present().ribbon)) throw new Error(NOT_UNDONE)
  }
  changes = changes.filter((change) => change !== latest)
}
