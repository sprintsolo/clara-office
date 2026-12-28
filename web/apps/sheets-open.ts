import { OPENABLE_FAMILIES } from '@genoffice/electron-utils/openable-files'
import { queueWorkbookForView } from '../../apps/sheets/src/main/sheets-main'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import { dialog, post, wrapHandler, type WebContents } from '../runtime/electron-main'
import { isEmbedded, replaceDocument, untilSavesEnd } from '../runtime/host'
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

export function openWorkbooks(
  view: WebContents,
  initial: string,
  mayReplace: () => Promise<boolean>,
): void {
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
      const { mayGoOn, answer } = await askAboutEdits(mayReplace)
      if (mayGoOn) {
        await untilSavesEnd()
        queue(path)
        return path
      }
      if (answer === 'save') workbooks.sayNotSaved(path)
    }
    discard(path)
    return null
  }

  wrapHandler(IPC_CHANNELS.selectWorkbook, (open) => async (event) => {
    const isFirst = first !== null
    const path = first ?? (isEmbedded() ? null : await nextWorkbook())
    first = null
    if (path === null) return null
    try {
      const opened = (await open(event)) as object | null
      if (!opened) discard(path)
      else if (!('passwordRequired' in opened)) {
        if (isFirst) post({ type: 'given-document-read' })
        else replaceDocument(path)
      }
      return opened
    } catch (error) {
      workbooks.refuseBecauseOf(path, error)
      discard(path)
      throw error
    }
  })

  wrapHandler(IPC_CHANNELS.openEncryptedWorkbook, (open) => async (event, input) => {
    const opened = await open(event, input)
    if (!opened) return opened
    post({ type: 'given-document-read' })
    const { path } = input as { path: string }
    if (path !== initial) replaceDocument(path)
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
