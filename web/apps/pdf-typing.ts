import { ipcRenderer } from '../runtime/electron-renderer'
import { IS_TEXT_LEFT } from '../runtime/pdf-channels'

type Box = HTMLTextAreaElement | HTMLInputElement
const BOXES = [
  '.pdf-note-draft-box textarea',
  '.pdf-note-edit-box textarea',
  '.pdf-note-reply-box textarea',
  '.pdf-textedit-input',
].join()
const isBox = (target: EventTarget | null): target is Box =>
  target instanceof Element && target.matches(BOXES)

const textAtFirst = new Map<Box, string>()

/** GenOffice counts a comment or a line of text as an edit only after it left its box. */
export const isTextUnfinished = (): boolean =>
  [...textAtFirst].some(([box, text]) => box.isConnected && box.value !== text)

/** GenOffice's menu saves nothing, and its close asks nothing, while no edit is reported. */
export function tellWorkerOfUnfinishedText(): void {
  const { setDirty, sendCloseSaveResult } = window.pdfApi
  let isDocumentEdited = false
  const tell = () => setDirty(isDocumentEdited || isTextUnfinished())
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
