import { chordsLikeliestFirst, readAccelerator } from './accelerator'
import { isDialogOpen, isTextTarget } from './clipboard'
import { ipcRenderer } from './electron-renderer'
import { onMac } from './language'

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
const PASTES_TEXT_ONLY = onMac ? 'CmdOrCtrl+Alt+Shift+V' : 'CmdOrCtrl+Shift+V'
const SELECT_ALL = 'CmdOrCtrl+A'
const SAVES = ['CmdOrCtrl+S', 'Shift+CmdOrCtrl+S', 'CmdOrCtrl+Shift+S']

export const isPasteOfTextOnly = (event: KeyboardEvent): boolean =>
  isTextTarget(event.target) &&
  chordsLikeliestFirst(event).includes(readAccelerator(PASTES_TEXT_ONLY).chord)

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
        const accelerator = acceleratorOfChord.get(chord)!
        if (accelerator === SELECT_ALL && isDialogOpen() && isInTextField(event)) return
        event.preventDefault()
        if (isDialogOpen() || (event.repeat && SAVES.includes(accelerator))) return
        ipcRenderer.send('application-menu:press', accelerator, isInTextField(event))
      })
    },
    { capture: true },
  )
}
