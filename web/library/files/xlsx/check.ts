import { isDeepStrictEqual } from 'node:util'
import type { Place } from '../contract'
import type { Problem } from '../editing'
import { countIn, shortOf, sumOf } from '../holdings'
import { brokenLinks, newlyBroken, partOf } from '../links'
import type { Area, Book, Scalar, Spot, Style } from './book'
import { contentsOf, type Contents, type SheetContents } from './contents'
import { sameName } from './dependents'
import { isOfExcel, namesIn, type Expected } from './expected'
import { keyOf, sheetsIn, spelled } from './move'
import { contentIn, decoded, textIn, type Package } from './package'
import { areaAt, isOneCell, labelOf, type Places, type Track } from './places'
import {
  NO_STYLE,
  plainArea,
  stateOf,
  styleOf,
  type ExpectedCell,
  type Item,
  type Line,
  type State,
} from './state'
import { shownIn, staleIn } from './stored'

const SHEET_PART = /^xl\/(?:work|chart|dialog)sheets\/[^/]+\.xml$/
const HELD = {
  control: /<control\b/g,
  'embedded file': /<oleObject\b/g,
  slicer: /<(?:\w+:)?slicer\b[^>]*\br:id=/g,
  'picture behind the cells': /<picture\b/g,
  'picture of a header or footer': /<legacyDrawingHF\b/g,
} as const
/**
 * GenOffice leaves the order of calculation out, and Excel makes it again. It also takes out what
 * held the notes of a sheet with the last of them, and every note is looked for by itself.
 */
const NOT_KEPT =
  /^xl\/(?:calcChain\.xml$|comments|threadedComments\/|drawings\/(?:vml|comments)Drawing)/
const WRITTEN_AGAIN = /\.(?:xml|rels|vml)$/

function partsBeside({ bytes, links }: Package, gone: ReadonlySet<string>): Set<string> {
  const found = new Set<string>()
  const next = ['xl/workbook.xml']
  for (const link of links.get('')?.values() ?? []) next.push(partOf('', link) ?? '')
  for (let part = next.pop(); part !== undefined; part = next.pop()) {
    if (found.has(part) || gone.has(part) || !bytes[part]) continue
    found.add(part)
    for (const link of links.get(part)?.values() ?? []) next.push(partOf(part, link) ?? '')
  }
  return found
}

const brokenIn = (file: Package) =>
  brokenLinks(
    {
      names: Object.keys(file.bytes),
      has: (name) => file.bytes[name] !== undefined,
      textOf: (name) => textIn(file, name),
      linksOf: (name) => file.links.get(name) ?? new Map(),
    },
    SHEET_PART,
  )

const COMMENTS = /\/comments[^/]*\.xml$/
const SHOWN_BY_ID = /\/(?:tables|drawings)\/[^/]+$/
const notShownIn = (file: Package) =>
  Object.keys(file.bytes)
    .filter((part) => SHEET_PART.test(part))
    .flatMap((part) => {
      const xml = textIn(file, part)!
      return [...(file.links.get(part)?.values() ?? [])].flatMap(({ id, target }) => {
        const isShown = COMMENTS.test(target)
          ? /<legacyDrawing\b/.test(xml)
          : !SHOWN_BY_ID.test(target) || xml.includes(`:id="${id}"`)
        return isShown ? [] : { part, id, target }
      })
    })

const heldIn = (file: Package, parts: Iterable<string>) =>
  sumOf([...parts].map((part) => countIn(textIn(file, part) ?? '', HELD)))

export type Source = {
  before: Package
  contents: Contents
  styles: Book['styles']
  tracks: readonly Track[]
  parts?: ReadonlyMap<string, string>
}

function lossIn(sources: readonly Source[], after: Package) {
  const sheetsOf = (parts: Iterable<string>) => [...parts].filter((part) => SHEET_PART.test(part))
  const held: ReturnType<typeof heldIn>[] = []
  const [broken, hidden] = [brokenIn(after), notShownIn(after)]
  const known = { broken: [] as typeof broken, hidden: [] as typeof broken }
  for (const { before, contents, tracks, parts } of sources) {
    const gone = contents.sheets.flatMap(({ part }, at) =>
      tracks[at]!.removedBy === undefined ? [] : part,
    )
    const kept = partsBeside(before, new Set(gone))
    const now = (part: string) => (parts ? parts.get(part) : part)
    for (const part of kept) {
      const here = now(part)
      if (here === undefined || NOT_KEPT.test(part)) continue
      const [had, has] = [before.bytes[part]!, after.bytes[here]]
      if (!has) return `${here} is missing.`
      if (!WRITTEN_AGAIN.test(part) && Buffer.compare(had, has)) return `${here} is not as it was.`
    }
    held.push(heldIn(before, sheetsOf(kept)))
    const inNew = ({ part, id }: { part: string; id: string }) => ({ part: now(part) ?? '', id })
    known.broken.push(...brokenIn(before).map(inNew))
    known.hidden.push(...notShownIn(before).map(inNew))
  }
  const short = shortOf(sumOf(held), heldIn(after, sheetsOf(Object.keys(after.bytes))))
  if (short) return `A ${short} is missing.`
  const reason = newlyBroken(known.broken, broken)?.reason
  if (reason) return reason
  const lost = hidden.find(
    ({ part, id }) => !known.hidden.some((each) => each.part === part && each.id === id),
  )
  return lost && `${lost.part} does not show ${lost.target}.`
}

