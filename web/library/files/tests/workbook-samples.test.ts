import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, test } from 'vitest'
import {
  buildCompatibilityFixture,
  buildEditFixture,
  buildKitchenSinkFixture,
  buildMacroFixture,
  buildSheetsFixture,
  buildStructureFixture,
} from '../../../../apps/sheets/tests/fixture-builder'
import { createSheetsFixtures } from '../../../tests/compare/commands/sheets/fixtures'
import { soldAndStocked } from '../../../tests/tables-and-charts'
import type { Edit } from '../contract'
import { bytesOf, changedParts, inRepo, ownFolder, sample } from './library'
import { openSession, workbookIn } from './session'
import { formulasIn, on, PIXEL, quarters, set, valuesIn } from './workbooks'

const { edit, read } = openSession()

const SAMPLES: Record<string, () => Uint8Array | Promise<Uint8Array>> = {
  'marks.xlsx': () => sample('marks.xlsx'),
  'moves.xlsx': () => sample('moves.xlsx'),
  'sales.xlsx': () => sample('sales.xlsx'),
  'a new workbook': () => inRepo('apps/shell/build/shell-new/blank.xlsx'),
  'a workbook with a table and a chart': () => soldAndStocked,
  'a workbook with rules of the newer kind': () => quarters,
  'the compatibility fixture of GenOffice': buildCompatibilityFixture,
  'the edit fixture of GenOffice': buildEditFixture,
  'the structure fixture of GenOffice': buildStructureFixture,
  'the sheets fixture of GenOffice': buildSheetsFixture,
  'the kitchen sink fixture of GenOffice': buildKitchenSinkFixture,
  'the macro fixture of GenOffice': buildMacroFixture,
  'the comparison fixture of GenOffice': () => parity('mainXlsx'),
  'the merge fixture of GenOffice': () => parity('mergeSourceXlsx'),
}
let folder: ReturnType<typeof createSheetsFixtures> | undefined
const parity = (name: 'mainXlsx' | 'mergeSourceXlsx') =>
  readFileSync((folder ??= createSheetsFixtures(mkdtempSync(join(ownFolder, 'fixtures-'))))[name])

const editsOf = (sheet: string): Record<string, Edit[]> => ({
  'a number': [set(sheet, 'B2', 77)],
  'a heading': [set(sheet, 'B1', 'New <&> heading')],
  'a formula, and rows and columns that move it': [
    on('set_formula', sheet, { address: 'H3', formula: '=SUM(A2:C3)+$B$2' }),
    on('insert_rows', sheet, { row: 3, count: 2 }),
    on('delete_cols', sheet, { column: 'A', count: 1 }),
  ],
  'a formula filled down': [
    on('set_formula', sheet, { address: 'J1', formula: '=B1*$B$2' }),
    on('fill_range', sheet, { source: 'J1', target: 'J1:J5' }),
  ],
  'a copy': [on('copy_range', sheet, { source: 'A1:C4', target: 'L10:N13' })],
  'cells moved': [on('move_range', sheet, { source: 'A3:C4', target: 'L10:N11' })],
  'cells sorted': [on('sort_range', sheet, { range: 'A2:C4', byColumn: 'B', order: 'desc' })],
  'cells cleared': [on('clear_range', sheet, { range: 'B2:C3' })],
  'a row inserted': [on('insert_rows', sheet, { row: 2, count: 1 })],
  'rows inserted': [on('insert_rows', sheet, { row: 3, count: 2 })],
  'a row deleted': [on('delete_rows', sheet, { row: 3, count: 1 })],
  'the first row deleted': [on('delete_rows', sheet, { row: 1, count: 1 })],
  'a column inserted': [on('insert_cols', sheet, { column: 'B', count: 1 })],
  'a column deleted': [on('delete_cols', sheet, { column: 'B', count: 1 })],
  'a new name of the sheet': [{ op: 'rename_sheet', sheet, name: "It's (1) 새" }],
  'a name of the sheet that looks like a cell': [{ op: 'rename_sheet', sheet, name: 'Q1' }],
  'a copy of the sheet': [{ op: 'duplicate_sheet', sheet, name: 'Copy' }],
  'the sheet moved': [{ op: 'move_sheet', sheet, position: 1 }],
  'the sheet deleted': [{ op: 'delete_sheet', sheet }],
  'a look': [on('format_range', sheet, { range: 'A1:D4', format: { bold: true } })],
  'a rule': [on('add_conditional_format', sheet, { range: 'B2:B5', rule: { kind: 'dataBar' } })],
  'a data validation': [
    on('set_data_validation', sheet, {
      range: 'B2:B5',
      validation: { kind: 'list', values: ['a', 'b'] },
    }),
  ],
  'a hidden row': [on('set_rows_hidden', sheet, { row: 3, hidden: true })],
  'a filter': [on('set_filter', sheet, { range: 'A1:C5' })],
  'a print area': [on('set_page_setup', sheet, { printArea: 'A1:C4', printTitles: '1:1' })],
  'a link': [on('set_hyperlink', sheet, { address: 'A2', target: 'https://example.com/x' })],
  'a note': [on('set_note', sheet, { address: 'B3', text: 'hello' })],
  'a table': [
    on('set_range', sheet, {
      start: 'S1',
      values: [
        ['h1', 2026],
        [1, 2],
        [3, 4],
      ],
    }),
    on('add_table', sheet, { range: 'S1:T3', name: 'Added' }),
  ],
  'a chart': [on('add_chart', sheet, { chartType: 'line', dataRange: 'A1:B5' })],
  'a picture': [on('add_image', sheet, { path: PIXEL, anchorCell: 'J2' })],
})

