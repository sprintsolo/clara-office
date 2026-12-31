/// Modified by clara-office: this file is not in GenOffice.
import type { CellArea } from '@genoffice/xlsx-gateway/gateway/xlsx-structure'

import type { WorkbookTableAdd, WorkbookTableEdit } from '../shared/desktop-api'
import { isSheetRemoved, type EditJournal, type RowColumnJournalOp } from './edit-journal'

export type Area = CellArea
export interface TablePlace {
  readonly area: Area
  readonly hasHeader: boolean
  readonly hasTotals: boolean
  readonly names: readonly string[]
}
export type PlaceNow = TablePlace | 'deleted' | 'torn'

/** A run of rows or columns. The deleted ones stay in the list, so undo finds them where they were. */
interface Lines {
  readonly count: number
  readonly isOfTable: boolean
  readonly mark?: 'header' | 'totals' | undefined
  readonly name?: string | undefined
  readonly insertedBy?: number
  readonly deletedBy?: number | undefined
}
interface TableLines {
  readonly rows: readonly Lines[]
  readonly columns: readonly Lines[]
}
interface TablePlaceChange {
  readonly place: TablePlace
  readonly ops: readonly RowColumnJournalOp[]
  readonly lines: TableLines
}
const recorded = new WeakMap<Area, TablePlaceChange>()

const rowColumnOps = (journal: EditJournal, sheetId: string): RowColumnJournalOp[] =>
  (journal.structuralOps.get(sheetId) ?? []).filter((op) => 'index' in op)

const isShown = ({ deletedBy }: Lines): boolean => deletedBy === undefined

/** Splits `lines` before the shown line `index`. `at` is behind the deleted ones in front of it. */
function cut(lines: readonly Lines[], index: number): { lines: Lines[]; at: number } {
  let shown = 0
  for (const [at, run] of lines.entries()) {
    if (!isShown(run)) continue
    const before = index - shown
    if (before === 0) return { lines: [...lines], at }
    if (before < run.count) {
      const halves = [
        { ...run, count: before },
        { ...run, count: run.count - before },
      ]
      return { lines: [...lines.slice(0, at), ...halves, ...lines.slice(at + 1)], at: at + 1 }
    }
    shown += run.count
  }
  return { lines: [...lines], at: lines.length }
}

function changeShown(
  lines: readonly Lines[],
  index: number,
  count: number,
  change: (run: Lines) => Lines,
): Lines[] {
  const { lines: right } = cut(lines, index + count)
  const { lines: both, at } = cut(right, index)
  const { at: end } = cut(both, index + count)
  return both.map((run, place) => (place >= at && place < end && isShown(run) ? change(run) : run))
}

function edgesOf(lines: readonly Lines[]): { start: number; end: number; isTorn: boolean } | null {
  let shown = 0
  let own: { start: number; end: number } | null = null
  let isTorn = false
  let [header, totals]: (number | undefined)[] = []
  for (const run of lines) {
    if (!isShown(run)) continue
    if (run.isOfTable) {
      if (own && own.end !== shown - 1) isTorn = true
      own = { start: own?.start ?? shown, end: shown + run.count - 1 }
      if (run.mark === 'header') header = shown
      if (run.mark === 'totals') totals ??= shown
    }
    shown += run.count
  }
  if (!own) return null
  const [start, end] = [header ?? own.start, totals ?? own.end]
  return { start, end, isTorn: isTorn || start !== own.start || end !== own.end }
}

function withUniqueNames(names: readonly (string | undefined)[]): string[] {
  const taken = new Set(names.map((name) => name?.toLowerCase()))
  const used = new Set<string>()
  let number = 1
  return names.map((name) => {
    if (name !== undefined && !used.has(name.toLowerCase())) {
      used.add(name.toLowerCase())
      return name
    }
    while (taken.has(`column${number}`)) number += 1
    return `Column${number++}`
  })
}

function columnsOf(columns: readonly Lines[]) {
  const edges = edgesOf(columns)
  if (!edges) return null
  const names = columns
    .filter(({ isOfTable, ...run }) => isOfTable && isShown({ isOfTable, ...run }))
    .flatMap(({ count, name }) => Array.from({ length: count }, () => name))
  if (names.every((name) => name === undefined)) return { ...edges, names: [] }
  // A column that was never in the table came back into the middle: its heading is not known.
  let [start, length] = [0, 0]
  for (let from = 0, at = 0; at <= names.length; at += 1) {
    if (at < names.length && names[at] !== undefined) continue
    if (at - from > length) [start, length] = [from, at - from]
    from = at + 1
  }
  return {
    start: edges.start + start,
    end: edges.start + start + length - 1,
    names: withUniqueNames(names.slice(start, start + length)),
  }
}

