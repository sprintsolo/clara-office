import { partOf } from '../../links'
import { CannotAppend } from '../../append/refusal'
import { attrsOf, child, write } from '../../append/xml'
import type { SheetsFile } from './files'

const REFUSED: readonly (readonly [RegExp, string])[] = [
  [/^(?:vbaProject|xlMacrosheet|xlIntlMacrosheet|wsSortMap)$/i, 'it has macros.'],
  [/^slicer/i, 'it has slicers.'],
  [/^timeline/i, 'it has timelines.'],
  [
    /^(?:queryTable|connections|powerPivotData|customData)$/i,
    'it has data from a query or a connection, which belongs to the whole workbook.',
  ],
  [/^xmlMaps$/i, 'it maps cells to XML.'],
  [/^(?:rd)?rich|^webImage/i, 'it has pictures in cells or data types such as stocks.'],
  [/^(?:control|ctrlProp|activeXControl)/i, 'it has form controls, such as buttons and lists.'],
  [/^(?:revisionHeaders|usernames)$/i, 'it is shared, with a history of changes.'],
]
const KNOWN =
  /^(?:worksheet|chartsheet|styles|theme|sharedStrings|calcChain|sheetMetadata|externalLink|pivotCacheDefinition|pivotCacheRecords|pivotTable|person|customXml|customXmlProps|customProperty|customProperties|drawing|vmlDrawing|legacyDrawing|comments|threadedComment|table|hyperlink|image|hdphoto|svg|printerSettings|oleObject|package|chart|chartEx|chartUserShapes|chartStyle|chartColorStyle|themeOverride|diagram\w+|audio|video|media|externalLinkPath|externalLinkLongPath|xlExternalLinkPath\/\w+|alternateUrl|model3d|ink|font|docMetadata)$/

