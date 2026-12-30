import { BUILT_IN_FORMATS } from '@genoffice/xlsx-gateway/gateway/xlsx-chart-cache'
import { escapeXmlAttr } from '../../../../../packages/pptx-engine/src/xml-utils'
import { CannotAppend } from '../../append/refusal'
import {
  all,
  attrsOf,
  child,
  childOr,
  childrenOf,
  make,
  nameOf,
  parse,
  remove,
  root,
  setAttribute,
  visit,
  write,
  type XNode,
} from '../../append/xml'
import { decoded } from '../package'
import { digitWidth, type Looks } from './looks'
import { builtInStyle } from './table-styles'
import { rewritten } from './tags'

const LISTS = [
  'numFmts',
  'fonts',
  'fills',
  'borders',
  'cellStyleXfs',
  'cellXfs',
  'cellStyles',
  'dxfs',
  'tableStyles',
  'colors',
  'extLst',
]
const MOST_FORMATS = 64_000
const GENERAL = 'General'
/** Excel counts from 0 in a list that is not there as well. */
const USUAL_ENTRY: Readonly<Record<string, string>> = {
  fonts: '<font><sz val="11"/><name val="Calibri"/></font>',
  fills: '<fill><patternFill patternType="none"/></fill>',
  borders: '<border><left/><right/><top/><bottom/><diagonal/></border>',
  cellStyleXfs: '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>',
}
const usualEntry = (name: string) => root(parse(USUAL_ENTRY[name]!))
const FIRST_OWN_NUMBER_FORMAT = 164

export type JoinedStyles = {
  write(): string
  look: number
  font: number
  dxf: number
  numberFormat(id: string): string
  cellStyle(name: string): string
  tableStyle(name: string): string
  isOtherUsual: boolean
  isOtherUsualFont: boolean
  digits: { ours: number; theirs: number }
}

const amount = (node: XNode | undefined) => (node ? childrenOf(node).length : 0)
const numberIn = (node: XNode | undefined, name: string) => Number(attrsOf(node ?? {})[name] ?? 0)
const add = (node: XNode, name: string, by: number) =>
  setAttribute(node, name, `${numberIn(node, name) + by}`)

const prefixesIn = (xml: string) =>
  new Map(
    [...(/<styleSheet\b[^>]*>/.exec(xml)?.[0] ?? '').matchAll(/\sxmlns:([\w.-]+)="[^"]*"/g)].map(
      ([declared, prefix]) => [prefix!, declared],
    ),
  )
/** What newer programs note beside a format has names of its own, which the first file may not know. */
function withoutNotes(node: XNode): XNode {
  visit([node], (each) => {
    for (const name of Object.keys(attrsOf(each)))
      if (/^(?!xml:|xmlns)[\w.-]+:/.test(name)) setAttribute(each, name, undefined)
  })
  return node
}

