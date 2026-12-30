import { tableLookOf } from '../../../../../packages/docx-engine/src/parse-props'
import { decodeXmlText } from '../../../../../packages/docx-engine/src/zotero-doc-props'
import { withLast, type First, type Second } from './files'
import { missingIn, putSlots, slotsOf, whatDiffers, type Kind, type Slots } from './slots'
import {
  all,
  attrsOf,
  child,
  childOr,
  childrenOf,
  flag,
  make,
  nameOf,
  parse,
  PARAGRAPH,
  putInOrder,
  remove,
  root,
  setAttribute,
  STYLE,
  TABLE,
  valueIn,
  visit,
  write,
  type XNode,
} from './xml'

const KINDS = ['w:pPr', 'w:rPr'] as const
type StyleKind = 'paragraph' | 'character' | 'table' | 'numbering'
type Style = { id: string; kind: StyleKind; name: string; node: XNode }
type Defaults = Record<Kind, Slots>

const NOT_LOOK =
  /^w:(?:rsid|uiPriority|unhideWhenUsed|semiHidden|qFormat|locked|link|next|aliases|autoRedefine|hidden)$/
const NOT_OF_LOOK = /^(?:w:rsid\w*|w:default|w:customStyle|w:styleId)$/

/** Word takes these for what a file does not say about its defaults. */
const SPACING =
  '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>'
const FONT =
  '<w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:cstheme="minorBidi"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault>'
const WITHOUT_STYLES = `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault>${SPACING}</w:docDefaults>`
const USUAL_TABLE =
  '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
const WITHOUT_PART = `<w:styles>${WITHOUT_STYLES}</w:styles>`

export function sayDefaults(styles: XNode): XNode {
  const holder = child(styles, 'w:docDefaults') ?? make('w:docDefaults', {}, [make('w:rPrDefault')])
  if (!child(styles, 'w:docDefaults')) childrenOf(styles).unshift(holder)
  if (!child(holder, 'w:rPrDefault')) childrenOf(holder).unshift(...parse(FONT))
  if (!child(holder, 'w:pPrDefault')) childrenOf(holder).push(...parse(SPACING))
  return styles
}

const isOn = (value: string | undefined) => /^(?:1|true|on)$/.test(value ?? '')

/** Word and GenOffice take these for the default where no style says that it is. */
const isNormal = ({ id, name, kind }: Style) =>
  kind === 'paragraph' && (/^normal$/i.test(name) || id === 'Normal')

class Styles {
  readonly all: Style[]
  readonly byId: Map<string, Style>
  readonly defaults: Defaults
  constructor(styles: XNode) {
    this.all = childrenOf(styles)
      .filter((node) => nameOf(node) === 'w:style' && attrsOf(node)['w:styleId'] !== undefined)
      .map((node) => ({
        id: attrsOf(node)['w:styleId']!,
        kind: (attrsOf(node)['w:type'] ?? 'paragraph') as StyleKind,
        name: valueIn(node, 'w:name') ?? attrsOf(node)['w:styleId']!,
        node,
      }))
    this.byId = new Map(this.all.map((style) => [style.id, style]))
    const holder = child(styles, 'w:docDefaults')
    const defaultsOf = (kind: Kind) => slotsOf(kind, child(child(holder, `${kind}Default`), kind))
    this.defaults = { 'w:pPr': defaultsOf('w:pPr'), 'w:rPr': defaultsOf('w:rPr') }
  }
  usual = (kind: StyleKind) =>
    this.all.findLast(({ node, kind: own }) => own === kind && isOn(attrsOf(node)['w:default'])) ??
    this.all.find((style) => style.kind === kind && isNormal(style))
  baseOf = ({ node, kind }: Style): Style | undefined => {
    const base = this.byId.get(valueIn(node, 'w:basedOn') ?? '')
    return base?.kind === kind ? base : undefined
  }
  line(id: string | undefined): Style[] {
    const line: Style[] = []
    for (
      let style = this.byId.get(id ?? '');
      style && !line.includes(style);
      style = this.baseOf(style)
    )
      line.unshift(style)
    return line
  }
  given(id: string | undefined, kind: Kind): Slots {
    const key = `${kind} ${id}`
    const known = this.known.get(key)
    if (known) return known
    const slots = new Map(
      this.line(id).flatMap(({ node }) => [...slotsOf(kind, child(node, kind))]),
    )
    this.known.set(key, slots)
    return slots
  }
  private readonly known = new Map<string, Slots>()
}

