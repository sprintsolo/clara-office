import { sharedPathGrants } from '@genoffice/electron-utils'
import { strFromU8, unzipSync } from 'fflate'
import { requestDocsClose } from '../../apps/docs/src/main/docs-main'
import type { OpenDocxResult } from '../../apps/docs/src/shared/ipc'
import { OPENABLE_DOC_EXTENSIONS, docImportKindForPath } from '../../apps/docs/src/shared/open-file'
import { dialog, ipcMain, wrapHandler } from '../runtime/electron-main'
import {
  betweenCommandsOfAgents,
  isDocumentAt,
  isEmbedded,
  replaceDocument,
  unreadFiles,
} from '../runtime/host'
import { readFileSync, statSync } from '../runtime/node/fs'
import { basename } from '../runtime/node/path'
import {
  discard,
  keepConvertedCopy,
  openDroppedFiles,
  reportOpenFailure,
  withFilePicked,
  type OpenEvent,
} from '../runtime/open-files'
import { GIVE_TURN_BACK, TAKE_TURN } from './docs-page-channels'
import { documentHasPath } from './docs-passwords'
import { REFUSALS, type Refusal } from './docs-refusals'
import { LARGEST_FILE, REASONS } from './refusals'

type Open = (event: OpenEvent, path?: string) => Promise<OpenDocxResult>

const HANCOM = /^hwpx?$/
const WORD_FILES = [...OPENABLE_DOC_EXTENSIONS.filter((name) => !HANCOM.test(name)), 'dotx']
const extensionOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()
const isWordFile = (path: string) => WORD_FILES.includes(extensionOf(path))

function refuse(path: string, reason: Refusal): null {
  reportOpenFailure({
    reason: REASONS[reason],
    file: basename(path),
    title: REFUSALS.title,
    detail: REFUSALS[reason],
  })
  return null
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

async function openConverted(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  const { opened, declined } = await keepConvertedCopy(path, '.docx', () =>
    openDocument(event, path),
  )
  if (opened) return { ...opened, unsaved: true }
  return declined ? null : refuse(path, await whyNotConverted(path))
}

async function openWordFile(event: OpenEvent, path: string): Promise<OpenDocxResult> {
  if (HANCOM.test(extensionOf(path))) return refuse(path, 'hancom')
  if (!isWordFile(path)) return refuse(path, 'otherKind')
  const unread = unreadFiles.get(path)
  if (unread) return refuse(path, unread.size > LARGEST_FILE ? 'tooLarge' : 'unreadable')
  try {
    if (extensionOf(path) === 'dotx') return await withFilePicked(path, () => openTemplate(event))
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
  if (!opened) discard(path)
  return opened
}

async function openDroppedFile(event: OpenEvent, path: string): Promise<void> {
  const opened = await openHandedFile(event, path)
  if (!opened) return
  const pageAsksOnceDecrypted = 'needsPassword' in opened
  if (pageAsksOnceDecrypted || (await requestDocsClose(event.sender)))
    event.sender.send('docs:opened', opened)
}

const replaceHandler = (channel: string, replace: (open: Open) => Open) =>
  wrapHandler(channel, (open) => replace(open as Open) as typeof open)

export function followDocumentOfPage(): void {
  let isFirst = true
  ipcMain.handle('docs:document-replaced', (_event: unknown, path: string | null) => {
    documentHasPath(path)
    const isTheGivenOne = isFirst && isDocumentAt(path)
    isFirst = false
    if (!isTheGivenOne) replaceDocument(path)
  })
  let endTurn: (() => void) | undefined
  const untilPageGivesItBack = (granted: () => void) =>
    new Promise<void>((end) => {
      endTurn = end
      granted()
    })
  ipcMain.handle(
    TAKE_TURN,
    () =>
      new Promise<void>((granted) => {
        void betweenCommandsOfAgents(() => untilPageGivesItBack(granted))
      }),
  )
  ipcMain.handle(GIVE_TURN_BACK, () => {
    const end = endTurn
    endTurn = undefined
    end?.()
  })
}

export function openOtherFiles(): void {
  replaceHandler('docs:open-template', (open) => (openTemplate = open))
  replaceHandler('docs:open-path', (open) => {
    openDocument = open
    return (event, path) => openWordFile(event, path!)
  })
  replaceHandler('docs:open', () => async (event) => {
    if (isEmbedded()) return null
    const { filePaths } = await dialog.showOpenDialog({
      filters: [{ name: 'Word', extensions: WORD_FILES }],
    })
    return filePaths[0] ? openHandedFile(event, filePaths[0]) : null
  })
  openDroppedFiles(isWordFile, openDroppedFile, REFUSALS)
}
