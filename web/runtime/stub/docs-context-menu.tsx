import { useSyncExternalStore, type ComponentProps } from 'react'
import * as original from '../../../apps/docs/src/renderer/components/ContextMenu'
import { isShown, onShownChange } from '../shown'

export * from '../../../apps/docs/src/renderer/components/ContextMenu'

export function EditorContextMenu({
  onRedact,
  ...props
}: ComponentProps<typeof original.EditorContextMenu>) {
  const mayHide = useSyncExternalStore(onShownChange, () => isShown('showHideFromAi'))
  return <original.EditorContextMenu {...props} onRedact={mayHide ? onRedact : undefined} />
}
