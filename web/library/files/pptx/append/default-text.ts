import type { PackageArchive } from '../../../../../packages/pptx-engine/src/zip'

const PRESENTATION = 'ppt/presentation.xml'
const OF_THE_FILE = /\s(?:dirty|err|smtClean|noProof)="[^"]*"/g
const ELEMENT = /<([\w:.-]+)((?:"[^"]*"|'[^']*'|[^"'<>])*?)(?:\/>|>([\s\S]*?)<\/\1>)/g

/** One of each group can stand in the element, in this order. */
const IN_A_LEVEL = [
  ['a:lnSpc'],
  ['a:spcBef'],
  ['a:spcAft'],
  ['a:buClrTx', 'a:buClr'],
  ['a:buSzTx', 'a:buSzPct', 'a:buSzPts'],
  ['a:buFontTx', 'a:buFont'],
  ['a:buNone', 'a:buAutoNum', 'a:buChar', 'a:buBlip'],
  ['a:tabLst'],
  ['a:defRPr'],
  ['a:extLst'],
]
const FILLS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill']
const FONTS = ['a:latin', 'a:ea', 'a:cs']
const IN_TEXT = [
  ['a:ln'],
  FILLS,
  ['a:effectLst', 'a:effectDag'],
  ['a:highlight'],
  ['a:uLnTx', 'a:uLn'],
  ['a:uFillTx', 'a:uFill'],
  ...FONTS.map((font) => [font]),
  ['a:sym'],
  ['a:hlinkClick'],
  ['a:hlinkMouseOver'],
  ['a:rtl'],
  ['a:extLst'],
]

/** What a program takes when no style says it. */
const UNSAID: Readonly<Record<string, string>> = {
  marL: '0',
  marR: '0',
  indent: '0',
  algn: 'l',
  defTabSz: '914400',
  rtl: '0',
  sz: '1800',
  b: '0',
  i: '0',
  u: 'none',
  strike: 'noStrike',
  kern: '0',
  cap: 'none',
  spc: '0',
  baseline: '0',
  'a:lnSpc': '<a:lnSpc><a:spcPct val="100000"/></a:lnSpc>',
  'a:spcBef': '<a:spcBef><a:spcPts val="0"/></a:spcBef>',
  'a:spcAft': '<a:spcAft><a:spcPts val="0"/></a:spcAft>',
  'a:buNone': '<a:buNone/>',
  'a:solidFill': '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>',
  'a:latin': '<a:latin typeface="+mn-lt"/>',
  'a:ea': '<a:ea typeface="+mn-ea"/>',
  'a:cs': '<a:cs typeface="+mn-cs"/>',
}

type Style = { attributes: Map<string, string>; children: Map<number, string> }
type Level = { paragraph: Style; text: Style }
type Levels = ReadonlyMap<number, Level>

const groupOf = (order: readonly string[][], name: string) =>
  order.findIndex((names) => names.includes(name))

function styleOf(attributes: string, inside: string, order: readonly string[][]): Style {
  const style: Style = { attributes: new Map(), children: new Map() }
  for (const [, name, value] of attributes
    .replace(OF_THE_FILE, '')
    .matchAll(/\s([\w:]+)="([^"]*)"/g))
    style.attributes.set(name!, value!)
  for (const [xml, name] of inside.matchAll(ELEMENT)) {
    const group = groupOf(order, name!)
    if (group >= 0) style.children.set(group, xml)
  }
  return style
}

function levelsIn(xml: string): Levels {
  const levels = new Map<number, Level>()
  for (const [, name, attributes = '', inside = ''] of xml.matchAll(ELEMENT)) {
    const [, level] = /^a:lvl(\d)pPr$/.exec(name!) ?? []
    if (!level) continue
    const paragraph = styleOf(attributes, inside, IN_A_LEVEL)
    const written = paragraph.children.get(TEXT) ?? ''
    const [[, , own = '', children = ''] = []] = [...written.matchAll(ELEMENT)]
    paragraph.children.delete(TEXT)
    levels.set(Number(level), { paragraph, text: styleOf(own, children, IN_TEXT) })
  }
  return levels
}
const TEXT = groupOf(IN_A_LEVEL, 'a:defRPr')

const attributesXml = ({ attributes }: Style) =>
  [...attributes]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => ` ${name}="${value}"`)
    .join('')
const childrenXml = ({ children }: Style) =>
  [...children]
    .sort(([a], [b]) => a - b)
    .map(([, xml]) => xml)
    .join('')

const levelXml = (number: number, { paragraph, text }: Level) => {
  const run = `<a:defRPr${attributesXml(text)}>${childrenXml(text)}</a:defRPr>`
  const children = new Map(paragraph.children).set(TEXT, run)
  const inside = childrenXml({ ...paragraph, children })
  return `<a:lvl${number}pPr${attributesXml(paragraph)}>${inside}</a:lvl${number}pPr>`
}

const over = (below: Style, own: Style | undefined): Style => ({
  attributes: new Map([...below.attributes, ...(own?.attributes ?? [])]),
  children: new Map([...below.children, ...(own?.children ?? [])]),
})

function withMissing(
  own: Style | undefined,
  other: Style | undefined,
  order: readonly string[][],
): Style {
  const unsaid: Style = { attributes: new Map(), children: new Map() }
  for (const name of other?.attributes.keys() ?? [])
    if (UNSAID[name] !== undefined) unsaid.attributes.set(name, UNSAID[name])
  for (const group of other?.children.keys() ?? []) {
    const name = order[group]!.find((each) => UNSAID[each] !== undefined)
    if (name) unsaid.children.set(group, UNSAID[name]!)
  }
  return over(unsaid, own)
}

