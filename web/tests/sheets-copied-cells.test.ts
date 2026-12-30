import { expect, test } from 'vitest'
import { InMemoryWorkbookAdapter } from '../../packages/xlsx-gateway/src/domain/in-memory-workbook'
import type { WorkbookCommandBatch } from '../../packages/xlsx-gateway/src/domain/workbook-dsl'

const workbook = () =>
  new InMemoryWorkbookAdapter({
    revision: 0,
    sheets: [
      {
        id: 'one',
        name: 'One',
        cells: { A1: { value: 1 }, A2: { value: 2 }, A3: { value: 3 }, A4: { value: 4 } },
      },
      { id: 'two', name: 'Two', cells: { A1: { value: 'other' } } },
    ],
  })
const apply = (adapter: InMemoryWorkbookAdapter, ...operations: object[]) => {
  const { revision } = adapter.getSnapshot()
  const batch = { dslVersion: 1, transactionId: `${revision}`, baseRevision: revision }
  return adapter.apply(
    adapter.plan({ ...batch, summary: 'Edits', operations } as unknown as WorkbookCommandBatch),
  )
}
const set = (address: string, value: number) => ({ op: 'set_cell', sheetId: 'one', address, value })
const valuesIn = (adapter: InMemoryWorkbookAdapter, sheet = 0) =>
  Object.fromEntries(
    Object.entries(adapter.getSnapshot().sheets[sheet]!.cells).map(([at, { value }]) => [
      at,
      value,
    ]),
  )

test('a workbook that was given out stays as it was when a list of edits comes after it', () => {
  const adapter = workbook()
  const before = adapter.getSnapshot()
  apply(adapter, set('A1', 10), set('A1', 11), set('A9', 12))
  expect(before).toEqual(workbook().getSnapshot())
  expect(valuesIn(adapter)).toEqual({ A1: 11, A2: 2, A3: 3, A4: 4, A9: 12 })
  expect(valuesIn(adapter, 1)).toEqual({ A1: 'other' })
})

test('a list of edits is planned without a change, and each edit is after the one before it', () => {
  const adapter = workbook()
  const operations = [set('A1', 10), set('A1', 11)]
  const batch = { dslVersion: 1, transactionId: 'plan', baseRevision: 0, summary: 'Edits' }
  const plan = adapter.plan({ ...batch, operations } as unknown as WorkbookCommandBatch)
  expect(plan.cellChanges.map(({ before, after }) => [before.value, after.value])).toEqual([
    [1, 10],
    [10, 11],
  ])
  expect(adapter.getSnapshot()).toEqual(workbook().getSnapshot())
})

test('a range that is copied has what an edit before it put there', () => {
  const adapter = workbook()
  const copy = { op: 'copy_range', sheetId: 'one', source: 'A1:A2', target: 'A3:A4' }
  apply(adapter, set('A1', 10), copy, set('A1', 11))
  expect(valuesIn(adapter)).toEqual({ A1: 11, A2: 2, A3: 10, A4: 2 })
})

test('undo brings each list of edits back alone', () => {
  const adapter = workbook()
  apply(adapter, set('A1', 10), set('A2', 20))
  apply(adapter, set('A1', 100), set('A3', 300))
  adapter.undo()
  expect(valuesIn(adapter)).toEqual({ A1: 10, A2: 20, A3: 3, A4: 4 })
  adapter.undo()
  expect(valuesIn(adapter)).toEqual({ A1: 1, A2: 2, A3: 3, A4: 4 })
})
