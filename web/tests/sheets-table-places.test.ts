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
import {
  canSaveTables,
  fileTablePlace,
  recordTablePlace,
} from '../../apps/sheets/src/renderer/table-places'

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

type Place = Parameters<typeof recordTablePlace>[2]
function withHistory() {
  const { journal, move } = withTables()
  const table = { range: { ...area }, columns: names, headerRowCount: 1, totalsRowCount: 1 }
  const place = () => fileTablePlace(journal, 'data', table)
  const change = (patch: Partial<Place>) => {
    const next = { ...(place() as Place), ...patch }
    recordTablePlace(journal, 'data', next, table.range)
    table.range = next.area
    const { area, hasHeader, hasTotals, names } = next
    recordTableEdit(journal, {
      sheetId: 'data',
      tableName: 'Stock',
      area,
      ...(patch.names && { columnNames: [...names] }),
      ...('hasHeader' in patch && { headerRow: hasHeader }),
      ...('hasTotals' in patch && { totalsRow: hasTotals }),
    })
  }
  const rename = (name: string) =>
    recordTableEdit(journal, { sheetId: 'data', tableName: 'Stock', name })
  const undone: { op: LineOp; range: object }[] = []
  const done: { op: LineOp; range: object }[] = []
  return {
    place,
    change,
    rename,
    saved: () => toSaveTableEdits(journal)[0],
    edit: (op: LineOp) => {
      const step = { op, range: {} }
      move(op, step.range)
      done.push(step)
      undone.length = 0
    },
    undo: () => {
      const { op, range } = done.at(-1)!
      undone.push(done.pop()!)
      if (op.kind === 'move-rows') {
        const isDown = op.before > op.index
        const index = isDown ? op.before - op.count : op.before
        move({ ...op, index, before: isDown ? op.index : op.index + op.count }, range)
        return
      }
      const [action, lines] = op.kind.split('-')
      const kind = `${action === 'insert' ? 'remove' : 'insert'}-${lines}`
      move({ ...op, kind } as LineOp, range)
    },
    redo: () => {
      const { op, range } = undone.at(-1)!
      move({ ...op }, range)
      done.push(undone.pop()!)
    },
  }
}
const removeColumn = (index: number): LineOp => ({ kind: 'remove-cols', index, count: 1 })
const FILE_PLACE = { area, hasHeader: true, hasTotals: true, names }
const withoutTotals = { hasTotals: false, area: { ...area, endRow: 7 } }

for (const [title, column] of Object.entries({ first: 3, inner: 4, last: 5 }))
  test(`undo brings back the ${title} column with its name, also after another change`, () => {
    const { place, change, edit, undo, redo } = withHistory()
    edit(removeColumn(column))
    change({ hasTotals: false, area: { ...area, endRow: 7, endColumn: 4 } })
    undo()
    expect(place()).toEqual({ ...FILE_PLACE, ...withoutTotals })
    redo()
    expect(place()).toEqual({
      ...withoutTotals,
      area: { ...area, endRow: 7, endColumn: 4 },
      hasHeader: true,
      names: names.filter((_, at) => at !== column - 3),
    })
  })

test('undo brings back the totals row as the one of the table', () => {
  const { place, change, edit, undo } = withHistory()
  edit(removeRows(8))
  change({ hasTotals: true, area })
  undo()
  expect(place()).toEqual(FILE_PLACE)
})

test('undo of a column that took the place of another one brings back the name', () => {
  const { place, change, edit, undo } = withHistory()
  edit(removeColumn(4))
  edit({ kind: 'insert-cols', index: 4, count: 1 })
  change(withoutTotals)
  undo()
  undo()
  expect(place()).toEqual({ ...FILE_PLACE, ...withoutTotals })
})

test('undo brings back a last column that another one had replaced', () => {
  const { place, change, edit, undo } = withHistory()
  edit(removeColumn(5))
  edit({ kind: 'insert-cols', index: 5, count: 1 })
  change({ area, names: ['Item', 'Count', 'New'] })
  undo()
  undo()
  expect(place()).toEqual(FILE_PLACE)
})

