import { escapeXmlAttr } from '../../../../../packages/pptx-engine/src/xml-utils'
import { relsPathFor } from '../../../../../packages/pptx-engine/src/zip'
import { addContentTypeOverride } from '../../../../../packages/pptx-engine/src/part-registry'
import { PartsCopy, unescaped } from '../../append/parts'
import { CannotAppend } from '../../append/refusal'
import {
  attrsOf,
  childrenOf,
  make,
  parse,
  root,
  setAttribute,
  write,
  type XNode,
} from '../../append/xml'
import type { NewNames } from '../move'
import { decoded } from '../package'
import { OFFICE, plainXml, SheetsFile } from './files'
import { looksOf, type Looks } from './looks'
import { joinMetadata } from './metadata'
import {
  definedNames,
  escapedPlace,
  isReadable,
  lower,
  OF_FUNCTION,
  namesUsedIn,
  placeWithQuotes,
  renamed,
  renamedPlace,
  sheetNames,
} from './names'
import { assertFollows, assertPossible } from './possible'
import { changesBeside, joinedSheet, type Joining } from './sheet'
import { joinStyles, type JoinedStyles } from './styles'
import { elementsNamed, rewritten } from './tags'

export type AppendedWorkbook = {
  bytes: Uint8Array
  sheets: readonly string[]
  names: NewNames
  tableStyle: JoinedStyles['tableStyle']
  cellStyle: JoinedStyles['cellStyle']
  parts: ReadonlyMap<string, string>
  digits: JoinedStyles['digits']
  isOtherUsual: boolean
  isOtherUsualFont: boolean
  colorOf: Looks['colorOf']
  faces: Looks['faces']
}

/** The names under which GenOffice looks for a kind of part. */
const NAMES = {
  worksheet: 'xl/worksheets/sheet1.xml',
  chart: 'xl/charts/chart1.xml',
  chartex: 'xl/charts/chartEx1.xml',
  table: 'xl/tables/table1.xml',
  comments: 'xl/comments1.xml',
  drawing: 'xl/drawings/drawing1.xml',
}
const DRAWN = /(?:drawing|chart|chartshapes|chartex|chartstyle|chartcolorstyle|diagram\w+)\+xml$/
const FORMULAS =
  /<(?:[\w.-]+:)?(?:f|formula[12]?|calculatedColumnFormula|totalsRowFormula)(?=[\s>])(?:"[^"]*"|'[^']*'|[^"'>])*>([^<]+)<|<(?:[\w.-]+:)?cfvo\s(?:"[^"]*"|[^">])*?\sval\s*=\s*"([^"]*[A-Za-z][^"]*)"/g
const PLACES =
  /<(?:[\w.-]+:)?(?:hyperlink|sp)\s(?:"[^"]*"|[^">])*?\b(?:location|textlink)\s*=\s*"([^"]+)"/g
const TEXT_OR_FORMULA = /<(?:[\w.-]+:)?(?:t|f)(?=[\s>])(?:"[^"]*"|'[^']*'|[^"'>])*>([^<]*)</g
const BUILDS_A_PLACE = /"#(?:'|\p{L}|"\s*&)/u

