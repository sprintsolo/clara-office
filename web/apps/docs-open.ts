import type { WebContents } from 'electron'
import { DROP_OPEN_CHANNEL, sharedPathGrants } from '@genoffice/electron-utils'
import { strFromU8, unzipSync } from 'fflate'
import { requestDocsClose } from '../../apps/docs/src/main/docs-main'
import type { OpenDocxResult } from '../../apps/docs/src/shared/ipc'
import { OPENABLE_DOC_EXTENSIONS, docImportKindForPath } from '../../apps/docs/src/shared/open-file'
import { isLegacyDocError, openLegacyDoc } from '../../packages/doc2docx/src'
import { dialog, ipcMain, wrapHandler } from '../runtime/electron-main'
import { doNotHandOverNextWrite, unreadFiles } from '../runtime/host'
import { readFileSync, rmSync, statSync } from '../runtime/node/fs'
import { REFUSALS, type Refusal } from './docs-refusals'

type OpenEvent = { sender: WebContents }
type Open = (event: OpenEvent, path?: string) => Promise<OpenDocxResult>

const LARGEST_FILE = 512 * 1024 * 1024
const HANCOM = /^hwpx?$/
const WORD_FILES = [...OPENABLE_DOC_EXTENSIONS.filter((name) => !HANCOM.test(name)), 'dotx']
const extensionOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()
const isWordFile = (path: string) => WORD_FILES.includes(extensionOf(path))
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

async function refuse(path: string, reason: Refusal): Promise<null> {
  await dialog.showMessageBox({
    type: 'error',
    message: REFUSALS.title,
    detail: `${nameOf(path)}: ${REFUSALS[reason]}`,
  })
  return null
}

const refuseProtected =
  (open: Open): Open =>
  async (event, path) => {
    const opened = await open(event, path)
    return opened && 'needsPassword' in opened ? refuse(opened.path, 'password') : opened
  }

const { showOpenDialog, showSaveDialog } = dialog
const copiesToName = new Set<string>()
dialog.showSaveDialog = async (...args) => {
  const { defaultPath = '' } = args.at(-1) as { defaultPath?: string }
  if (!copiesToName.delete(defaultPath)) return showSaveDialog(...args)
  doNotHandOverNextWrite(defaultPath)
  return { canceled: false, filePath: defaultPath }
}

function hasEncryptedParts(odf: Uint8Array): boolean {
  const list = 'META-INF/manifest.xml'
  try {
    const manifest = unzipSync(odf, { filter: ({ name }) => name === list })[list]
    return manifest !== undefined && strFromU8(manifest).includes(':encryption-data')
  } catch {
    return false
  }
}
function whyNotConverted(path: string): Refusal {
  if (statSync(path)!.size > LARGEST_FILE) return 'tooLarge'
  const bytes = readFileSync(path) as Uint8Array
  if (docImportKindForPath(path) === 'odf')
    return hasEncryptedParts(bytes) ? 'password' : 'unreadable'
  try {
    openLegacyDoc(bytes)
  } catch (error) {
    if (isLegacyDocError(error) && error.code === 'encrypted') return 'password'
    if (isLegacyDocError(error) && error.code === 'limits_exceeded') return 'tooLarge'
  }
  return 'unreadable'
}

let openDocument: Open
let openTemplate: Open

async function openTemplateFile(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  dialog.showOpenDialog = async () => {
    dialog.showOpenDialog = showOpenDialog
    return { canceled: false, filePaths: [path] }
  }
  return openTemplate(event)
}

async function openConverted(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  const copy = path.replace(/\.\w+$/, '.docx')
  copiesToName.add(copy)
  const opened = await openDocument(event, path)
  const declined = copiesToName.delete(copy)
  return opened || declined ? opened : refuse(path, whyNotConverted(path))
}

async function openWordFile(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  if (HANCOM.test(extensionOf(path))) return refuse(path, 'hancom')
  if (!isWordFile(path)) return refuse(path, 'otherKind')
  const unread = unreadFiles.get(path)
  if (unread) return refuse(path, unread.size > LARGEST_FILE ? 'tooLarge' : 'unreadable')
  try {
    if (extensionOf(path) === 'dotx') return await openTemplateFile(event, path)
    sharedPathGrants().grant(event.sender.id, [path])
    return docImportKindForPath(path)
      ? await openConverted(event, path)
      : await openDocument(event, path)
  } catch (error) {
    console.error(error)
    return refuse(path, error instanceof RangeError ? 'tooLarge' : 'unreadable')
  }
}

async function openHandedFile(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  const opened = await openWordFile(event, path)
  if (!opened) {
    unreadFiles.delete(path)
    rmSync(path, { force: true })
  }
  return opened
}

async function openDroppedFile(event: OpenEvent, paths: string[]): Promise<void> {
  const opened = await openHandedFile(event, paths.findLast(isWordFile) ?? paths.at(-1)!)
  if (opened && (await requestDocsClose(event.sender))) event.sender.send('docs:opened', opened)
}

const replaceHandler = (channel: string, replace: (open: Open) => Open) =>
  wrapHandler(channel, (open) => replace(open as Open) as typeof open)

export function openOtherFiles(): void {
  replaceHandler('docs:consume-pending-open', refuseProtected)
  replaceHandler('docs:open-template', (open) => (openTemplate = refuseProtected(open)))
  replaceHandler('docs:open-path', (open) => {
    openDocument = refuseProtected(open)
    return (event, path) => openWordFile(event, path!)
  })
  replaceHandler('docs:open', () => async (event) => {
    const { filePaths } = await showOpenDialog({
      filters: [{ name: 'Word', extensions: WORD_FILES }],
    })
    return filePaths[0] ? openHandedFile(event, filePaths[0]) : null
  })
  ipcMain.on(DROP_OPEN_CHANNEL, (event, paths) => void openDroppedFile(event, paths))
}
