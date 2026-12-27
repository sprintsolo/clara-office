import * as original from '../../../apps/sheets/src/renderer/toast-bus'

export * from '../../../apps/sheets/src/renderer/toast-bus'

/** A save is a success once its file was delivered. ./sheets-save-actions.ts says so then. */
export const showToast: typeof original.showToast = (text, kind = 'success', placement) => {
  if (kind !== 'success') original.showToast(text, kind, placement)
}
