import { OPENABLE_FAMILIES } from '@genoffice/electron-utils/openable-files'
import { queueWorkbookForView } from '../../apps/sheets/src/main/sheets-main'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import { dialog, post, wrapHandler, type WebContents } from '../runtime/electron-main'
import {
  betweenCommandsOfAgents,
  isEmbedded,
  replaceDocument,
  untilSavesEnd,
} from '../runtime/host'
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
    if (workbooks.acceptOrRefuse(path)) return path
    discard(path)
    return null
  }

  async function openOrRefuse(path: string, open: () => unknown): Promise<object | null> {
    try {
      const opened = (await open()) as object | null
      if (!opened) {
        discard(path)
        return null
      }
      if (path !== initial) await untilSavesEnd()
      if (!('passwordRequired' in opened)) {
        if (path === initial) post({ type: 'given-document-read' })
        else replaceDocument(path)
      }
      return opened
    } catch (error) {
      workbooks.refuseBecauseOf(path, error)
      discard(path)
      throw error
    }
  }

  wrapHandler(IPC_CHANNELS.selectWorkbook, (open) => async (event, ...args) => {
    const openQueued = () => open(event, ...args)
    if (first !== null) {
      first = null
      return openOrRefuse(initial, openQueued)
    }
    const path = isEmbedded() ? null : await nextWorkbook()
    if (path === null) return null
    return betweenCommandsOfAgents(async () => {
      queue(path)
      let opened: object | null = null
      const { mayGoOn, answer } = await askAboutEdits(async () => {
        opened = await openOrRefuse(path, openQueued)
        return opened !== null
      })
      if (!mayGoOn && answer === 'save') workbooks.sayNotSaved(path)
      return opened
    })
  })

  wrapHandler(
    IPC_CHANNELS.openEncryptedWorkbook,
    (open) => (event, input) =>
      betweenCommandsOfAgents(async () => {
        const { path } = input as { path: string }
        const opened = (await open(event, input)) as object | null
        if (!opened || 'failure' in opened) return opened
        post({ type: 'given-document-read' })
        if (path !== initial) replaceDocument(path)
        return opened
      }),
  )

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
