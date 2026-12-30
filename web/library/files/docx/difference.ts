import { differenceBy } from '../compare'
import { tableStructureSignature } from '../../../../apps/docs/src/renderer/editor/convert'
import { altTextOf, type Node } from './places'

type Shown = Record<string, unknown>

/** What GenOffice notes for itself, or works out for the screen from the rest of the file. */
const NOT_IN_FILE = new Set(
  [
    'docxIndex docxEpoch aiChanged tcPrEdited tblLookEdited paraId effective label num eaLang',
    'bandTopPx bandBottomPx originalStructure originalFormatting tblPara genXml genImage genChart partPath',
    'widthPx widthPct colwidth colWidthsPct tblFloatWidthPx tblOverWide tblDrawFixed',
    'collapsedBw clipHeightTwips styleBorders styleFill charScaleEm metricFace bidiInherited bidiInferred sdtShell anchorLine effRtl imageDrawingRun xml',
  ].flatMap((line) => line.split(' ')),
)
/** What a new thing takes from its style, its document or its own XML once it is in the file. */
const TAKEN_FROM_FILE =
  /^(?:styleId|lineRule|lineRawTwips|tblWidth|tblLook|continuationCells|previewText|borderLines|rId|font|fontAscii|eastAsiaFont|cs\w*|autoSpace|wordWrap|raw\w+|image\w+|mark(?:Size|Color))$/
