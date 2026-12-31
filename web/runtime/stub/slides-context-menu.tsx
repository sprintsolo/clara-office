import type { ComponentProps } from 'react'
import * as original from '../../../apps/slides/src/renderer/components/ContextMenu'
import { t } from '../../../apps/slides/src/renderer/i18n/locale'
import { useShown } from '../use-shown'

export * from '../../../apps/slides/src/renderer/components/ContextMenu'

export function ContextMenu({ items, ...props }: ComponentProps<typeof original.ContextMenu>) {
  const mayHide = useShown('showHideFromAi')
  const offered = mayHide ? items : items.filter((item) => item?.label !== t('redactMenuLabel'))
  /** GenOffice keeps the open flyout by its place in the list, so another list needs a new menu. */
  return <original.ContextMenu key={String(mayHide)} {...props} items={offered} />
}