export const stylesOf = (file: First | Second) =>
  new Styles(sayDefaults(root(parse(file.textOf('styles') || WITHOUT_PART))))

function lookOf({ node }: Style): string {
  const own = structuredClone(node)
  visit([own], (each) => {
    const attributes = attrsOf(each)
    each[':@'] = Object.fromEntries(
      Object.entries(attributes)
        .filter(([name]) => !NOT_OF_LOOK.test(name))
        .toSorted(([a], [b]) => (a < b ? -1 : 1)),
    )
    const inside = childrenOf(each)
    const kept = inside.filter((one) => !NOT_LOOK.test(nameOf(one) ?? '') && !('#text' in one))
    inside.splice(0, inside.length, ...kept)
  })
  return write([own])
}

function othersOf(ours: Styles, theirs: Styles, defaultsDiffer: boolean): Set<string> {
  const isOther = (style: Style): boolean => {
    const here = ours.byId.get(style.id)
    const isRoot = style.kind === 'paragraph' && !theirs.baseOf(style)
    const isList = style.kind === 'numbering' && style !== theirs.usual('numbering')
    return (
      here?.kind !== style.kind ||
      isList ||
      (defaultsDiffer && isRoot) ||
      !!child(child(style.node, 'w:pPr'), 'w:numPr') ||
      lookOf(here) !== lookOf(style)
    )
  }
  const others = new Set(theirs.all.filter(isOther).map(({ id }) => id))
  for (let before = -1; before !== others.size;) {
    before = others.size
    for (const style of theirs.all)
      if (
        others.has(theirs.baseOf(style)?.id ?? '') ||
        others.has(valueIn(style.node, 'w:link') ?? '')
      )
        others.add(style.id)
  }
  return others
}

type JoinedStyles = {
  ids: ReadonlyMap<string, string>
  names: ReadonlyMap<string, string>
  added: XNode[]
}

const PARAGRAPH_STYLE = 'Normal'
const HEADING = /^heading\s*([1-9])$/i
const inFull = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

/** GenOffice knows an entry of a table of contents by the id "TOC1" or "TOC 1" of its style. */
function entryIds(id: string, name: string): string[] {
  const [, level] = /^toc ?([1-9])$/i.exec(id) ?? /^toc ?([1-9])$/i.exec(name) ?? []
  return level ? [`TOC${level}`, `TOC ${level}`] : []
}

