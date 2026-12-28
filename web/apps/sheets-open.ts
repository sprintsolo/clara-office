import { OPENABLE_FAMILIES } from '@genoffice/electron-utils/openable-files'
import { queueWorkbookForView } from '../../apps/sheets/src/main/sheets-main'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import { dialog, post, wrapHandler, type WebContents } from '../runtime/electron-main'
import { isEmbedded, untilSavesEnd } from '../runtime/host'
import { oneAtATime } from '../runtime/one-at-a-time'
import {
  askAboutEdits,
  discard,
  openDroppedFiles,
  sleep,
  type OpenEvent,
} from '../runtime/open-files'
import { filesOf } from './office-open'

const EXTENSIONS = OPENABLE_FAMILIES.xlsx
const workbooks = filesOf('Excel', EXTENSIONS)
const RETRY_MS = 200

export function openWorkbooks(view: WebContents, initial: string): void {
  const queue = (path: string) =>
    queueWorkbookForView(view as unknown as Parameters<typeof queueWorkbookForView>[0], path)
  let first: string | null = initial
  let dropped: string | null = null
  queue(initial)

  async function pick(): Promise<string | undefined> {
    const { filePaths } = await dialog.showOpenDialog({
      filters: [{ name: 'Excel', extensions: EXTENSIONS }],
    })
    return filePaths[0]
  }
  async function nextWorkbook(): Promise<string | null> {
    const handed = dropped
    dropped = null
    const path = handed ?? (await pick())
    if (!path) return null
    if (workbooks.acceptOrRefuse(path)) {
      queue(path)
      return path
    }
    discard(path)
    return null
  }

  wrapHandler(IPC_CHANNELS.selectWorkbook, (open) => async (event, ...args) => {
    const isFirst = first !== null
    const path = first ?? (isEmbedded() ? null : await nextWorkbook())
    first = null
    if (path === null) return null
    try {
      let opened: object | null = null
      const { answer } = isFirst
        ? { answer: null }
        : await askAboutEdits(async () => {
            opened = (await open(event, ...args)) as object | null
            return opened !== null
          })
      if (isFirst) opened = (await open(event, ...args)) as object | null
      if (!opened) {
        if (answer === 'save') workbooks.sayNotSaved(path)
        discard(path)
      } else {
        if (answer === 'save') await untilSavesEnd()
        if (isFirst && !('passwordRequired' in opened)) post({ type: 'given-document-read' })
      }
      return opened
    } catch (error) {
      workbooks.refuseBecauseOf(path, error)
      discard(path)
      throw error
    }
  })

  wrapHandler(IPC_CHANNELS.openEncryptedWorkbook, (open) => async (...args) => {
    const opened = await open(...args)
    if (opened) post({ type: 'given-document-read' })
    return opened
  })

  /** The page asks for the workbook when it is told to open one, and does not listen while it still loads another. */
  const openDropped = oneAtATime(async (_event: OpenEvent, path: string) => {
    if (!workbooks.acceptOrRefuse(path)) return discard(path)
    while (first !== null) await sleep(RETRY_MS)
    dropped = path
    while (dropped === path) {
      view.send(IPC_CHANNELS.menuAction, 'open')
      await sleep(RETRY_MS)
    }
  })
  openDroppedFiles(workbooks.isOwn, openDropped, workbooks)
}
