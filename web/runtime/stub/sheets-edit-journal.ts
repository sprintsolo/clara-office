import * as original from '../../../apps/sheets/src/renderer/edit-journal'
import { journalIsWritten, takeBackUndoneRecords } from '../../apps/sheets-undo-keeps-formulas'

export * from '../../../apps/sheets/src/renderer/edit-journal'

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

export const snapshotJournalCells: typeof original.snapshotJournalCells = (journal) => {
  journalIsWritten(journal)
  return original.snapshotJournalCells(journal)
}
