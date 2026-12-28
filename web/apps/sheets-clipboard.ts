import { isGridKeyTarget } from '../../apps/sheets/src/renderer/clear-selection-keyboard'
import { pickTransferImage } from '../../apps/sheets/src/renderer/picture-paste'
import {
  answerEditorsThatRead,
  contentsOfEvent,
  isDialogOpen,
  isTextTarget,
  pasteEvent,
  readClipboard,
  sayIfPicturesAreLeftOut,
  watchPastesForPicturesLeftOut,
  type Contents,
} from '../runtime/clipboard'

export const OBJECT_MARK = 'data-clara-sheets-object'

interface CopiedObject {
  mark: string
  tryPaste(): boolean
}
let copied: CopiedObject | null = null
export const rememberCopiedObject = (object: CopiedObject): void => void (copied = object)

const pasteCopiedObject = ({ html }: Contents): boolean =>
  copied !== null && html.includes(`${OBJECT_MARK}="${copied.mark}"`) && copied.tryPaste()

let isOnlyLooking = false
export async function lookAtClipboard<T>(read: () => Promise<T>): Promise<T> {
  isOnlyLooking = true
  try {
    return await read()
  } finally {
    isOnlyLooking = false
  }
}

/**
 * The commands for a paste read the clipboard inside the engine, whose pictures are never saved. A paste event brings
 * a picture to GenOffice's own handler.
 */
function pasteObjectOfButton(contents: Contents): boolean {
  if (isOnlyLooking) return false
  if (pasteCopiedObject(contents)) return true
  const { clipboardData } = pasteEvent(contents)
  if (!pickTransferImage(clipboardData!)) {
    sayIfPicturesAreLeftOut(contents)
    return false
  }
  const focused = document.activeElement
  const target = focused && isGridKeyTarget(focused) ? focused : document.body
  target.dispatchEvent(pasteEvent(contents))
  return true
}

/** The hidden field with which the engine hears the keyboard. After a click in the ribbon it has lost the focus. */
let field: HTMLElement | null = null
window.addEventListener('focusin', ({ target }) => {
  if (target instanceof HTMLElement && target.isContentEditable && isGridKeyTarget(target))
    field = target
})

function pasteIntoField(contents: Contents): void {
  field!.focus()
  field!.dispatchEvent(pasteEvent(contents))
}

/** The Paste of the menus on a cell and on a picture. */
export async function pasteIntoSheet(): Promise<void> {
  const contents = await readClipboard()
  if (contents && !pasteCopiedObject(contents) && field?.isConnected) pasteIntoField(contents)
}

export function connectSheetsClipboard(): void {
  watchPastesForPicturesLeftOut()
  answerEditorsThatRead(pasteObjectOfButton)
  window.addEventListener(
    'paste',
    (event) => {
      if (isDialogOpen()) return event.stopImmediatePropagation()
      if (!isGridKeyTarget(event.target as Element)) return
      const contents = contentsOfEvent(event)
      const isForField = !isTextTarget(event.target) && field?.isConnected
      if (!pasteCopiedObject(contents)) {
        if (!isForField) return
        pasteIntoField(contents)
      }
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    { capture: true },
  )
}
