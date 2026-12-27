import * as original from '../../../apps/sheets/src/renderer/edit-journal'
import { takeBackUndoneRecords } from '../../apps/sheets-undo-keeps-formulas'
import { hasUndeliveredFile } from '../saved-files'

export * from '../../../apps/sheets/src/renderer/edit-journal'

/** A workbook whose saved file was not stored has edits, although nothing is left in the journal. */
export const journalSize: typeof original.journalSize = (journal) =>
  Math.max(original.journalSize(journal), hasUndeliveredFile() ? 1 : 0)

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