const REWRITTEN: Readonly<Record<string, RegExp>> = {
  rawRPr: /^<w:(?:rStyle|rFonts|bC?s?|iC?s?|u|strike|color|highlight|szC?s?|vertAlign)\b/,
  rawTrPr: /^<w:(?:gridBefore|gridAfter|ins|del)\b/,
  rawTcPr: /^<w:(?:tcW|shd|vAlign|tcBorders|gridSpan|vMerge|hMerge)\b/,
}
const CELLS = /^docTable(?:Cell|Header)$/
/** GenOffice sums these up for a cell from its words and the style of the table. */
const WORDS_OF_CELL = { bold: null, color: null, align: null }
const NO_COMPLEX_SCRIPT = { cs: null, csFont: null, csSize: null, csBold: null, csItalic: null }
const COMPLEX_SCRIPT = /[\u0590-\u08ff\u0900-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/

const isNothing = (value: unknown) =>
  value === null || value === undefined || value === false || value === ''

const inOrder = (tag: string) =>
  tag.replace(
    /<([\w:]+)((?:\s+[\w:]+="[^"]*")+)/g,
    (_found, name: string, attributes: string) =>
      `<${name} ${attributes
        .trim()
        .split(/\s+(?=[\w:]+=")/)
        .sort()
        .join(' ')}`,
  )

function takenOver(xml: string, rewritten: RegExp): Shown {
  const { documentElement } = new DOMParser().parseFromString(
    xml.replace(/^<([\w:]+)/, '<$1 xmlns:w="w" xmlns:w14="w14" xmlns:w15="w15" xmlns:mc="mc"'),
    'text/xml',
  )
  const children = [...documentElement.children]
    .map((child) => inOrder(child.outerHTML.replace(/ xmlns:\w+="\w+"| w:hRule="atLeast"/g, '')))
    .filter((child) => !rewritten.test(child))
  return Object.fromEntries(children.map((child) => [/^<([\w:]+)/.exec(child)![1]!, child]))
}

const isTakenOver = (edited: string, saved: string, rewritten: RegExp) => {
  const now = takenOver(saved, rewritten)
  return Object.entries(takenOver(edited, rewritten)).every(([name, xml]) => now[name] === xml)
}

const isAlike = (one: unknown, other: unknown) =>
  `${one as string}`.replace('#', '').toLowerCase() ===
  `${other as string}`.replace('#', '').toLowerCase()

/** GenOffice notes the colour and the fonts of the theme beside those of the words, and drops them when an edit sets others. */
function withoutOldTheme({ themeColor, themeRFonts, ...rest }: Shown): Shown {
  const fonts = JSON.parse((themeRFonts as string | null) ?? 'null') as Shown | null
  const isKept = fonts && Object.entries(fonts).every(([name, font]) => isAlike(font, rest[name]))
  return {
    ...rest,
    themeColor: isAlike(themeColor, rest.color) ? themeColor : null,
    themeRFonts: isKept ? themeRFonts : null,
  }
}

const ownTabs = (tabs: unknown) => {
  const own = (JSON.parse((tabs as string | null) ?? '[]') as { inherited?: true }[]).filter(
    ({ inherited }) => !inherited,
  )
  return own.length ? JSON.stringify(own) : null
}
const withoutId = (revision: unknown) =>
  typeof revision === 'string' ? revision.replace(/,?"id":"[^"]*"/, '') : revision

/** GenOffice does not read how the words of a cross-reference that it has written look. */
const READ_OF_REFERENCE = ['refField', 'comment', 'ins', 'del']

function marksOf(node: Node): Shown {
  if (!node.isText) return {}
  const own = new Map(node.marks.map(({ type, attrs }) => [type.name, attrs as Shown]))
  return Object.fromEntries(
    Object.entries(node.type.schema.marks).flatMap(([name, type]): [string, unknown][] => {
      if (own.has('refField') && !READ_OF_REFERENCE.includes(name)) return []
      const isText = name === 'docTextStyle'
      const attrs = own.get(name) ?? (isText ? (type.create().attrs as Shown) : undefined)
      if (!attrs) return [[name, false]]
      if (!isText) return [[name, attrs]]
      const { font, ...rest } = withoutOldTheme(attrs)
      const isComplex = COMPLEX_SCRIPT.test(node.text!)
      return [
        [
          name,
          {
            ...rest,
            ...(isNothing(rest.fontAscii) && { font }),
            ...(!isComplex && NO_COMPLEX_SCRIPT),
          },
        ],
      ]
    }),
  )
}

const widthOf = (columns: unknown) =>
  Array.isArray(columns) ? columns.reduce((sum: number, each: number) => sum + each, 0) : null

/** GenOffice makes the cells that are merged over anew when the rows or columns of a table change. */
const hasOtherLines = (table: Node) =>
  table.type.name === 'docTable' &&
  typeof table.attrs.originalStructure === 'string' &&
  table.attrs.originalStructure !== tableStructureSignature(table.toJSON())

export function shownOf(node: Node, withWidths = false): Shown {
  const content: Shown[] = []
  node.forEach((child) => {
    const shown = shownOf(child, withWidths)
    const last = content.at(-1)
    if (child.isText && last && 'text' in last && sameMarks(last, shown))
      last.text = `${last.text as string}${shown.text as string}`
    else content.push(shown)
  })
  const isCell = CELLS.test(node.type.name)
  return {
    type: isCell ? 'docTableCell' : node.type.name,
    attrs: {
      ...node.attrs,
      ...('altText' in node.attrs && { altText: altTextOf(node.attrs) }),
      ...(isCell && WORDS_OF_CELL),
      ...(isCell && withWidths && { width: widthOf(node.attrs.colwidth) }),
      ...(hasOtherLines(node) && { continuationCells: null }),
      ...(node.type.name === 'docInlineImage' && { width: node.attrs.widthPx }),
      ...(/^square-/.test(`${node.attrs.imageWrap}`) && { imageWrap: 'square' }),
      ...(node.attrs.blockType === 'chart' && { blockType: 'passthrough' }),
      ...(node.attrs.chartDisplay && { previewText: null }),
      ...('tabStops' in node.attrs && { tabStops: ownTabs(node.attrs.tabStops) }),
      ...('paraMarkIns' in node.attrs && {
        paraMarkIns: withoutId(node.attrs.paraMarkIns),
        paraMarkDel: withoutId(node.attrs.paraMarkDel),
      }),
    },
    marks: marksOf(node),
    ...(node.isText ? { text: node.text } : { content }),
  }
}
const lookOf = ({ marks }: Shown, isExact: boolean) =>
  JSON.stringify(marks, (key, value: unknown) => {
    if (key !== 'rawRPr') return value
    if (!isExact) return undefined
    return typeof value === 'string' ? takenOver(value, REWRITTEN[key]!) : {}
  })
const sameMarks = (one: Shown, other: Shown) =>
  lookOf(one, false) === lookOf(other, false) && lookOf(one, true) === lookOf(other, true)

export const difference = differenceBy({
  same: (edited, saved) => Object.is(edited, saved) || (isNothing(edited) && isNothing(saved)),
  isNotInFile: (edited, saved, key) =>
    NOT_IN_FILE.has(key) ||
    (key === 'width' && Math.abs(Number(edited[key]) - Number(saved[key])) <= 1) ||
    (key in REWRITTEN &&
      typeof edited[key] === 'string' &&
      isTakenOver(edited[key], `${saved[key] ?? '<w:none/>'}`, REWRITTEN[key]!)) ||
    (isNothing(edited[key]) && TAKEN_FROM_FILE.test(key)) ||
    (key === 'spaceBefore' && edited[key] === 0 && isNothing(saved[key])),
})
