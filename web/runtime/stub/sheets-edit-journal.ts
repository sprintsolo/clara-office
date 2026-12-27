import * as original from '../../../apps/sheets/src/renderer/edit-journal'
import { takeBackUndoneRecords } from '../../apps/sheets-undo-keeps-formulas'
import { journalIsOpen } from '../../apps/sheets-journal-lock'
import { hasUndeliveredFile } from '../saved-files'

export * from '../../../apps/sheets/src/renderer/edit-journal'

export const createEditJournal = () => journalIsOpen(original.createEditJournal())

export const journalSize: typeof original.journalSize = (journal) => {
  const editsInFileNotStored = hasUndeliveredFile() ? 1 : 0
  return Math.max(original.journalSize(journal), editsInFileNotStored)
}

export const recordSetRangeValues: typeof original.recordSetRangeValues = (
  journal,
  sheetId,
  cellValue,
  ...rest
) => {
  const recorded = original.recordSetRangeValues(journal, sheetId, cellValue, ...rest)
  if (recorded.length > 0) takeBackUndoneRecords(journal, sheetId, cellValue)
  return recorded
}
