import { chordsLikeliestFirst, readAccelerator } from '../runtime/accelerator'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'

const SAVE_AS = readAccelerator('CmdOrCtrl+Shift+S').chord

/** GenOffice's window saves on every S that is pressed with the command key, before the menu hears of Save As. */
export function runPdfMenuFromKeys(): void {
  runApplicationMenuFromUnusedKeys()
  window.addEventListener(
    'keydown',
    (event) => {
      if (chordsLikeliestFirst(event).includes(SAVE_AS)) event.stopImmediatePropagation()
    },
    { capture: true },
  )
}