const text = (value: unknown) => JSON.stringify(value)
const sameText = (one: unknown, other: unknown) =>
  typeof one === 'string' && typeof other === 'string'
    ? one.replaceAll('\r\n', '\n') === other.replaceAll('\r\n', '\n')
    : one === other
export const sameValue = (one: Scalar | undefined, other: Scalar | undefined) =>
  sameText(one ?? '', other ?? '') ||
  (typeof one === 'number' &&
    typeof other === 'number' &&
    Math.abs(one - other) <= Math.abs(one) * 1e-14)

const sameFormula = (one: string | undefined, other: string | undefined) =>
  one === other || (one !== undefined && other !== undefined && spelled(one) === spelled(other))

const CHANGED_BY: Readonly<Record<string, RegExp>> = {
  fontColor: /^fontColor/,
  fill: /^(?:fill|pattern|gradient)/,
  fillColor: /^(?:fill|pattern|gradient)/,
  fontFamily: /^font(?:Family|Scheme)$/,
  underline: /^underline/,
  numberFormat: /^(?:numberFormat|numFmt)/,
}
const USUAL_LOOK: Style = { numberFormat: 'General', locked: true }
function styleProblem(
  style: Style | undefined,
  patch: NonNullable<ExpectedCell['patch']>,
  saved: Style,
): string | undefined {
  const changed = Object.keys(patch)
  const isFree = (key: string) =>
    changed.some((name) => CHANGED_BY[name]?.test(key) ?? key.startsWith(name))
  for (const key of style ? new Set([...Object.keys(style), ...Object.keys(saved)]) : [])
    if (
      !isFree(key) &&
      text(style![key] ?? USUAL_LOOK[key]) !== text(saved[key] ?? USUAL_LOOK[key])
    )
      return key
  return changed.find((name) => {
    const [wanted, has] = [patch[name], saved[name]]
    if (typeof wanted === 'string') return String(has).toLowerCase() !== wanted.toLowerCase()
    return (
      (typeof wanted === 'boolean' || typeof wanted === 'number') &&
      has !== undefined &&
      has !== wanted
    )
  })
}

function stylesCompared() {
  const known = new Map<Style | undefined, Map<Style, string | undefined>>()
  return (style: Style | undefined, saved: Style) => {
    const found = known.get(style) ?? new Map<Style, string | undefined>()
    known.set(style, found)
    if (!found.has(saved)) found.set(saved, styleProblem(style, {}, saved))
    return found.get(saved)
  }
}

const isBlank = ({ value, formula }: ExpectedCell) => formula === undefined && (value ?? '') === ''

function cellProblem(expected: State, saved: State): { at: Spot; reason: string } | undefined {
  const compared = stylesCompared()
  for (const [key, cell] of expected.cells) {
    const has = saved.cells.get(key)
    const at = { row: cell.row, column: cell.column }
    if (!has) {
      if (isBlank(cell)) continue
      return { at, reason: 'is empty, and should not be' }
    }
    if (!sameFormula(has.formula, cell.formula))
      return {
        at,
        reason: `has ${has.formula ? `the formula ${has.formula}` : 'no formula'}, and should have ${cell.formula ?? 'none'}`,
      }
    if (!sameValue(cell.value, has.value))
      return { at, reason: `shows ${text(has.value)}, and should show ${text(cell.value)}` }
    const arrays = [cell.array, has.array].map((area) => area && labelOf(area))
    if (arrays[0] !== arrays[1] && !(cell.isEdited && has.array && isOneCell(has.array)))
      return {
        at,
        reason: `has a formula that fills ${arrays[1] ?? 'one cell'}, and should fill ${arrays[0] ?? 'one cell'}`,
      }
    if (cell.rich && text(cell.rich) !== text(has.rich))
      return { at, reason: 'has lost the look of a part of its text' }
    const [meant, now] = [styleOf(expected, cell), styleOf(saved, has) ?? NO_STYLE]
    const style = cell.patch ? styleProblem(meant, cell.patch, now) : compared(meant, now)
    if (style) return { at, reason: `has another look than it should (${style})` }
  }
  for (const [key, cell] of saved.cells)
    if (!expected.cells.has(key) && !isBlank(cell))
      return { at: cell, reason: 'holds something, and should be empty' }
}

