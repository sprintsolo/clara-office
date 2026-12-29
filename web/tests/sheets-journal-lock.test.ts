import { afterEach, expect, test, vi } from 'vitest'
import {
  createEditJournal,
  recordBulkConstantFill,
  recordChartEdit,
  recordNoteChange,
  recordPageSetup,
  recordSetRangeValues,
  recordSheetInsert,
  recordStructuralOp,
  recordTableAdd,
  type EditJournal,
} from '../../apps/sheets/src/renderer/edit-journal'
import { holdJournal, journalIsOpen } from '../apps/sheets-journal-lock'

vi.mock('../runtime/viewing', () => ({ isViewing: () => false }))
afterEach(() => holdJournal(false))

function edit(journal: EditJournal, sheet: string, row: number): void {
  const attempts: (() => void)[] = [
    () => recordSetRangeValues(journal, sheet, { [row]: { 0: { v: 'text' } } }),
    () => recordStructuralOp(journal, sheet, { kind: 'insert-rows', index: row, count: 1 }),
    () =>
      recordBulkConstantFill(journal, {
        sheetId: sheet,
        range: { startRow: row, endRow: row, startColumn: 0, endColumn: 0 },
        value: 1,
      } as never),
    () => recordChartEdit(journal, `chart${row}.xml`, { title: 'title' } as never),
    () => recordNoteChange(journal, `${sheet}${row}`),
    () => recordPageSetup(journal, sheet, { orientation: 'landscape', scale: row } as never),
    () => recordSheetInsert(journal, `new${row}`, `New ${row}`),
    () => recordTableAdd(journal, { sheetId: sheet, name: `table${row}` } as never),
  ]
  for (const attempt of attempts)
    try {
      attempt()
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError)
    }
}

test.each(['a new workbook', 'a workbook with edits'])(
  'no edit gets into the journal of %s while it is held',
  (kind) => {
    const journal = journalIsOpen(createEditJournal())
    if (kind === 'a workbook with edits') edit(journal, 'first', 1)
    const before = structuredClone({ ...journal })
    holdJournal(true)
    edit(journal, 'first', 5)
    edit(journal, 'second', 6)
    holdJournal(false)
    expect(journal).toEqual(before)
    edit(journal, 'first', 5)
    expect(journal).not.toEqual(before)
    expect(journal.structuralOps.get('first')).toContainEqual({
      kind: 'insert-rows',
      index: 5,
      count: 1,
    })
  },
)
