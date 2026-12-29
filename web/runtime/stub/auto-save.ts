import * as original from '@genoffice/ui'
import { isEmbedded } from '../embedded'
import { switchAutoSave } from '../auto-save'

export * from '@genoffice/ui'

const useAutoSaveOfApplication: typeof original.useAutoSavePref = (...args) => {
  const [isOn, choose] = original.useAutoSavePref(...args)
  switchAutoSave(isOn)
  return [isOn, choose]
}
const useNoAutoSave: typeof original.useAutoSavePref = () => [false, () => {}]

/** Alone, the page would download a file with every save. */
export const useAutoSavePref = isEmbedded ? useAutoSaveOfApplication : useNoAutoSave
