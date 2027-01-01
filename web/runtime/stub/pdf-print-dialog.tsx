import { useLayoutEffect, type ComponentProps } from 'react'
import * as original from '../../../apps/pdf/src/renderer/PrintDialog'
import { leaveToTheBrowser } from '../browser-print-fields'

const PRINTER_COPIES_COLLATE_AND_TWO_SIDED = [
  '.pdf-print-dialog .dlg-panel > .dlg-group:first-child > h3',
  '.pdf-print-dialog .dlg-panel > .dlg-group:first-child > .dlg-grid > :nth-child(-n + 4)',
].join(', ')

export function PrintDialog(props: ComponentProps<typeof original.PrintDialog>) {
  useLayoutEffect(() => leaveToTheBrowser(PRINTER_COPIES_COLLATE_AND_TWO_SIDED))
  return <original.PrintDialog {...props} />
}
