import { parseRange, columnIndex } from '@genoffice/xlsx-gateway/domain/cell-address'
import { runWorkbookDsl } from '../../../../packages/cli/src/formats/xlsx-dsl'
import { writeWorkbook } from '../../../../packages/cli/src/formats/xlsx'
import { CannotAppend } from '../append/refusal'
import { openSecond } from '../append/second'
import type { Change, Edit, EditAnswer, ReadAnswer, SheetPlace } from '../contract'
import {
  EditFailure,
  editFile,
  EditRefused,
  refusalOf,
  type Editing,
  type NameOf,
} from '../editing'
import { problemWith, withPlaces } from '../fields'
import { createdName, inOrder } from '../follow'
import { appendWorkbook } from './append'
import { appendedNames, appendedState } from './appended'
import { readBook, type Area, type Book } from './book'
import { completeFromFile, problemIn, sameValue, textsOf, type Source } from './check'
import { contentsOf, type Contents } from './contents'
import { namedSizesIn, sizesIn, type Located } from './dependents'
import { APPEND, ruleOf, whyNotSupported } from './edits'
import { withoutCalculating, Workspace } from './engine'
import { Expected, namesIn } from './expected'
import { appendedFormula, keyOf } from './move'
import {
  chartPartsIn,
  contentIn,
  fixedReferencesIn,
  hasDataTable,
  packageOf,
  type Package,
} from './package'
import { areaAt, labelOf, Places, type Appended, type Op, type Track } from './places'
import { calculate, cellsThatErr, shownBy, withValues } from './recalculate'
import { readWorkbook } from './read'
import { stateOf } from './state'

export { workbookEdits } from './edits'

type Second = Source & { path: string; book: Book; file: Appended }
type Pending = { op: Op; edit: number; track?: Track; copyOf?: Track }

const ofLast = <T>(make: (path: string) => Promise<T>) => {
  let last: { path: string; made: Promise<T> } | undefined
  return (path: string) => {
    if (last?.path !== path) last = { path, made: make(path) }
    return last.made
  }
}

const OF_SHEETS = /^(?:add|duplicate|move|delete|rename)_sheet$/
const MOVES_CELLS = /^(?:insert|delete)_(?:rows|cols)$/
const READS_RESULTS = /^(?:convert_to_values|add_pivot)$/
const DEFINES = /^(?:(?:add|delete)_defined_name|add_table)$/
const FOLDER = { cwd: '/', env: {} } as never

const reasonOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error))
    .replace(/^ops\[\d+\] \([^)]*\)(?: rejected)?: /, '')
    .replace(/^ops rejected(?: by the workbook writer)?: /, '')
const refusedAt = (error: unknown): number | undefined => {
  const { failures } = ((error as { details?: unknown }).details ?? {}) as {
    failures?: readonly { index?: number }[]
  }
  return failures?.[0]?.index
}

class WorkbookEditing implements Editing {
  private readonly places: Places
  private readonly expected: Expected
  private readonly contents: Contents
  private readonly redefined = new Set<string>()
  private readonly namedSizes: ReturnType<typeof namedSizesIn>
  private readonly seconds: Second[] = []
  private path: string
  private charts: ReadonlySet<string>
  private pending: Pending[] = []
  private tracks = new Map<string, Track>()
  private recalculated: Change[] = []
  private saved: Book | undefined
  private readonly fileAt = ofLast((path) => packageOf(this.work.read(path)))
  private readonly bookAt = ofLast(async (path) => readBook(path, await this.fileAt(path)))
  stale: SheetPlace[] = []

  constructor(
    private readonly work: Workspace,
    private readonly source: string,
    private readonly first: Package,
    private readonly book: Book,
    private readonly nameOf: NameOf,
    private readonly allowStale: boolean,
  ) {
    this.path = source
    this.charts = chartPartsIn(first)
    this.places = new Places(
      book,
      textsOf(first, book),
      nameOf,
      () => this.charts,
      book.sheets.map(({ part }) => fixedReferencesIn(first, part)),
    )
    this.contents = contentsOf(first)
    this.namedSizes = namedSizesIn(book)
    this.expected = new Expected(book, this.contents, this.places.tracks, contentIn(first))
    this.nameTracks()
  }

