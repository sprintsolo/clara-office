import { WrongPasswordError } from '../../apps/pdf/src/main/pdf-crypt'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { dialog, ipcMain, post, wrapHandler } from '../runtime/electron-main'
import { mkdtempSync, placeFile, readFileSync, rmSync } from '../runtime/node/fs'
import { tmpdir } from '../runtime/node/os'
import { basename, dirname, join } from '../runtime/node/path'
import {
  ASK_FOR_PASSWORD_OF_COMPARED,
  GIVE_UP_COMPARING,
  IS_PASSWORD_OF_COMPARED,
} from '../runtime/pdf-channels'
import { fetchWasm } from '../runtime/pdf-wasm'
import { decryptDocument } from '../runtime/stub/pdf-crypt'

interface Question {
  isRight(password: string): Promise<boolean>
  giveUp(): void
}
let question: Question | undefined
ipcMain.handle(IS_PASSWORD_OF_COMPARED, (_event, password) => question!.isRight(password as string))
ipcMain.on(GIVE_UP_COMPARING, () => question?.giveUp())

function unlockedByPerson(path: string, file: Uint8Array): Promise<Uint8Array | null> {
  question?.giveUp()
  post({ type: 'event', channel: ASK_FOR_PASSWORD_OF_COMPARED, args: [path] })
  return new Promise((resolve, reject) => {
    question = {
      async isRight(password) {
        try {
          resolve((await decryptDocument(file, password)).bytes)
        } catch (error) {
          if (error instanceof WrongPasswordError) return false
          reject(error)
        }
        return true
      },
      giveUp: () => resolve(null),
    }
  })
}

async function unlocked(path: string, file: Uint8Array): Promise<Uint8Array | null> {
  try {
    return (await decryptDocument(file, '')).bytes
  } catch (error) {
    return error instanceof WrongPasswordError ? unlockedByPerson(path, file) : file
  }
}

interface Comparison {
  unlockedCopy?: string
}
let choosing: Comparison | undefined
const { showOpenDialog } = dialog
dialog.showOpenDialog = async (...args) => {
  const comparison = choosing
  const chosen = await showOpenDialog(...args)
  const [path] = chosen.filePaths
  if (!comparison || chosen.canceled || !path) return chosen
  await fetchWasm()
  const bytes = await unlocked(path, readFileSync(path) as Uint8Array)
  if (!bytes) return { canceled: true, filePaths: [] }
  comparison.unlockedCopy = join(mkdtempSync(join(tmpdir(), 'compare-')), basename(path))
  placeFile(comparison.unlockedCopy, bytes)
  return { canceled: false, filePaths: [comparison.unlockedCopy] }
}

/** A browser asks for a file only shortly after a click, so PDFium is fetched when the file is chosen. */
export function compareWithLockedPdfs(): void {
  wrapHandler(PDF_CHANNELS.compareReadPdf, (read) => async (event) => {
    const comparison: Comparison = {}
    choosing = comparison
    const reading = read(event)
    choosing = undefined
    try {
      return await reading
    } finally {
      const { unlockedCopy } = comparison
      if (unlockedCopy) rmSync(dirname(unlockedCopy), { recursive: true })
    }
  })
}