export function joinStyles(ours: string, theirs: string, looks: Looks): JoinedStyles {
  const [ourTree, tree] = [parse(ours), parse(rewritten(theirs, looks.plainColors))]
  const [own, second] = [root(ourTree), root(tree)]
  const listOf = (name: string) => childOr(own, name, LISTS)
  const from = (name: string) => {
    const entries = childrenOf(child(second, name) ?? {}).map(withoutNotes)
    return !entries.length && USUAL_ENTRY[name] ? [usualEntry(name)] : entries
  }
  const digits = { ours: digitsOf(own), theirs: digitsOf(second) }
  for (const font of all(tree, 'font')) looks.plainFont(font)
  const usual = [usualLook(own), usualLook(second)] as const

  const formats = listOf('numFmts')
  const numbers = new Map(
    childrenOf(formats).map((each) => [attrsOf(each).formatCode!, attrsOf(each).numFmtId!]),
  )
  let last = Math.max(
    FIRST_OWN_NUMBER_FORMAT - 1,
    ...childrenOf(formats).map((each) => numberIn(each, 'numFmtId')),
  )
  const numberFor = (code: string) => {
    const known = numbers.get(code)
    if (known !== undefined) return known
    const next = `${++last}`
    numbers.set(code, next)
    childrenOf(formats).push(make('numFmt', { numFmtId: next, formatCode: code }))
    return next
  }
  const numberFormats = new Map(
    from('numFmts').map((each) => [attrsOf(each).numFmtId!, numberFor(attrsOf(each).formatCode!)]),
  )
  const ownFormats = new Set(childrenOf(formats).map((each) => attrsOf(each).numFmtId!))
  const numberFormat = (id: string): string => {
    const known = numberFormats.get(id)
    if (known !== undefined || !ownFormats.has(id)) return known ?? id
    const code = id === '0' ? GENERAL : BUILT_IN_FORMATS[Number(id)]
    if (code === undefined)
      throw new CannotAppend(
        `it has the number format ${id} without saying what it is, and the first file has another one of that number.`,
      )
    const next = numberFor(escapeXmlAttr(code))
    numberFormats.set(id, next)
    return next
  }
  const renumber = (node: XNode) => {
    const { numFmtId } = attrsOf(node)
    if (numFmtId !== undefined) setAttribute(node, 'numFmtId', numberFormat(numFmtId))
  }

  const append = (name: string, change: (entry: XNode) => void = () => {}): number => {
    const entries = from(name)
    if (!entries.length) return amount(child(own, name))
    const list = listOf(name)
    const start = amount(list)
    for (const entry of entries) visit([entry], (each) => void change(each))
    for (const entry of entries) childrenOf(list).push(entry)
    return start
  }
  const [font, fill, border] = ['fonts', 'fills', 'borders'].map((name) => append(name)) as [
    number,
    number,
    number,
  ]
  const follow = (node: XNode) => {
    if (nameOf(node) !== 'xf') return
    add(node, 'fontId', font)
    add(node, 'fillId', fill)
    add(node, 'borderId', border)
    renumber(node)
  }
  const hasStyles = amount(child(second, 'cellStyleXfs')) > 0
  const ourStyles = childrenOf(listOf('cellStyleXfs'))
  if (!ourStyles.length) ourStyles.push(usualEntry('cellStyleXfs'))
  const styleLook = append('cellStyleXfs', follow)
  const look = append('cellXfs', (node) => {
    follow(node)
    if (nameOf(node) !== 'xf') return
    if (hasStyles) add(node, 'xfId', styleLook)
    else setAttribute(node, 'xfId', `${styleLook}`)
  })
  if (amount(child(own, 'cellXfs')) > MOST_FORMATS)
    throw new CannotAppend(
      `together the files have ${amount(child(own, 'cellXfs'))} formats of cells, and Excel takes ${MOST_FORMATS}.`,
    )

  const cellStyles = new Map<string, string>()
  if (hasStyles) {
    const known = childrenOf(child(own, 'cellStyles') ?? {})
    const taken = new Set(known.map((style) => decoded(attrsOf(style).name!).toLowerCase()))
    const builtIn = new Set(known.map(builtInOf))
    append('cellStyles', (style) => {
      if (nameOf(style) !== 'cellStyle') return
      const name = decoded(attrsOf(style).name!)
      const free = freeName(name, taken)
      cellStyles.set(name, free)
      if (free !== name || builtIn.has(builtInOf(style)))
        for (const each of ['builtinId', 'iLevel', 'customBuiltin'])
          setAttribute(style, each, undefined)
      setAttribute(style, 'name', escapeXmlAttr(free))
      add(style, 'xfId', styleLook)
    })
  }
  const dxf = append('dxfs', (node) => {
    if (nameOf(node) === 'numFmt' && numberIn(node, 'numFmtId') >= FIRST_OWN_NUMBER_FORMAT)
      setAttribute(node, 'numFmtId', numberFor(attrsOf(node).formatCode!))
  })

  const tableNames = new Set(
    childrenOf(child(own, 'tableStyles') ?? {}).map((style) =>
      decoded(attrsOf(style).name!).toLowerCase(),
    ),
  )
  const tableStyles = new Map<string, string>()
  append('tableStyles', (node) => {
    if (nameOf(node) === 'tableStyleElement' && attrsOf(node).dxfId !== undefined)
      add(node, 'dxfId', dxf)
    if (nameOf(node) !== 'tableStyle') return
    const name = decoded(attrsOf(node).name!)
    tableStyles.set(name, freeName(name, tableNames))
    setAttribute(node, 'name', escapeXmlAttr(tableStyles.get(name)!))
  })
  const tableStyle = (name: string): string => {
    const known = tableStyles.get(name)
    const built = known === undefined && looks.colorOf && builtInStyle(name, looks.colorOf)
    if (!built) return known ?? name
    const copy = freeName(name.replace('TableStyle', ''), tableNames)
    const dxfs = listOf('dxfs')
    const elements = built.map(({ element, format }) => {
      childrenOf(dxfs).push(root(parse(`<dxf>${format}</dxf>`)))
      return make('tableStyleElement', { type: element, dxfId: `${amount(dxfs) - 1}` })
    })
    childrenOf(listOf('tableStyles')).push(
      make('tableStyle', { name: copy, pivot: '0', count: `${elements.length}` }, elements),
    )
    tableStyles.set(name, copy)
    return copy
  }

  return {
    write() {
      for (const list of childrenOf(own)) {
        const name = nameOf(list)!
        if (!LISTS.includes(name) || name === 'colors' || name === 'extLst') continue
        setAttribute(list, 'count', `${amount(list)}`)
        for (const each of Object.keys(attrsOf(list)))
          if (each.endsWith(':knownFonts')) setAttribute(list, each, undefined)
      }
      if (!amount(formats)) remove(childrenOf(own), formats)
      return withPrefixes(write(ourTree), prefixesIn(ours), prefixesIn(theirs))
    },
    look,
    font,
    dxf,
    numberFormat,
    cellStyle: (name) => cellStyles.get(name) ?? name,
    tableStyle,
    isOtherUsual: usual[0].look !== usual[1].look,
    isOtherUsualFont: usual[0].font !== usual[1].font,
    digits,
  }
}