  private nameTracks(): void {
    this.tracks = new Map(this.places.order.map((track) => [track.now, track]))
  }

  async apply(edit: Edit, index: number): Promise<void> {
    const rule = ruleOf(edit)!
    if (edit.op === APPEND) {
      await this.write()
      await this.completeFromFile()
      await this.append(edit.bytes, index)
      if (edit.as !== undefined) this.places.name(edit.as, rule, index)
      return
    }
    const looksAtFormulas = edit.op === 'set_filter_criteria' || edit.filterColumn !== undefined
    const isAlone = OF_SHEETS.test(edit.op) || (rule.creates === 'chart' && edit.as !== undefined)
    const isStructural = isAlone || MOVES_CELLS.test(edit.op)
    const isBeside = ({ op }: Pending) => !MOVES_CELLS.test(op.op) && !ruleOf(op as Edit)!.exact
    if (looksAtFormulas || isAlone || (isStructural && this.pending.some(isBeside)))
      await this.write()
    if (isStructural) await this.completeFromFile()
    const before = new Map(this.places.order.map((track) => [track.now, track]))
    if (this.book.date1904 && READS_RESULTS.test(edit.op))
      throw new EditRefused({
        status: 'unsupported',
        edit: index,
        reason: `${this.nameOf(index)}: GenOffice does not calculate a workbook that counts dates from 1904.`,
      })
    const { arrayCount } = this.places
    const op = this.places.resolve(edit, rule, index)
    const source = before.get(op.sheet as string)
    if (looksAtFormulas) this.assertNoFormulas(op, source!, index)
    if (op.op === 'add_image')
      op.path = this.work.add(bytesIn(op.path as string | Uint8Array), 'img')
    if (DEFINES.test(op.op)) this.redefined.add(String(op.name).toLowerCase())
    const isNew = op.op === 'add_sheet' || op.op === 'duplicate_sheet'
    const track = isNew
      ? this.places.tracks.at(-1)
      : before.get((op.targetSheet ?? op.sheet) as string)
    this.pending.push({
      op,
      edit: index,
      track,
      ...(op.op === 'duplicate_sheet' && { copyOf: source }),
    })
    const charts = this.charts
    if (isAlone || this.places.arrayCount < arrayCount) await this.write()
    if (edit.as === undefined) return
    const chart = [...this.charts].find((part) => !charts.has(part))
    this.places.name(edit.as, rule, index, chart)
  }

  private async append(given: unknown, index: number): Promise<void> {
    const { path, source, before, book } = await openSecond(
      given,
      index,
      'xlsx',
      async (source) => {
        const path = this.work.add(source)
        const before = await packageOf(source)
        return { path, source, before, book: await readBook(path, before) }
      },
    )
    const joined = await appendWorkbook(this.work.read(this.path), source).catch((error) => {
      if (!(error instanceof CannotAppend)) throw error
      throw new EditRefused({ status: 'unsupported', edit: index, reason: error.message })
    })
    const { names, sheets, parts } = joined
    const formulasNow = (texts: readonly string[]) =>
      texts.map((text) => appendedFormula(text, names))
    const file: Appended = {
      book,
      sheets,
      parts,
      formulas: formulasNow(textsOf(before, book)),
      fixed: book.sheets.map(({ part }) => formulasNow(fixedReferencesIn(before, part))),
    }
    const tracks = this.places.append(file, index)
    const contents = contentsOf(before)
    const states = contents.sheets.map((sheet, at) => {
      const state = stateOf(book.sheets[at]!, sheet, book.styles, contentIn(before))
      return [tracks[at]!, appendedState(state, sheet, book.styles[0] ?? {}, joined)] as const
    })
    this.expected.append(new Map(states), appendedNames(contents.names, tracks, book, joined))
    for (const each of namedSizesIn(book)) {
      const isLocal = each.sheetIndex !== undefined
      const name = isLocal ? undefined : names.names.get(each.name.toLowerCase())
      this.namedSizes.push({ ...each, name: name ?? each.name })
    }
    this.seconds.push({ path, before, book, contents, styles: book.styles, tracks, parts, file })
    this.path = this.work.add(joined.bytes)
    this.charts = chartPartsIn(await this.fileAt(this.path))
    this.nameTracks()
  }

