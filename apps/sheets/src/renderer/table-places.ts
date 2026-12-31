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

const recorded = new WeakMap<Area, { place: TablePlace; before: readonly RowColumnJournalOp[] }>()

const rowColumnOps = (journal: EditJournal, sheetId: string): RowColumnJournalOp[] =>
  (journal.structuralOps.get(sheetId) ?? []).filter((op) => 'index' in op)

export function recordTablePlace(journal: EditJournal, sheetId: string, place: TablePlace): void {
  recorded.set(place.area, { place, before: rowColumnOps(journal, sheetId) })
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

function placeNow(journal: EditJournal, sheetId: string, area: Area): PlaceNow | undefined {
  const start = recorded.get(area)
  if (!start) return undefined
  const { place, before } = start
  const ops = rowColumnOps(journal, sheetId)
  const undone = before.filter((op) => !ops.includes(op)).reverse()
  const since = ops.filter((op) => !before.includes(op))
  return [...undone.map(inverseOf), ...since].reduce<PlaceNow>(
    (now, op) => (typeof now === 'string' ? now : placeAfter(now, op)),
    place,
  )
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
    before: [],
  })
  return placeNow(journal, sheetId, table.range)!
}

export function recordTableAddPlace(journal: EditJournal, add: WorkbookTableAdd): void {
  recordTablePlace(journal, add.sheetId, {
    area: add.area,
    hasHeader: add.headerRow ?? true,
    hasTotals: add.totalsRow ?? false,
    names: add.columnNames,
  })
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