const HOLDS_A_FORMULA = new Set([
  'formulas',
  'limits',
  'columnFormulas',
  'formula',
  'titles',
  'target',
])
const isPart = (expected: unknown, saved: unknown, key = ''): boolean => {
  if (expected === undefined || expected === saved) return true
  if (typeof expected === 'string' && typeof saved === 'string')
    return sameText(expected, saved) || (HOLDS_A_FORMULA.has(key) && sameFormula(expected, saved))
  if (key === 'on') return false
  if (typeof expected !== 'object' || expected === null || typeof saved !== 'object' || !saved)
    return false
  if (Array.isArray(expected))
    return (
      expected.length === (saved as unknown[]).length &&
      expected.every((each, at) => isPart(each, (saved as unknown[])[at], key))
    )
  return Object.entries(expected).every(([key, value]) =>
    isPart(value, (saved as Record<string, unknown>)[key], key),
  )
}

const areasOf = ({ value }: Item): Area[] => {
  const { ranges, row, column, from } = value as {
    ranges?: Area[]
    row?: number
    column?: number
    from?: { fromRow: number; fromColumn: number }
  }
  if (ranges) return ranges
  if (from) return [areaAt({ row: from.fromRow, column: from.fromColumn })]
  return row === undefined ? [] : [areaAt({ row, column: column! })]
}
const titleOf = (item: Item): string => {
  const areas = areasOf(item).map(labelOf).join(' ')
  return `The ${item.kind}${areas ? ` at ${areas}` : ` ${item.value.name as string}`}`
}

const isSame = (item: Item, saved: Item) =>
  item.kind === saved.kind && isPart(item.value, saved.value)

/** Items by their kind and place, so that each is looked for among those of its own place only. */
class Unmatched {
  private readonly byPlace = new Map<string, Set<Item>>()
  constructor(private readonly items: readonly Item[]) {
    for (const item of items) {
      const key = placeOf(item)
      const among = this.byPlace.get(key)
      if (among) among.add(item)
      else this.byPlace.set(key, new Set([item]))
    }
  }
  take(item: Item): Item | undefined {
    const among = this.byPlace.get(placeOf(item))
    for (const each of among ?? [])
      if (isSame(item, each)) {
        among!.delete(each)
        return each
      }
  }
  get left(): Item[] {
    return this.items.filter((item) => this.byPlace.get(placeOf(item))!.has(item))
  }
}
const placeOf = (item: Item) =>
  text([item.kind, item.kind === 'name' ? item.value.name : areasOf(item)])

export function completeFromFile(items: readonly Item[], saved: readonly Item[]): void {
  const unmatched = new Unmatched(saved)
  for (const item of items) if (!item.isNew) unmatched.take(item)
  for (const item of items) {
    if (!item.isNew) continue
    item.value = unmatched.take(item)?.value ?? item.value
    delete item.isNew
  }
}

type ItemProblem = { item: Item; reason: string }
function itemProblem(expected: readonly Item[], saved: readonly Item[]): ItemProblem | undefined {
  const unmatched = new Unmatched(saved)
  for (const item of expected)
    if (!unmatched.take(item))
      return { item, reason: `${titleOf(item)} ${lackOf(item, unmatched.left)}.` }
  const notes = new Set(
    expected.flatMap(({ kind, value }) => (kind === 'note' ? keyOf(value as Spot) : [])),
  )
  /** GenOffice keeps the filter of a sheet as a name too, and draws a box for a note that had none. */
  const isAllowed = ({ kind, value }: Item) =>
    kind === 'name'
      ? isOfExcel(value.name as string)
      : kind === 'box of a note' && notes.has(keyOf(value as Spot))
  const item = unmatched.left.find((each) => !isAllowed(each))
  if (item) return { item, reason: `${titleOf(item)} should not be there.` }
}
function lackOf(item: Item, saved: readonly Item[]): string {
  const title = titleOf(item)
  const other = saved.find((each) => each.kind === item.kind && titleOf(each) === title)
  if (!other) return 'is missing'
  const key = Object.keys(item.value).find(
    (each) => !isPart(item.value[each], other.value[each], each),
  )!
  if (!HOLDS_A_FORMULA.has(key)) return `is not as it should be (${key})`
  return `has ${text(other.value[key])}, and should have ${text(item.value[key])}`
}