  private async completeFromFile(): Promise<void> {
    const states = [...this.expected.states.values()]
    const hasNew = [...states.flatMap(({ items }) => items), ...this.expected.names].some(
      ({ isNew }) => isNew,
    )
    if (!hasNew) return
    const now = await this.bookAt(this.path)
    const file = await this.fileAt(this.path)
    const contents = contentsOf(file)
    for (const [at, sheet] of now.sheets.entries()) {
      const { items } = this.expected.states.get(this.tracks.get(sheet.name)!)!
      const saved = stateOf(sheet, contents.sheets[at]!, now.styles, contentIn(file))
      completeFromFile(items, saved.items)
    }
    completeFromFile(this.expected.names, namesIn(contents.names, this.places.order))
  }

  private assertNoFormulas(op: Op, track: Track, index: number): void {
    const { states } = this.expected
    const from = this.places.order.find(({ now }) => now === op.sourceSheet) ?? track
    const area = (
      op.source ? parseRange(op.source as string) : states.get(track)!.settings.filter
    ) as Area | null
    const column = columnIndex((op.filterColumn ?? op.column) as string)
    if (!area) return
    for (const cell of states.get(from)!.cells.values())
      if (
        cell.formula &&
        (op.source
          ? cell.column >= area.startColumn && cell.column <= area.endColumn
          : cell.column === column) &&
        cell.row > area.startRow - (op.source ? 1 : 0) &&
        cell.row <= area.endRow
      )
        throw new EditRefused({
          status: 'unsupported',
          edit: index,
          reason: `${this.nameOf(index)}: GenOffice does not see what a formula gives when it filters, and ${labelOf(areaAt(cell))} has one.`,
        })
  }

  private async write(): Promise<void> {
    while (this.pending.length) {
      let accepted = 0
      let refused = this.pending.length + 1
      let next = this.pending.length
      let done: Awaited<ReturnType<typeof this.attempt>> | undefined
      let reason: unknown
      while (accepted + 1 < refused) {
        try {
          done = await this.attempt(this.pending.slice(0, next))
          accepted = next
        } catch (error) {
          refused = next
          reason = error
          const at = refusedAt(error)
          if (at !== undefined && at > accepted && at < refused) {
            next = at
            continue
          }
        }
        next = Math.ceil((accepted + refused) / 2)
      }
      if (!done) throw new EditFailure('apply', this.pending[0]!.edit, reasonOf(reason))
      await this.accept(this.pending.splice(0, accepted), done)
    }
  }

  private async attempt(pending: readonly Pending[]) {
    const source = this.work.read(this.path)
    const ops = pending.map(({ op }) => structuredClone(op))
    const { edits, warnings, sheetPlan, structuralOps, renames, gateway } = await runWorkbookDsl(
      source,
      ops,
      undefined,
      FOLDER,
      { sourcePath: this.path },
    )
    const [warning] = warnings
    if (warning !== undefined) {
      const [, at] = /^ops\[(\d+)\]/.exec(warning) ?? []
      throw Object.assign(
        new Error(warning),
        at && { details: { failures: [{ index: Number(at) }] } },
      )
    }
    const path = this.work.newPath('xlsx')
    await withoutCalculating(() =>
      writeWorkbook(source, edits, path, { plan: sheetPlan, structuralOps, renames, gateway }),
    )
    return { path, edits }
  }

  private async accept(
    pending: readonly Pending[],
    { path, edits }: Awaited<ReturnType<typeof this.attempt>>,
  ): Promise<void> {
    this.path = path
    const file = await this.fileAt(path)
    const sheetsNow = () => contentsOf(file).sheets
    for (const { op, track, copyOf } of pending) {
      if (copyOf)
        this.expected.copy(copyOf, track!, sheetsNow().find(({ name }) => name === op.name)!.tables)
      else this.expected.apply(op, track)
    }
    for (const [name, track] of this.tracks)
      if (this.expected.states.has(track))
        this.expected.write(
          track,
          edits.filter(({ sheetName }) => sheetName === name),
        )
    this.charts = chartPartsIn(file)
    this.nameTracks()
    if (this.expected.waitsForHeadings)
      for (const { name, tables } of sheetsNow())
        this.expected.followHeadings(this.tracks.get(name)!, tables)
  }

  async save(): Promise<Uint8Array> {
    await this.write()
    await this.recalculate()
    return this.work.read(this.path)
  }

