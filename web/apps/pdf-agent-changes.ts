import type { PdfApi } from '../../apps/pdf/src/shared/ipc'
import type { PdfRibbonHost } from '../../apps/pdf/src/renderer/ribbon/host'
import { present, untilDrawn, untilRibbonShows } from './pdf-editor-for-agent'

type Restoring = ReturnType<PdfApi['restoreFile']>
type ChangeInFile = { in: 'file'; copiesBefore: number; copiesAfter: number }
type Change =
  | { in: 'edits'; step: PdfRibbonHost['undoStack'][number] }
  | { in: 'marks'; ids: readonly string[] }
  | ChangeInFile

const NOTHING_OF_YOURS =
  'there is no change of yours to undo: you made none, it was undone already, or the PDF was saved or opened again since'
const USER_EDITED_SINCE =
  'the user has edited since your last change, and undoing would take that back too. Nothing was undone. ' +
  'Read the PDF again and correct your change with another one.'
const NOT_UNDONE = 'the change could not be undone. Read the PDF again.'

let changes: Change[] = []

/** GenOffice copies the file before and after each change that it writes at once, whoever makes it. */
const COPIES_OF_ONE_CHANGE = 2
let copies = 0
let restoring: Restoring | null = null
const { snapshotFile, restoreFile } = window.pdfApi
window.pdfApi.snapshotFile = (path) => {
  copies += 1
  return snapshotFile(path)
}
window.pdfApi.restoreFile = (request) => {
  copies += 1
  return (restoring = restoreFile(request))
}

function isKept(change: Change, ribbon: PdfRibbonHost): boolean {
  if (change.in === 'edits') return ribbon.undoStack.includes(change.step)
  if (change.in === 'file') return ribbon.written.undo > 0
  return ribbon.redactions.some(({ id }) => change.ids.includes(id))
}
function isLatest(change: Change, { undoStack, dirty }: PdfRibbonHost): boolean {
  if (change.in === 'edits') return undoStack.at(-1) === change.step
  if (change.in === 'file') return !dirty && copies === change.copiesAfter
  return true
}

/** Notes what `run` changed as the agent's, unless the person changed something at the same time. */
export async function noteChange<T>(run: () => Promise<T>): Promise<T> {
  const { undoStack, redactions } = present().ribbon
  const copiesBefore = copies
  const result = await run()
  await untilDrawn()
  const { ribbon } = present()
  const steps = ribbon.undoStack.filter((step) => !undoStack.includes(step))
  const marks = ribbon.redactions.filter(({ id }) => redactions.every((each) => each.id !== id))
  if (marks.length > 0) changes.push({ in: 'marks', ids: marks.map(({ id }) => id) })
  if (steps.length === 1) changes.push({ in: 'edits', step: steps[0]! })
  if (steps.length === 0 && copies === copiesBefore + COPIES_OF_ONE_CHANGE)
    changes.push({ in: 'file', copiesBefore, copiesAfter: copies })
  return result
}

async function undoInFile({ copiesBefore }: ChangeInFile, ribbon: PdfRibbonHost): Promise<void> {
  restoring = null
  ribbon.undo()
  const result = await (restoring as Restoring | null)
  if (!result) throw new Error(NOT_UNDONE)
  if (!result.ok) throw new Error(result.error)
  await untilRibbonShows(({ written }) => written.redo > ribbon.written.redo, NOT_UNDONE)
  const before = changes.at(-2)
  if (before?.in === 'file' && before.copiesAfter === copiesBefore) before.copiesAfter = copies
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
