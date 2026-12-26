import {
  DROP_OPEN_CHANNEL,
  sharedPathGrants,
  USER_FILE_PATHS_SEEN_CHANNEL,
} from '@genoffice/electron-utils'
import { dialog, ipcMain, post, untilCallsInProgressEnd, type WebContents } from './electron-main'
import { doNotHandOverNextWrite, handOverWritesTo, unreadFiles } from './host'
import { rmSync } from './node/fs'
import { basename } from './node/path'
import type { OpenFailure } from './protocol'

export type OpenEvent = { sender: WebContents }

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const reportOpenFailure = (failure: OpenFailure): void =>
  post({ type: 'open-failed', ...failure })

export function discard(path: string): void {
  unreadFiles.delete(path)
  rmSync(path, { force: true })
}

/** The shell keeps the paths that the user dropped, and GenOffice reads no other path that the page names. */
export function openDroppedFiles(
  isOwn: (path: string) => boolean,
  open: (event: OpenEvent, path: string) => Promise<unknown>,
  leftOut: { title: string; detail: string },
): void {
  ipcMain.on(USER_FILE_PATHS_SEEN_CHANNEL, (event: OpenEvent, paths: string[]) =>
    sharedPathGrants().grant(event.sender.id, paths),
  )
  ipcMain.on(DROP_OPEN_CHANNEL, async (event: OpenEvent, paths: string[]) => {
    const path = paths.findLast(isOwn) ?? paths.at(-1)!
    const others = paths.filter((other) => other !== path)
    others.forEach(discard)
    await open(event, path)
    if (others.length > 0)
      reportOpenFailure({
        file: others.map((other) => basename(other)).join(', '),
        ...leftOut,
      })
  })
}

const { showSaveDialog } = dialog
/** The buttons of the question that GenOffice asks about unsaved edits. It tells its caller only whether to go on. */
const ANSWERS = ['save', 'discard', 'cancel'] as const
export type Answer = (typeof ANSWERS)[number]
export async function askAboutEdits(
  mayReplace: () => Promise<boolean>,
): Promise<{ mayGoOn: boolean; answer: Answer | null }> {
  let answer: Answer | null = null
  const ask = dialog.showMessageBox
  dialog.showMessageBox = async (...args) => {
    const result = await ask(...args)
    answer = ANSWERS[result.response] ?? null
    return result
  }
  try {
    const mayGoOn = await mayReplace()
    return { mayGoOn, answer }
  } finally {
    dialog.showMessageBox = ask
  }
}

const convertedCopies = new Set<string>()
dialog.showSaveDialog = async (...args) => {
  const { defaultPath = '' } = args.at(-1) as { defaultPath?: string }
  if (!convertedCopies.delete(defaultPath)) return showSaveDialog(...args)
  doNotHandOverNextWrite(defaultPath)
  return { canceled: false, filePath: defaultPath }
}

/** GenOffice asks where to put a converted copy. Here the copy stays on the in-memory disk until the first save. */
export async function keepConvertedCopy<T>(
  path: string,
  extension: '.docx' | '.pptx',
  open: () => Promise<T>,
): Promise<{ opened: T; declined: boolean }> {
  const copy = path.replace(/\.\w+$/, extension)
  convertedCopies.add(copy)
  try {
    const opened = await open()
    return { opened, declined: convertedCopies.has(copy) }
  } finally {
    convertedCopies.delete(copy)
    handOverWritesTo(copy)
  }
}

export function oneAtATime<Args extends unknown[], T>(
  run: (...args: Args) => Promise<T>,
): (...args: Args) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve()
  return (...args) => {
    const result = last.then(() => run(...args))
    last = result.catch(() => {})
    return result
  }
}

export const untilSavesEnd = () =>
  untilCallsInProgressEnd((channel) => /:save(-as)?$/.test(channel))
