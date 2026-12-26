import { getUiLang } from '@genoffice/i18n'
import {
  MEASUREMENT_UNIT_CHANNELS,
  defaultMeasurementUnit,
  isMeasurementUnit,
  type MeasurementUnitState,
} from '@genoffice/ui/measurement'
import { readAppSettings, writeAppSetting } from '../../apps/shell/src/main/app-settings'
import { app, ipcMain, type eventFrom } from '../runtime/electron-main'

const settings = `${app.getPath('userData')}/app-settings.json`

function chosenUnit(): MeasurementUnitState {
  const { measurementUnit } = readAppSettings(settings)
  return isMeasurementUnit(measurementUnit)
    ? { unit: measurementUnit, explicit: true }
    : { unit: defaultMeasurementUnit(getUiLang()), explicit: false }
}

export function answerMeasurementUnit(): void {
  ipcMain.handle(MEASUREMENT_UNIT_CHANNELS.get, chosenUnit)
  ipcMain.handle(MEASUREMENT_UNIT_CHANNELS.set, (event, unit) => {
    if (unit === null || isMeasurementUnit(unit)) {
      writeAppSetting(settings, 'measurementUnit', unit)
      const { sender } = event as ReturnType<typeof eventFrom>
      sender.send(MEASUREMENT_UNIT_CHANNELS.changed, chosenUnit())
    }
    return chosenUnit()
  })
}
