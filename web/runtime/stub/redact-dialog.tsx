import { useEffect, useSyncExternalStore, type ComponentProps } from 'react'
import * as original from '@genoffice/ui'
import { isShown, onShownChange } from '../shown'

export * from '@genoffice/ui'

/** The application can take the entry away while its menu or its dialog is open. */
export function RedactDialog(props: ComponentProps<typeof original.RedactDialog>) {
  const mayHide = useSyncExternalStore(onShownChange, () => isShown('showHideFromAi'))
  const { onCancel } = props
  useEffect(() => {
    if (!mayHide) onCancel()
  }, [mayHide, onCancel])
  return mayHide ? <original.RedactDialog {...props} /> : null
}
