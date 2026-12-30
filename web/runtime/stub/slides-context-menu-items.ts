import * as original from '../../../apps/slides/src/renderer/context-menu-items'
import { t } from '../../../apps/slides/src/renderer/i18n/locale'
import { isShown } from '../shown'

export * from '../../../apps/slides/src/renderer/context-menu-items'

export const buildCtxItems: typeof original.buildCtxItems = (...args) => {
  const items = original.buildCtxItems(...args)
  if (isShown('showHideFromAi')) return items
  return items.filter((item) => item?.label !== t('redactMenuLabel'))
}
