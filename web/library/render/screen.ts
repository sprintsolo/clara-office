import type { IRange, IStyleData, ITextRun, ITextStyle } from '@univerjs/core'
import type { FUniver } from '@univerjs/core/facade'
import type { FRange, FWorksheet } from '@univerjs/sheets/facade'
import type {} from '@univerjs/sheets-conditional-formatting/facade'
import type {} from '@univerjs/sheets-drawing-ui/facade'
import type {} from '@univerjs/ui/facade'
import type { RangeBounds } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { CellsOfPage, Mark, PicturesOnPaper } from './paper'

type CellsPrinted = { sheetId: string; range: IRange }
type SparklineInCell = { sheetId: string; row: number; column: number; svg: string }

declare global {
  interface Window {
    __genofficeDebugHooks?: boolean
    __genofficeDebug?: { univerAPI: FUniver }
    claraPages: CellsPrinted[]
    claraSparklines: SparklineInCell[]
    claraBlobs: Map<string, Blob>
  }
}

export type PageOfSheet = {
  sheet: string
  sheetId: string
  range: IRange
  rowsShown: number[]
  columnsShown: number[]
}

type CellAfterRules = {
  v?: unknown
  dataBar?: object
  iconSet?: object
  fontRenderExtension?: { isSkip?: boolean; leftOffset?: number }
} | null

/**
 * Runs in the page before GenOffice does, and stands alone for that. The HTML that GenOffice prints
 * does not say which sheet a page is of, so this notes it when GenOffice reads the cells of a page.
 */
export function watchWorkbook(): void {
  type Element = { type: string | ((props: object) => Element); props: Record<string, unknown> }
  const ATTRIBUTES: Record<string, string> = { strokeWidth: 'stroke-width' }
  const NOT_WRITTEN = ['children', 'className']
  const built = ({ type, props }: Element): SVGElement => {
    if (typeof type === 'function') return built(type(props))
    const element = document.createElementNS('http://www.w3.org/2000/svg', type)
    for (const [name, value] of Object.entries(props))
      if (!NOT_WRITTEN.includes(name)) element.setAttribute(ATTRIBUTES[name] ?? name, String(value))
    element.append(...([props.children ?? []].flat() as Element[]).map(built))
    return element
  }

  window.__genofficeDebugHooks = true
  window.claraPages = []
  window.claraSparklines = []
  window.claraBlobs = new Map()
  const { createObjectURL, revokeObjectURL } = URL
  URL.createObjectURL = (object) => {
    const address = createObjectURL.call(URL, object)
    if (object instanceof Blob) window.claraBlobs.set(address, object)
    return address
  }
  URL.revokeObjectURL = (address) => {
    window.claraBlobs.delete(address)
    revokeObjectURL.call(URL, address)
  }
  const components = new Map<string, () => Element>()

  const watch = (univer: FUniver) => {
    const register = univer.registerComponent.bind(univer)
    univer.registerComponent = (name, component, ...rest) => {
      components.set(name, component as unknown as () => Element)
      return register(name, component, ...rest)
    }
    const sheets = Object.getPrototypeOf(univer.getActiveWorkbook()!.getActiveSheet()) as FWorksheet
    const getRange = sheets.getRange as (this: FWorksheet, ...args: unknown[]) => FRange
    sheets.getRange = function (this: FWorksheet, ...args: unknown[]) {
      const cells = getRange.apply(this, args)
      if (args.length !== 4) return cells
      cells.getDisplayValues = () => {
        const { getValues } = cells
        cells.getValues = ((...options: [true]) => {
          window.claraPages.push({ sheetId: this.getSheetId(), range: cells.getRange() })
          return getValues.apply(cells, options)
        }) as FRange['getValues']
        return Object.getPrototypeOf(cells).getDisplayValues.call(cells) as string[][]
      }
      return cells
    }
    const addFloatDom = sheets.addFloatDomToRange
    sheets.addFloatDomToRange = function (cells, layer, ...rest) {
      const added = addFloatDom.call(this, cells, layer, ...rest)
      const name = String(layer.componentKey)
      if (added && name.startsWith('sparkline-'))
        window.claraSparklines.push({
          sheetId: this.getSheetId(),
          row: cells.getRow(),
          column: cells.getColumn(),
          svg: built(components.get(name)!()).outerHTML,
        })
      return added
    }
  }
  let given: Window['__genofficeDebug']
  let isWatched = false
  Object.defineProperty(window, '__genofficeDebug', {
    get: () => given,
    set(debug: NonNullable<typeof given>) {
      given = debug
      if (!isWatched) watch(debug.univerAPI)
      isWatched = true
    },
  })
}

