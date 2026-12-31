/// Modified by clara-office: this file is not in GenOffice.
import { shiftCellArea, StructuralShiftError } from '@genoffice/xlsx-gateway/gateway/xlsx-structure'

import type { WorkbookTableAdd, WorkbookTableEdit } from '../shared/desktop-api'
import { isSheetRemoved, type EditJournal, type RowColumnJournalOp } from './edit-journal'

export type Area = Parameters<typeof shiftCellArea>[0]
export interface TablePlace {
  readonly area: Area
  readonly hasHeader: boolean
  readonly hasTotals: boolean
  readonly names: readonly string[]
}
export type PlaceNow = TablePlace | 'deleted' | 'torn'

interface TablePlaceChange {
  readonly place: TablePlace
  readonly ops: readonly RowColumnJournalOp[]
  readonly previous?: { readonly change: TablePlaceChange; readonly place: TablePlace }
}
const recorded = new WeakMap<Area, TablePlaceChange>()

const rowColumnOps = (journal: EditJournal, sheetId: string): RowColumnJournalOp[] =>
  (journal.structuralOps.get(sheetId) ?? []).filter((op) => 'index' in op)

export function recordTablePlace(
  journal: EditJournal,
  sheetId: string,
  place: TablePlace,
  areaBefore?: Area,
): void {
  const ops = rowColumnOps(journal, sheetId)
  const change = areaBefore && recorded.get(areaBefore)
  const placeBefore = change && placeAt(change, ops)
  recorded.set(place.area, {
    place,
    ops,
    ...(change && typeof placeBefore === 'object' && { previous: { change, place: placeBefore } }),
  })
}

const INVERSE = {
  'insert-rows': 'remove-rows',
  'remove-rows': 'insert-rows',
  'insert-cols': 'remove-cols',
  'remove-cols': 'insert-cols',
} as const

function inverseOf(op: RowColumnJournalOp): RowColumnJournalOp {
  if (op.kind !== 'move-rows') return { ...op, kind: INVERSE[op.kind] }
  const isDown = op.before > op.index
  return {
    ...op,
    index: isDown ? op.before - op.count : op.before,
    before: isDown ? op.index : op.index + op.count,
  }
}

function withNewColumns(names: readonly string[], at: number, count: number): string[] {
  const taken = new Set(names.map((name) => name.toLowerCase()))
  const added: string[] = []
  for (let number = 1; added.length < count; number += 1)
    if (!taken.has(`column${number}`)) added.push(`Column${number}`)
  return [...names.slice(0, at), ...added, ...names.slice(at)]
}

function placeAfter(place: TablePlace, op: RowColumnJournalOp): PlaceNow {
  const { area } = place
  let { names } = place
  const rowAfter = (row: number) => shiftCellArea({ ...area, startRow: row, endRow: row }, [op])
  try {
    const next = shiftCellArea(area, [op])
    if (!next) return 'deleted'
    const header = place.hasHeader && rowAfter(area.startRow)
    const totals = place.hasTotals && rowAfter(area.endRow)
    if (header && header.startRow !== next.startRow) return 'torn'
    if (totals && totals.endRow !== next.endRow) return 'torn'
    const at = op.index - area.startColumn
    if (op.kind === 'insert-cols' && at > 0 && op.index <= area.endColumn)
      names = withNewColumns(names, at, op.count)
    if (op.kind === 'remove-cols')
      names = names.filter((_, column) => column < at || column >= at + op.count)
    return { area: next, hasHeader: !!header, hasTotals: !!totals, names }
  } catch (error) {
    if (error instanceof StructuralShiftError) return 'torn'
    throw error
  }
}

const placeAfterAll = (place: PlaceNow, ops: readonly RowColumnJournalOp[]): PlaceNow =>
  ops.reduce<PlaceNow>((now, op) => (typeof now === 'string' ? now : placeAfter(now, op)), place)

const isSameOp = (one: RowColumnJournalOp, other: RowColumnJournalOp | undefined): boolean =>
  one.kind === other?.kind &&
  one.index === other.index &&
  one.count === other.count &&
  (one.kind !== 'move-rows' || other.kind !== 'move-rows' || one.before === other.before)

function placeAt(
  { ops: made, previous, place }: TablePlaceChange,
  ops: readonly RowColumnJournalOp[],
): PlaceNow {
  const firstUndone = made.findIndex((op, at) => !isSameOp(op, ops[at]))
  if (firstUndone < 0) return placeAfterAll(place, ops.slice(made.length))
  const back = made.slice(firstUndone).reverse().map(inverseOf)
  const movedAfter = placeAfterAll(place, back)
  const earlier = previous && placeAt(previous.change, ops.slice(0, firstUndone))
  const start =
    previous && typeof earlier === 'object'
      ? reapplyChange({
          earlier,
          before: previous.place,
          after: place,
          movedBefore: placeAfterAll(previous.place, back),
          movedAfter,
        })
      : movedAfter
  return placeAfterAll(start, ops.slice(firstUndone))
}

