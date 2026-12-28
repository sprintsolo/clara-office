import { useLayoutEffect, type ComponentProps } from 'react'
import * as original from '../../../apps/sheets/src/renderer/PrintDialog'

const BROWSER_LEFT_PRINT_FIELDS = [
  '.print-dialog .dlg-panel > .dlg-group:first-child > .dlg-grid > :nth-child(-n + 3)',
  '.print-dialog .dlg-panel > .dlg-group:first-child > .dlg-grid > label:nth-last-child(2)',
].join(', ')

/** GenOffice's dialog moves the focus to every field that is not disabled. */
function leaveToTheBrowser(): void {
  for (const field of document.querySelectorAll<HTMLElement>(BROWSER_LEFT_PRINT_FIELDS)) {
    field.style.display = 'none'
    for (const control of field.querySelectorAll<
      HTMLButtonElement | HTMLInputElement | HTMLSelectElement
    >('button, input, select')) {
      control.disabled = true
    }
  }
}

export function PrintDialog(props: ComponentProps<typeof original.PrintDialog>) {
  useLayoutEffect(leaveToTheBrowser)
  return <original.PrintDialog {...props} />
}