function placeOf({ rows, columns }: TableLines, ops: readonly RowColumnJournalOp[]): PlaceNow {
  const [ofRows, ofColumns] = [edgesOf(rows), columnsOf(columns)]
  if (!ofRows || !ofColumns) return 'deleted'
  if (ofRows.isTorn && ops.some(({ kind }) => kind === 'move-rows')) return 'torn'
  return {
    area: {
      startRow: ofRows.start,
      endRow: ofRows.end,
      startColumn: ofColumns.start,
      endColumn: ofColumns.end,
    },
    hasHeader: isMarkedShown(rows, 'header'),
    hasTotals: isMarkedShown(rows, 'totals'),
    names: ofColumns.names,
  }
}

/** The lines from `start` to `end` are of the table, and the rest is not where an edge has moved. */
function withEdges(
  lines: readonly Lines[],
  [start, end]: readonly [number, number],
  before: { readonly start: number; readonly end: number } | null,
): readonly Lines[] {
  if (start === before?.start && end === before.end) return lines
  const { lines: right } = cut(lines, end + 1)
  const { lines: both, at: first } = cut(right, start)
  const last = both.slice(0, cut(both, end + 1).at).findLastIndex(isShown) + 1
  return both.map((run, at) => {
    const isOut = (at < first && start !== before?.start) || (at >= last && end !== before?.end)
    if (at >= first && at < last) return { ...run, isOfTable: true }
    // A deleted header or totals row is still the one of the table when it comes back.
    return isOut && !run.mark ? { ...run, isOfTable: false } : run
  })
}

const isMarkedShown = (rows: readonly Lines[], mark: Lines['mark']): boolean =>
  rows.some((run) => isShown(run) && run.mark === mark)

function withSwitchedRow(
  rows: readonly Lines[],
  mark: 'header' | 'totals',
  isOn: boolean,
  row: number,
): readonly Lines[] {
  if (isMarkedShown(rows, mark) === isOn) return rows
  if (isOn) return changeShown(rows, row, 1, (run) => ({ ...run, isOfTable: true, mark }))
  return rows.map((run) =>
    run.mark === mark ? { ...run, isOfTable: false, mark: undefined } : run,
  )
}

function withMovedMark(
  rows: readonly Lines[],
  mark: 'header' | 'totals',
  from: number | undefined,
  to: number,
): readonly Lines[] {
  if (from === undefined || from === to) return rows
  const left = changeShown(rows, from, 1, (run) => ({ ...run, mark: undefined }))
  return changeShown(left, to, 1, (run) => ({ ...run, isOfTable: true, mark }))
}

function linesAfterChange({ rows, columns }: TableLines, place: TablePlace): TableLines {
  const { area, hasHeader, hasTotals, names } = place
  const [rowsBefore, columnsBefore] = [edgesOf(rows), columnsOf(columns)]

  let ofRows: readonly Lines[] = rows
  let before = rowsBefore
  if (isMarkedShown(rows, 'header') !== hasHeader || isMarkedShown(rows, 'totals') !== hasTotals) {
    ofRows = withSwitchedRow(ofRows, 'header', hasHeader, area.startRow)
    ofRows = withSwitchedRow(ofRows, 'totals', hasTotals, area.endRow)
    before = rowsBefore && edgesOf(ofRows)
  }
  if (hasHeader) ofRows = withMovedMark(ofRows, 'header', before?.start, area.startRow)
  if (hasTotals) ofRows = withMovedMark(ofRows, 'totals', before?.end, area.endRow)
  ofRows = withEdges(ofRows, [area.startRow, area.endRow], before)

  let ofColumns = withEdges(columns, [area.startColumn, area.endColumn], columnsBefore)
  for (const [at, name] of names.entries())
    ofColumns = changeShown(ofColumns, area.startColumn + at, 1, (run) => ({ ...run, name }))
  return { rows: ofRows, columns: ofColumns }
}

export function recordTablePlace(
  journal: EditJournal,
  sheetId: string,
  place: TablePlace,
  areaBefore?: Area,
): void {
  const ops = rowColumnOps(journal, sheetId)
  const change = areaBefore && recorded.get(areaBefore)
  const before = change && linesAt(change, ops)
  const isKnown = before && typeof placeOf(before, ops) === 'object'
  const lines = linesAfterChange(isKnown ? before : linesOfSheet(ops), place)
  recorded.set(place.area, { place, ops, lines })
}

