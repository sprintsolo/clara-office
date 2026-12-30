import { useSyncExternalStore } from 'react'
import * as original from '@genoffice/ui'
import { isEmbedded } from '../embedded'
import { switchAutoSave } from '../auto-save'
import { isShown, onShownChange } from '../shown'

export * from '@genoffice/ui'

const useAutoSaveOfApplication: typeof original.useAutoSavePref = (...args) => {
  const [isChosen, choose] = original.useAutoSavePref(...args)
  const isOn = useSyncExternalStore(onShownChange, () => isShown('showAutoSave')) && isChosen
  switchAutoSave(isOn)
  return [isOn, choose]
}
const useNoAutoSave: typeof original.useAutoSavePref = () => [false, () => {}]

/** Alone, the page would download a file with every save. */
export const useAutoSavePref = isEmbedded ? useAutoSaveOfApplication : useNoAutoSave
