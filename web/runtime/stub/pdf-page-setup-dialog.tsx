import { useLayoutEffect, type ComponentProps } from 'react'
import * as original from '../../../apps/pdf/src/renderer/PageSetupDialog'
import { leaveToTheBrowser } from '../browser-print-fields'

const PRINTER = '.pdf-page-setup .dlg-panel > .dlg-group:first-child > .dlg-grid > :first-child'

export function PageSetupDialog(props: ComponentProps<typeof original.PageSetupDialog>) {
  useLayoutEffect(() => leaveToTheBrowser(PRINTER))
  return <original.PageSetupDialog {...props} />
}