const CONTROL =
  /<x:Fmla(?:Link|Range|Group|Macro)>|\bObjectType\s*=\s*["'](?:Button|Checkbox|Dialog|Drop|Edit|GBox|Label|List|Movie|Radio|Scroll|Spin)["']/

export function assertPossible(first: SheetsFile, second: SheetsFile): void {
  const { archive } = second
  const waiting = [second.main]
  const seen = new Set(waiting)
  for (let part = waiting.pop(); part !== undefined; part = waiting.pop())
    for (const link of archive.readRels(part).values()) {
      const target = partOf(part, link)
      if (target && !archive.has(target)) continue
      const kind = link.type.replace(/^.*\/relationships\//, '')
      const refused = REFUSED.find(([pattern]) => pattern.test(kind))
      if (refused) throw new CannotAppend(refused[1])
      if (!KNOWN.test(kind)) throw new CannotAppend(`it holds something unknown (${kind}).`)
      if (!target || seen.has(target)) continue
      seen.add(target)
      waiting.push(target)
    }

  for (const { name, part } of second.sheets) {
    const xml = second.text(part)
    if (!/<(?:worksheet|chartsheet)(?=[\s>])/.test(xml))
      throw new CannotAppend(`its sheet ${name} is no worksheet and no chart sheet.`)
    if (/<f\b[^>]*\bt\s*=\s*["']dataTable/.test(xml))
      throw new CannotAppend(`its sheet ${name} has a data table of a what-if analysis.`)
    if (/<(?:[\w.-]+:)?controls?(?=[\s>])/.test(xml))
      throw new CannotAppend('it has form controls, such as buttons and lists.')
  }
  if (archive.has('xl/cellimages.xml')) throw new CannotAppend('it has pictures in cells.')
  for (const part of seen)
    if (part.endsWith('.vml') && CONTROL.test(archive.readText(part)!))
      throw new CannotAppend('it has form controls, such as buttons and lists.')

  const texts = [write([first.workbook]), ...first.sheets.map(({ part }) => first.text(part))]
  if (texts.some((xml) => COUNTS_ALL_SHEETS.test(xml.replace(/&quot;/g, '"'))))
    throw new CannotAppend(
      'a formula of the first file counts its sheets, and gets another result in the new workbook.',
    )
  const metadata = second.linked('sheetMetadata')
  if (metadata && /<valueMetadata\b|<mdxMetadata\b/.test(second.text(metadata)))
    throw new CannotAppend('it has pictures in cells, data types or data of a cube.')
  for (const name of second.definedNames)
    if (['function', 'vbProcedure', 'xlm'].some((each) => isOn(attrsOf(name)[each])))
      throw new CannotAppend('it has macros.')
  for (const part of second.linkedAll('externalLink'))
    if (/<(?:ddeLink|oleLink)\b/.test(second.text(part)))
      throw new CannotAppend('it takes data from another program as it runs.')

  const [ours, theirs] = [settingsOf(first), settingsOf(second)]
  if (ours.isLocked) throw new CannotAppend('the first file is protected against new sheets.')
  if (ours.isFrom1904 !== theirs.isFrom1904)
    throw new CannotAppend(
      'one of the files counts dates from 1900 and the other from 1904, so every date would move by four years.',
    )
  if (ours.repeats !== theirs.repeats)
    throw new CannotAppend(
      'the files differ in how they calculate formulas that depend on themselves.',
    )
  if (ours.isExact !== theirs.isExact)
    throw new CannotAppend('only one of the files calculates with the numbers as they are shown.')
}

const isOn = (value: string | undefined) => value === '1' || value === 'true'

function settingsOf({ workbook }: SheetsFile) {
  const of = (name: string) => attrsOf(child(workbook, name) ?? {})
  const calculation = of('calcPr')
  return {
    isLocked: isOn(of('workbookProtection').lockStructure),
    isFrom1904: isOn(of('workbookPr').date1904),
    isExact: isOn(calculation.fullPrecision ?? '1'),
    repeats: isOn(calculation.iterate)
      ? `${calculation.iterateCount ?? 100} ${Number(calculation.iterateDelta ?? 0.001)}`
      : '',
  }
}

/** `INDIRECT("B9")` is a cell of its own sheet, whatever that is called. */
const LOOKS_UP_BY_TEXT =
  /(?<![\p{L}\p{N}_.])INDIRECT\s*\((?!\s*"\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?"\s*[,)])/iu
const COUNTS_ALL_SHEETS =
  /<(?:f|formula[12]?|definedName)(?=[\s>])(?:"[^"]*"|'[^']*'|[^"'>])*>(?:"[^"]*"|[^"<])*?(?<![\p{L}\p{N}_])SHEETS\s*\(\s*\)/iu
const COUNTS_SHEETS = /(?<![\p{L}\p{N}_.])(?:_xlfn\.)?SHEETS?\s*\(/iu
const NAMES_THE_SHEET = /(?<![\p{L}\p{N}_.])CELL\s*\(\s*(?:"(?:filename|address)"|[^"\s])/iu
const SHOWS_A_FORMULA = /(?<![\p{L}\p{N}_.])(?:_xlfn\.)?FORMULATEXT\s*\(/iu
const LINKS = /(?<![\p{L}\p{N}_.])HYPERLINK\s*\(/iu
const TABLE_OF_ANOTHER_BOOK = /(?<![\p{L}\p{N}_.\]])\[\d+\][\p{L}_][\p{L}\p{N}_.]*\s*\[/u
const withoutCalls = (formula: string) =>
  formula.replace(/"(?:[^"]|"")*"/g, (text) => text.replaceAll('(', ' '))

export function assertFollows(written: string, isRenamed: boolean, hasPlaces: boolean): void {
  const said = `(${written.slice(0, 80)})`
  const formula = withoutCalls(written)
  if (TABLE_OF_ANOTHER_BOOK.test(formula))
    throw new CannotAppend(`a formula takes values from a table of another workbook ${said}.`)
  if (COUNTS_SHEETS.test(formula))
    throw new CannotAppend(
      `a formula works with the number of a sheet, and gets another result in the new workbook ${said}.`,
    )
  if (!isRenamed) return
  const why =
    'and a name had to change because the first file has it too. Rename the sheet, the table or the name in one of the files before.'
  if (LOOKS_UP_BY_TEXT.test(formula))
    throw new CannotAppend(`a formula finds cells by a name in a text ${said}, ${why}`)
  if (NAMES_THE_SHEET.test(formula))
    throw new CannotAppend(`a formula gives the name of a sheet ${said}, ${why}`)
  if (SHOWS_A_FORMULA.test(formula))
    throw new CannotAppend(`a formula shows the text of another one ${said}, ${why}`)
  if (LINKS.test(formula) && (hasPlaces || /"#/.test(formula)))
    throw new CannotAppend(`a formula links to a place by a name in a text ${said}, ${why}`)
}