export async function appendWorkbook(
  firstBytes: Uint8Array,
  secondBytes: Uint8Array,
): Promise<AppendedWorkbook> {
  const [first, second] = [await SheetsFile.open(firstBytes), await SheetsFile.open(secondBytes)]
  assertPossible(first, second)
  const { archive: into } = first

  const [before, sheets] = [first.sheets, second.sheets]
  const newNames = sheetNames(
    before.map(({ name }) => name),
    sheets.map(({ name }) => name),
  )
  const names = namesOf(first, second)
  const others = first.entries('externalReferences').length
  const strings = second.textOf('sharedStrings')
  const isPlace = (text: string) =>
    /^\s*#.*!/s.test(text) ||
    names.names.has(lower(text.trim().slice(1))) ||
    BUILDS_A_PLACE.test(text)
  const hasPlaces =
    namesIn(second).some(({ text }) => text.includes('"#')) ||
    [strings, ...sheets.map(({ part }) => second.text(part))].some((xml) =>
      [...xml.matchAll(TEXT_OR_FORMULA)].some(
        ([, text]) => text!.includes('#') && isPlace(decoded(text!)),
      ),
    )
  const isRenamed = newNames.size > 0 || names.names.size > 0
  const renaming: NewNames = { ...names, sheets: newNames, others }
  const formula = (text: string, on?: string) => {
    assertFollows(text, isRenamed, hasPlaces)
    return renamed(text, renaming, on)
  }

  const looks = looksOf(
    { theme: first.textOf('theme'), styles: first.styles },
    { theme: second.textOf('theme'), styles: second.styles },
  )
  const styles = joinStyles(first.styles, second.styles, looks)
  const caches = Math.max(
    -1,
    ...first.entries('pivotCaches').map((cache) => Number(attrsOf(cache).cacheId)),
  )
  let table = highestTable(first)
  const joining: Joining = {
    formula,
    names: renaming,
    looks,
    styles,
    strings: joinStrings(first, strings, looks, styles.font),
    metadata: metadataOf(first, second),
    pivotCaches: caches + 1,
    nextTable: () => ++table,
    plainText: (xml) => plainRuns(xml, looks),
  }

  const copy = new PartsCopy(second.archive, into, NAMES)
  const sheetOf = new Map<string, string>()
  for (const { name, part } of sheets) {
    const known = new Set(copy.to.keys())
    copy.take(part)
    for (const taken of copy.to.keys()) if (!known.has(taken)) sheetOf.set(taken, name)
  }
  const otherBooks = second.partsOf('externalReferences')
  for (const part of [...second.linkedAll('pivotCacheDefinition'), ...otherBooks]) copy.take(part)

  const isSheet = new Set(sheets.map(({ part }) => part))
  const besideOf = new Map<string | undefined, ReturnType<typeof changesBeside>>()
  const beside = (on: string | undefined) => {
    const known = besideOf.get(on) ?? changesBeside(joining, on)
    besideOf.set(on, known)
    return known
  }
  copy.write((xml, part) => {
    const on = sheetOf.get(part)
    if (isSheet.has(part)) {
      const links = second.archive.readRels(part)
      const isInside = (id: string) => links.get(id)?.target.startsWith('#') ?? false
      return joinedSheet(plainXml(xml), on!, joining, isInside)
    }
    const type = copy.typeOf(part)
    const isDrawn = DRAWN.test(type)
    if (!isDrawn && !/spreadsheetml|ms-excel/.test(type)) return xml
    const changed = joining.plainText(rewritten(isDrawn ? xml : plainXml(xml), beside(on)))
    if (!isDrawn || !looks.plainDrawings || second.linked('themeOverride', part)) return changed
    const tree = parse(withChartPrefix(changed))
    looks.plainDrawings(tree)
    return write(tree)
  })
  for (const [part, here] of copy.to) {
    const on = sheetOf.get(part)
    if (part.endsWith('.vml'))
      into.entries.set(
        here,
        Buffer.from(
          Buffer.from(into.readBytes(here)!)
            .toString('latin1')
            .replace(/(<x:Fmla(?:Pict|Txbx)>)([^<]*)/g, (_, tag: string, text: string) => {
              const own = formula(decoded(Buffer.from(text, 'latin1').toString()), on)
              return tag + Buffer.from(escapeXmlAttr(own)).toString('latin1')
            }),
          'latin1',
        ),
      )
    const links = into.readText(relsPathFor(here))
    if (links && /\sTarget\s*=\s*["']#/.test(links))
      first.write(
        relsPathFor(here),
        links.replace(
          /(\sTarget\s*=\s*)(?:"#([^"]*)"|'#([^']*)')/g,
          (_, start: string, double?: string, single?: string) =>
            `${start}"#${linkNow(double ?? single!, renaming, on)}"`,
        ),
      )
  }

  first.writeOnly('styles', styles.write())
  listSheets(first, sheets, copy, newNames)
  first.add(
    'externalReferences',
    ...otherBooks.map((part) =>
      make('externalReference', {
        'r:id': first.link(`${OFFICE}/externalLink`, copy.to.get(part)!),
      }),
    ),
  )
  listCaches(first, second, copy, joining.pivotCaches)
  first.add('definedNames', ...namesNow(first, second, renaming, before.length, formula))
  joinPersons(first, second, copy)
  const order = first.linked('calcChain')
  if (order) first.drop(order)
  calculateWhenOpened(first)

  return {
    bytes: await first.save(),
    sheets: sheets.map(({ name }) => newNames.get(lower(name)) ?? name),
    names: renaming,
    tableStyle: styles.tableStyle,
    cellStyle: styles.cellStyle,
    parts: copy.to,
    digits: styles.digits,
    isOtherUsual: styles.isOtherUsual,
    isOtherUsualFont: styles.isOtherUsualFont,
    colorOf: looks.colorOf,
    faces: looks.faces,
  }
}

const tablesOf = (file: SheetsFile) =>
  file.sheets.flatMap(({ part }) =>
    file.linkedAll('table', part).map((table) => {
      const xml = file.text(table)
      const [tag = ''] = /<table(?=\s)(?:"[^"]*"|'[^']*'|[^"'>])*>/.exec(xml) ?? []
      const value = (name: string) =>
        decoded(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1] ?? '')
      return { name: value('displayName') || value('name'), id: Number(value('id')) }
    }),
  )
