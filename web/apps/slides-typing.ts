import { ipcRenderer } from '../runtime/electron-renderer'
import { FINISH_TYPING, TYPING_FINISHED } from './slides-page-channels'

/** GenOffice puts text into the deck when its field loses the focus. Until then the worker does not know of it. */
const TEXT_ON_SLIDE = '.slide-text-editor, .smartart-inline-edit'
const NOTES = '.notes-pane *, .notes-page-text'
const COMMIT_WAIT_OF_GENOFFICE_MS = 2_000

let typedOnSlide: Element | null = null
let notesUnsent = false
window.addEventListener(
  'input',
  ({ target }) => {
    if (!(target instanceof Element)) return
    if (target.matches(TEXT_ON_SLIDE)) typedOnSlide = target
    if (target.matches(NOTES)) notesUnsent = true
  },
  { capture: true },
)
ipcRenderer.prepareBeforeSending('slides:set-notes', async () => {
  notesUnsent = false
})

export const isTextUnfinished = (): boolean => notesUnsent || !!typedOnSlide?.isConnected

export async function finishTyping(): Promise<void> {
  const { activeElement } = document
  if (activeElement instanceof HTMLElement && activeElement.matches(NOTES)) activeElement.blur()
  const onSlide = document.querySelector<HTMLElement>(TEXT_ON_SLIDE)
  if (!onSlide) return
  onSlide.focus()
  onSlide.blur()
  const start = performance.now()
  while (onSlide.isConnected && performance.now() - start < COMMIT_WAIT_OF_GENOFFICE_MS)
    await new Promise((resolve) => setTimeout(resolve, 20))
}

ipcRenderer.on(FINISH_TYPING, async () => {
  await finishTyping()
  ipcRenderer.send(TYPING_FINISHED)
})
window.addEventListener('drop', () => void finishTyping(), { capture: true })
