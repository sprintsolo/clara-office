import { useLayoutEffect, type ComponentProps } from 'react'
import * as original from '../../../apps/sheets/src/renderer/PrintDialog'

const PRINTER_COPIES_COLLATION_AND_SIDES = '.print-settings > label:nth-child(-n + 4)'

/** The dialog of the browser asks for these. GenOffice's dialog moves the focus to every field that is not disabled. */
function leaveToTheBrowser(): void {
  for (const label of document.querySelectorAll<HTMLElement>(PRINTER_COPIES_COLLATION_AND_SIDES)) {
    label.style.display = 'none'
    label.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')!.disabled = true
  }
}

export function PrintDialog(props: ComponentProps<typeof original.PrintDialog>) {
  useLayoutEffect(leaveToTheBrowser, [])
  return <original.PrintDialog {...props} />
}
