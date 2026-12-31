import * as original from '../../../apps/sheets/src/renderer/save-actions'
import { lastEditsCalculated } from '../../../apps/sheets/src/renderer/formula-settle'
import { IPC_CHANNELS } from '../../../apps/sheets/src/shared/ipc-channels'
import { markSaveStarted } from '../../apps/sheets-undo-keeps-formulas'
import { isAutoSaveOn } from '../auto-save'
import { ipcRenderer } from '../electron-renderer'
import { isDocumentNew } from '../given-document'
import { awaitSavesWith } from '../saves-in-page'
import { t } from '../../../apps/sheets/src/renderer/i18n/locale'
import { showToast } from '../../../apps/sheets/src/renderer/toast-bus'
import { journalSize } from './sheets-edit-journal'
import { deliverAgain, hasUndeliveredFile, holdDocuments } from '../saved-files'

export * from '../../../apps/sheets/src/renderer/save-actions'

type OpenWorkbook = original.SaveContext['openLazyWorkbook']

const POLL_MS = 50

/** Univer warns of a protected range when the next file is opened while it still loads the saved one. */
let loadingSavedWorkbook: Promise<void> = Promise.resolve()

/** GenOffice reports a save whose second step failed as a success, because nothing is left to write. */
let lastSaveFailed = false
const { desktopApi } = window
const { onCloseSaveRequest, reportCloseSaveResult } = desktopApi
Object.assign(desktopApi, {
  onCloseSaveRequest: (save) =>
    onCloseSaveRequest(() => {
      lastSaveFailed = false
      save()
    }),
  async reportCloseSaveResult(isSaved) {
    await loadingSavedWorkbook
    reportCloseSaveResult(isSaved && !lastSaveFailed)
  },
} satisfies Partial<typeof desktopApi>)

/** GenOffice asks for the name of a new workbook when the person saves it first. */
let needsName = isDocumentNew()

let saving: Promise<unknown> = Promise.resolve()
async function untilSavedWorkbookIsOpen(): Promise<void> {
  await saving
  await loadingSavedWorkbook
}
ipcRenderer.prepareBeforeSending(IPC_CHANNELS.selectWorkbook, untilSavedWorkbookIsOpen)
awaitSavesWith(untilSavedWorkbookIsOpen)

async function untilFullyLoaded(
  workbook: original.SaveContext['lazyWorkbookRef'],
  firstRange: Promise<void>,
): Promise<void> {
  const opened = workbook.current
  await firstRange
  while (workbook.current === opened && opened?.flags.preloadRunning)
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
}

/**
 * GenOffice saves some workbooks in two steps, and both write the whole file under the same name. It opens the result
 * again after the last step that succeeded, and counts the edits as saved. An AutoSave waits for the last results first,
 * and the application may switch it off meanwhile.
 */
const save: typeof original.handleSave = async (ctx, mode, quiet, ...rest) => {
  if (mode === 'recovery' && isAutoSaveOn()) return { ok: false }
  const [, , session] = rest
  if (mode === 'save' && quiet && session !== 'reopen') {
    await lastEditsCalculated(ctx.univerRef.current)
    if (!isAutoSaveOn()) return { ok: false }
  }
  const workbook = ctx.lazyWorkbookRef.current
  if (workbook && mode !== 'recovery') markSaveStarted(workbook.editJournal)
  const refusals: Error[] = []
  let success = ''
  let isOver = false
  const saySuccess = (message: string) => {
    ctx.setMessage(message)
    if (!quiet) showToast(message)
  }
  /** GenOffice goes on with this context when the person chose .csv in Save As and then decides to keep the workbook. */
  const setMessage = (message: string) => {
    if (![t('appSaved'), t('appSavedTwoPhase')].includes(message)) ctx.setMessage(message)
    else if (isOver) saySuccess(message)
    else success = message
  }
  const showPendingEdits = () => {
    const journal = ctx.lazyWorkbookRef.current?.editJournal
    if (journal) ctx.setPendingEdits?.(journalSize(journal))
  }
  const deliver = async (send: () => Promise<void>) => {
    await send().catch((error: Error) => refusals.push(error))
    showPendingEdits()
  }
  const handOverHeldFiles = holdDocuments()
  let delivery = Promise.resolve()
  const openLazyWorkbook: OpenWorkbook = async (file, options) => {
    delivery = deliver(handOverHeldFiles)
    let firstRangeLoaded!: () => void
    const firstRange = new Promise<void>((resolve) => (firstRangeLoaded = resolve))
    const isOpen = await ctx.openLazyWorkbook(file, {
      ...options,
      onInitialRangeLoaded() {
        options?.onInitialRangeLoaded?.()
        firstRangeLoaded()
      },
    })
    showPendingEdits()
    if (isOpen) loadingSavedWorkbook = untilFullyLoaded(ctx.lazyWorkbookRef, firstRange)
    return isOpen ?? true
  }
  let outcome: Awaited<ReturnType<typeof original.handleSave>>
  try {
    outcome = await original.handleSave(
      { ...ctx, openLazyWorkbook, setMessage },
      needsName && mode === 'save' && !quiet ? 'save-as' : mode,
      quiet,
      ...rest,
    )
  } finally {
    await delivery
    await deliver(handOverHeldFiles)
  }
  if (mode === 'save' && outcome.reason === 'no-edits' && hasUndeliveredFile()) {
    await deliver(deliverAgain)
    if (refusals.length === 0) {
      success = t('appSaved')
      outcome = { ok: true }
    }
  }
  const nameStays = !quiet || refusals.length === 0
  if (outcome.ok && nameStays && mode !== 'recovery') needsName = false
  if (refusals.length > 0) {
    const { message } = refusals[0]!
    ctx.setMessage(message)
    if (!quiet) showToast(message, 'error')
    outcome = { ok: false, error: message }
  } else if (success) saySuccess(success)
  isOver = true
  lastSaveFailed = !outcome.ok
  return outcome
}

export const handleSave: typeof original.handleSave = (...args) => {
  const outcome = save(...args)
  saving = outcome.catch(() => {})
  return outcome
}
