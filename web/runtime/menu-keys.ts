import { chordsOf, readAccelerator } from './accelerator'
import { ipcRenderer } from './electron-renderer'

let acceleratorOfChord = new Map<string, string>()

const UNDO_OF_A_TEXT_FIELD = ['CmdOrCtrl+Z', 'Shift+CmdOrCtrl+Z', 'CmdOrCtrl+Y']
const isUndoOfTextField = ({ target }: KeyboardEvent, accelerator: string) =>
  UNDO_OF_A_TEXT_FIELD.includes(accelerator) &&
  target instanceof Element &&
  target.matches('input, textarea')

function whenNothingUsed(event: KeyboardEvent, act: () => void): void {
  let settled = false
  const settle = () => {
    if (settled) return
    settled = true
    window.removeEventListener('keydown', settle)
    if (!event.defaultPrevented) act()
  }
  window.addEventListener('keydown', settle)
  for (const name of ['stopPropagation', 'stopImmediatePropagation'] as const) {
    const stop = event[name]
    event[name] = () => {
      stop.call(event)
      queueMicrotask(settle)
    }
  }
}

/** Gives the application menu the keys the editor did not use, as Electron does. */
export function runApplicationMenuFromKeys(): void {
  ipcRenderer.on('application-menu:accelerators', (_event: unknown, accelerators: string[]) => {
    acceleratorOfChord = new Map(
      accelerators.map((accelerator) => [readAccelerator(accelerator).chord, accelerator]),
    )
  })
  window.addEventListener(
    'keydown',
    (event) => {
      const chord = chordsOf(event).find((each) => acceleratorOfChord.has(each))
      if (!chord) return
      const accelerator = acceleratorOfChord.get(chord)!
      if (isUndoOfTextField(event, accelerator)) return
      whenNothingUsed(event, () => {
        event.preventDefault()
        if (document.querySelector('dialog:modal')) return
        ipcRenderer.send('application-menu:press', accelerator)
      })
    },
    { capture: true },
  )
}
