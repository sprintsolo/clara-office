import { chordsLikeliestFirst, readAccelerator } from './accelerator'
import { ipcRenderer } from './electron-renderer'

let acceleratorOfChord = new Map<string, string>()

const UNDO_OF_A_TEXT_FIELD = ['CmdOrCtrl+Z', 'Shift+CmdOrCtrl+Z', 'Ctrl+Y']
const TEXT_FIELD = 'textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color])'
const isUndoOfTextField = ({ target }: KeyboardEvent, chord: string) =>
  UNDO_OF_A_TEXT_FIELD.some((undo) => readAccelerator(undo).chord === chord) &&
  target instanceof Element &&
  target.matches(TEXT_FIELD)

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

const isNativeDialogOpen = () => document.querySelector('dialog:modal') !== null

export function runApplicationMenuFromUnusedKeys(): void {
  ipcRenderer.on('application-menu:accelerators', (_event: unknown, accelerators: string[]) => {
    acceleratorOfChord = new Map(
      accelerators.map((accelerator) => [readAccelerator(accelerator).chord, accelerator]),
    )
  })
  window.addEventListener(
    'keydown',
    (event) => {
      const chord = chordsLikeliestFirst(event).find((each) => acceleratorOfChord.has(each))
      if (!chord || isUndoOfTextField(event, chord)) return
      whenNothingUsed(event, () => {
        event.preventDefault()
        if (isNativeDialogOpen()) return
        ipcRenderer.send('application-menu:press', acceleratorOfChord.get(chord)!)
      })
    },
    { capture: true },
  )
}
