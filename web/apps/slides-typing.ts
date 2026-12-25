/** GenOffice puts text into the deck when its field loses the focus. Until then the worker does not know of it. */
const TEXT_ON_SLIDE = '.slide-text-editor, .smartart-inline-edit'
const FIELDS = `${TEXT_ON_SLIDE}, .notes-pane *`
/** As long as GenOffice waits for the same before it saves. */
const PATIENCE_MS = 2_000

let typedInto: EventTarget | null = null
window.addEventListener(
  'input',
  ({ target }) => {
    if (target instanceof Element && target.matches(FIELDS)) typedInto = target
  },
  { capture: true },
)
window.addEventListener('focusout', () => (typedInto = null), { capture: true })

export const isTextUnfinished = (): boolean => typedInto !== null

export async function finishTyping(): Promise<void> {
  const field = document.activeElement
  if (!(field instanceof HTMLElement) || !field.matches(FIELDS)) return
  field.blur()
  const start = performance.now()
  while (document.querySelector(TEXT_ON_SLIDE) && performance.now() - start < PATIENCE_MS)
    await new Promise((resolve) => setTimeout(resolve, 20))
}
