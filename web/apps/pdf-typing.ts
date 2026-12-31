import { ipcRenderer } from '../runtime/electron-renderer'
import { IS_TEXT_LEFT } from '../runtime/pdf-channels'
import { onSavingChange } from './pdf-hand-over'

type Box = HTMLTextAreaElement | HTMLInputElement
const LINE_OF_TEXT = '.pdf-textedit-input'
const BOXES = [
  '.pdf-note-draft-box textarea',
  '.pdf-note-edit-box textarea',
  '.pdf-note-reply-box textarea',
  LINE_OF_TEXT,
].join()
const isBox = (target: EventTarget | null): target is Box =>
  target instanceof Element && target.matches(BOXES)

const textAtFirst = new Map<Box, string>()

/** GenOffice counts a comment or a line of text as an edit only after it left its box. */
export const isTextUnfinished = (): boolean =>
  [...textAtFirst].some(([box, text]) => box.isConnected && box.value !== text)

/** Bold and the like leave the text as it was, so a line that is open counts as unfinished for an agent. */
const TEXT_OF_PAGE = `${LINE_OF_TEXT}, .pdf-static-text-dialog`
export const isTextOpen = (): boolean =>
  isTextUnfinished() || document.querySelector(TEXT_OF_PAGE) !== null

const CARD_OF_FORM_FIELD = '.pdf-formdesign-props'
const OK_OF_FORM_FIELD = `${CARD_OF_FORM_FIELD} .primary`
export const isSettingUpField = (): boolean => document.querySelector(CARD_OF_FORM_FIELD) !== null

const untilShown = () => new Promise((resolve) => setTimeout(resolve))

export async function finishTyping(): Promise<void> {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  await untilShown()
  for (const box of [...textAtFirst.keys()].filter(({ isConnected }) => isConnected)) {
    if (box.matches(LINE_OF_TEXT)) box.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    else {
      const buttons = [...box.parentElement!.querySelectorAll<HTMLButtonElement>('.pdf-modal-btn')]
      buttons
        .reverse()
        .find(({ disabled }) => !disabled)
        ?.click()
    }
    await untilShown()
  }
  document.querySelector<HTMLElement>(OK_OF_FORM_FIELD)?.click()
  await untilShown()
}

/** GenOffice's menu saves nothing, and its close asks nothing, while no edit is reported. */
export function tellWorkerOfUnfinishedText(): void {
  const { setDirty, sendCloseSaveResult } = window.pdfApi
  let isDocumentEdited = false
  const tell = () => setDirty(isDocumentEdited || isTextUnfinished())
  onSavingChange(tell)
  window.pdfApi.setDirty = (dirty) => {
    isDocumentEdited = dirty
    tell()
  }
  window.pdfApi.sendCloseSaveResult = (isSaved) => {
    ipcRenderer.send(IS_TEXT_LEFT, isTextUnfinished())
    sendCloseSaveResult(isSaved)
  }
  const boxes = new MutationObserver(() => {
    const gone = [...textAtFirst.keys()].filter((box) => !box.isConnected)
    if (gone.length === 0) return
    for (const box of gone) textAtFirst.delete(box)
    if (textAtFirst.size === 0) boxes.disconnect()
    tell()
  })
  window.addEventListener(
    'focusin',
    ({ target }) => {
      if (!isBox(target) || textAtFirst.has(target)) return
      textAtFirst.set(target, target.value)
      boxes.observe(document.body, { childList: true, subtree: true })
    },
    { capture: true },
  )
  window.addEventListener('input', ({ target }) => {
    if (isBox(target)) tell()
  })
}
