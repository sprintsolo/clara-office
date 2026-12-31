import { useEffect, type ComponentProps } from 'react'
import * as original from '@genoffice/ui'
import { useShown } from '../use-shown'

export * from '@genoffice/ui'

export function RedactDialog(props: ComponentProps<typeof original.RedactDialog>) {
  const mayHide = useShown('showHideFromAi')
  const { onCancel } = props
  useEffect(() => {
    if (!mayHide) onCancel()
  }, [mayHide, onCancel])
  return mayHide ? <original.RedactDialog {...props} /> : null
}
