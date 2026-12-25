import * as original from '../../../apps/sheets/src/renderer/save-actions'
import { markSaveStarted } from '../../apps/sheets-undo-keeps-formulas'

export * from '../../../apps/sheets/src/renderer/save-actions'

export const handleSave: typeof original.handleSave = (context, mode, ...rest) => {
  const workbook = context.lazyWorkbookRef.current
  if (workbook && mode !== 'recovery') markSaveStarted(workbook.editJournal)
  return original.handleSave(context, mode, ...rest)
}
