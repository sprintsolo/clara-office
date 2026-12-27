import * as original from '../../../apps/sheets/src/renderer/toast-bus'

export * from '../../../apps/sheets/src/renderer/toast-bus'

export const showToast: typeof original.showToast = (text, kind = 'success', placement) => {
  if (kind !== 'success') original.showToast(text, kind, placement)
}
