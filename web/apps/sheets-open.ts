import { OPENABLE_FAMILIES } from '@genoffice/electron-utils/openable-files'
import { queueWorkbookForView } from '../../apps/sheets/src/main/sheets-main'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import { dialog, wrapHandler, type WebContents } from '../runtime/electron-main'
import {
  discard,
  oneAtATime,
  openDroppedFiles,
  sleep,
  untilSavesEnd,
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
  let waiting: string | null = null
  function queue(path: string): void {
    waiting = path
    queueWorkbookForView(view as unknown as Parameters<typeof queueWorkbookForView>[0], path)
  }
  queue(initial)

  async function maybeReplaceWith(path: string): Promise<boolean> {
    if (workbooks.acceptOrRefuse(path)) {
      await untilSavesEnd()
      if (await mayReplace()) return true
    }
    discard(path)
    return false
  }
  async function pick(): Promise<string | null> {
    const { filePaths } = await dialog.showOpenDialog({
      filters: [{ name: 'Excel', extensions: EXTENSIONS }],
    })
    return filePaths[0] && (await maybeReplaceWith(filePaths[0])) ? filePaths[0] : null
  }

  wrapHandler(IPC_CHANNELS.selectWorkbook, (open) => async (event) => {
    const picked = waiting === null ? await pick() : null
    if (picked !== null) queue(picked)
    const path = waiting
    if (path === null) return null
    waiting = null
    try {
      const opened = await open(event)
      if (!opened) discard(path)
      return opened
    } catch (error) {
      workbooks.refuseBecauseOf(path, error)
      discard(path)
      throw error
    }
  })

  /** The page asks for the workbook when it is told to open one, and does not listen while it still loads another. */
  const openDropped = oneAtATime(async (_event: OpenEvent, path: string) => {
    while (waiting !== null) await sleep(RETRY_MS)
    if (!(await maybeReplaceWith(path))) return
    queue(path)
    while (waiting === path) {
      view.send(IPC_CHANNELS.menuAction, 'open')
      await sleep(RETRY_MS)
    }
  })
  openDroppedFiles(workbooks.isOwn, openDropped, workbooks.leftOut)
}