export function joinStyles(first: First, second: Second): JoinedStyles {
  if (first.part('styles') === undefined)
    first.change(first.ensure('styles', second, 'w:styles'), (xml) =>
      withLast(xml, 'w:styles', WITHOUT_STYLES),
    )
  const said = stylesOf(first)
  if (!said.usual('paragraph'))
    first.change(first.part('styles')!, (xml) => withLast(xml, 'w:styles', write([usualOf(said)])))
  const ours = stylesOf(first)
  const tree = second.treeOf('styles')
  const given = tree ? sayDefaults(root(tree)) : root(parse(WITHOUT_PART))
  if (!new Styles(given).usual('paragraph')) childrenOf(given).push(usualOf(new Styles(given)))
  const usualTable = ours.usual('table')
  if (usualTable && !new Styles(given).usual('table') && !isUsualTable(usualTable))
    childrenOf(given).push(...parse(USUAL_TABLE))
  const theirs = new Styles(given)
  const differs: Defaults = {
    'w:pPr': whatDiffers(ours.defaults['w:pPr'], theirs.defaults['w:pPr']),
    'w:rPr': whatDiffers(ours.defaults['w:rPr'], theirs.defaults['w:rPr']),
  }
  const defaultsDiffer = KINDS.some((kind) => differs[kind].size > 0)
  const others = othersOf(ours, theirs, defaultsDiffer)

  const ids = new Map<string, string>()
  const names = new Map<string, string>()
  const nameNow = new Map<string, string>()
  const takenIds = new Set([...ours.byId.keys()].map((id) => id.toLowerCase()))
  const takenNames = new Set(ours.all.map(({ name }) => name.toLowerCase()))
  const free = (wanted: string, taken: Set<string>, numbered: (number: number) => string) => {
    let name = wanted
    for (let number = 2; taken.has(name.toLowerCase()); number++) name = numbered(number)
    taken.add(name.toLowerCase())
    return name
  }
  for (const { id, name } of theirs.all) {
    if (!others.has(id)) {
      ids.set(id, id)
      continue
    }
    const known = entryIds(id, name).find((each) => !takenIds.has(each.toLowerCase()))
    ids.set(
      id,
      free(known ?? id, takenIds, (number) => `${id}_${number}`),
    )
    const now = free(name, takenNames, (number) => `${inFull(name)} (${number})`)
    if (now === name) continue
    names.set(decodeXmlText(name), decodeXmlText(now))
    nameNow.set(id, now)
  }

  for (const [id, now] of nameNow) if (!names.has(id)) names.set(id, decodeXmlText(now))

  if (defaultsDiffer) settleTables(second, theirs, differs)
  const unstyled = {
    paragraph: othersId(ours, theirs, others, 'paragraph'),
    table: othersId(ours, theirs, others, 'table'),
  }
  const added = theirs.all
    .filter(({ id }) => others.has(id))
    .map((style) => asAdded(style, theirs, { ids, nameNow, differs }))
  for (const story of second.stories) useStyles(second.tree(story), theirs, ids, unstyled)
  return { ids, names, added }
}

const isUsualTable = (style: Style) => {
  const [usual] = new Styles(root(parse(`<w:styles>${USUAL_TABLE}</w:styles>`))).all
  return lookOf(style) === lookOf(usual!)
}

const othersId = (ours: Styles, theirs: Styles, others: ReadonlySet<string>, kind: StyleKind) => {
  const id = theirs.usual(kind)?.id
  return id !== undefined && (others.has(id) || ours.usual(kind)?.id !== id) ? id : undefined
}

/** Text without a style has the one that is the default, and Word knows it by its name. */
function usualOf({ byId }: Styles): XNode {
  let id = PARAGRAPH_STYLE
  while (byId.has(id)) id += '_'
  return make('w:style', { 'w:type': 'paragraph', 'w:default': '1', 'w:styleId': id }, [
    flag('w:name', PARAGRAPH_STYLE),
  ])
}

function asAdded(
  style: Style,
  theirs: Styles,
  {
    ids,
    nameNow,
    differs,
  }: { ids: JoinedStyles['ids']; nameNow: ReadonlyMap<string, string>; differs: Defaults },
): XNode {
  const node = structuredClone(style.node)
  setAttribute(node, 'w:styleId', ids.get(style.id)!)
  setAttribute(node, 'w:default', undefined)
  const name = nameNow.get(style.id)
  if (name !== undefined) {
    setAttribute(node, 'w:customStyle', '1')
    setAttribute(childOr(node, 'w:name', STYLE), 'w:val', name)
    const level = style.kind === 'paragraph' && HEADING.exec(style.name)?.[1]
    if (level && !child(child(node, 'w:pPr'), 'w:outlineLvl'))
      putInOrder(
        childOr(node, 'w:pPr', STYLE),
        flag('w:outlineLvl', `${Number(level) - 1}`),
        PARAGRAPH,
      )
  }
  for (const each of childrenOf(node).slice()) {
    const element = nameOf(each)
    if (element === 'w:aliases') remove(childrenOf(node), each)
    if (!/^w:(?:basedOn|link|next)$/.test(element ?? '')) continue
    const now = ids.get(valueIn(node, element!) ?? '')
    if (now === undefined) remove(childrenOf(node), each)
    else setAttribute(each, 'w:val', now)
  }
  if (style.kind === 'paragraph' && !theirs.baseOf(style))
    for (const kind of KINDS) {
      const own = slotsOf(kind, child(node, kind))
      const missing = missingIn(own, differs[kind])
      if (missing.size) putSlots(kind, childOr(node, kind, STYLE), missing)
    }
  return node
}

