import { ipcRenderer } from '../runtime/electron-renderer'
import { isViewing } from '../runtime/viewing'
import { FINISH_TYPING, TYPING_FINISHED } from './slides-page-channels'

/** GenOffice puts text into the deck when its field loses the focus. Until then the worker does not know of it. */
const TEXT_ON_SLIDE = '.slide-text-editor, .smartart-inline-edit'
const NOTES = '.notes-pane *, .notes-page-text'
const SMART_ART = '.smartart-pane input'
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

export const openTextOnSlide = (): HTMLElement | null => document.querySelector(TEXT_ON_SLIDE)
export const isTextUnfinished = (): boolean => notesUnsent || !!typedOnSlide?.isConnected

export async function finishTyping(): Promise<void> {
  const { activeElement } = document
  if (activeElement instanceof HTMLElement && activeElement.matches(`${NOTES}, ${SMART_ART}`))
    activeElement.blur()
  const onSlide = openTextOnSlide()
  if (!onSlide) return
  onSlide.focus()
  onSlide.blur()
  const start = performance.now()
  while (onSlide.isConnected && performance.now() - start < COMMIT_WAIT_OF_GENOFFICE_MS)
    await new Promise((resolve) => setTimeout(resolve, 20))
}

window.addEventListener('focusin', ({ target }) => {
  if (isViewing() && target instanceof HTMLElement && target.matches(`${NOTES}, ${SMART_ART}`))
    target.blur()
})

ipcRenderer.on(FINISH_TYPING, async () => {
  await finishTyping()
  ipcRenderer.send(TYPING_FINISHED)
})
window.addEventListener('drop', () => void finishTyping(), { capture: true })
