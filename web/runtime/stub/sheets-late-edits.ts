import * as original from '../../../apps/sheets/src/renderer/edit-journal'
import { whileJournalIsOpen } from '../../apps/sheets-journal-lock'

export * from '../../../apps/sheets/src/renderer/edit-journal'

/** Moves what the person entered during a save into the workbook that is opened after it. */
export const carryLateJournalCells: typeof original.carryLateJournalCells = (...args) =>
  whileJournalIsOpen(() => original.carryLateJournalCells(...args))