test('a totals row that is deleted after the table got a new size is not saved as one', () => {
  const { change, edit, undo, saved } = withHistory()
  change({ area: { ...area, endRow: 10 } })
  edit(removeRows(10))
  expect(saved()).toMatchObject({ area: { ...area, endRow: 9 }, totalsRow: false })
  undo()
  expect(saved()?.area).toEqual({ ...area, endRow: 10 })
  expect(saved()).not.toHaveProperty('totalsRow', false)
})

test('a moved row leaves the table that was drawn around it when it goes back', () => {
  const { place, change, edit } = withHistory()
  edit({ kind: 'move-rows', index: 1, count: 1, before: 12 })
  change({ area: { ...area, startRow: 1, endRow: 13 } })
  edit({ kind: 'move-rows', index: 11, count: 1, before: 1 })
  expect(place()).toEqual({ ...FILE_PLACE, area: { ...area, endRow: 13 } })
})

test('undo leaves a table without a column that it never had', () => {
  const { place, change, edit, undo } = withHistory()
  edit(removeColumn(6))
  change({ area: { ...area, endColumn: 6 }, names: [...names, 'Note'] })
  undo()
  expect(place()).toEqual(FILE_PLACE)
})

test('undo of a deleted row and of a moved one behind it puts both where they were', () => {
  const { place, change, edit, undo } = withHistory()
  edit(removeRows(2))
  edit({ kind: 'move-rows', index: 1, count: 1, before: 8 })
  change({ area: { ...area, startRow: 1, endRow: 6, endColumn: 6 }, names: [...names, 'Note'] })
  undo()
  undo()
  expect(place()).toEqual({
    ...FILE_PLACE,
    area: { ...area, endColumn: 6 },
    names: [...names, 'Note'],
  })
})

