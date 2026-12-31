import { WrongPasswordError } from '../../apps/pdf/src/main/pdf-crypt'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { dialog, ipcMain, post, wrapHandler } from '../runtime/electron-main'
import { placeFile, readFileSync } from '../runtime/node/fs'
import {
  ASK_FOR_PASSWORD_OF_COMPARED,
  COMPARE_NOTHING,
  IS_PASSWORD_OF_COMPARED,
} from '../runtime/pdf-channels'
import { decryptDocument } from '../runtime/stub/pdf-crypt'

interface Question {
  isRight(password: string): Promise<boolean>
  giveUp(): void
}
let question: Question | undefined
ipcMain.handle(IS_PASSWORD_OF_COMPARED, (_event, password) => question!.isRight(password as string))
ipcMain.on(COMPARE_NOTHING, () => question?.giveUp())

const needsPassword = (file: Uint8Array): Promise<boolean> =>
  decryptDocument(file, '').then(
    () => false,
    (error) => error instanceof WrongPasswordError,
  )

function unlockInPlace(path: string, file: Uint8Array): Promise<boolean> {
  post({ type: 'event', channel: ASK_FOR_PASSWORD_OF_COMPARED, args: [path] })
  return new Promise((resolve, reject) => {
    question = {
      async isRight(password) {
        try {
          placeFile(path, (await decryptDocument(file, password)).bytes)
          resolve(true)
        } catch (error) {
          if (error instanceof WrongPasswordError) return false
          reject(error)
        }
        return true
      },
      giveUp: () => resolve(false),
    }
  })
}

let isComparing = false
const { showOpenDialog } = dialog
dialog.showOpenDialog = async (...args) => {
  const chosen = await showOpenDialog(...args)
  const [path] = chosen.filePaths
  if (!isComparing || chosen.canceled || !path) return chosen
  const file = readFileSync(path) as Uint8Array
  const isReadable = !(await needsPassword(file)) || (await unlockInPlace(path, file))
  return isReadable ? chosen : { canceled: true, filePaths: [] }
}

/** GenOffice compares with no PDF that needs a password. */
export function compareWithLockedPdfs(): void {
  wrapHandler(PDF_CHANNELS.compareReadPdf, (read) => async (event) => {
    isComparing = true
    try {
      return await read(event)
    } finally {
      isComparing = false
    }
  })
}