const COMPARED_LOOSELY = 0.02
function settingProblem(expected: State, saved: State): string | undefined {
  for (const [key, value] of Object.entries(expected.settings)) {
    const has = saved.settings[key]
    const [one, other] = /^print/.test(key)
      ? [value && plainTitles(value), has && plainTitles(has)]
      : [value, has]
    if (value !== undefined && !isDeepStrictEqual(one ?? null, other ?? null))
      return `The setting ${key} is ${text(has)}, and should be ${text(value)}.`
  }
  const filter = expected.settings.filter as Area | null | undefined
  for (const [what, lines, other] of [
    ['row', expected.rows, saved.rows],
    ['column', expected.columns, saved.columns],
  ] as const)
    for (const at of new Set([...lines.keys(), ...other.keys()])) {
      const isFiltered = what === 'row' && !!filter && at >= filter.startRow && at <= filter.endRow
      const problem = lineProblem(lines.get(at) ?? {}, other.get(at) ?? {}, isFiltered)
      if (problem) return `The ${what} ${at + 1} ${problem}.`
    }
}
function lineProblem(expected: Line, saved: Line, isFiltered: boolean): string | undefined {
  const { size, hidden = isFiltered ? undefined : false, style } = expected
  if (hidden !== undefined && hidden !== (saved.hidden ?? false))
    return hidden ? 'is not hidden, and should be' : 'is hidden, and should not be'
  if (size !== undefined && !(Math.abs((saved.size ?? 0) - size) <= COMPARED_LOOSELY))
    return `has the size ${saved.size}, and should have ${size}`
  if (style && styleProblem(style, {}, saved.style ?? {})) return 'has another look than it should'
}
const plainTitles = (value: unknown) => String(value).split(',').map(plainArea).sort()

/** Excel repairs a workbook in which a heading of a table is not the name of its column. */
function headingProblem(
  { tables, cells }: SheetContents,
  known: ReadonlySet<string>,
): { at: Spot; reason: string } | undefined {
  for (const { range, columns, hasHeadings } of tables)
    for (const [index, name] of hasHeadings ? columns.entries() : []) {
      const at = { row: range.startRow, column: range.startColumn + index }
      const { value: heading = null, formula } = cells.get(keyOf(at)) ?? {}
      if (known.has(text([heading, name, formula]))) continue
      if (formula !== undefined) return { at, reason: 'is a formula, and it names a column' }
      if (!sameText(heading, name))
        return { at, reason: `is ${text(heading)}, and its column of the table is ${text(name)}` }
    }
}

/** What did not fit already before the edits is as it was, and no edit's doing. */
function knownIn(sources: readonly Source[]) {
  const headings = new Set(
    sources
      .flatMap(({ contents }) => contents.sheets)
      .flatMap(({ tables, cells }) =>
        tables.flatMap(({ range, columns }) =>
          columns.map((name, index) => {
            const at = { row: range.startRow, column: range.startColumn + index }
            const { value = null, formula } = cells.get(keyOf(at)) ?? {}
            return text([value, name, formula])
          }),
        ),
      ),
  )
  const stored = new Map(
    sources.flatMap(({ contents, styles, parts }) => {
      const shown = shownIn(contents, styles)
      return contents.sheets.flatMap(({ charts }) =>
        [...charts].map(([part, chart]) => [
          parts?.get(part) ?? part,
          new Set(staleIn(chart, shown).map(({ known }) => known)),
        ]),
      )
    }),
  )
  const all = new Set([...stored.values()].flatMap((each) => [...each]))
  /** A chart of a copied sheet has a part of its own. */
  return { headings, stored: (part: string) => stored.get(part) ?? all }
}

export type Comparing = {
  places: Places
  expected: Expected
  first: Source
  seconds: readonly Source[]
  editOf(track: Track, at: Spot): number | null
}