const builtInOf = (style: XNode) => {
  const { builtinId, iLevel = '' } = attrsOf(style)
  return builtinId === undefined ? undefined : `${builtinId} ${iLevel}`
}

function freeName(name: string, taken: Set<string>): string {
  let own = name
  for (let number = 2; taken.has(own.toLowerCase()); number++) own = `${name} ${number}`
  taken.add(own.toLowerCase())
  return own
}

function usualLook(sheet: XNode): { look: string; font: string } {
  const [xf] = childrenOf(child(sheet, 'cellXfs') ?? {})
  const entry = (list: string, id: string) => {
    const found = childrenOf(child(sheet, list) ?? {})[numberIn(xf, id)]
    return found ? write([withoutNotes(structuredClone(found))]) : ''
  }
  const font = entry('fonts', 'fontId')
  const [found] = font ? parse(font) : []
  const face = ['name', 'sz'].map((name) => attrsOf(child(found, name) ?? {}).val).join(' ')
  const format = numberIn(xf, 'numFmtId')
  const code = childrenOf(child(sheet, 'numFmts') ?? {}).find(
    (each) => numberIn(each, 'numFmtId') === format,
  )
  const look = [
    font,
    entry('fills', 'fillId'),
    entry('borders', 'borderId'),
    code ? attrsOf(code).formatCode : format,
    write(childrenOf(xf ?? {})),
    write(childrenOf(childrenOf(child(sheet, 'cellStyleXfs') ?? {})[numberIn(xf, 'xfId')] ?? {})),
  ]
  return { look: look.join('|'), font: face }
}

function digitsOf(sheet: XNode): number {
  const normal = childrenOf(child(sheet, 'cellStyles') ?? {}).find(
    (style) => attrsOf(style).builtinId === '0',
  )
  const looks = childrenOf(child(sheet, 'cellStyleXfs') ?? child(sheet, 'cellXfs') ?? {})
  const font = childrenOf(child(sheet, 'fonts') ?? {})[
    numberIn(looks[numberIn(normal, 'xfId')], 'fontId')
  ]
  const size = attrsOf(child(font, 'sz') ?? {}).val
  return digitWidth(attrsOf(child(font, 'name') ?? {}).val, size ? Number(size) : undefined)
}

function withPrefixes(
  xml: string,
  ours: ReadonlyMap<string, string>,
  theirs: ReadonlyMap<string, string>,
): string {
  const missing = [...theirs].flatMap(([prefix, declared]) =>
    !ours.has(prefix) && new RegExp(`<${prefix}:`).test(xml) ? [declared] : [],
  )
  return xml.replace(/<styleSheet\b/, (tag) => tag + missing.join(''))
}