const of = (sheet: string, titles: readonly string[]) => titles.map((title) => `${sheet}: ${title}`)
/** What GenOffice saves wrong, by the sample, the sheet and the edit. */
const SAVED_WRONG: Record<string, string[]> = {
  // A link to a sheet stays when the sheet goes.
  'a workbook with a table and a chart': ['Report: the sheet deleted'],
  'the comparison fixture of GenOffice': [
    'Summary: the sheet deleted',
    // A pivot table does not move.
    ...of('Pivot', [
      'a formula, and rows and columns that move it',
      'a row inserted',
      'rows inserted',
      'the first row deleted',
    ]),
  ],
  // The validation of a part of the cells takes the one of all of them away, or leaves it.
  'a workbook with rules of the newer kind': ['Sum: a data validation'],
  'the structure fixture of GenOffice': ['Data: a data validation'],
}

/** The order of calculation goes, and the parts that name it. Excel makes it again. */
const OF_THE_WHOLE =
  /^(?:xl\/(?:workbook|calcChain)\.xml|xl\/_rels\/workbook\.xml\.rels|\[Content_Types\]\.xml)$/

describe.each(Object.entries(SAMPLES))('%s', (name, make) => {
  let source: Uint8Array
  let sheets: string[]
  beforeAll(async () => {
    source = await make()
    sheets = workbookIn(await read(source)).sheets.map(({ place }) => place.sheet)
  })

  test('is refused by the check only for what GenOffice saves wrong', async () => {
    const [done, refused]: [string[], string[]] = [[], []]
    for (const sheet of sheets)
      for (const [title, edits] of Object.entries(editsOf(sheet))) {
        const answer = await edit(source, edits)
        if (answer.status === 'done') done.push(`${sheet}: ${title}`)
        if (answer.status === 'failed' && answer.step === 'check')
          refused.push(`${sheet}: ${title}`)
      }
    expect(refused.sort()).toEqual([...(SAVED_WRONG[name] ?? [])].sort())
    for (const title of ['a number', 'a copy of the sheet', 'the sheet moved'])
      expect(done.some((each) => each.endsWith(title))).toBe(true)
  })

  test('keeps what an edit elsewhere does not touch', async () => {
    const last = sheets.at(-1)!
    const saved = bytesOf(await edit(source, [set(last, 'AB90', 1)]))
    const changed = changedParts(source, saved).filter((part) => !OF_THE_WHOLE.test(part))
    expect(changed).toEqual([expect.stringMatching(/^xl\/worksheets\/[^/]+\.xml$/)])
    const before = workbookIn(await read(source))
    const after = workbookIn(await read(saved))
    expect(valuesIn(after)).toEqual({ ...valuesIn(before), [`${last}!AB90`]: 1 })
    expect(formulasIn(after)).toEqual(formulasIn(before))
  })
})
