import { isModalOpen } from '../../apps/pdf/src/renderer/modal-open'
import { chordsLikeliestFirst, readAccelerator } from '../runtime/accelerator'
import { isDialogOpen } from '../runtime/clipboard'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { savePdf } from './pdf-hand-over'

const SAVE = readAccelerator('CmdOrCtrl+S').chord
const SAVE_AS = readAccelerator('CmdOrCtrl+Shift+S').chord

const isChord = (chord: string, event: KeyboardEvent) => chordsLikeliestFirst(event).includes(chord)
/** On the desktop such a dialog is a window of the system, and GenOffice's window hears nothing. */
const isForDialog = ({ ctrlKey, metaKey }: KeyboardEvent) => (ctrlKey || metaKey) && isDialogOpen()

/** GenOffice's window saves on every S that is pressed with the command key, before the menu hears of Save As. */
export function runPdfMenuFromKeys(): void {
  runApplicationMenuFromUnusedKeys()
  window.addEventListener(
    'keydown',
    (event) => {
      if (isChord(SAVE_AS, event) || isForDialog(event)) return event.stopImmediatePropagation()
      if (!isChord(SAVE, event) || isModalOpen()) return
      event.preventDefault()
      event.stopImmediatePropagation()
      void savePdf()
    },
    { capture: true },
  )
}