function moved(lines: readonly Lines[], index: number, count: number, before: number): Lines[] {
  const { lines: atTarget } = cut(lines, before)
  const { lines: atEnd } = cut(atTarget, index + count)
  const { lines: all, at } = cut(atEnd, index)
  const end = cut(all, index + count).at
  const taken = all.slice(at, end).filter(isShown)
  const target = all[cut(all, before).at]
  const rest = all.filter((run) => !taken.includes(run))
  const place = target ? rest.indexOf(target) : rest.length
  return [...rest.slice(0, place), ...taken, ...rest.slice(place)]
}

const axisOf = (op: RowColumnJournalOp) => (op.kind.endsWith('cols') ? 'columns' : 'rows')

function withOp(lines: TableLines, op: RowColumnJournalOp, by: number): TableLines {
  const axis = axisOf(op)
  const { index, count } = op
  const own = lines[axis]
  if (op.kind === 'move-rows') return { ...lines, rows: moved(own, index, count, op.before) }
  if (op.kind.startsWith('remove'))
    return {
      ...lines,
      [axis]: changeShown(own, index, count, (run) => ({ ...run, deletedBy: by })),
    }
  const edges = edgesOf(own)
  const isOfTable = !!edges && index > edges.start && index <= edges.end
  const { lines: both, at } = cut(own, index)
  const added: Lines[] =
    isOfTable && axis === 'columns'
      ? withUniqueNames([
          ...columnsOf(own)!.names,
          ...Array.from({ length: count }, () => undefined),
        ])
          .slice(-count)
          .map((name) => ({ count: 1, isOfTable, name, insertedBy: by }))
      : [{ count, isOfTable, insertedBy: by }]
  return { ...lines, [axis]: [...both.slice(0, at), ...added, ...both.slice(at)] }
}

function withoutOp(lines: TableLines, op: RowColumnJournalOp, by: number): TableLines {
  const axis = axisOf(op)
  if (op.kind === 'move-rows') {
    const isDown = op.before > op.index
    const index = isDown ? op.before - op.count : op.before
    const before = isDown ? op.index : op.index + op.count
    return { ...lines, rows: moved(lines.rows, index, op.count, before) }
  }
  const left = lines[axis]
    .filter(({ insertedBy }) => insertedBy !== by)
    .map((run) => (run.deletedBy === by ? { ...run, deletedBy: undefined } : run))
  return { ...lines, [axis]: left }
}

function linesOfSheet(ops: readonly RowColumnJournalOp[]): TableLines {
  const all: Lines[] = [{ count: Infinity, isOfTable: false }]
  return ops.reduce<TableLines>(withOp, { rows: all, columns: all })
}

const isSameOp = (one: RowColumnJournalOp, other: RowColumnJournalOp | undefined): boolean =>
  one.kind === other?.kind &&
  one.index === other.index &&
  one.count === other.count &&
  (one.kind !== 'move-rows' || other.kind !== 'move-rows' || one.before === other.before)

function linesAt(
  { ops: made, lines }: TablePlaceChange,
  ops: readonly RowColumnJournalOp[],
): TableLines {
  const found = made.findIndex((op, at) => !isSameOp(op, ops[at]))
  const same = found < 0 ? made.length : found
  let now = lines
  for (let at = made.length - 1; at >= same; at -= 1) now = withoutOp(now, made[at]!, at)
  for (let at = same; at < ops.length; at += 1) now = withOp(now, ops[at]!, at)
  return now
}

function placeNow(journal: EditJournal, sheetId: string, area: Area): PlaceNow | undefined {
  const change = recorded.get(area)
  if (!change) return undefined
  const ops = rowColumnOps(journal, sheetId)
  const isSame =
    ops.length === change.ops.length && change.ops.every((op, at) => isSameOp(op, ops[at]))
  return isSame ? change.place : placeOf(linesAt(change, ops), ops)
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
  const place = {
    area: table.range,
    hasHeader: table.headerRowCount > 0,
    hasTotals: (table.totalsRowCount ?? 0) > 0,
    names: table.columns ?? [],
  }
  recorded.set(table.range, { place, ops: [], lines: linesAfterChange(linesOfSheet([]), place) })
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
  // Rows that moved after the edit are not in the file's table at its old place.
  const made = recorded.get(edit.area!)!.place
  const isHeaderKnown = edit.headerRow !== undefined || place.hasHeader !== made.hasHeader
  const isTotalsKnown = edit.totalsRow !== undefined || place.hasTotals !== made.hasTotals
  return {
    ...edit,
    area: place.area,
    ...(edit.columnNames && { columnNames: [...place.names] }),
    ...(isHeaderKnown && { headerRow: place.hasHeader }),
    ...(isTotalsKnown && { totalsRow: place.hasTotals }),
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
