import { expect, test } from 'vitest'
import {
  createEditJournal,
  recordStructuralOp,
  recordTableAdd,
  recordTableEdit,
  toSaveTableAdds,
  toSaveTableEdits,
  updateTableAdd,
  type StructuralJournalOp,
} from '../../apps/sheets/src/renderer/edit-journal'
import { canSaveTables, recordTablePlace } from '../../apps/sheets/src/renderer/table-places'

type LineOp = Extract<StructuralJournalOp, { index: number }>
const area = { startRow: 2, endRow: 8, startColumn: 3, endColumn: 5 }
const names = ['Item', 'Count', 'Price']

function withTables() {
  const journal = createEditJournal()
  const resize = (area: Parameters<typeof recordTablePlace>[2]['area'], hasTotals = true) => {
    recordTablePlace(journal, 'data', { area, hasHeader: true, hasTotals, names })
    recordTableEdit(journal, {
      sheetId: 'data',
      tableName: 'Stock',
      area,
      columnNames: names,
      totalsRow: hasTotals,
    })
  }
  const move = (op: LineOp, range?: object) =>
    recordStructuralOp(journal, 'data', op, 'Data', range)
  return { journal, resize, move, saved: () => toSaveTableEdits(journal)[0]! }
}
const insertRows = (index: number, count = 1): LineOp => ({ kind: 'insert-rows', index, count })
const removeRows = (index: number, count = 1): LineOp => ({ kind: 'remove-rows', index, count })

test('a table with a new size is saved where moved rows and columns have taken it', () => {
  const { resize, move, saved } = withTables()
  move(insertRows(0, 5))
  resize(area)
  move(insertRows(0))
  move({ kind: 'insert-cols', index: 4, count: 1 })
  move({ kind: 'remove-cols', index: 0, count: 2 })
  expect(saved()).toMatchObject({
    area: { startRow: 3, endRow: 9, startColumn: 1, endColumn: 4 },
    columnNames: ['Item', 'Column1', 'Count', 'Price'],
    totalsRow: true,
  })
})

test('a table made in the session is saved where moved rows and columns have taken it', () => {
  const { journal, move } = withTables()
  recordTableAdd(journal, { sheetId: 'data', name: 'New', area, columnNames: names } as never)
  move(insertRows(4))
  move({ kind: 'remove-cols', index: 4, count: 1 })
  expect(toSaveTableAdds(journal)).toMatchObject([
    { area: { ...area, endRow: 9, endColumn: 4 }, columnNames: ['Item', 'Price'] },
  ])
  updateTableAdd(journal, 'data', 'New', { area: { ...area, endRow: 10, endColumn: 4 } })
  move(insertRows(0))
  expect(toSaveTableAdds(journal)).toMatchObject([
    {
      area: { startRow: 3, endRow: 11, startColumn: 3, endColumn: 4 },
      columnNames: ['Item', 'Price'],
    },
  ])
})

test('undo puts a table back, also rows of its edge and those from before its new size', () => {
  const { resize, move, saved } = withTables()
  const above = {}
  move(insertRows(0), above)
  resize(area, false)
  const last = {}
  move(removeRows(7, 2), last)
  expect(saved().area).toEqual({ ...area, endRow: 6 })
  move(insertRows(7, 2), last)
  expect(saved().area).toEqual(area)
  move(removeRows(0), above)
  expect(saved().area).toEqual({ ...area, startRow: 1, endRow: 7 })
})

test('a deleted totals row is not one any more, and rows are kept from becoming it', () => {
  const { journal, resize, move, saved } = withTables()
  resize(area)
  move(removeRows(8))
  expect(saved()).toMatchObject({ area: { ...area, endRow: 7 }, totalsRow: false })
  expect(canSaveTables(journal)).toBe(true)
  move(removeRows(3, 5))
  expect(canSaveTables(journal)).toBe(false)
})

test('a save has to wait until a row that was moved out of a table is back', () => {
  const { journal, resize, move, saved } = withTables()
  resize(area)
  move({ kind: 'move-rows', index: 4, count: 1, before: 1 })
  expect(canSaveTables(journal)).toBe(false)
  move({ kind: 'move-rows', index: 1, count: 1, before: 5 })
  expect(canSaveTables(journal)).toBe(true)
  expect(saved().area).toEqual(area)
})

test('any order of new sizes, moved rows and columns, and undo', () => {
  let seed = 7
  const random = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * below)
  }
  for (let round = 0; round < 400; round += 1) {
    const { resize, move, saved } = withTables()
    let lastLineId = 0
    let [rows, columns] = [30, 20].map((count) =>
      Array.from({ length: count }, () => (lastLineId += 1)),
    )
    let edgeLineIds = { rows: [rows![2]!, rows![8]!], columns: [columns![3]!, columns![5]!] }
    const done: { op: LineOp; range: object; before: [number[], number[], typeof edgeLineIds] }[] =
      []
    const where = () => ({
      startRow: rows!.indexOf(edgeLineIds.rows[0]!),
      endRow: rows!.indexOf(edgeLineIds.rows[1]!),
      startColumn: columns!.indexOf(edgeLineIds.columns[0]!),
      endColumn: columns!.indexOf(edgeLineIds.columns[1]!),
    })
    resize(where(), false)
    const steps: string[] = []
    for (let step = 0; step < 12; step += 1) {
      const isOfRows = random(2) === 0
      const lines = isOfRows ? rows! : columns!
      const [from, to] = isOfRows ? edgeLineIds.rows : edgeLineIds.columns
      const [index, count] = [random(12), 1 + random(3)]
      const choice = random(10)
      if (choice < 4) {
        const op: LineOp = { kind: isOfRows ? 'insert-rows' : 'insert-cols', index, count }
        const range = {}
        done.push({ op, range, before: [[...rows!], [...columns!], edgeLineIds] })
        lines.splice(index, 0, ...Array.from({ length: count }, () => (lastLineId += 1)))
        move(op, range)
        steps.push(`${op.kind} ${index} ${count}`)
      } else if (choice < 7) {
        const left = lines
          .slice(lines.indexOf(from!), lines.indexOf(to!) + 1)
          .filter((id) => !lines.slice(index, index + count).includes(id))
        if (left.length < 2 || left[0] !== from) continue
        const op: LineOp = { kind: isOfRows ? 'remove-rows' : 'remove-cols', index, count }
        const range = {}
        done.push({ op, range, before: [[...rows!], [...columns!], edgeLineIds] })
        lines.splice(index, count)
        edgeLineIds = { ...edgeLineIds, [isOfRows ? 'rows' : 'columns']: [left[0]!, left.at(-1)!] }
        move(op, range)
        steps.push(`${op.kind} ${index} ${count}`)
      } else if (choice < 9) {
        const last = done.pop()
        if (!last) continue
        ;[rows, columns, edgeLineIds] = last.before
        const { kind, ...at } = last.op
        const inverse = kind.startsWith('insert')
          ? kind.replace('insert', 'remove')
          : kind.replace('remove', 'insert')
        move({ ...at, kind: inverse } as LineOp, last.range)
        steps.push('undo')
      } else {
        const { endRow, endColumn } = where()
        edgeLineIds = {
          rows: [edgeLineIds.rows[0]!, rows![endRow + 1]!],
          columns: [edgeLineIds.columns[0]!, columns![endColumn + random(2)]!],
        }
        resize(where(), false)
        done.length = 0
        steps.push('resize')
      }
      expect(saved().area, `${round}: ${steps.join(', ')}`).toEqual(where())
    }
  }
})