const defaultTextXml = (archive: PackageArchive) =>
  /<p:defaultTextStyle\b[^>]*>([\s\S]*?)<\/p:defaultTextStyle>/.exec(
    archive.readText(PRESENTATION) ?? '',
  )?.[1] ?? ''

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9]

/** Color and fonts that a shape takes from its style, and a table from its own, come before these. */
type Styled = { color?: boolean; fonts?: boolean; b?: boolean; i?: boolean }

function without({ paragraph, text }: Level, { color, fonts, b, i }: Styled): Level {
  const children = new Map(text.children)
  const attributes = new Map(text.attributes)
  if (color) children.delete(groupOf(IN_TEXT, 'a:solidFill'))
  if (fonts) for (const font of FONTS) children.delete(groupOf(IN_TEXT, font))
  if (b) attributes.delete('b')
  if (i) attributes.delete('i')
  return { paragraph, text: { attributes, children } }
}

const BUILT_IN: Styled = { color: true, fonts: true, b: true }

function saidByTable(archive: PackageArchive, id: string): Styled {
  const styles = archive.readText('ppt/tableStyles.xml') ?? ''
  const own = [...styles.matchAll(/<a:tblStyle\b[\s\S]*?<\/a:tblStyle>/g)].find(([xml]) =>
    xml.includes(`styleId="${id}"`),
  )
  if (!own) return BUILT_IN
  const text = own[0].match(/<a:tcTxStyle\b(?:[^>]*\/>|[\s\S]*?<\/a:tcTxStyle>)/g)?.join('') ?? ''
  return {
    color: /<a:\w+Clr\b/.test(text),
    fonts: /<a:(?:fontRef|font)\b/.test(text),
    b: /<a:tcTxStyle\b[^>]*\sb="/.test(text),
    i: /<a:tcTxStyle\b[^>]*\si="/.test(text),
  }
}

/** Text in a plain box or a cell looks as the presentation says, and a file has one presentation. */
export function defaultTextWriter(
  from: PackageArchive,
  into: PackageArchive,
  fitted: (xml: string) => string,
): ((xml: string) => string) | undefined {
  const other = levelsIn(defaultTextXml(into))
  const own = levelsIn(defaultTextXml(from))
  const said = (levels: Levels, beside: Levels) =>
    new Map(
      LEVELS.map((level) => {
        const [mine, theirs] = [levels.get(level), beside.get(level)]
        const size: Style = { attributes: new Map([['sz', UNSAID.sz!]]), children: new Map() }
        return [
          level,
          {
            paragraph: withMissing(mine?.paragraph, theirs?.paragraph, IN_A_LEVEL),
            text: over(size, withMissing(mine?.text, theirs?.text, IN_TEXT)),
          },
        ]
      }),
    )
  const listXml = (levels: Levels) =>
    LEVELS.map((level) => levelXml(level, levels.get(level)!)).join('')
  const wanted = fitted(listXml(said(own, other)))
  if (wanted === listXml(said(other, own))) return
  const levels = levelsIn(wanted)

  const written = (box: string, styled: Styled): string => {
    const used = new Set([
      1,
      ...[...box.matchAll(/<a:pPr\b[^>]*\slvl="(\d)"/g)].map(([, n]) => Number(n) + 1),
    ])
    const list = /<a:lstStyle\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:lstStyle>)/.exec(box)
    const mine = levelsIn(list?.[1] ?? '')
    const all = LEVELS.flatMap((number) => {
      const [level, own] = [levels.get(number)!, mine.get(number)]
      if (!used.has(number)) return own ? [levelXml(number, own)] : []
      const below = without(level, styled)
      const paragraph = over(below.paragraph, own?.paragraph)
      return [levelXml(number, { paragraph, text: over(below.text, own?.text) })]
    })
    const [general = ''] =
      /<a:defPPr\b(?:[^>]*\/>|[\s\S]*?<\/a:defPPr>)/.exec(list?.[1] ?? '') ?? []
    const xml = `<a:lstStyle>${general}${all.join('')}</a:lstStyle>`
    return list
      ? box.replace(list[0], () => xml)
      : box.replace(/<a:bodyPr\b(?:[^>]*\/>|[\s\S]*?<\/a:bodyPr>)/, (body) => body + xml)
  }

  const inCells = (table: string) => {
    const [, id] = /<a:tableStyleId>([^<]+)/.exec(table) ?? []
    const styled = id ? saidByTable(from, id) : {}
    return table.replace(/<a:txBody>[\s\S]*?<\/a:txBody>/g, (box) => written(box, styled))
  }
  const inBox = (shape: string) => {
    if (/<p:ph\b/.test(shape)) return shape
    const [, font, , inside] =
      /<a:fontRef\s+idx="(\w+)"\s*(\/>|>([\s\S]*?)<\/a:fontRef>)/.exec(shape) ?? []
    const styled = { color: !!inside?.trim(), fonts: !!font && font !== 'none' }
    return shape.replace(/<p:txBody>[\s\S]*?<\/p:txBody>/, (box) => written(box, styled))
  }
  return (xml) =>
    xml
      .replace(/<a:tbl>[\s\S]*?<\/a:tbl>/g, inCells)
      .replace(/<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>/g, inBox)
}