const STYLED: Readonly<Record<string, StyleKind>> = {
  'w:pStyle': 'paragraph',
  'w:rStyle': 'character',
  'w:tblStyle': 'table',
}

function useStyles(
  tree: XNode[],
  theirs: Styles,
  ids: ReadonlyMap<string, string>,
  unstyled: { paragraph?: string; table?: string },
): void {
  visit(tree, (node, name, among) => {
    const kind = STYLED[name]
    if (kind) {
      const id = attrsOf(node)['w:val'] ?? ''
      const now = theirs.byId.get(id)?.kind === kind ? ids.get(id) : undefined
      if (now !== undefined) setAttribute(node, 'w:val', now)
      else remove(among, node)
    }
  })
  const say = (holder: XNode, name: string, order: readonly string[], id: string | undefined) => {
    if (id !== undefined && !child(holder, name))
      putInOrder(holder, flag(name, ids.get(id)!), order)
  }
  if (unstyled.paragraph !== undefined)
    for (const paragraph of all(tree, 'w:p'))
      say(propertiesOf(paragraph, 'w:pPr'), 'w:pStyle', PARAGRAPH, unstyled.paragraph)
  if (unstyled.table !== undefined)
    for (const table of all(tree, 'w:tbl'))
      say(propertiesOf(table, 'w:tblPr'), 'w:tblStyle', TABLE, unstyled.table)
}

/** The properties of a paragraph, a run or a table stand first in it. */
export function propertiesOf(holder: XNode, name: string): XNode {
  const known = child(holder, name)
  if (known) return known
  const made = make(name)
  childrenOf(holder).unshift(made)
  return made
}

/**
 * The defaults of a file are weaker than the style of a table, and a paragraph style is stronger.
 * What moves from the defaults into a paragraph style would win over the table style, so the text
 * of such a table says for itself what the table style gives it.
 */
function settleTables(second: Second, theirs: Styles, differs: Defaults): void {
  for (const story of second.stories)
    for (const table of all(second.tree(story), 'w:tbl')) {
      const id = valueIn(child(table, 'w:tblPr'), 'w:tblStyle')
      const style = theirs.byId.get(id ?? '')?.id ?? theirs.usual('table')?.id
      const looks = tableLooks(theirs, style, differs)
      if (!looks) continue
      eachCell(table, theirs.line(style), (cell, conditions) => {
        const given: Defaults = { 'w:pPr': new Map(), 'w:rPr': new Map() }
        for (const [condition, look] of looks)
          if (condition === 'wholeTable' || conditions.has(condition))
            for (const kind of KINDS)
              for (const [key, slot] of look[kind]) given[kind].set(key, slot)
        for (const paragraph of paragraphsIn(cell)) settleParagraph(paragraph, theirs, given)
      })
    }
}

const FROM_WEAK_TO_STRONG = [
  'wholeTable',
  'band1Vert',
  'band2Vert',
  'band1Horz',
  'band2Horz',
  'firstCol',
  'lastCol',
  'firstRow',
  'lastRow',
  'neCell',
  'nwCell',
  'seCell',
  'swCell',
] as const
type Condition = (typeof FROM_WEAK_TO_STRONG)[number]

function tableLooks(theirs: Styles, id: string | undefined, differs: Defaults) {
  const looks = new Map<Condition, Defaults>(
    FROM_WEAK_TO_STRONG.map((condition) => [condition, { 'w:pPr': new Map(), 'w:rPr': new Map() }]),
  )
  let some = false
  const add = (condition: Condition, holder: XNode) => {
    for (const kind of KINDS)
      for (const [key, slot] of slotsOf(kind, child(holder, kind)))
        if (differs[kind].has(key)) {
          looks.get(condition)?.[kind].set(key, slot)
          some = true
        }
  }
  for (const { node } of theirs.line(id)) {
    add('wholeTable', node)
    for (const each of childrenOf(node))
      if (nameOf(each) === 'w:tblStylePr') add(attrsOf(each)['w:type'] as Condition, each)
  }
  return some ? looks : undefined
}

