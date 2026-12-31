import { getUiLang } from '@genoffice/i18n'
import { readAppSettings, writeAppSetting } from '../../apps/shell/src/main/app-settings'
import { dialog } from '../runtime/electron-main'
import { APP_SETTINGS_FILE } from '../runtime/settings'
import { RECOGNITION_LABELS } from './labels'
import { startRecognizer } from './recognizer'

const MEGABYTES_TO_DOWNLOAD = 9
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
    detail: `${labels.download.replace('{size}', String(MEGABYTES_TO_DOWNLOAD))}\n\n${labels.limits}`,
    buttons: [labels.recognize, labels[decline]],
    defaultId: RECOGNIZE,
    cancelId: DECLINE,
  })
  if (response !== RECOGNIZE) return false
  writeAppSetting(APP_SETTINGS_FILE, KNOWS_RECOGNITION, true)
  return true
}

async function askAndStart(decline: 'cancel' | 'keepPictures'): Promise<boolean> {
  if (!(await isWanted(decline))) return false
  try {
    await startRecognizer()
    return true
  } catch (error) {
    console.error(error)
    const { notStarted, tryAgain } = labelsNow()
    await dialog.showMessageBox({ type: 'error', message: notStarted, detail: tryAgain })
    return false
  }
}

let answer: Promise<boolean> | undefined

export function mayRecognize(decline: 'cancel' | 'keepPictures'): Promise<boolean> {
  answer ??= askAndStart(decline).finally(() => (answer = undefined))
  return answer
}
