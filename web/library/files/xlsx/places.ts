import {
  columnIndex,
  columnLabel,
  formatAddress,
  parseAddress,
  parseRange,
  rangeAddresses,
} from '@genoffice/xlsx-gateway/domain/cell-address'
import type { Change, Edit, Place, SheetPlace } from '../contract'
import { EditRefused, WrongPlace, type NameOf } from '../editing'
import { withPlaces } from '../fields'
import { createdName, Names, takenAway } from '../follow'
import { written } from '../rules'
import type { Area, Book, Spot } from './book'
import type { EditRule } from './edits'
import {
  areaAfter,
  formulaAfter,
  MOST_COLUMNS,
  MOST_ROWS,
  referencesIn,
  sheetsIn,
  withSheets,
  type Move,
} from './move'

export type Shift = { move: Move; edit: number }
type Size = { rows: number; columns: number }
export type Track = {
  first?: string
  /** The sheet of the file that it is a copy of. */
  copyOf?: string
  second?: { file: Appended; sheet: string }
  now: string
  readonly firstSize: Size
  rows: number
  columns: number
  shifts: Shift[]
  madeBy?: number
  removedBy?: number
}
export type Appended = {
  book: Book
  sheets: readonly string[]
  parts: ReadonlyMap<string, string>
  formulas: readonly string[]
  fixed: readonly (readonly string[])[]
}
type Lines = { is: 'rows' | 'columns'; sheet: Track; start: number; count: number; since: number }
type Named =
  | Lines
  | { is: 'sheet'; sheet: Track }
  | { is: 'chart'; part?: string }
  | { is: 'document'; edit: number; file: Appended }

const refersTo = (formula: string, sheet: string) =>
  sheetsIn(formula).some((name) => name.split(':').some((each) => same(each, sheet)))

/** An area on a sheet, with how many of its shifts were made before the area was named. */
type Meant = {
  sheet: Track
  area: Area
  since: { row: number; column: number }
  /** It is these rows or columns, as long as the sheet is. */
  lines?: Lines['is']
  isMade?: true
}
export type Op = { op: string; [field: string]: unknown }
/** Without an area, it is the sheet as a whole. */
type Touched = {
  edit: number
  sheet: Track
  isInserted?: boolean
  area?: { before: Area | null; now: Area | null; since: number }
}
type ArrayFormula = { on: Track; area: Area }
type Resolved = { key: string; before: Area | null; now: Area; on: Track }
type AcrossSheets = { ends: readonly [Track, Track]; text: string }

const MANY_SHEETS = '\u{1f4da}'

const only = (row: number, column: number): Area => ({
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
})
const sizeOf = ({ startRow, endRow, startColumn, endColumn }: Area) =>
  `${endRow - startRow},${endColumn - startColumn}`
export const isWithin = (inner: Area, outer: Area) =>
  inner.startRow >= outer.startRow &&
  inner.endRow <= outer.endRow &&
  inner.startColumn >= outer.startColumn &&
  inner.endColumn <= outer.endColumn
export const meets = (one: Area, other: Area) =>
  one.startRow <= other.endRow &&
  other.startRow <= one.endRow &&
  one.startColumn <= other.endColumn &&
  other.startColumn <= one.endColumn
export const areaAt = ({ row, column }: Spot) => only(row, column)
export const isOneCell = ({ startRow, endRow, startColumn, endColumn }: Area) =>
  startRow === endRow && startColumn === endColumn
export const labelOf = ({ startRow, endRow, startColumn, endColumn }: Area) => {
  const [first, last] = [formatAddress(startRow, startColumn), formatAddress(endRow, endColumn)]
  return first === last ? first : `${first}:${last}`
}

