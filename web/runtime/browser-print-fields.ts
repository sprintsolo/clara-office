/** GenOffice's dialogs move the focus to every field that is not disabled. */
export function leaveToTheBrowser(selector: string): void {
  for (const field of document.querySelectorAll<HTMLElement>(selector)) {
    field.style.display = 'none'
    for (const control of field.querySelectorAll<
      HTMLButtonElement | HTMLInputElement | HTMLSelectElement
    >('button, input, select')) {
      control.disabled = true
    }
  }
}