class Lines {
  #lastId = 0
  readonly #gone = new Set<number>()
  #ids: number[] = []
  constructor(count: number) {
    this.add(0, count)
  }
  get ids() {
    return this.#ids.filter((id) => !this.#gone.has(id))
  }
  add(at: number, count: number): number[] {
    const added = Array.from({ length: count }, () => (this.#lastId += 1))
    const next = this.ids[at]
    this.#ids.splice(next ? this.#ids.indexOf(next) : this.#ids.length, 0, ...added)
    return added
  }
  hide(ids: readonly number[]) {
    for (const id of ids) this.#gone.add(id)
  }
  show(ids: readonly number[]) {
    for (const id of ids) this.#gone.delete(id)
  }
  between(from: number, to: number): number[] {
    return this.#ids.slice(this.#ids.indexOf(from), this.#ids.indexOf(to) + 1)
  }
  isBefore(one: number, other: number) {
    return this.#ids.indexOf(one) < this.#ids.indexOf(other)
  }
}

class PlainTable {
  readonly rows = new Lines(40)
  readonly columns = new Lines(30)
  #ofTable = {
    rows: new Set(this.rows.ids.slice(2, 9)),
    columns: new Set(this.columns.ids.slice(3, 6)),
  }
  readonly #headers = new Set([this.rows.ids[2]!])
  readonly #totals = new Set([this.rows.ids[8]!])
  readonly #names = new Map(this.columns.ids.slice(3, 6).map((id, at) => [id, names[at]!]))

  #edges(axis: 'rows' | 'columns'): [number, number] {
    const lines = this[axis].ids
    const own = lines.filter((id) => this.#ofTable[axis].has(id))
    const isOfRows = axis === 'rows'
    return [
      (isOfRows && lines.findLast((id) => this.#headers.has(id))) || own[0]!,
      (isOfRows && lines.find((id) => this.#totals.has(id))) || own.at(-1)!,
    ]
  }
  get isGone(): boolean {
    return [...this.#edges('rows'), ...this.#edges('columns')].includes(undefined!)
  }
  get place(): Place {
    const { rows, columns } = this
    const [[top, bottom], [left, right]] = [this.#edges('rows'), this.#edges('columns')]
    const [startColumn, endColumn] = [columns.ids.indexOf(left), columns.ids.indexOf(right)]
    return {
      area: {
        startRow: rows.ids.indexOf(top),
        endRow: rows.ids.indexOf(bottom),
        startColumn,
        endColumn,
      },
      hasHeader: this.#headers.has(top),
      hasTotals: this.#totals.has(bottom),
      names: columns.ids.slice(startColumn, endColumn + 1).map((id) => this.#names.get(id)!),
    }
  }
  insert(axis: 'rows' | 'columns', at: number, count: number): number[] {
    const { area, names: taken } = this.place
    const [start, end] =
      axis === 'rows' ? [area.startRow, area.endRow] : [area.startColumn, area.endColumn]
    const added = this[axis].add(at, count)
    if (at <= start || at > end) return added
    let number = 1
    for (const id of added) {
      this.#ofTable[axis].add(id)
      while (taken.includes(`Column${number}`)) number += 1
      if (axis === 'columns') this.#names.set(id, `Column${number++}`)
    }
    return added
  }
  move(index: number, count: number, before: number): { from: number[]; to: number[] } {
    const from = this.rows.ids.slice(index, index + count)
    const to = this.rows.add(before, count)
    for (const [at, id] of from.entries())
      if (this.#ofTable.rows.has(id)) this.#ofTable.rows.add(to[at]!)
    this.rows.hide(from)
    return { from, to }
  }
  resize({ endRow, startColumn, endColumn }: Place['area'], nameOf: () => string) {
    const [top, bottom] = this.#edges('rows')
    const [left, right] = this.#edges('columns')
    const { hasTotals } = this.place
    const newBottom = this.rows.ids[endRow]!
    if (newBottom !== bottom) {
      for (const id of this.#ofTable.rows)
        if (this.rows.isBefore(newBottom, id)) this.#ofTable.rows.delete(id)
      for (const id of this.rows.between(top, newBottom)) this.#ofTable.rows.add(id)
      if (hasTotals) this.#totals.delete(bottom)
      if (hasTotals) this.#totals.add(newBottom)
    }
    const [newLeft, newRight] = [this.columns.ids[startColumn]!, this.columns.ids[endColumn]!]
    for (const id of this.#ofTable.columns)
      if (
        (newLeft !== left && this.columns.isBefore(id, newLeft)) ||
        (newRight !== right && this.columns.isBefore(newRight, id))
      )
        this.#ofTable.columns.delete(id)
    for (const id of this.columns.between(newLeft, newRight)) {
      this.#ofTable.columns.add(id)
      if (this.columns.ids.includes(id) && !this.#names.has(id)) this.#names.set(id, nameOf())
    }
  }
  switch(row: 'header' | 'totals') {
    const { area, hasHeader, hasTotals } = this.place
    const [isOn, ids] = row === 'header' ? [hasHeader, this.#headers] : [hasTotals, this.#totals]
    if (isOn) {
      for (const id of ids) this.#ofTable.rows.delete(id)
      ids.clear()
      return
    }
    const id = this.rows.ids[row === 'header' ? area.startRow - 1 : area.endRow + 1]!
    this.#ofTable.rows.add(id)
    ids.add(id)
  }
}

test('any order of changes to a table, moved rows and columns, undo and redo', () => {
  let seed = 7
  const random = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * below)
  }
  for (let round = 0; round < 3000; round += 1) {
    const { place, saved, change, rename, edit, undo, redo } = withHistory()
    const table = new PlainTable()
    let name: string | undefined
    type Step = { undo(): void; redo(): void }
    const done: Step[] = []
    const undone: Step[] = []
    const steps: string[] = []
    let lastName = 0
    const nameOf = () => `New${(lastName += 1)}`
    for (let step = 0; step < 16; step += 1) {
      const axis = random(2) === 0 ? 'rows' : 'columns'
      const lines = table[axis]
      const { area, hasHeader, hasTotals } = table.place
      const near = axis === 'rows' ? area.startRow : area.startColumn
      const index = random(2) === 0 ? random(12) : Math.max(0, near - 1 + random(6))
      const [count, choice] = [1 + random(3), random(23)]
      const kindOf = (action: string) => `${action}-${axis === 'rows' ? 'rows' : 'cols'}`
      if (choice < 4) {
        const ids = table.insert(axis, index, count)
        edit({ kind: kindOf('insert'), index, count } as LineOp)
        done.push({ undo: () => lines.hide(ids), redo: () => lines.show(ids) })
        undone.length = 0
        steps.push(`insert ${axis} ${index} ${count}`)
      } else if (choice < 9) {
        const ids = lines.ids.slice(index, index + count)
        const [start, end] =
          axis === 'rows'
            ? [area.startRow + Number(hasHeader), area.endRow - Number(hasTotals)]
            : [area.startColumn, area.endColumn]
        if (lines.ids.slice(start, end + 1).every((id) => ids.includes(id))) continue
        lines.hide(ids)
        edit({ kind: kindOf('remove'), index, count } as LineOp)
        done.push({ undo: () => lines.show(ids), redo: () => lines.hide(ids) })
        undone.length = 0
        steps.push(`remove ${axis} ${index} ${count}`)
      } else if (choice < 13) {
        const last = done.pop()
        if (!last) continue
        last.undo()
        undone.push(last)
        undo()
        steps.push('undo')
        if (table.isGone || table.place.names.includes(undefined!)) break
      } else if (choice < 15) {
        const last = undone.pop()
        if (!last) continue
        last.redo()
        done.push(last)
        redo()
        steps.push('redo')
      } else if (choice > 20) {
        const [isUp, own] = [random(2) === 0, random(12)]
        const above = Math.min(own, area.startRow - count)
        const [row, before] = isUp ? [area.endRow + 1 + own, above] : [above, area.endRow + 1 + own]
        if (above < 0) continue
        const { from, to } = table.move(row, count, before)
        edit({ kind: 'move-rows', index: row, count, before })
        const flip = (gone: number[], back: number[]) => () => {
          table.rows.hide(gone)
          table.rows.show(back)
        }
        done.push({ undo: flip(to, from), redo: flip(from, to) })
        undone.length = 0
        steps.push(`move rows ${row} ${count} ${before}`)
      } else if (choice === 20) {
        name = `Stock_${step}`
        rename(name)
        undone.length = 0
        steps.push('rename')
      } else {
        if (choice < 17) {
          const startColumn = Math.min(
            Math.max(0, area.startColumn - 1 + random(3)),
            area.endColumn,
          )
          const next = {
            ...area,
            endRow: Math.max(area.startRow + 2, area.endRow - 2 + random(5)),
            startColumn,
            endColumn: Math.max(startColumn, area.endColumn - 1 + random(3)),
          }
          table.resize(next, nameOf)
          const { area: resized, names } = table.place
          change({ area: resized, names })
          steps.push('resize')
        } else {
          const row = random(2) === 0 ? 'header' : 'totals'
          if (row === 'header' && !hasHeader && area.startRow === 0) continue
          table.switch(row)
          const { names, ...now } = table.place
          change({
            area: now.area,
            ...(row === 'totals'
              ? { hasTotals: now.hasTotals }
              : { hasHeader: now.hasHeader, names }),
          })
          steps.push(`switch ${row}`)
        }
        undone.length = 0
      }
      const title = `${round}: ${steps.join(', ')}`
      if (place() === 'torn') break
      expect(place(), title).toEqual(table.place)
      const inFile = saved()
      if (!inFile) continue
      expect(inFile.name, title).toBe(name)
      if (!inFile.area) continue
      const { area: areaNow, names, hasHeader: header, hasTotals: totals } = table.place
      expect(inFile, title).toEqual({
        ...inFile,
        area: areaNow,
        ...(inFile.columnNames && { columnNames: names }),
        ...(inFile.headerRow !== undefined && { headerRow: header }),
        ...(inFile.totalsRow !== undefined && { totalsRow: totals }),
      })
    }
  }
})
