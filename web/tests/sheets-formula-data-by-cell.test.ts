import {
  IUniverInstanceService,
  Univer,
  UniverInstanceType,
  type ICellData,
  type IObjectMatrixPrimitiveType,
  type Nullable,
} from '@univerjs/core'
import { FormulaDataModel, LexerTreeBuilder } from '@univerjs/engine-formula'
import { expect, test } from 'vitest'

type Cells = IObjectMatrixPrimitiveType<Nullable<ICellData>>

const { updateFormulaData: asUniver } = FormulaDataModel.prototype
await import('../apps/sheets-formula-data-by-cell')
const { updateFormulaData: asHere } = FormulaDataModel.prototype

const ROWS = 6
const COLUMNS = 4
const cellAt = (sheet: string, row: number, column: number) =>
  `=${sheet}!${'ABCD'[column]}${row + 1}`

function numbersFrom(seed: number) {
  let state = seed
  return (below: number) => {
    state = (state * 48271) % 2147483647
    return state % below
  }
}

function someCells(pick: (below: number) => number, kinds: ('shared' | 'plain')[]): Cells {
  const cells: Cells = {}
  for (let row = 0; row < ROWS; row++)
    for (let column = 0; column < COLUMNS; column++) {
      const f = cellAt(`S${pick(3)}`, row, column)
      const plain = [
        ...[undefined, null, {}, { v: 1 }, { v: '=no', f: null, si: null }],
        ...[{ f }, { f, v: 3 }, { f: '' }, { f: 'no formula' }],
      ]
      const id = `id${pick(3)}`
      const shared = [{ f, si: id }, { si: id }, { si: id, v: 2 }]
      const choices = kinds[pick(kinds.length)] === 'shared' ? shared : plain
      const cell = choices[pick(choices.length)]
      if (cell !== undefined) (cells[row] ??= {})[column] = cell as Nullable<ICellData>
    }
  return cells
}

test.each([
  ['no shared formula', ['plain'], ['plain']],
  ['shared formulas in the sheet', ['plain', 'plain', 'shared'], ['plain']],
  ['shared formulas in the write', ['plain'], ['plain', 'plain', 'shared']],
  ['shared formulas in both', ['plain', 'shared'], ['plain', 'shared']],
] as const)('a write changes the same formulas as in Univer: %s', (_, inSheet, inWrite) => {
  let changed = 0
  for (let seed = 1; seed <= 400; seed++) {
    const pick = numbersFrom(seed)
    const univer = new Univer()
    for (const id of ['first', 'second'])
      univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
        id,
        sheetOrder: ['one', 'two'],
        sheets: {
          one: { id: 'one', name: 'S1', cellData: someCells(pick, [...inSheet]) },
          two: { id: 'two', name: 'S2', cellData: someCells(pick, [...inSheet]) },
        },
      })
    const model = new FormulaDataModel(
      univer.__getInjector().get(IUniverInstanceService),
      new LexerTreeBuilder(),
    )
    const whole = someCells(pick, [...inWrite])
    const row = pick(ROWS)
    const emptyRow = { ...whole, [row]: null } as unknown as Cells
    for (const [book, sheet] of [
      ...[
        ['first', 'one'],
        ['first', 'two'],
        ['second', 'one'],
      ],
      ...[
        ['first', 'gone'],
        ['gone', 'one'],
      ],
    ] as [string, string][])
      for (const write of [
        whole,
        emptyRow,
        { [row]: whole[row] ?? {} },
        { [row]: { 1: { v: 5 } } },
      ]) {
        const expected = asUniver.call(model, book, sheet, write)
        changed += Object.keys(expected).length
        expect(
          asHere.call(model, book, sheet, write),
          `seed ${seed}, ${book} ${sheet}`,
        ).toStrictEqual(expected)
      }
    univer.dispose()
  }
  expect(changed).toBeGreaterThan(400)
})