  private async recalculate(): Promise<void> {
    const now = await this.bookAt(this.path)
    const stateOf = ({ sheet }: Located) => this.expected.states.get(this.tracks.get(sheet)!)!
    const cellAt = (at: Located) => stateOf(at).cells.get(keyOf(at))
    const edited = [
      ...this.places.insertedCells(),
      ...now.sheets.flatMap(({ name: sheet }) =>
        [...this.expected.states.get(this.tracks.get(sheet)!)!.cells.values()].flatMap(
          ({ row, column, isEdited }) => (isEdited ? { sheet, row, column } : []),
        ),
      ),
    ]
    const changed = this.places.changedFiles()
    const [first, last] = [this.namedSizes, namedSizesIn(now)].map((sizes) => {
      const byName = Map.groupBy(sizes, ({ name }) => name.toLowerCase())
      return (name: string) =>
        (byName.get(name) ?? [])
          .map(({ size }) => size)
          .sort()
          .join(';')
    })
    const { calculated, stale, whyNot } = await calculate(
      this.path,
      now,
      edited,
      ({ sheet }, isByText) =>
        isByText ? changed.size > 0 : changed.has(this.tracks.get(sheet)!.second?.file),
      (formula) => {
        const firstFormula = cellAt(formula)?.firstFormula
        return firstFormula !== undefined && sizesIn(firstFormula) !== sizesIn(formula.formula)
      },
      (name) => this.redefined.has(name) || first!(name) !== last!(name),
      {
        rows: this.places.sheetsThatLost('rows'),
        columns: this.places.sheetsThatLost('columns'),
      },
      async () => {
        const erred = await cellsThatErr(this.source, this.book)
        const inSeconds = new Map<Appended, typeof erred>()
        for (const { path, book, file } of this.seconds)
          inSeconds.set(file, await cellsThatErr(path, book))
        return (cell) => {
          const track = this.tracks.get(cell.sheet)!
          const { second, first = track.copyOf ?? second?.sheet } = track
          const was = this.places.firstCell({ ...track, first }, cell)
          if (!was || cellAt(cell)?.isEdited) return false
          const { startRow: row, startColumn: column } = parseRange(was.range!)
          const isErred = second ? inSeconds.get(second.file)! : erred
          return isErred({ sheet: was.sheet, row, column })
        }
      },
      async () => readBook(this.path, await this.fileAt(this.path), { isWhole: true }),
    )
    this.stale = stale.map(({ sheet, ...at }) => ({ sheet, range: labelOf(areaAt(at)) }))
    if (stale.length && !this.allowStale) throw this.notCalculated(stale, whyNot, now)
    const bySheet = Map.groupBy(calculated, ({ sheet }) => sheet)
    if (bySheet.size) {
      const path = this.work.newPath('xlsx')
      await writeWorkbook(this.work.read(this.path), [], path, {
        formulaValues: [...bySheet].map(([sheetName, cells]) => ({ sheetName, cells })),
      })
      this.path = path
    }
    for (const { value, ...at } of calculated) {
      const cell = cellAt(at)!
      const shown = shownBy(value)
      if (!cell.isEdited && !sameValue(cell.value, shown))
        this.recalculated.push({
          edit: null,
          before: this.firstCell(at),
          after: { sheet: at.sheet, range: labelOf(areaAt(at)) },
        })
      cell.value = shown
    }
  }

  private firstCell = ({ sheet, row, column }: Located) =>
    this.places.firstCell(this.tracks.get(sheet)!, { row, column })

  private notCalculated(stale: readonly Located[], whyNot: string | undefined, { sheets }: Book) {
    const shown = stale.slice(0, 5).map(({ sheet, row, column }) => {
      const { cells } = sheets.find(({ name }) => name === sheet)!
      const cell = cells.find((each) => each.row === row && each.column === column)
      return `${sheet}!${labelOf(areaAt({ row, column }))} (${cell?.formula})`
    })
    return new EditRefused({
      status: 'failed',
      edit: null,
      step: 'recalculate',
      earlierEdit: null,
      reason: `Formulas that depend on the edits could not be calculated (${stale.length}): ${shown.join(', ')}${stale.length > shown.length ? ', …' : ''}.${whyNot ? ` ${whyNot}` : ''} "allowStaleFormulas" takes the file as it is then, with this list.`,
      places: this.stale,
    })
  }

