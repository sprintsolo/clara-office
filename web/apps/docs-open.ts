import type { WebContents } from 'electron'
import { DROP_OPEN_CHANNEL, sharedPathGrants } from '@genoffice/electron-utils'
import { strFromU8, unzipSync } from 'fflate'
import { requestDocsClose } from '../../apps/docs/src/main/docs-main'
import type { OpenDocxResult } from '../../apps/docs/src/shared/ipc'
import { OPENABLE_DOC_EXTENSIONS, docImportKindForPath } from '../../apps/docs/src/shared/open-file'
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
const conversionCopies = new Set<string>()
dialog.showSaveDialog = async (...args) => {
  const { defaultPath = '' } = args.at(-1) as { defaultPath?: string }
  if (!conversionCopies.delete(defaultPath)) return showSaveDialog(...args)
  doNotHandOverNextWrite(defaultPath)
  return { canceled: false, filePath: defaultPath }
}

async function whyNotReadAsOdf(bytes: Uint8Array): Promise<Refusal> {
  const { MAX_ODF_PART_BYTES } = await import('../../packages/odf2ooxml/src')
  const list = 'META-INF/manifest.xml'
  let largestPart = 0
  try {
    const manifest = unzipSync(bytes, {
      filter({ name, originalSize }) {
        largestPart = Math.max(largestPart, originalSize)
        return name === list && originalSize <= MAX_ODF_PART_BYTES
      },
    })[list]
    if (largestPart > MAX_ODF_PART_BYTES) return 'tooLarge'
    return strFromU8(manifest!).includes(':encryption-data') ? 'password' : 'unreadable'
  } catch {
    return 'unreadable'
  }
}
async function whyNotReadAsLegacyWord(bytes: Uint8Array): Promise<Refusal> {
  const { isLegacyDocError, openLegacyDoc } = await import('../../packages/doc2docx/src')
  try {
    openLegacyDoc(bytes)
  } catch (error) {
    if (isLegacyDocError(error) && error.code === 'encrypted') return 'password'
    if (isLegacyDocError(error) && error.code === 'limits_exceeded') return 'tooLarge'
  }
  return 'unreadable'
}
async function whyNotConverted(path: string): Promise<Refusal> {
  if (statSync(path)!.size > LARGEST_FILE) return 'tooLarge'
  const bytes = readFileSync(path) as Uint8Array
  return docImportKindForPath(path) === 'odf'
    ? whyNotReadAsOdf(bytes)
    : whyNotReadAsLegacyWord(bytes)
}

let openDocument: Open
let openTemplate: Open

async function openTemplateFile(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  dialog.showOpenDialog = async () => {
    dialog.showOpenDialog = showOpenDialog
    return { canceled: false, filePaths: [path] }
  }
  try {
    return await openTemplate(event)
  } finally {
    dialog.showOpenDialog = showOpenDialog
  }
}

async function openConverted(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  const copy = path.replace(/\.\w+$/, '.docx')
  conversionCopies.add(copy)
  const opened = await openDocument(event, path)
  const declined = conversionCopies.delete(copy)
  if (opened) return { ...opened, unsaved: true }
  return declined ? null : refuse(path, await whyNotConverted(path))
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

function discard(path: string): void {
  unreadFiles.delete(path)
  rmSync(path, { force: true })
}
async function openHandedFile(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  const opened = await openWordFile(event, path)
  if (!opened) discard(path)
  return opened
}

async function openDroppedFile(event: OpenEvent, paths: string[]): Promise<void> {
  const path = paths.findLast(isWordFile) ?? paths.at(-1)!
  paths.filter((other) => other !== path).forEach(discard)
  const opened = await openHandedFile(event, path)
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
