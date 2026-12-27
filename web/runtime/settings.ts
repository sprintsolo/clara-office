/** The part of GenOffice's shell that keeps the settings of the user and tells the editors when one changes. */
import {
  AUTHOR_NAME_KEY,
  readAuthorNameSetting,
  sanitizeAuthorName,
} from '@genoffice/electron-utils'
import { getUiLang, normalizeLang, setUiLang } from '@genoffice/i18n'
import {
  MEASUREMENT_UNIT_CHANNELS,
  defaultMeasurementUnit,
  isMeasurementUnit,
  type MeasurementUnitState,
} from '@genoffice/ui/measurement'
import {
  readAppSettings,
  writeAppSetting,
  writeAppSettings,
} from '../../apps/shell/src/main/app-settings'
import type { EditorSettings } from '../embed/embed'
import { app, ipcMain, webContents } from './electron-main'
import { makeDirs } from './fs-tree'
import { changeLanguage } from './language'

makeDirs(app.getPath('userData'))
const settings = `${app.getPath('userData')}/app-settings.json`
const read = (name: string) => readAppSettings(settings)[name]

function tellEditors(channel: string, value: unknown): void {
  for (const each of webContents.getAllWebContents()) each.send(channel, value)
}

function unitState(): MeasurementUnitState {
  const chosen = read('measurementUnit')
  return isMeasurementUnit(chosen)
    ? { unit: chosen, explicit: true }
    : { unit: defaultMeasurementUnit(getUiLang()), explicit: false }
}
function setUnit(unit: unknown): MeasurementUnitState {
  if (unit === null || isMeasurementUnit(unit)) {
    writeAppSetting(settings, 'measurementUnit', unit)
    tellEditors(MEASUREMENT_UNIT_CHANNELS.changed, unitState())
  }
  return unitState()
}

const DEFAULTS = { theme: 'system', documentTheme: 'follow' }
ipcMain.handle('app:get-theme', () => read('theme') ?? DEFAULTS.theme)
ipcMain.handle('app:get-document-theme', () => read('documentTheme') ?? DEFAULTS.documentTheme)
ipcMain.handle('app:get-author-name', () => readAuthorNameSetting(settings))
ipcMain.handle(MEASUREMENT_UNIT_CHANNELS.get, unitState)
ipcMain.handle(MEASUREMENT_UNIT_CHANNELS.set, (_event, unit) => setUnit(unit))

export async function speak(language: string): Promise<void> {
  await changeLanguage(language)
  app.language = language
  setUiLang(normalizeLang(language))
}

export async function applySettings(
  { language, theme, author, measurementUnit, autoSave }: Partial<EditorSettings>,
  drawMenu: () => void,
): Promise<void> {
  if (language !== undefined) {
    await speak(language)
    drawMenu()
    tellEditors('app:language-changed', getUiLang())
    tellEditors(MEASUREMENT_UNIT_CHANNELS.changed, unitState())
  }
  if (theme !== undefined) {
    writeAppSetting(settings, 'theme', theme)
    tellEditors('app:theme-changed', theme)
  }
  if (author !== undefined) {
    writeAppSetting(settings, AUTHOR_NAME_KEY, sanitizeAuthorName(author))
    tellEditors('app:author-name-changed', readAuthorNameSetting(settings))
  }
  if (measurementUnit !== undefined) setUnit(measurementUnit)
  if (autoSave !== undefined) {
    const autoSaveDefaultUpdatedAt = Date.now()
    writeAppSettings(settings, { autoSaveDefault: autoSave, autoSaveDefaultUpdatedAt })
    tellEditors('app:auto-save-default-changed', {
      on: autoSave,
      updatedAt: autoSaveDefaultUpdatedAt,
    })
  }
}