  async problemIn(bytes: Uint8Array) {
    const path = bytes === this.work.read(this.path) ? this.path : this.work.add(bytes)
    const file = await this.fileAt(path)
    this.saved = await this.bookAt(path)
    return problemIn(
      {
        places: this.places,
        expected: this.expected,
        first: {
          before: this.first,
          contents: this.contents,
          styles: this.book.styles,
          tracks: this.places.tracks.slice(0, this.book.sheets.length),
        },
        seconds: this.seconds,
        editOf: (track, at) => this.places.lastEditAt(track, at),
      },
      this.saved,
      file,
    )
  }

  changes(): Change[] {
    const pivots = (sheet: string, target: Area) => {
      const found = this.saved?.sheets.find(({ name }) => name === sheet)?.pivotTables ?? []
      const output = found.map(({ outputRef }) => parseRange(outputRef))
      const isHere = ({ startRow, startColumn }: Area) =>
        startRow === target.startRow && startColumn === target.startColumn
      return output.find(isHere) ?? target
    }
    return inOrder([...this.places.changes(pivots), ...this.recalculated])
  }

  close = () => this.work.remove()
}

function bytesIn(given: string | Uint8Array): Uint8Array {
  return typeof given === 'string'
    ? Buffer.from(given.replace(/^data:[^,]*,/, ''), 'base64')
    : given
}

export async function editWorkbook(
  source: Uint8Array,
  edits: readonly Edit[],
  allowStale = false,
): Promise<EditAnswer> {
  let editing: WorkbookEditing | undefined
  let active = ''
  const placesOf = (edit: Edit): SheetPlace[] => {
    const found: SheetPlace[] = []
    withPlaces(ruleOf(edit)!.shape, edit, ({ shape, value }) => {
      const sheet = edit[shape.sheet ?? 'sheet'] ?? edit.sheet ?? active
      if (typeof sheet !== 'string' || !sheet || createdName(value) !== undefined) return
      if (shape.place === 'cell' || shape.place === 'range')
        found.push({ sheet, range: value as string })
      if (shape.place === 'rowNumber') found.push({ sheet, range: `A${value}` })
      if (shape.place === 'columnName') found.push({ sheet, range: `${value}1` })
    })
    return found.length || typeof edit.sheet !== 'string' ? found : [{ sheet: edit.sheet }]
  }
  const answer = await editFile(
    {
      format: 'xlsx',
      whyNotSupported,
      assertShape(edit, index) {
        const { shape, problem: more } = ruleOf(edit)!
        const missing = shape.required?.find(
          (key) => shape.properties![key]!.place && edit[key] == null,
        )
        if (missing) throw new EditFailure('address', index, `"${missing}" is missing.`)
        const problem = problemWith(shape, edit, '') ?? more?.(edit)
        if (problem) throw new EditFailure('apply', index, `${edit.op}: ${problem}`)
      },
      placesOf,
      async open(bytes, nameOf) {
        const work = new Workspace()
        const path = work.add(bytes)
        const file = await packageOf(work.read(path))
        const book = await readBook(path, file)
        const table = book.sheets.find(({ part }) => hasDataTable(file, part))
        if (table)
          throw new EditRefused({
            status: 'unsupported',
            edit: null,
            reason: `The sheet ${table.name} has a data table of a what-if analysis, which GenOffice does not calculate or move.`,
          })
        active = (book.sheets[book.activeTab] ?? book.sheets[0]!).name
        editing = new WorkbookEditing(work, path, file, book, nameOf, allowStale)
        return editing
      },
    },
    source,
    edits,
  )
  return answer.status === 'done' && editing!.stale.length
    ? { ...answer, staleFormulas: editing!.stale }
    : answer
}

export async function readWorkbookFile(source: Uint8Array): Promise<ReadAnswer> {
  let work: Workspace | undefined
  try {
    work = new Workspace()
    const path = work.add(source)
    const book = await readBook(path, await packageOf(source), { isWhole: true })
    const content = readWorkbook(await withValues(path, book))
    return { status: 'done', format: 'xlsx', content }
  } catch (error) {
    return refusalOf(error, 'open')
  } finally {
    work?.remove()
  }
}