const highestTable = (file: SheetsFile) => Math.max(0, ...tablesOf(file).map(({ id }) => id))

const OF_EXCEL = /^_xlnm\./i
const MAKES_A_FUNCTION = /(?<![\p{L}\p{N}_.])(?:_xlfn\.)?LAMBDA\s*\(/iu

type Known = { name: string; sheet?: string; text: string }
function namesIn(file: SheetsFile): Known[] {
  const { sheets } = file
  return file.definedNames.map((node) => {
    const { name = '', localSheetId } = attrsOf(node)
    return {
      name: decoded(name),
      ...(localSheetId !== undefined && { sheet: sheets[Number(localSheetId)]?.name ?? '' }),
      text: decoded(textOf(node)),
    }
  })
}
const textOf = (node: XNode) =>
  childrenOf(node)
    .map((each) => `${(each['#text'] as string | undefined) ?? ''}`)
    .join('')

function namesOf(first: SheetsFile, second: SheetsFile): Omit<NewNames, 'sheets' | 'others'> {
  const [ours, theirs] = [namesIn(first), namesIn(second)]
  const [ourTables, tables] = [tablesOf(first), tablesOf(second)].map((all) =>
    all.map(({ name }) => name),
  ) as [string[], string[]]
  const known = [...ours.map(({ name }) => name), ...ourTables].filter(
    (name) => !OF_FUNCTION.test(name) && !OF_EXCEL.test(name),
  )
  const wide = theirs.filter(({ sheet, name }) => sheet === undefined && !OF_FUNCTION.test(name))
  const own = [...wide.map(({ name }) => name), ...tables]
  const narrow = theirs.filter(({ sheet, name }) => sheet !== undefined && !OF_EXCEL.test(name))

  const has = new Set(known.map(lower))
  const used = new Set((own.length ? usedIn(first) : []).map(({ name }) => name))
  const [ourFunctions, called] = [functionsAmong(ours), functionsAmong(theirs)]
  const undefinedHere = own.filter((name) => used.has(lower(name)) && !has.has(lower(name)))
  const taken = narrow.find(({ name }) => ourTables.some((table) => lower(table) === lower(name)))
  if (taken)
    throw new CannotAppend(
      `its sheet ${taken.sheet} has a name ${taken.name}, and the first file has a table of that name.`,
    )
  const defined = new Set(own.map(lower))
  const local = new Map(
    [...Map.groupBy(narrow, ({ sheet }) => lower(sheet!))].map(([sheet, all]) => [
      sheet,
      new Set(all.map(({ name }) => lower(name))),
    ]),
  )
  const missing = usedIn(second).find(
    ({ name, sheet = '', isCalled }) =>
      (isCalled ? ourFunctions.has(name) : has.has(name)) &&
      !defined.has(name) &&
      !local.get(sheet)?.has(name),
  )
  if (missing)
    throw new CannotAppend(
      `its formulas name ${missing.name}, which only the first file has, and would take the values of that file.`,
    )
  const names = definedNames(
    [...known, ...undefinedHere],
    own,
    narrow.map(({ name }) => name),
  )
  const unreadable = own.find((name) => names.has(lower(name)) && !isReadable(name))
  if (unreadable)
    throw new CannotAppend(
      `its name ${unreadable} is taken in the first file, and has a letter that is not followed in formulas.`,
    )
  return {
    names,
    called,
    local,
  }
}
/** A name can be a function by way of another name. */
function functionsAmong(names: readonly Known[]): ReadonlySet<string> {
  const called = new Set<string>()
  for (let before = -1; called.size > before;) {
    before = called.size
    for (const { name, text } of names)
      if (MAKES_A_FUNCTION.test(text) || namesUsedIn(text).some(({ name }) => called.has(name)))
        called.add(lower(name))
  }
  return called
}
const BESIDE_SHEETS = /^xl\/(?:charts|drawings|tables)\/[^/]*\.xml$/
function usedIn(file: SheetsFile): ReturnType<typeof namesUsedIn> {
  const used = new Map<string, ReturnType<typeof namesUsedIn>[0]>()
  const take = (formula: string, on?: string) => {
    for (const { name, sheet = on && lower(on), isCalled } of namesUsedIn(formula))
      used.set(`${sheet ?? ''}!${name}!${isCalled}`, { name, sheet, isCalled })
  }
  const takeAll = (xml: string, on?: string) => {
    for (const [, inside, value] of xml.matchAll(FORMULAS)) take(decoded(inside ?? value!), on)
    for (const [, place] of xml.matchAll(PLACES)) take(placeWithQuotes(decoded(place!)), on)
  }
  for (const { text, sheet } of namesIn(file)) take(text, sheet)
  for (const { name, part } of file.sheets) takeAll(file.text(part), name)
  for (const part of file.archive.entries.keys())
    if (BESIDE_SHEETS.test(part)) takeAll(file.text(part))
  return [...used.values()]
}

function namesNow(
  first: SheetsFile,
  second: SheetsFile,
  { names }: NewNames,
  before: number,
  formula: (text: string, on?: string) => string,
): XNode[] {
  const { sheets, definedNames: theirs } = second
  const same = new Set(namesIn(first).map(({ name, sheet }) => `${sheet ?? ''}!${lower(name)}`))
  return theirs.flatMap((node): XNode[] => {
    const { name: written = '', localSheetId } = attrsOf(node)
    const name = decoded(written)
    const on = localSheetId === undefined ? undefined : Number(localSheetId)
    if (on === undefined && same.has(`!${lower(name)}`)) {
      if (OF_FUNCTION.test(name)) return []
      if (OF_EXCEL.test(name))
        throw new CannotAppend(`both files have the name ${name} for the whole workbook.`)
    }
    const own = formula(decoded(textOf(node)), on === undefined ? undefined : sheets[on]?.name)
    const next = make('definedName', { ...attrsOf(node) }, [
      { '#text': escapeXmlAttr(own) } as XNode,
    ])
    if (on !== undefined) setAttribute(next, 'localSheetId', `${on + before}`)
    else setAttribute(next, 'name', escapeXmlAttr(names.get(lower(name)) ?? name))
    return [next]
  })
}
function listSheets(
  first: SheetsFile,
  sheets: SheetsFile['sheets'],
  copy: PartsCopy,
  names: ReadonlyMap<string, string>,
): void {
  let last = Math.max(0, ...first.entries('sheets').map((sheet) => Number(attrsOf(sheet).sheetId)))
  first.add(
    'sheets',
    ...sheets.map(({ name, part, state }) => {
      const type = /chartsheet\+xml$/.test(copy.typeOf(part)) ? 'chartsheet' : 'worksheet'
      return make('sheet', {
        name: escapeXmlAttr(names.get(lower(name)) ?? name),
        sheetId: `${++last}`,
        ...(state && { state }),
        'r:id': first.link(`${OFFICE}/${type}`, copy.to.get(part)!),
      })
    }),
  )
}

function listCaches(first: SheetsFile, second: SheetsFile, copy: PartsCopy, by: number): void {
  const parts = second.partsOf('pivotCaches')
  first.add(
    'pivotCaches',
    ...second.entries('pivotCaches').map((cache, at) =>
      make('pivotCache', {
        cacheId: `${Number(attrsOf(cache).cacheId) + by}`,
        'r:id': first.link(`${OFFICE}/pivotCacheDefinition`, copy.to.get(parts[at]!)!),
      }),
    ),
  )
}

function joinPersons(first: SheetsFile, second: SheetsFile, copy: PartsCopy): void {
  const [theirs] = second.linkedAll('person')
  if (!theirs) return
  const ours = first.linked('person')
  const people = (xml: string) => childrenOf(root(parse(xml)))
  const added = people(second.text(theirs))
  if (!ours) {
    copy.take(theirs)
    const here = copy.to.get(theirs)!
    first.write(here, second.text(theirs))
    addContentTypeOverride(first.archive, here, copy.typeOf(theirs))
    first.link(PERSON, here)
    return
  }
  const known = new Set(people(first.text(ours)).map((person) => attrsOf(person).id))
  const tree = parse(first.text(ours))
  childrenOf(root(tree)).push(...added.filter((person) => !known.has(attrsOf(person).id)))
  first.write(ours, write(tree))
}
const PERSON = 'http://schemas.microsoft.com/office/2017/10/relationships/person'

function joinStrings(first: SheetsFile, theirs: string, looks: Looks, font: number): number {
  const entries = [...theirs.matchAll(elementsNamed('si'))].map(([entry]) => entry)
  if (!entries.length) return 0
  const ours =
    first.textOf('sharedStrings') ||
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"></sst>'
  const before = [...ours.matchAll(/<si(?=[\s/>])/g)].length
  const added = plainRuns(
    rewritten(entries.join(''), {
      ...looks.plainColors,
      phoneticPr: (tag) => tag.change('fontId', (number) => Number(number) + font),
    }),
    looks,
  )
  const [open = ''] = /<sst\b[^>]*>/.exec(ours) ?? []
  const own = open.replace(/\s(?:count|uniqueCount)\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
  first.writeOnly(
    'sharedStrings',
    open.endsWith('/>')
      ? ours.replace(open, () => `${own.replace(/\s*\/>$/, '>')}${added}</sst>`)
      : ours.replace(open, () => own).replace(/<\/sst>\s*$/, () => `${added}</sst>`),
  )
  return before
}

const plainRuns = (xml: string, { colorOf, plainFont }: Looks): string =>
  colorOf
    ? xml.replace(/<rPr>(?:(?!<\/rPr>)[\s\S])*?<scheme\b[\s\S]*?<\/rPr>/g, (run) => {
        const tree = parse(run)
        plainFont(root(tree))
        return write(tree)
      })
    : xml

function metadataOf(first: SheetsFile, second: SheetsFile): number {
  const theirs = second.textOf('sheetMetadata')
  if (!theirs) return 0
  const ours = first.textOf('sheetMetadata')
  const { xml, cell } = ours ? joinMetadata(ours, theirs) : { xml: theirs, cell: 0 }
  first.writeOnly('sheetMetadata', xml)
  return cell
}

/** GenOffice reads the elements of a chart by their usual prefix, and some programs write none. */
function withChartPrefix(xml: string): string {
  const [, name] =
    /<(\w+)(?=\s)[^>]*?\sxmlns\s*=\s*["']http:\/\/schemas\.openxmlformats\.org\/drawingml\/2006\/chart["']/.exec(
      xml,
    ) ?? []
  if (name === undefined) return xml
  if (xml.match(/\sxmlns\s*=/g)!.length > 1)
    throw new CannotAppend(
      'it has a chart whose parts are written without their usual names. Save it in Excel before.',
    )
  return xml
    .replace(/<(\/?)(?=\w+[\s/>])/g, '<$1c:')
    .replace(
      /\sxmlns(\s*=\s*["']http:\/\/schemas\.openxmlformats\.org\/drawingml\/2006\/chart["'])/,
      ' xmlns:c$1',
    )
}

function linkNow(place: string, names: NewNames, on: string | undefined): string {
  const plain = decoded(place)
  const said = unescaped(plain)
  const own = renamedPlace(said, names, on)
  return own === said ? place : escapeXmlAttr(said === plain ? own : escapedPlace(own))
}

function calculateWhenOpened(first: SheetsFile): void {
  setAttribute(first.element('calcPr'), 'fullCalcOnLoad', '1')
}
