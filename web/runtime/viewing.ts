/** The application that embeds the editor decides whether the person may change the document. */
import './viewing.css'

let viewing = false
export const isViewing = (): boolean => viewing

const root = document.documentElement
/** A dialog that was open could still write what the person chose in it, so it waits. */
const DIALOGS = '.modal-backdrop, .dialog-backdrop, [role="dialog"]:not(dialog)'

export function lockDocument(): void {
  viewing = true
  root.dataset.viewing = ''
  for (const dialog of document.querySelectorAll<HTMLElement>(DIALOGS))
    dialog.dataset.suspended = ''
}

export function unlockDocument(): void {
  viewing = false
  delete root.dataset.viewing
  for (const dialog of document.querySelectorAll<HTMLElement>('[data-suspended]'))
    delete dialog.dataset.suspended
}
