import { getUiLang } from '@genoffice/i18n'
import { readAppSettings, writeAppSetting } from '../../apps/shell/src/main/app-settings'
import { dialog } from '../runtime/electron-main'
import { APP_SETTINGS_FILE } from '../runtime/settings'
import { RECOGNITION_LABELS } from './labels'
import { startRecognizer } from './recognizer'

/** In megabytes of a million bytes. */
export const DOWNLOAD_SIZE = 9
const KNOWS_RECOGNITION = 'knowsTextRecognition'
const RECOGNIZE = 0
const DECLINE = 1

const labelsNow = () => RECOGNITION_LABELS[getUiLang()]

async function isWanted(decline: 'cancel' | 'keepPictures'): Promise<boolean> {
  if (readAppSettings(APP_SETTINGS_FILE)[KNOWS_RECOGNITION]) return true
  const labels = labelsNow()
  const { response } = await dialog.showMessageBox({
    type: 'question',
    message: labels.question,
    detail: `${labels.download.replace('{size}', String(DOWNLOAD_SIZE))}\n\n${labels.limits}`,
    buttons: [labels.recognize, labels[decline]],
    defaultId: RECOGNIZE,
    cancelId: DECLINE,
  })
  return response === RECOGNIZE
}

/** Asks until the engine has started once in this browser. */
export async function mayRecognize(decline: 'cancel' | 'keepPictures'): Promise<boolean> {
  if (!(await isWanted(decline))) return false
  try {
    await startRecognizer()
    writeAppSetting(APP_SETTINGS_FILE, KNOWS_RECOGNITION, true)
    return true
  } catch (error) {
    console.error(error)
    const { notStarted, tryAgain } = labelsNow()
    await dialog.showMessageBox({ type: 'error', message: notStarted, detail: tryAgain })
    return false
  }
}
