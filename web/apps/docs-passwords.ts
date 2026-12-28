import { setDocPassword, snapshotDocPassword } from '../../apps/docs/src/main/docx-encryption'
import { ipcMain, wrapHandler, type WebContents } from '../runtime/electron-main'
import { replaceDocument, setDocumentPath } from '../runtime/host'

type Saved = { ok: boolean; path?: string }

let openPath: string | null = null
export const pathOfDocument = (): string | null => openPath
export const documentHasPath = (path: string | null): void => void (openPath = path)

export function documentGetsPath(webContentsId: number, path: string): void {
  if (openPath === null) {
    const { password } = snapshotDocPassword(webContentsId, null)
    if (password !== null) setDocPassword(webContentsId, path, password)
  }
  documentHasPath(path)
}

/**
 * GenOffice finds a password by the path that the page names. After a save under another name the page names the old one
 * until it has read the file again, and for an agent it names none. Either way the file would lose its password.
 */
export function keepPasswordsWithTheirDocument(): void {
  let isFirst = true
  ipcMain.handle('docs:document-replaced', (_event: unknown, path: string | null) => {
    documentHasPath(path)
    if (isFirst) setDocumentPath(path)
    else replaceDocument(path)
    isFirst = false
  })
  const follow = async (save: unknown): Promise<Saved> => {
    const saved = (await save) as Saved
    if (saved.ok) openPath = saved.path ?? openPath
    return saved
  }
  wrapHandler(
    'docs:set-password',
    (set) => (event, _path, password) => set(event, openPath, password),
  )
  wrapHandler(
    'docs:save-as',
    (save) => (event, name, bytes) => follow(save(event, name, bytes, openPath)),
  )
  wrapHandler(
    'docs:save-new',
    (save) =>
      (...args) =>
        follow(save(...args)),
  )
  wrapHandler('docs:save-to', (save) => (event, ...args) => {
    const { sender } = event as { sender: WebContents }
    if (openPath) setDocPassword(sender.id, null, snapshotDocPassword(sender.id, openPath).password)
    return follow(save(event, ...args))
  })
}