function areaOf(text: unknown): Area {
  if (
    typeof text !== 'string' ||
    !/^[A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?$/.test(text)
  )
    throw new WrongPlace(`${written(text)} is not a cell or a range, such as B2 or A1:D9.`)
  const area = parseRange(text)
  if (area.endRow >= MOST_ROWS || area.endColumn >= MOST_COLUMNS)
    throw new WrongPlace(`${written(text)} is outside a sheet, which ends at XFD1048576.`)
  return area
}

const sizesOf = (rowCount: number, columnCount: number) => {
  const size = { rows: Math.max(rowCount, 1), columns: Math.max(columnCount, 1) }
  return { firstSize: size, ...size, shifts: [] as Shift[] }
}

const isAcrossSheets = (name: string) => name.includes(':') && !name.includes('[')

const asOneSheet = (formula: string, name: string) =>
  withSheets(formula, new Map([[name.toLowerCase(), MANY_SHEETS]]))

const isLinesOf = (is: Lines['is']) => (is === 'rows' ? 'row' : 'column')
const band = (is: Lines['is'], at: number, count: number, sheet: Size): Area =>
  is === 'rows'
    ? { startRow: at, endRow: at + count - 1, startColumn: 0, endColumn: sheet.columns - 1 }
    : { startRow: 0, endRow: sheet.rows - 1, startColumn: at, endColumn: at + count - 1 }
export function moveOf({ op, row, column, count }: Op): Move {
  const isRows = /_rows$/.test(op)
  const by = Number(count ?? 1)
  return {
    axis: isRows ? 'row' : 'column',
    start: isRows ? Number(row) - 1 : columnIndex(column as string),
    delta: op.startsWith('insert') ? by : -by,
  }
}
const insertAt = (is: Lines['is'], start: number, delta: number): Move => ({
  axis: isLinesOf(is),
  start,
  delta,
})
const movesIn = (text: string, move: Move) => formulaAfter(text, move, false, MANY_SHEETS).isChanged
const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()
const START = { row: 0, column: 0 }

const BESIDE = new Set(['source', 'filterColumn', 'targetCell'])
const NOT_CHANGED = new Set(['source', 'dataRange', 'sourceRange', 'byColumn', 'filterColumn'])
const MADE_AT = new Set(['anchorCell', 'targetCell'])
const SHEET_WIDE =
  /^(?:set_freeze|clear_(?:conditional_formats|filter)|set_page_setup|protect_sheet|set_filter_criteria|\w+_sheet)/

const topLeft = ({ startRow, startColumn }: Area) => only(startRow, startColumn)
const grownBy = (area: Area, values: readonly unknown[][]): Area => ({
  ...area,
  endRow: area.startRow + values.length - 1,
  endColumn: area.startColumn + Math.max(...values.map(({ length }) => length)) - 1,
})
const sizedAs = ({ startRow, startColumn }: Area, other: Area): Area => ({
  startRow,
  endRow: startRow + other.endRow - other.startRow,
  startColumn,
  endColumn: startColumn + other.endColumn - other.startColumn,
})
const resized = (value: unknown, change: (area: Area) => Area): unknown =>
  createdName(value) === undefined
    ? labelOf(change(areaOf(value)))
    : { ...(value as object), range: labelOf(change(areaOf((value as { range: unknown }).range))) }
const TAKES_CELLS = /^(?:copy|move|fill)_range$/
const MIXES_CELLS = /^(?:sort_range|find_replace|merge_cells)$/
const CHANGES_CELLS =
  /^(?:set_(?:cell|formula|range)|clear_(?:cell|range)|(?:copy|move|fill|sort)_range|convert_to_values|find_replace|merge_cells)$/
const COPIES = /^(?:copy|move)_range$/
const reachesPast = (formula: string, name: string, is: Lines['is'], count: number) =>
  referencesIn(formula).some(
    ({ sheet, area }) =>
      sheet !== undefined &&
      same(sheet, name) &&
      (is === 'rows' ? area.endRow : area.endColumn) >= count,
  )
/** GenOffice takes every link with a scheme for an address outside of the file. */
export const linkInFile = (link: string) =>
  link.includes('!') && !link.startsWith('#') && !/^[a-z][a-z0-9+.-]*:/i.test(link)
    ? `#${link}`
    : link

export class Places {
  readonly tracks: Track[]
  order: Track[]
  private readonly touched: Touched[] = []
  private readonly parts: { edit: number; part: string; isNew?: boolean }[] = []
  readonly active: Track
  private readonly names = new Names<Named>()
  private readonly named = new Map<string, Named>()
  private readonly documents = new Map<number, Appended>()
  private readonly acrossSheets: AcrossSheets[] = []
  private readonly fixed: { text: string; on: Track }[] = []
  private arrays: ArrayFormula[] = []

  constructor(
    book: Book,
    formulas: readonly string[],
    private readonly nameOf: NameOf,
    private readonly chartParts: () => ReadonlySet<string>,
    fixed: readonly (readonly string[])[],
  ) {
    this.tracks = book.sheets.map(({ name, rowCount, columnCount }) => ({
      first: name,
      now: name,
      ...sizesOf(rowCount, columnCount),
    }))
    this.order = [...this.tracks]
    this.active = this.tracks[book.activeTab] ?? this.tracks[0]!
    this.note(this.tracks, book, formulas, fixed)
  }

  private note(
    tracks: readonly Track[],
    { sheets }: Book,
    formulas: readonly string[],
    fixed: readonly (readonly string[])[],
  ): void {
    for (const formula of formulas) this.noteAcrossSheets(formula)
    for (const [at, on] of tracks.entries()) {
      for (const { arrayRef } of sheets[at]!.cells)
        if (arrayRef) this.arrays.push({ on, area: parseRange(arrayRef.replaceAll('$', '')) })
      for (const text of fixed[at]!) this.fixed.push({ text, on })
    }
  }

  append(file: Appended, edit: number): Track[] {
    const tracks = file.book.sheets.map(({ name, rowCount, columnCount }, at): Track => ({
      second: { file, sheet: name },
      now: file.sheets[at]!,
      ...sizesOf(rowCount, columnCount),
      madeBy: edit,
    }))
    this.documents.set(edit, file)
    for (const track of tracks) this.addSheet(track, edit)
    this.note(tracks, file.book, file.formulas, file.fixed)
    return tracks
  }

  /** The operation of GenOffice for an edit, with every place as it is now. */
  resolve(edit: Edit, rule: EditRule, index: number): Op {
    const { as: _, ...own } = edit
    const hasSheet = rule.shape.properties?.sheet !== undefined
    const sheet = hasSheet ? this.sheetFor(own, rule, index) : undefined
    const areas: Resolved[] = []
    const sheets: Record<string, string> = {}
    const take = (key: string, meant: Meant, field?: string): Area => {
      if (meant.sheet !== sheet) {
        const isKnown = field !== undefined && rule.shape.properties?.[field] !== undefined
        if (
          !isKnown ||
          (own[field] !== undefined && this.sheetOf(own[field], index) !== meant.sheet)
        )
          throw new WrongPlace(`${this.nameOf(index)} names places on two sheets.`)
        sheets[field] = meant.sheet.now
      }
      const now = this.areaNow(meant, rule.exact === true, index)
      areas.push({ key, before: meant.isMade ? null : meant.area, now, on: meant.sheet })
      return now
    }
    const op = withPlaces(rule.shape, own, ({ shape, key, value, beside }) => {
      const on = shape.sheet ? own[shape.sheet] : undefined
      const sheetHere = on === undefined ? sheet : this.sheetOf(on, index)
      switch (shape.place) {
        case 'sheet':
          return this.sheetOf(value, index).now
        case 'cell': {
          const meant = this.meant(value, sheetHere!, index)
          if (sizeOf(meant.area) !== '0,0')
            throw new WrongPlace(`"${key}" takes one cell, and is ${written(value)}.`)
          const whole =
            key === 'start'
              ? this.meant(
                  resized(value, (area) => grownBy(area, own.values as unknown[][])),
                  sheetHere!,
                  index,
                )
              : meant
          return labelOf(topLeft(take(key, whole, shape.sheet)))
        }
        case 'range': {
          const meant = this.meant(value, sheetHere!, index)
          const isCorner = key === 'target' && COPIES.test(own.op) && sizeOf(meant.area) === '0,0'
          const source = isCorner && this.meant(own.source, sheet!, index).area
          const whole = source
            ? this.meant(
                resized(value, (area) => sizedAs(area, source)),
                sheetHere!,
                index,
              )
            : meant
          const now = take(beside === own ? key : 'dataRange', whole, shape.sheet)
          return labelOf(source && own.filterColumn !== undefined ? topLeft(now) : now)
        }
        case 'rowNumber':
        case 'columnName': {
          const is = shape.place === 'rowNumber' ? 'rows' : 'columns'
          const count = /^insert_/.test(own.op) ? 1 : Number(beside.count ?? 1)
          const meant = this.linesMeant(is, value, count, sheetHere!, index)
          const now = take(Array.isArray(own[key]) ? 'dataRange' : key, meant, shape.sheet)
          return is === 'rows' ? now.startRow + 1 : columnLabel(now.startColumn)
        }
        case 'rowEdge':
        case 'columnEdge': {
          const is = shape.place === 'rowEdge' ? 'rows' : 'columns'
          const meant = this.linesMeant(is, is === 'rows' ? 1 : 'A', Number(value), sheet!, index)
          const { endRow, endColumn } = this.areaNow(meant, false, index)
          return (is === 'rows' ? endRow : endColumn) + 1
        }
        case 'sheetPosition': {
          const inFile = this.tracks.filter(({ first }) => first !== undefined)
          const there =
            createdName(value) === undefined
              ? inFile[Number(value) - 1]
              : this.sheetOf(value, index)
          if (!there)
            throw new WrongPlace(
              `There is no sheet at the position ${written(value)}. The file has ${inFile.length}.`,
            )
          return this.order.indexOf(this.present(there, index)) + 1
        }
        case 'chart':
          return this.chartOf(value, index)
        case 'titles':
          return this.formulaNow(value as string, sheet, index)
        case 'link':
          return this.linkNow(linkInFile(value as string), sheet!, index)
        default: {
          const isTyped = key === 'value' || key === 'values'
          if (typeof value !== 'string' || (isTyped && !value.startsWith('='))) return value
          return own.type === 'text' ? value : this.formulaNow(value, sheet, index)
        }
      }
    }) as Op
    if (sheet) op.sheet = sheet.now
    Object.assign(op, sheets)
    this.countOf(op, areas)
    this.assertArraysStayWhole(op, sheet, areas, index)
    this.follow(op, sheet, areas, index)
    return op
  }

  private countOf(op: Op, areas: readonly Resolved[]): void {
    const lines = areas.find(({ key }) => key === 'row' || key === 'column')?.now
    if (!lines || op.count === undefined || /^insert_/.test(op.op)) return
    op.count =
      op.row === undefined
        ? lines.endColumn - lines.startColumn + 1
        : lines.endRow - lines.startRow + 1
  }

  private follow(op: Op, sheet: Track | undefined, areas: readonly Resolved[], edit: number): void {
    const shift = /^(insert|delete)_(rows|cols)$/.exec(op.op)
    if (shift && sheet) {
      const is = shift[2] === 'rows' ? 'rows' : 'columns'
      const { before, now } = areas[0]!
      this.shift(sheet, moveOf(op), edit)
      const isInsert = shift[1] === 'insert'
      const made =
        is === 'rows'
          ? { endRow: now.startRow + Number(op.count) - 1 }
          : { endColumn: now.startColumn + Number(op.count) - 1 }
      const area = isInsert ? { ...now, ...made } : null
      this.touched.push({
        edit,
        sheet,
        isInserted: isInsert,
        area: { before: isInsert ? null : before, now: area, since: sheet.shifts.length },
      })
      return
    }
    switch (op.op) {
      case 'add_sheet': {
        const size = { rows: Number(op.rows ?? 1), columns: Number(op.columns ?? 1) }
        this.addSheet(
          { now: op.name as string, firstSize: size, ...size, shifts: [], madeBy: edit },
          edit,
        )
        return
      }
      case 'duplicate_sheet': {
        op.name ??= this.nameOfCopy(sheet!.now)
        const { first, removedBy: _, ...copied } = sheet!
        const copy: Track = {
          copyOf: first,
          ...copied,
          now: op.name as string,
          shifts: [...sheet!.shifts],
          madeBy: edit,
        }
        this.addSheet(copy, edit)
        for (const { text, on } of [...this.fixed])
          if (on === sheet) this.fixed.push({ text, on: copy })
        for (const { on, area } of [...this.arrays])
          if (on === sheet) this.arrays.push({ on: copy, area })
        return
      }
      case 'delete_sheet': {
        const across = this.acrossSheets.find(({ ends }) => ends.includes(sheet!))
        if (across)
          this.refuse(edit, `a formula refers to several sheets at once, from or to ${sheet!.now}.`)
        sheet!.removedBy = edit
        this.assertFixedStay(edit, ({ text }) => refersTo(text, sheet!.now))
        this.reorder(
          this.order.filter((track) => track !== sheet),
          edit,
        )
        break
      }
      case 'rename_sheet':
        this.assertFixedStay(edit, ({ text }) => refersTo(text, sheet!.now))
        sheet!.now = op.name as string
        this.assertNamesDiffer()
        break
      case 'move_sheet':
        this.reorder(
          this.order
            .filter((track) => track !== sheet)
            .toSpliced(Number(op.position) - 1, 0, sheet!),
          edit,
        )
        break
      case 'add_defined_name':
      case 'delete_defined_name':
        this.parts.push({ edit, part: 'xl/workbook.xml' })
        return
      case 'add_chart': {
        const now = parseRange(op.dataRange as string)
        op.anchorCell ??= formatAddress(now.startRow, now.endColumn + 2)
        this.touch(edit, sheet!, null, parseRange(op.anchorCell as string))
        return
      }
      case 'add_sparkline': {
        const now = parseRange(op.dataRange as string)
        op.targetCell ??= formatAddress(now.startRow, now.endColumn + 1)
        const { startRow, startColumn } = parseRange(op.targetCell as string)
        const endRow = startRow + now.endRow - now.startRow
        this.touch(edit, sheet!, null, { ...only(startRow, startColumn), endRow })
        return
      }
    }
    if (SHEET_WIDE.test(op.op)) this.touched.push({ edit, sheet: sheet! })
    else
      for (const { key, before, now, on } of areas)
        if (!NOT_CHANGED.has(key) || op.op === 'move_range')
          this.touch(edit, on, MADE_AT.has(key) ? null : before, now)
  }

  private assertFixedStay(edit: number, isHit: (fixed: { text: string; on: Track }) => boolean) {
    const hit = this.fixed.find((each) => each.on.removedBy === undefined && isHit(each))
    if (hit)
      this.refuse(
        edit,
        `a text box or a control on the sheet ${hit.on.now} refers to ${hit.text}, and GenOffice does not change that reference.`,
      )
  }

  private assertArraysStayWhole(
    { op }: Op,
    sheet: Track | undefined,
    areas: readonly Resolved[],
    edit: number,
  ): void {
    if (op === 'find_replace' && !areas.length) {
      const array = this.arrays.find(({ on }) => on === sheet)
      if (array) this.refuseArray(edit, array)
    }
    for (const { key, now, on } of areas) {
      const isTaken = key === 'source' && TAKES_CELLS.test(op)
      if (!isTaken && (!CHANGES_CELLS.test(op) || NOT_CHANGED.has(key))) continue
      const isWhole = !isTaken && !MIXES_CELLS.test(op)
      this.arrays = this.arrays.filter((array) => {
        if (array.on !== on || !meets(array.area, now)) return true
        if (!isWhole || !isWithin(array.area, now)) this.refuseArray(edit, array)
        return false
      })
    }
  }
  get arrayCount(): number {
    return this.arrays.length
  }
  private refuseArray(edit: number, { on, area }: ArrayFormula): never {
    this.refuse(
      edit,
      `${on.now}!${labelOf(area)} is filled by one formula, which GenOffice does not copy, move or change in part. Clear or write all of these cells first.`,
    )
  }

  private reorder(order: Track[], edit: number): void {
    for (const { ends } of this.acrossSheets) {
      const [had, has] = [this.between(ends, this.order), this.between(ends, order)]
      if (had.length !== has.length || had.some((track) => !has.includes(track)))
        this.refuse(
          edit,
          `it would change which sheets a formula takes in with ${ends[0].now} to ${ends[1].now}.`,
        )
    }
    this.order = order
  }

  private touch(edit: number, sheet: Track, before: Area | null, now: Area): void {
    this.touched.push({ edit, sheet, area: { before, now, since: sheet.shifts.length } })
  }

  private shift(sheet: Track, move: Move, edit: number): void {
    for (const { ends, text } of this.acrossSheets)
      if (this.between(ends, this.order).includes(sheet) && movesIn(text, move))
        this.refuse(
          edit,
          `a formula refers to several sheets at once, ${ends[0].now} to ${ends[1].now}, and its cells would move on only one of them.`,
        )
    this.assertFixedStay(
      edit,
      ({ text, on }) => formulaAfter(text, move, on === sheet, sheet.now).isChanged,
    )
    this.arrays = this.arrays.flatMap((array) => {
      if (array.on !== sheet) return array
      const area = areaAfter(array.area, move)
      if (area && sizeOf(area) !== sizeOf(array.area)) this.refuseArray(edit, array)
      return area ? { on: sheet, area } : []
    })
    sheet.shifts.push({ move, edit })
    const { axis, start, delta } = move
    const lines = axis === 'row' ? 'rows' : 'columns'
    const taken = Math.min(-delta, Math.max(sheet[lines] - start, 0))
    sheet[lines] = Math.max(sheet[lines] + (delta > 0 ? delta : -taken), 1)
  }

  private addSheet(track: Track, edit: number): void {
    this.touched.push({ edit, sheet: track })
    this.tracks.push(track)
    this.order.push(track)
    this.assertNamesDiffer()
  }

  private nameOfCopy(source: string): string {
    for (let copy = 2; ; copy++) {
      const suffix = ` (${copy})`
      const name = `${source.slice(0, 31 - suffix.length)}${suffix}`
      if (!this.order.some(({ now }) => same(now, name))) return name
    }
  }

  /** Names what the edit made. A chart has its part only when the file is written. */
  name(name: string, { creates }: EditRule, index: number, chart?: string): void {
    const { sheet, area } = this.touched.find(({ edit }) => edit === index) ?? {}
    const made: Named[] = []
    if (creates === 'chart') made.push({ is: 'chart', part: chart })
    if (creates === 'sheet')
      made.push({ is: 'sheet', sheet: this.tracks.find(({ madeBy }) => madeBy === index)! })
    if (creates === 'document')
      made.push({ is: 'document', edit: index, file: this.documents.get(index)! })
    if (creates === 'rows' || creates === 'columns') {
      const { startRow, endRow, startColumn, endColumn } = area!.now!
      const [start, end] = creates === 'rows' ? [startRow, endRow] : [startColumn, endColumn]
      const count = end - start + 1
      made.push({ is: creates, sheet: sheet!, start, count, since: area!.since })
    }
    this.names.give(name, made, creates)
    this.named.set(name.toLowerCase(), made[0]!)
    this.assertNamesDiffer()
  }

  /** A name in front of a reference in a formula is a sheet's, or one that the caller gave. */
  private assertNamesDiffer(): void {
    for (const [name, made] of this.named)
      for (const track of made.is === 'document' ? [] : this.tracks)
        if (
          [track.first, track.now].some((each) => each !== undefined && same(each, name)) &&
          !(made.is === 'sheet' && made.sheet === track)
        )
          throw new WrongPlace(
            `${written(name)} is the name of a sheet. Give what was made another one.`,
          )
  }

  private refuse(edit: number, reason: string): never {
    throw new EditRefused({
      status: 'unsupported',
      edit,
      reason: `${this.nameOf(edit)}: ${reason}`,
    })
  }

  private sheetFor(own: Record<string, unknown>, rule: EditRule, index: number): Track {
    let made: Track | undefined
    withPlaces(rule.shape, own, ({ shape, key, value }) => {
      if (!BESIDE.has(key) && /^(?:cell|range|rowNumber|columnName)$/.test(shape.place!))
        if (createdName(value) !== undefined) made ??= this.linesNamed(value).sheet
      return value
    })
    if (!made) return this.sheetOf(own.sheet, index)
    if (own.sheet !== undefined && this.sheetOf(own.sheet, index) !== made)
      throw new WrongPlace(`${this.nameOf(index)} names places on two sheets.`)
    return this.present(made, index)
  }

  private sheetOf(value: unknown, index: number): Track {
    if (value === undefined) return this.present(this.active, index)
    const made = this.sheetInAppended(value) ?? this.names.find(value, 'sheet')?.sheet
    const track = made ?? this.sheetNamed(value as string, (one, other) => one === other)
    if (!track) throw new WrongPlace(`There is no sheet ${written(value)}. ${this.known()}`)
    return this.present(track, index)
  }
  private appendedFile(value: unknown, beside: string, example: string) {
    const name = createdName(value)
    const said = ((value ?? {}) as Record<string, unknown>)[beside]
    if (name === undefined || (said === undefined && this.names.kindOf(name) !== 'document')) return
    const { file, edit } = this.names.find(value, 'document')!
    if (typeof said !== 'string')
      throw new WrongPlace(
        `${written(name)} names a whole file: pass the ${beside} of it as well, as {"created": ${written(name)}, "${beside}": ${written(example)}}.`,
      )
    return { file, edit, said }
  }
  private sheetInAppended(value: unknown): Track | undefined {
    const found = this.appendedFile(value, 'sheet', 'Sheet1')
    if (!found) return
    const { file, edit, said } = found
    const track = this.tracks.find(
      ({ second, madeBy }) => second?.file === file && madeBy === edit && second.sheet === said,
    )
    if (track) return track
    const names = file.book.sheets.map(({ name }) => name).join(', ')
    throw new WrongPlace(
      `There is no sheet ${written(said)} in the appended file. Its sheets: ${names}.`,
    )
  }
  private sheetNamed(name: string, isSame: (one: string, other: string) => boolean) {
    return (
      this.tracks.find(({ first }) => first !== undefined && isSame(first, name)) ??
      this.order.find(({ now }) => isSame(now, name))
    )
  }
  private known = () =>
    `The sheets of the file: ${this.tracks.flatMap(({ first }) => first ?? []).join(', ')}.`
  private present(track: Track, index: number): Track {
    if (track.removedBy !== undefined) throw takenAway(this.nameOf, index, track.removedBy)
    return track
  }

  private linesNamed(value: unknown): Lines {
    const is = this.names.kindOf(createdName(value)) === 'columns' ? 'columns' : 'rows'
    return this.names.find(value, is, 'range') as Lines
  }
  private meant(value: unknown, sheet: Track, index: number): Meant {
    const name = createdName(value)
    if (name === undefined) return { sheet, area: areaOf(value), since: START }
    const { is, start, count, since, sheet: on } = this.linesNamed(value)
    const text = (value as { range?: unknown }).range
    if (text === undefined)
      throw new WrongPlace(
        `${written(value)} needs a "range" too, such as {"created": ${written(name)}, "range": "A1:C1"}.`,
      )
    const area = areaOf(text)
    if ((is === 'rows' ? area.endRow : area.endColumn) >= count)
      throw new WrongPlace(`${written(name)} has ${count} ${is}, and ${text} is outside of them.`)
    const moved =
      is === 'rows'
        ? { startRow: area.startRow + start, endRow: area.endRow + start }
        : { startColumn: area.startColumn + start, endColumn: area.endColumn + start }
    return {
      sheet: this.present(on, index),
      area: { ...area, ...moved },
      since: { ...START, [isLinesOf(is)]: since },
      isMade: true,
    }
  }
  private linesMeant(
    is: Lines['is'],
    value: unknown,
    count: number,
    sheet: Track,
    index: number,
  ): Meant {
    const made = this.names.find(value, is) as Lines | undefined
    if (made)
      return {
        sheet: this.present(made.sheet, index),
        area: band(is, made.start, count, made.sheet),
        lines: is,
        since: { ...START, [isLinesOf(is)]: made.since },
        isMade: true,
      }
    const isLabel =
      is === 'rows' ? Number.isInteger(value) : /^[A-Za-z]{1,3}$/.test(value as string)
    const at = !isLabel ? -1 : is === 'rows' ? (value as number) - 1 : columnIndex(value as string)
    if (at < 0 || at + count > (is === 'rows' ? MOST_ROWS : MOST_COLUMNS))
      throw new WrongPlace(`There is no ${isLinesOf(is)} ${written(value)}.`)
    return { sheet, area: band(is, at, count, sheet.firstSize), lines: is, since: START }
  }

  private areaNow({ sheet, area, since, lines }: Meant, exact: boolean, index: number): Area {
    let now = area
    for (const [at, { move, edit }] of sheet.shifts.entries()) {
      if (at < since[move.axis] || (lines && move.axis !== isLinesOf(lines))) continue
      const next = areaAfter(now, move)
      if (!next) throw takenAway(this.nameOf, index, edit)
      if (exact && sizeOf(next) !== sizeOf(now))
        throw takenAway(this.nameOf, index, edit, 'broke up', ' Give an edit for each part of it.')
      now = next
    }
    const { startRow, endRow, startColumn, endColumn } = now
    if (lines === 'rows') return band(lines, startRow, endRow - startRow + 1, sheet)
    if (lines === 'columns') return band(lines, startColumn, endColumn - startColumn + 1, sheet)
    return now
  }

  /** A formula of the caller, with its references to the same cells as they are now. */
  private formulaNow(formula: string, own: Track | undefined, index: number): string {
    let now = formula
    const shift = (move: Move, isBare: boolean, name: string, by: number) => {
      const next = formulaAfter(now, move, isBare, name)
      if (next.isLost) throw takenAway(this.nameOf, index, by)
      now = next.formula
    }
    for (const { move, edit } of own?.shifts ?? []) shift(move, true, MANY_SHEETS, edit)
    const renames = new Map<string, string>()
    for (const name of sheetsIn(formula)) {
      if (name.includes('[')) continue
      if (isAcrossSheets(name)) {
        for (const track of this.sheetsAcross(formula, name, index))
          renames.set(track.first!.toLowerCase(), track.now)
        continue
      }
      const made = this.named.get(name.toLowerCase())
      if (made?.is === 'rows' || made?.is === 'columns') {
        const { is, start, count, since, sheet } = made
        if (reachesPast(formula, name, is, count))
          throw new WrongPlace(
            `${written(name)} has ${count} ${is}, and the formula ${formula} refers to more.`,
          )
        if (start) shift(insertAt(is, 0, start), false, name, index)
        for (const [at, { move, edit }] of this.present(sheet, index).shifts.entries())
          if (move.axis !== isLinesOf(is) || at >= since) shift(move, false, name, edit)
        renames.set(name.toLowerCase(), sheet.now)
        continue
      }
      const track = made?.is === 'sheet' ? made.sheet : this.sheetNamed(name, same)
      if (!track)
        throw new WrongPlace(
          `The formula ${formula} names the sheet ${written(name)}, which is not there. ${this.known()}`,
        )
      for (const { move, edit } of this.present(track, index).shifts) shift(move, false, name, edit)
      renames.set(name.toLowerCase(), track.now)
    }
    const renamed = withSheets(now, renames)
    this.noteAcrossSheets(renamed)
    return renamed
  }

  private linkNow(link: string, sheet: Track, index: number): string {
    return link.startsWith('#') ? `#${this.formulaNow(link.slice(1), sheet, index)}` : link
  }

  private between(ends: AcrossSheets['ends'], order: readonly Track[]): readonly Track[] {
    const [from, to] = ends.map((track) => order.indexOf(track)).sort((a, b) => a - b)
    return order.slice(from, to! + 1)
  }
  private noteAcrossSheets(formula: string): void {
    for (const name of sheetsIn(formula).filter(isAcrossSheets)) {
      const [first, last] = name
        .split(':')
        .map((each) => this.order.find(({ now }) => same(now, each)))
      if (first && last)
        this.acrossSheets.push({ ends: [first, last], text: asOneSheet(formula, name) })
    }
  }
  private sheetsAcross(formula: string, name: string, index: number): AcrossSheets['ends'] {
    const inFile = this.tracks.filter(({ first }) => first !== undefined)
    const ends = name.split(':').map((each) => {
      const track = inFile.find(({ first }) => same(first!, each))
      if (!track)
        throw new WrongPlace(
          `The formula ${formula} names the sheet ${written(each)}, which is not in the file. ${this.known()}`,
        )
      return this.present(track, index)
    }) as unknown as AcrossSheets['ends']
    const meant = this.between(ends, inFile)
    const now = this.between(ends, this.order)
    if (meant.length !== now.length || meant.some((track) => !now.includes(track)))
      this.refuse(index, `the edits before it changed which sheets ${name} takes in.`)
    const text = asOneSheet(formula, name)
    if (meant.some(({ shifts }) => shifts.some(({ move }) => movesIn(text, move))))
      this.refuse(index, `the edits before it moved cells of ${name} on only some of its sheets.`)
    return ends
  }

  private chartOf(value: unknown, index: number): string {
    const appended = this.appendedFile(value, 'part', 'xl/charts/chart1.xml')
    const made = appended ? undefined : this.names.find(value, 'chart')
    const part = appended
      ? appended.file.parts.get(appended.said)
      : made
        ? made.part
        : (value as string)
    if (!part || !this.chartParts().has(part))
      throw new WrongPlace(
        `There is no chart ${written(value)}. The charts of the file: ${[...this.chartParts()].join(', ') || 'none'}.`,
      )
    this.parts.push({ edit: index, part, isNew: appended !== undefined })
    return part
  }

  firstCell(track: Track, { row, column }: Spot): SheetPlace | null {
    if (track.first === undefined) return null
    const at = { row, column }
    for (const { move } of [...track.shifts].reverse()) {
      const { axis, start, delta } = move
      if (at[axis] < start) continue
      if (at[axis] < start + delta) return null
      at[axis] -= delta
    }
    return { sheet: track.first, range: formatAddress(at.row, at.column) }
  }

  changedFiles(): Set<Appended | undefined> {
    const own = this.touched.filter(({ edit }) => !this.documents.has(edit))
    const all = [undefined, ...this.documents.values()]
    return new Set([
      ...own.map(({ sheet }) => sheet.second?.file),
      ...(this.parts.length ? all : []),
    ])
  }

  insertedCells(): { sheet: string; row: number; column: number }[] {
    return this.touched.flatMap(({ sheet, area, isInserted }) => {
      const now = isInserted && sheet.removedBy === undefined && this.areaAtEnd(sheet, area!)
      return now
        ? rangeAddresses(now).map((address) => ({ sheet: sheet.now, ...parseAddress(address) }))
        : []
    })
  }
  sheetsThatLost(is: Lines['is']): Set<string> {
    return new Set(
      this.order.flatMap(({ now, shifts }) =>
        shifts.some(({ move: { axis, delta } }) => axis === isLinesOf(is) && delta < 0) ? now : [],
      ),
    )
  }
  private areaAtEnd(sheet: Track, { now, since }: NonNullable<Touched['area']>): Area | null {
    let area = now
    for (const { move } of sheet.shifts.slice(since)) area = (area && areaAfter(area, move)) ?? null
    return area
  }

  lastEditAt(track: Track, at: Spot): number | null {
    const found = this.touched.findLast(({ sheet, area }) => {
      const now = sheet === track && area && this.areaAtEnd(sheet, area)
      return !!now && isWithin(areaAt(at), now)
    })
    return found?.edit ?? null
  }

  changes(pivots: (sheet: string, target: Area) => Area): Change[] {
    const ofParts = this.parts.map(({ edit, part, isNew }) => ({
      edit,
      before: isNew ? null : ({ part } as Place),
      after: { part } as Place,
    }))
    return this.touched
      .map(({ edit, sheet, area }): Change => {
        const [before, after] = [sheet.first, sheet.removedBy === undefined ? sheet.now : undefined]
        const placeIn = (name: string | undefined, at: Area | null | undefined) =>
          name === undefined || at === null
            ? null
            : { sheet: name, ...(at && { range: labelOf(at) }) }
        if (!area)
          return { edit, before: placeIn(before, undefined), after: placeIn(after, undefined) }
        const now = this.areaAtEnd(sheet, area)
        return {
          edit,
          before: placeIn(before, area.before),
          after: placeIn(after, now && after !== undefined ? pivots(after, now) : now),
        }
      })
      .concat(ofParts)
  }
}