export function problemIn(
  { places, expected, first, seconds, editOf }: Comparing,
  saved: Book,
  after: Package,
): Problem | undefined {
  const problem = (reason: string, edit: number | null = null, found: Place[] = []) => ({
    reason,
    edit,
    places: found,
  })
  const [names, should] = [saved.sheets.map(({ name }) => name), places.order.map(({ now }) => now)]
  if (text(names) !== text(should))
    return problem(`The sheets are ${names.join(', ')}, and should be ${should.join(', ')}.`)
  const contents = contentsOf(after)
  const open = places.order[contents.opensWith ?? 0] ?? places.order[0]
  if (
    first.contents.opensWith !== undefined &&
    open !== places.active &&
    places.order.includes(places.active)
  )
    return problem(
      `The file opens with the sheet ${open?.now}, and should with ${places.active.now}.`,
    )
  if (contents.isFrom1904 !== first.contents.isFrom1904)
    return problem('The workbook counts its dates from another year than before.')
  const sources = [first, ...seconds]
  const books = sources.flatMap(({ contents }) => contents.otherBooks)
  if (seconds.length && text(contents.otherBooks) !== text(books))
    return problem(
      `The formulas take values of the workbooks ${contents.otherBooks.join(', ')}, and should of ${books.join(', ')}.`,
    )
  const known = knownIn(sources)
  const shown = shownIn(contents, saved.styles)
  for (const [at, track] of places.order.entries()) {
    const sheet = saved.sheets[at]!
    const [wanted, has] = [
      expected.states.get(track)!,
      stateOf(sheet, contents.sheets[at]!, saved.styles, contentIn(after)),
    ]
    const cell = cellProblem(wanted, has)
    if (cell) {
      const first = places.firstCell(track, cell.at)
      const label = labelOf(areaAt(cell.at))
      return problem(
        `${sheet.name}!${label} ${cell.reason}.`,
        editOf(track, cell.at),
        first ? [first] : [],
      )
    }
    const unlike = headingProblem(contents.sheets[at]!, known.headings)
    if (unlike) {
      const cell = places.firstCell(track, unlike.at)
      return problem(
        `${sheet.name}!${labelOf(areaAt(unlike.at))} ${unlike.reason}.`,
        editOf(track, unlike.at),
        cell ? [cell] : [],
      )
    }
    const other = itemProblem(wanted.items, has.items)
    const reason = other?.reason ?? settingProblem(wanted, has)
    if (reason) {
      const [area] = other ? areasOf(other.item) : []
      const cell = area && places.firstCell(track, { row: area.startRow, column: area.startColumn })
      const whole = track.first === undefined ? [] : [{ sheet: track.first }]
      return problem(`${sheet.name}: ${reason}`, null, cell ? [cell] : whole)
    }
  }
  for (const { charts } of contents.sheets)
    for (const [part, chart] of charts) {
      const stale = staleIn(chart, shown).find(({ known: each }) => !known.stored(part).has(each))
      if (stale) return problem(`The chart ${part} ${stale.reason}.`, null, [{ part }])
    }
  const name = itemProblem(expected.names, namesIn(contents.names, places.order))
  if (name) return problem(name.reason, null, [{ part: 'xl/workbook.xml' }])
  const loss = lossIn(sources, after)
  if (loss) return problem(loss)
  const missing = textsOf(after, saved)
    .flatMap((formula) =>
      sheetsIn(formula).flatMap((name) => (name.includes('[') ? [] : name.split(':'))),
    )
    .find(
      (name) =>
        !names.some((each) => sameName(each, name)) &&
        places.tracks.some(({ first, now }) => sameName(first ?? now, name) || sameName(now, name)),
    )
  if (missing)
    return problem(
      `A formula, a rule, a chart or a link still refers to the sheet ${missing}, which is gone.`,
    )
}

const OTHER_FORMULAS =
  /<((?:\w+:)?(?:formula[12]?|definedName|f|sqref|calculatedColumnFormula|totalsRowFormula))\b[^>]*>([^<]*)<\/\1>|<(?:\w+:)?(?:cfvo|hyperlink)\b[^>]*?\s(?:val|location)="([^"]*)"/g
export function textsOf(file: Package, { sheets }: Book): string[] {
  const inCells = sheets.flatMap(({ cells }) => cells.flatMap(({ formula }) => formula ?? []))
  const charts = sheets.flatMap(({ visuals }) =>
    visuals.flatMap(({ chartPath }) => chartPath ?? []),
  )
  const beside = Object.keys(file.bytes)
    .filter((part) => SHEET_PART.test(part) || /^xl\/(?:workbook\.xml$|tables\/)/.test(part))
    .concat(charts)
    .flatMap((part) =>
      [...(textIn(file, part) ?? '').matchAll(OTHER_FORMULAS)].flatMap(
        ([, tag, formula, attribute]) =>
          tag === 'f' && SHEET_PART.test(part) ? [] : decoded(attribute ?? formula!),
      ),
    )
  const links = sheets.flatMap(({ hyperlinks }) =>
    hyperlinks.flatMap(({ target }) => (target.startsWith('#') ? target.slice(1) : [])),
  )
  return [...inCells, ...beside, ...links]
}