function reapplyChange({
  earlier,
  before,
  after,
  movedBefore,
  movedAfter,
}: {
  readonly earlier: TablePlace
  readonly before: TablePlace
  readonly after: TablePlace
  readonly movedBefore: PlaceNow
  readonly movedAfter: PlaceNow
}): TablePlace {
  if (typeof movedAfter === 'string' || typeof movedBefore === 'string') return earlier
  const edge = (side: keyof Area): number =>
    after.area[side] === before.area[side] ? earlier.area[side] : movedAfter.area[side]
  const endOf = (side: 'startRow' | 'endRow', row: 'hasHeader' | 'hasTotals') => {
    if (before[row] && !after[row])
      return {
        at: earlier.area[side] + (earlier[row] ? after.area[side] - before.area[side] : 0),
        has: false,
      }
    const isBack = earlier[row] && earlier.area[side] !== movedBefore.area[side]
    if (isBack || after.area[side] === before.area[side])
      return { at: earlier.area[side], has: earlier[row] }
    return { at: movedAfter.area[side], has: movedAfter[row] }
  }
  const [first, last] = [endOf('startRow', 'hasHeader'), endOf('endRow', 'hasTotals')]
  const area = {
    startRow: first.at,
    endRow: last.at,
    startColumn: edge('startColumn'),
    endColumn: edge('endColumn'),
  }
  const names = Array.from({ length: area.endColumn - area.startColumn + 1 }, (_, at) => {
    const column = area.startColumn + at
    const name = movedAfter.names[column - movedAfter.area.startColumn]
    return name !== undefined && after.names.includes(name)
      ? name
      : earlier.names[column - earlier.area.startColumn]
  })
  const known = names.filter((name) => name !== undefined)
  const isWhole = new Set(known.map((name) => name.toLowerCase())).size === names.length
  return isWhole ? { area, hasHeader: first.has, hasTotals: last.has, names: known } : earlier
}

function placeNow(journal: EditJournal, sheetId: string, area: Area): PlaceNow | undefined {
  const change = recorded.get(area)
  return change && placeAt(change, rowColumnOps(journal, sheetId))
}

interface FileTable {
  readonly range: Area
  readonly columns?: readonly string[] | undefined
  readonly headerRowCount: number
  readonly totalsRowCount?: number | undefined
}

export function fileTablePlace(journal: EditJournal, sheetId: string, table: FileTable): PlaceNow {
  const known = placeNow(journal, sheetId, table.range)
  if (known) return known
  recorded.set(table.range, {
    place: {
      area: table.range,
      hasHeader: table.headerRowCount > 0,
      hasTotals: (table.totalsRowCount ?? 0) > 0,
      names: table.columns ?? [],
    },
    ops: [],
  })
  return placeNow(journal, sheetId, table.range)!
}

export function recordTableAddPlace(
  journal: EditJournal,
  add: WorkbookTableAdd,
  areaBefore?: Area,
): void {
  const place = {
    area: add.area,
    hasHeader: add.headerRow ?? true,
    hasTotals: add.totalsRow ?? false,
    names: add.columnNames,
  }
  recordTablePlace(journal, add.sheetId, place, areaBefore)
}

export function tableAddPlace(journal: EditJournal, add: WorkbookTableAdd): PlaceNow {
  if (!recorded.has(add.area)) recordTableAddPlace(journal, add)
  return placeNow(journal, add.sheetId, add.area)!
}

export function tableAddNow(journal: EditJournal, add: WorkbookTableAdd): WorkbookTableAdd | null {
  const place = tableAddPlace(journal, add)
  if (typeof place === 'string') return null
  if (place.area === add.area) return add
  return {
    ...add,
    area: place.area,
    columnNames: [...place.names],
    headerRow: place.hasHeader,
    totalsRow: place.hasTotals,
  }
}

export function tableEditNow(journal: EditJournal, edit: WorkbookTableEdit): WorkbookTableEdit {
  const place = edit.area && placeNow(journal, edit.sheetId, edit.area)
  if (!place || typeof place === 'string' || place.area === edit.area) return edit
  return {
    ...edit,
    area: place.area,
    ...(edit.columnNames && { columnNames: [...place.names] }),
    ...(edit.headerRow && { headerRow: place.hasHeader }),
    ...(edit.totalsRow && { totalsRow: place.hasTotals }),
  }
}

export function canSaveTables(journal: EditJournal): boolean {
  const isWhole = (sheetId: string, place: PlaceNow | undefined): boolean => {
    if (place === undefined || isSheetRemoved(journal, sheetId)) return true
    if (typeof place === 'string') return false
    const { area, hasHeader, hasTotals } = place
    return area.endRow - area.startRow + 1 > Number(hasHeader) + Number(hasTotals)
  }
  const isAddWhole = (add: WorkbookTableAdd): boolean => {
    const place = tableAddPlace(journal, add)
    return place === 'deleted' || isWhole(add.sheetId, place)
  }
  return (
    journal.tableAdds.every(isAddWhole) &&
    [...journal.tableEdits.values()].every(
      ({ sheetId, area }) => !area || isWhole(sheetId, placeNow(journal, sheetId, area)),
    )
  )
}