/** Runs in the editor. A page of another origin can not read its blobs. */
export async function readBlob(address: string): Promise<string | null> {
  const blob = window.claraBlobs.get(address)
  if (!blob) return null
  const reader = new FileReader()
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  reader.onload = () => resolve()
  reader.onerror = () => reject(reader.error!)
  reader.readAsDataURL(blob)
  await promise
  return String(reader.result).split(',')[1]!
}

/** Runs in the editor. */
export function findSheetsOfPages({
  firstPage,
  cells,
}: {
  firstPage: number
  cells: CellsOfPage[]
}): PageOfSheet[] {
  const workbook = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!
  const from = (start: number, end: number) =>
    Array.from({ length: end - start + 1 }, (_, index) => start + index)
  const inOrder = (all: number[]) => [...new Set(all)].sort((a, b) => a - b)
  return cells.map(({ rows, columns }, index) => {
    const read = window.claraPages[firstPage + index]
    const { sheetId = '', range } = read ?? {}
    const facade = workbook.getSheetBySheetId(sheetId)
    const sheet = facade?.getSheet()
    const ownRows = range ? from(range.startRow, range.endRow) : []
    if (!sheet || !range || !rows.some((row) => ownRows.includes(row)))
      throw new Error(`It is not known which sheet page ${firstPage + index} is of.`)
    return {
      sheet: facade!.getSheetName(),
      sheetId,
      range,
      rowsShown: inOrder([...rows, ...ownRows]).filter(
        (row) => sheet.getRowVisible(row) && sheet.getRowHeight(row) > 0,
      ),
      columnsShown: inOrder([...columns, ...from(range.startColumn, range.endColumn)]).filter(
        (column) => sheet.getColVisible(column) && sheet.getColumnWidth(column) > 0,
      ),
    }
  })
}

/**
 * Runs in the editor. GenOffice puts sparklines only on the sheet that is shown, and on the first
 * one before the formulas are calculated, so each sheet is shown again. Univer calculates a rule
 * with a formula after its cells were read for the first time. What never comes is waited for once.
 */
export async function completeScreen({
  sheetsWithSparklines,
  waitMs,
}: {
  sheetsWithSparklines: readonly string[]
  waitMs: number
}): Promise<void> {
  const GENOFFICE_PUTS_SPARKLINES_AFTER_MS = 100
  const { univerAPI } = window.__genofficeDebug!
  const workbook = univerAPI.getActiveWorkbook()!
  const sheets = workbook.getSheets().filter((sheet) => !sheet.isSheetHidden())
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const waiting = () => {
    const deadline = Date.now() + waitMs
    return async (isDone: () => boolean) => {
      while (!isDone() && Date.now() < deadline) await pause(20)
    }
  }

  window.claraSparklines = []
  const untilPut = waiting()
  for (const activeSheet of sheets) {
    if (!sheetsWithSparklines.includes(activeSheet.getSheetName())) continue
    const id = activeSheet.getSheetId()
    if (workbook.getActiveSheet().getSheetId() !== id) activeSheet.activate()
    else univerAPI.fireEvent(univerAPI.Event.ActiveSheetChanged, { workbook, activeSheet })
    await pause(GENOFFICE_PUTS_SPARKLINES_AFTER_MS)
    await untilPut(() => window.claraSparklines.some(({ sheetId }) => sheetId === id))
  }

  let rules = sheets.flatMap((facade) =>
    facade
      .getConditionalFormattingRules()
      .filter(({ rule }) => JSON.stringify(rule).includes('"type":"formula"'))
      .map(({ rule, ranges }) => ({ sheet: facade.getSheet(), kind: rule.type, ranges })),
  )
  await waiting()(() => {
    rules = rules.filter(({ sheet, kind, ranges }) => {
      if (kind !== 'dataBar' && kind !== 'iconSet') return false
      let isMissing = false
      sheet.getCellMatrix().forValue((row, column, cell) => {
        const isReached = ranges.some(
          ({ startRow, endRow, startColumn, endColumn }) =>
            row >= startRow && row <= endRow && column >= startColumn && column <= endColumn,
        )
        if (typeof cell?.v !== 'number' || !isReached) return
        isMissing = (sheet.getCell(row, column) as CellAfterRules)?.[kind] === undefined
        return isMissing
      })
      return isMissing
    })
    return !rules.length
  })
}

