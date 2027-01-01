import { useLayoutEffect, type ComponentProps } from 'react'
import * as original from '../../../apps/sheets/src/renderer/PrintDialog'
import { leaveToTheBrowser } from '../browser-print-fields'

const BROWSER_LEFT_PRINT_FIELDS = [
  '.print-dialog .dlg-panel > .dlg-group:first-child > .dlg-grid > :nth-child(-n + 3)',
  '.print-dialog .dlg-panel > .dlg-group:first-child > .dlg-grid > label:nth-last-child(2)',
].join(', ')

export function PrintDialog(props: ComponentProps<typeof original.PrintDialog>) {
  useLayoutEffect(() => leaveToTheBrowser(BROWSER_LEFT_PRINT_FIELDS))
  return <original.PrintDialog {...props} />
}
