import { chordsLikeliestFirst, readAccelerator } from './accelerator'
import { isTextTarget } from './clipboard'
import { ipcRenderer } from './electron-renderer'

let acceleratorOfChord = new Map<string, string>()

const UNDO_OF_A_TEXT_FIELD = ['CmdOrCtrl+Z', 'Shift+CmdOrCtrl+Z', 'Ctrl+Y']
const TEXT_FIELD = 'textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color])'
const isInTextField = ({ target }: KeyboardEvent) =>
  target instanceof Element && target.matches(TEXT_FIELD)
const isUndoOfTextField = (event: KeyboardEvent, chord: string) =>
  UNDO_OF_A_TEXT_FIELD.some((undo) => readAccelerator(undo).chord === chord) && isInTextField(event)

/** The browser runs these, as Electron's roles do. */
const KEYS_OF_THE_CLIPBOARD = ['CmdOrCtrl+X', 'CmdOrCtrl+C', 'CmdOrCtrl+V']
/** In a text the browser does this without asking for its permission to read the clipboard. */
const PASTES_TEXT_ONLY = ['CmdOrCtrl+Alt+Shift+V', 'CmdOrCtrl+Shift+V']
const SAVES = ['CmdOrCtrl+S', 'Shift+CmdOrCtrl+S', 'CmdOrCtrl+Shift+S']

export const isPasteOfTextOnly = (event: KeyboardEvent): boolean =>
  isTextTarget(event.target) &&
  PASTES_TEXT_ONLY.some((each) => chordsLikeliestFirst(event).includes(readAccelerator(each).chord))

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
      accelerators
        .filter((accelerator) => !KEYS_OF_THE_CLIPBOARD.includes(accelerator))
        .map((accelerator) => [readAccelerator(accelerator).chord, accelerator]),
    )
  })
  window.addEventListener(
    'keydown',
    (event) => {
      const chord = chordsLikeliestFirst(event).find((each) => acceleratorOfChord.has(each))
      if (!chord || isUndoOfTextField(event, chord) || isPasteOfTextOnly(event)) return
      whenNothingUsed(event, () => {
        event.preventDefault()
        const accelerator = acceleratorOfChord.get(chord)!
        if (isNativeDialogOpen() || (event.repeat && SAVES.includes(accelerator))) return
        ipcRenderer.send('application-menu:press', accelerator, isInTextField(event))
      })
    },
    { capture: true },
  )
}