/** Runs in the editor. */
export function drawMarks(pages: readonly PageOfSheet[]): Mark[] {
  type Extension = { draw(pen: SvgPen, scale: object, cells: object): void }
  /** Univer keeps so much of a cell free at the right and at the bottom of what floats over it. */
  const KEPT_FREE_PX = 4
  const MARKS = ['sheet-conditional-rule-data-bar', 'sheet-conditional-rule-icon']

  const elementOf = (name: string, attributes: Record<string, string | number>) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name)
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value))
    return element
  }
  let gradients = 0
  class SvgPen {
    fillStyle: string | { element: SVGElement } = ''
    strokeStyle = ''
    lineWidth = 1
    readonly drawn = elementOf('svg', { width: '100%', height: '100%' })
    #path = ''
    #at: readonly [x: number, y: number] = [0, 0]
    save() {}
    restore() {}
    beginPath() {
      this.#path = ''
    }
    moveTo(x: number, y: number) {
      this.#at = [x, y]
      this.#path += `M${x} ${y}`
    }
    lineTo(x: number, y: number) {
      this.#at = [x, y]
      this.#path += `L${x} ${y}`
    }
    /** Univer rounds nothing but the corners of a box. */
    arcTo(x1: number, y1: number, x2: number, y2: number, radius: number) {
      const [x, y] = this.#at
      const isClockwise = (x1 - x) * (y2 - y1) > (y1 - y) * (x2 - x1)
      this.lineTo(x1 + Math.sign(x - x1) * radius, y1 + Math.sign(y - y1) * radius)
      this.#at = [x1 + Math.sign(x2 - x1) * radius, y1 + Math.sign(y2 - y1) * radius]
      this.#path += `A${radius} ${radius} 0 0 ${Number(isClockwise)} ${this.#at.join(' ')}`
    }
    closePath() {
      this.#path += 'Z'
    }
    createLinearGradient(x1: number, y1: number, x2: number, y2: number) {
      const id = `clara-gradient-${gradients++}`
      const element = elementOf('linearGradient', { id, x1, y1, x2, y2 })
      element.setAttribute('gradientUnits', 'userSpaceOnUse')
      const addColorStop = (offset: number, color: string) =>
        element.append(elementOf('stop', { offset, 'stop-color': color }))
      return { element, addColorStop }
    }
    fill() {
      const { fillStyle } = this
      if (typeof fillStyle === 'string') return this.#draw({ fill: fillStyle })
      this.drawn.append(fillStyle.element)
      this.#draw({ fill: `url(#${fillStyle.element.id})` })
    }
    stroke() {
      this.#draw({ fill: 'none', stroke: this.strokeStyle, 'stroke-width': this.lineWidth })
    }
    drawImage(
      { src: href }: HTMLImageElement,
      x: number,
      y: number,
      width: number,
      height: number,
    ) {
      this.drawn.append(elementOf('image', { href, x, y, width, height }))
    }
    #draw(attributes: Record<string, string | number>) {
      this.drawn.append(elementOf('path', { d: this.#path, ...attributes }))
    }
  }

  const { univerAPI } = window.__genofficeDebug!
  const workbook = univerAPI.getActiveWorkbook()!
  const painter = (
    univerAPI as unknown as {
      _getSheetRenderComponent(
        id: string,
        view: string,
      ): { getExtensionByKey(key: string): Extension }
    }
  )._getSheetRenderComponent(workbook.getId(), '__SpreadsheetRender__')
  const extensions = MARKS.map((key) => painter.getExtensionByKey(key))

  const readSheet = (sheetId: string) => {
    const facade = workbook.getSheetBySheetId(sheetId)!
    const sheet = facade.getSheet()
    const widthOf = (column: number) =>
      sheet.getColVisible(column) ? facade.getColumnWidth(column) : 0
    const heightOf = (row: number) => (sheet.getRowVisible(row) ? facade.getRowHeight(row) : 0)
    const sum = (from: number, to: number, sizeOf: (index: number) => number) => {
      let total = 0
      for (let index = from; index < to; index++) total += sizeOf(index)
      return total
    }
    const wholeCell = (row: number, column: number) => {
      const merged = sheet.getMergedCell(row, column)
      const own = { startRow: row, endRow: row, startColumn: column, endColumn: column }
      const range = merged ?? own
      const cell = sheet.getCell(range.startRow, range.startColumn) as CellAfterRules
      return { isMerged: merged !== null, range, cell }
    }
    const isMarked = (row: number, column: number) => {
      const { cell } = wholeCell(row, column)
      return cell?.dataBar !== undefined || cell?.iconSet !== undefined
    }
    const boxOf = (row: number, column: number, range: RangeBounds) => ({
      left: -sum(range.startColumn, column, widthOf),
      top: -sum(range.startRow, row, heightOf),
      width: sum(range.startColumn, range.endColumn + 1, widthOf),
      height: sum(range.startRow, range.endRow + 1, heightOf),
    })
    const drawConditional = (row: number, column: number) => {
      const { isMerged, range, cell } = wholeCell(row, column)
      const box = boxOf(row, column, range)
      const edges = { startX: 0, endX: box.width, startY: 0, endY: box.height }
      const mergeInfo = { ...range, ...edges }
      const pen = new SvgPen()
      const cells = {
        worksheet: sheet,
        rowColumnSegment: { startRow: row, endRow: row, startColumn: column, endColumn: column },
        getCellWithCoordByIndex: () => ({
          isMerged,
          isMergedMainCell: false,
          mergeInfo,
          ...edges,
        }),
      }
      for (const extension of extensions) extension.draw(pen, {}, cells)
      const { isSkip = false, leftOffset = 0 } = cell?.fontRenderExtension ?? {}
      return {
        box,
        host: { row: range.startRow, column: range.startColumn },
        kind: 'conditional' as const,
        svg: pen.drawn.outerHTML,
        hidesText: isSkip,
        indentPx: leftOffset,
      }
    }
    const hasRules = facade
      .getConditionalFormattingRules()
      .some(({ rule }) => rule.type === 'dataBar' || rule.type === 'iconSet')
    const sparklines = new Map(
      window.claraSparklines
        .filter((each) => each.sheetId === sheetId)
        .map(({ row, column, svg }) => [`${row}:${column}`, svg]),
    )
    const drawSparkline = (row: number, column: number) => {
      const { range } = wholeCell(row, column)
      const svg = sparklines.get(`${range.startRow}:${range.startColumn}`)
      if (svg === undefined) return
      const { left, top, width, height } = boxOf(row, column, range)
      const box = { left, top, width: width - KEPT_FREE_PX, height: height - KEPT_FREE_PX }
      const host = { row: range.startRow, column: range.startColumn }
      return { box, host, kind: 'sparkline' as const, svg, hidesText: false, indentPx: 0 }
    }
    const isPlain = !hasRules && !sparklines.size
    return { isPlain, isMarked, drawConditional, drawSparkline }
  }

  const marks: Mark[] = []
  const sheets = new Map<string, ReturnType<typeof readSheet>>()
  for (const [page, { sheetId, rowsShown, columnsShown }] of pages.entries()) {
    const sheet = sheets.get(sheetId) ?? readSheet(sheetId)
    sheets.set(sheetId, sheet)
    if (sheet.isPlain) continue
    for (const row of rowsShown)
      for (const column of columnsShown) {
        if (sheet.isMarked(row, column))
          marks.push({ page, row, column, ...sheet.drawConditional(row, column) })
        const sparkline = sheet.drawSparkline(row, column)
        if (sparkline) marks.push({ page, row, column, ...sparkline })
      }
  }
  return marks
}

type Anchor = { fromRow: number; fromColumn: number; toRow: number; toColumn: number }
type WorkbookOpened = {
  sheets: {
    id: string
    name: string
    hidden: boolean
    comments: { row: number; column: number }[]
    cellImages: { row: number; column: number }[]
  }[]
  visuals: {
    id: string
    sheetId: string
    kind: string
    anchor: Anchor
    mediaPath?: string
    fillMediaPath?: string
    shapeType?: string
  }[]
}

/** Runs in the editor. */
export const findVisualsWithMetafile = (): string[] =>
  (window.claraOpened as WorkbookOpened).visuals
    .filter(({ mediaPath, fillMediaPath }) => /\.[ew]mf$/i.test(mediaPath ?? fillMediaPath ?? ''))
    .map(({ id }) => id)

export type LeftOut = { sheet: string; range?: RangeBounds; what: string }

/** Runs in the editor. */
export function readLeftOut({
  pages,
  visualsShown,
  without,
  pictureNotDrawn,
}: {
  pages: readonly PageOfSheet[]
  visualsShown: PicturesOnPaper['visuals']
  without: readonly { sheet: string; row: number; column: number }[]
  pictureNotDrawn: string
}): LeftOut[] {
  const VISUALS: Record<string, string> = {
    chart: 'chart',
    image: 'picture',
    ole: 'embedded object',
    shape: 'shape',
    slicer: 'slicer',
  }
  if (window.claraPages.length !== pages.length)
    throw new Error('It is not known which sheet each page is of.')
  const { sheets, visuals } = window.claraOpened as WorkbookOpened
  const workbook = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!
  return sheets.flatMap(({ id, name, hidden, comments, cellImages }): LeftOut[] => {
    if (hidden) return [{ sheet: name, what: 'hidden sheet' }]
    if (!pages.some(({ sheetId }) => sheetId === id)) return [{ sheet: name, what: 'sheet' }]
    const all: LeftOut[] = []
    const leave = (what: string, range?: RangeBounds) => all.push({ sheet: name, range, what })
    const facade = workbook.getSheetBySheetId(id)!
    const sheet = facade.getSheet()
    const shownByRow = new Map<number, Set<number>[]>()
    for (const { sheetId, rowsShown, columnsShown } of pages) {
      if (sheetId !== id) continue
      const shown = new Set(columnsShown)
      for (const row of rowsShown) shownByRow.set(row, [...(shownByRow.get(row) ?? []), shown])
    }
    type Spans = Map<number, [first: number, last: number]>
    const [hiddenRows, hiddenColumns]: Spans[] = [new Map(), new Map()]
    const widen = (spans: Spans, at: number, other: number) => {
      const [first, last] = spans.get(at) ?? [other, other]
      spans.set(at, [Math.min(first, other), Math.max(last, other)])
    }
    type Look = ITextStyle & IStyleData
    const ON_THE_LINE = 1
    const AT_THE_RIGHT = 3
    const lookOf = ({ ff, fs, bl = 0, it = 0, va, cl, ul, st }: Look) =>
      JSON.stringify([ff, fs, bl, it, va ?? ON_THE_LINE, cl?.rgb, ul?.s ?? 0, st?.s ?? 0])
    const NOT_PRINTED: [what: string, has: (style: IStyleData, runs: ITextRun[]) => boolean][] = [
      ['direction of the text', ({ tr }) => Boolean(tr?.a || tr?.v)],
      ['indent of the text', ({ pd, ht }) => Boolean(ht === AT_THE_RIGHT ? pd?.r : pd?.l)],
      ['raised or lowered text', ({ va }) => (va ?? ON_THE_LINE) !== ON_THE_LINE],
      [
        'formatting of a part of the text',
        (style, runs) =>
          runs.some(({ ts }) => lookOf({ ...style, ...ts } as Look) !== lookOf(style as Look)),
      ],
    ]
    const diagonals: Spans = new Map()
    const notPrinted = NOT_PRINTED.map(([what, has]) => ({ what, has, rows: new Map() as Spans }))
    const notCalculated: Spans = new Map()
    for (const { sheet: of, row, column } of without) {
      const isShown = shownByRow.get(row)?.some((columns) => columns.has(column))
      if (of !== name || !isShown) continue
      const { v: result } = sheet.getCellRaw(row, column) ?? {}
      if ((result ?? '#NAME?') === '#NAME?') widen(notCalculated, row, column)
    }
    let isCut = false
    /** GenOffice takes the text for that of a cell when the file does not have the picture. */
    const picturesOfWps: { row: number; column: number }[] = []
    sheet.getCellMatrix().forValue((row, column, cell) => {
      const isShown = shownByRow.get(row)?.some((columns) => columns.has(column))
      const style = (isShown && sheet.getCellStyle(row, column)) || {}
      if (style.bd?.tl_br ?? style.bd?.bl_tr) widen(diagonals, row, column)
      if (!cell || ((cell.v ?? '') === '' && !cell.p)) return
      if (isShown && /^=(?:_xlfn\.)?DISPIMG\(/i.test(String(cell.v)))
        picturesOfWps.push({ row, column })
      for (const { has, rows } of notPrinted)
        if (has(style, (isShown && cell.p?.body?.textRuns) || [])) widen(rows, row, column)
      if (!sheet.getRowVisible(row) || !sheet.getRowHeight(row)) widen(hiddenRows, row, column)
      else if (!sheet.getColVisible(column) || !sheet.getColumnWidth(column))
        widen(hiddenColumns, column, row)
      else isCut ||= !isShown
    })
    const runsOf = (spans: Spans) => {
      const runs: { from: number; to: number; first: number; last: number }[] = []
      for (const [at, [first, last]] of [...spans].sort(([a], [b]) => a - b)) {
        const run = runs.at(-1)
        if (run?.to === at - 1)
          Object.assign(run, {
            to: at,
            first: Math.min(run.first, first),
            last: Math.max(run.last, last),
          })
        else runs.push({ from: at, to: at, first, last })
      }
      return runs
    }
    const leaveRows = (what: string, rows: Spans) => {
      for (const { from, to, first, last } of runsOf(rows))
        leave(what, { startRow: from, endRow: to, startColumn: first, endColumn: last })
    }
    leaveRows('hidden row', hiddenRows)
    for (const { from, to, first, last } of runsOf(hiddenColumns))
      leave('hidden column', { startRow: first, endRow: last, startColumn: from, endColumn: to })
    if (isCut) leave('cells outside the print area')
    for (const { what, rows } of notPrinted) leaveRows(what, rows)
    leaveRows('diagonal border', diagonals)
    leaveRows('result of a formula', notCalculated)
    if (sheet.getConfig().rightToLeft) leave('order from right to left')
    const KINDS = { dataBar: 'data bar', iconSet: 'icon set' }
    for (const { rule, ranges } of facade.getConditionalFormattingRules()) {
      if (rule.type !== 'dataBar' && rule.type !== 'iconSet') continue
      const kind = rule.type
      const cells = ranges.flatMap(({ startRow, endRow, startColumn, endColumn }) =>
        [...shownByRow.keys()]
          .filter((row) => row >= startRow && row <= endRow)
          .flatMap((row) =>
            [...new Set(shownByRow.get(row)!.flatMap((columns) => [...columns]))]
              .filter((column) => column >= startColumn && column <= endColumn)
              .map((column) => sheet.getCell(row, column) as CellAfterRules),
          ),
      )
      const isDrawn = cells.some((cell) => cell?.[kind])
      if (!isDrawn && cells.some((cell) => typeof cell?.v === 'number'))
        for (const range of ranges) leave(KINDS[kind], range)
    }
    const cellAt = ({ row, column }: { row: number; column: number }) => ({
      startRow: row,
      endRow: row,
      startColumn: column,
      endColumn: column,
    })
    for (const each of comments) leave('comment', cellAt(each))
    for (const each of [...cellImages, ...picturesOfWps]) leave('picture in a cell', cellAt(each))
    for (const { id: visual, sheetId, kind, anchor, ...look } of visuals) {
      if (sheetId !== id) continue
      const isLine = /^(?:line|straightConnector1)$/.test(look.shapeType ?? '')
      const shown = visualsShown.filter((each) => each.id === visual)
      const hasPicture = (look.mediaPath ?? (isLine ? undefined : look.fillMediaPath)) !== undefined
      const isWithout = shown.some((each) => each.lacksPicture || (hasPicture && !each.pictures))
      if (!shown.length || isWithout)
        leave(isWithout ? pictureNotDrawn : (VISUALS[kind] ?? kind), {
          startRow: anchor.fromRow,
          endRow: anchor.toRow,
          startColumn: anchor.fromColumn,
          endColumn: anchor.toColumn,
        })
    }
    return all
  })
}