const inWrappers = (holder: XNode, name: string): XNode[] =>
  childrenOf(holder).flatMap((each) => {
    const own = nameOf(each)
    if (own === name) return [each]
    return own === 'w:sdt' || own === 'w:sdtContent' || own === 'w:customXml'
      ? inWrappers(each, name)
      : []
  })
const paragraphsIn = (cell: XNode) => inWrappers(cell, 'w:p')

function eachCell(
  table: XNode,
  line: readonly Style[],
  see: (cell: XNode, conditions: Set<Condition>) => void,
): void {
  const properties = child(table, 'w:tblPr')
  const look = tableLookOf(properties)
  const size = (name: string) => {
    const said = [properties, ...line.toReversed().map(({ node }) => child(node, 'w:tblPr'))]
    const [own] = said.flatMap((each) => valueIn(each, name) ?? [])
    return Math.max(1, Number(own) || 1)
  }
  const [rowBand, columnBand] = [size('w:tblStyleRowBandSize'), size('w:tblStyleColBandSize')]
  const rows = inWrappers(table, 'w:tr')
  rows.forEach((row, at) => {
    const cells = inWrappers(row, 'w:tc')
    let column = 0
    cells.forEach((cell, index) => {
      const conditions = new Set<Condition>()
      const first = { row: at === 0 && look.firstRow, column: index === 0 && look.firstColumn }
      const last = {
        row: at === rows.length - 1 && look.lastRow,
        column: index === cells.length - 1 && look.lastColumn,
      }
      const band = (at: number, size: number) => Math.floor(at / size) % 2 === 0
      if (look.bandedColumns && !first.column && !last.column)
        conditions.add(band(column - +look.firstColumn, columnBand) ? 'band1Vert' : 'band2Vert')
      if (look.bandedRows && !first.row && !last.row)
        conditions.add(band(at - +look.firstRow, rowBand) ? 'band1Horz' : 'band2Horz')
      if (first.column) conditions.add('firstCol')
      if (last.column) conditions.add('lastCol')
      if (first.row) conditions.add('firstRow')
      if (last.row) conditions.add('lastRow')
      if (first.row && last.column) conditions.add('neCell')
      if (first.row && first.column) conditions.add('nwCell')
      if (last.row && last.column) conditions.add('seCell')
      if (last.row && first.column) conditions.add('swCell')
      column += Math.max(1, Number(valueIn(child(cell, 'w:tcPr'), 'w:gridSpan')) || 1)
      see(cell, conditions)
    })
  })
}

function settleParagraph(paragraph: XNode, theirs: Styles, given: Defaults): void {
  const own = child(paragraph, 'w:pPr')
  const said = valueIn(own, 'w:pStyle')
  const style = theirs.byId.get(said ?? '')?.id ?? theirs.usual('paragraph')?.id
  const settle = (kind: Kind, strong: Slots, holder: XNode) => {
    const missing = missingIn(
      new Map([...strong, ...slotsOf(kind, child(holder, kind))]),
      given[kind],
    )
    if (missing.size) putSlots(kind, propertiesOf(holder, kind), missing)
  }
  settle('w:pPr', theirs.given(style, 'w:pPr'), paragraph)
  if (!given['w:rPr'].size) return
  const inParagraph = theirs.given(style, 'w:rPr')
  const mark = missingIn(
    new Map([...inParagraph, ...slotsOf('w:rPr', child(own, 'w:rPr'))]),
    given['w:rPr'],
  )
  if (mark.size)
    putSlots('w:rPr', childOr(propertiesOf(paragraph, 'w:pPr'), 'w:rPr', PARAGRAPH), mark)
  visit(childrenOf(paragraph), (run, name) => {
    if (name === 'w:txbxContent' || name === 'w:pPr') return false
    if (name !== 'w:r') return
    const named = theirs.given(valueIn(child(run, 'w:rPr'), 'w:rStyle'), 'w:rPr')
    settle('w:rPr', new Map([...inParagraph, ...named]), run)
  })
}
