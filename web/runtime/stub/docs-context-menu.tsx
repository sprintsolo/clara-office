import type { ComponentProps } from 'react'
import * as original from '../../../apps/docs/src/renderer/components/ContextMenu'
import { useShown } from '../use-shown'

export * from '../../../apps/docs/src/renderer/components/ContextMenu'

export function EditorContextMenu({
  onRedact,
  ...props
}: ComponentProps<typeof original.EditorContextMenu>) {
  const mayHide = useShown('showHideFromAi')
  return <original.EditorContextMenu {...props} onRedact={mayHide ? onRedact : undefined} />
}
