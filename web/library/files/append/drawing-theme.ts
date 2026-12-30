import { themedRFonts } from '../../../../packages/docx-engine/src/parse-props'
import { resolveThemeColor } from '../../../../packages/docx-engine/src/theme'
import type { ThemeColors, ThemeFonts } from '../../../../packages/docx-engine/src/types'
import { applyColorMods } from '../../../../packages/pptx-engine/src/color'
import { writeChartColors } from './chart-colors'
import {
  all,
  attrsOf,
  child,
  childrenOf,
  FILL,
  make,
  nameOf,
  parse,
  remove,
  root,
  setAttribute,
  visit,
  type XNode,
} from './xml'

export type Theme = { fonts: ThemeFonts; colors: ThemeColors; format: string }

const IN_DRAWING: Readonly<Record<string, string>> = {
  tx1: 'text1',
  bg1: 'background1',
  tx2: 'text2',
  bg2: 'background2',
  dk1: 'dark1',
  lt1: 'light1',
  dk2: 'dark2',
  lt2: 'light2',
  hlink: 'hyperlink',
  folHlink: 'followedHyperlink',
}
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const FACES: Readonly<Record<string, (fonts: ThemeFonts) => string | undefined>> = {
  '+mj-lt': ({ major }) => major,
  '+mn-lt': ({ minor }) => minor,
  '+mj-ea': (fonts) => themedRFonts({ 'w:eastAsiaTheme': 'majorEastAsia' }, fonts).eastAsia,
  '+mn-ea': (fonts) => themedRFonts({ 'w:eastAsiaTheme': 'minorEastAsia' }, fonts).eastAsia,
  '+mj-cs': (fonts) => themedRFonts({ 'w:cstheme': 'majorBidi' }, fonts).cs,
  '+mn-cs': (fonts) => themedRFonts({ 'w:cstheme': 'minorBidi' }, fonts).cs,
}

/** GenOffice works these out for a color of the theme only. */
const CHANGES_COLOR = /^a:(?:lumMod|lumOff|shade|tint|hueOff|satOff|satMod)$/
const asRead = (nodes: readonly XNode[]) =>
  Object.fromEntries(
    [...Map.groupBy(nodes, (node) => nameOf(node)!)].map(([name, all]) => [
      name,
      all.map((node) => ({ '@_val': attrsOf(node).val })),
    ]),
  )

export function drawnPlainly(theirs: Theme, ours?: Theme): (tree: XNode[]) => void {
  const { fonts, colors } = theirs
  const formats = ours?.format === theirs.format ? undefined : formatsOf(theirs.format)
  const plainDrawn = (node: XNode, name: string) => {
    const [prefix, attribute] = name.startsWith('w14:') ? ['w14:', 'w14:val'] : ['a:', 'val']
    const said = attrsOf(node)[attribute] ?? ''
    let value = resolveThemeColor(IN_DRAWING[said] ?? said, colors)
    if (!value) return
    const changes = childrenOf(node).filter((each) => CHANGES_COLOR.test(nameOf(each) ?? ''))
    if (changes.length) {
      value = applyColorMods(`#${value}`, asRead(changes)).slice(1)
      for (const each of changes) remove(childrenOf(node), each)
    }
    node[`${prefix}srgbClr`] = childrenOf(node)
    delete node[name]
    setAttribute(node, attribute, value)
  }

  return (tree) => {
    writeChartColors(tree, colors)
    if (formats) writeFormats(tree, formats)
    writeMinorFont(tree, fonts)
    for (const space of all(tree, 'c:chartSpace', 'cx:chartSpace'))
      if (attrsOf(space)['xmlns:a'] === undefined) setAttribute(space, 'xmlns:a', DRAWING)
    visit(tree, (node, name) => {
      if (name === 'a:schemeClr' || name === 'w14:schemeClr') plainDrawn(node, name)
      else if (/^a:(?:latin|ea|cs|sym)$/.test(name)) {
        const face = FACES[attrsOf(node).typeface ?? '']?.(fonts)
        if (face !== undefined) setAttribute(node, 'typeface', face)
      }
    })
  }
}

const AFTER_LATIN = /^a:(?:ea|cs|sym|hlink\w+|rtl|extLst)$/
function withLatin(properties: XNode, typeface: string): void {
  if (child(properties, 'a:latin')) return
  const inside = childrenOf(properties)
  const next = inside.findIndex((each) => AFTER_LATIN.test(nameOf(each) ?? ''))
  inside.splice(next < 0 ? inside.length : next, 0, make('a:latin', { typeface }))
}

/** The text of a chart and of a diagram is in a font of the theme without naming one. */
function writeMinorFont(tree: XNode[], fonts: ThemeFonts): void {
  const space = tree.find((node) => nameOf(node) === 'c:chartSpace')
  if (space) {
    const after = /^c:(?:externalData|printSettings|userShapes|extLst)$/
    const inside = childrenOf(space)
    const next = inside.findIndex((each) => after.test(nameOf(each) ?? ''))
    if (!child(space, 'c:txPr'))
      inside.splice(
        next < 0 ? inside.length : next,
        0,
        make('c:txPr', {}, [
          make('a:bodyPr'),
          make('a:lstStyle'),
          make('a:p', {}, [
            make('a:pPr', {}, [make('a:defRPr')]),
            make('a:endParaRPr', { lang: 'en-US' }),
          ]),
        ]),
      )
    for (const paragraph of all([child(space, 'c:txPr')!], 'a:p')) {
      if (!child(paragraph, 'a:pPr')) childrenOf(paragraph).unshift(make('a:pPr'))
      const properties = child(paragraph, 'a:pPr')!
      if (!child(properties, 'a:defRPr')) childrenOf(properties).push(make('a:defRPr'))
      withLatin(child(properties, 'a:defRPr')!, '+mn-lt')
    }
  }
  visit(tree, (shape, name) => {
    if (!/^\w+:sp$/.test(name)) return
    const style = childrenOf(shape).find((each) => /^\w+:style$/.test(nameOf(each) ?? ''))
    const index = attrsOf(child(style, 'a:fontRef') ?? {}).idx
    if (index !== 'minor' && index !== 'major') return
    for (const run of all([shape], 'a:r', 'a:fld'))
      if (!child(run, 'a:rPr')) childrenOf(run).unshift(make('a:rPr'))
    for (const run of all([shape], 'a:rPr', 'a:endParaRPr'))
      withLatin(run, index === 'minor' ? fonts.minor : fonts.major)
  })
}

type Formats = { lines: XNode[]; fills: XNode[]; backgrounds: XNode[]; effects: XNode[] }
function formatsOf(xml: string): Formats | undefined {
  if (!xml) return
  const scheme = root(parse(xml))
  const list = (name: string) => childrenOf(child(scheme, name) ?? {})
  return {
    lines: list('a:lnStyleLst'),
    fills: list('a:fillStyleLst'),
    backgrounds: list('a:bgFillStyleLst'),
    effects: list('a:effectStyleLst'),
  }
}

const EFFECT = /^a:(?:effectLst|effectDag)$/
const GEOMETRY = /^a:(?:xfrm|custGeom|prstGeom)$/

/** A shape names a line, a fill and an effect of the theme by number. */
function writeFormats(tree: XNode[], { lines, fills, backgrounds, effects }: Formats): void {
  visit(tree, (shape) => {
    const inside = childrenOf(shape)
    const style = inside.find((each) => /^\w+:style$/.test(nameOf(each) ?? ''))
    const look = inside.find((each) => /^\w+:spPr$/.test(nameOf(each) ?? ''))
    if (!style || !look || !child(style, 'a:lnRef')) return
    const parts = childrenOf(look)
    const put = (node: XNode | undefined, after: readonly RegExp[]) => {
      if (!node) return
      const last = parts.findLastIndex((each) =>
        after.some((pattern) => pattern.test(nameOf(each) ?? '')),
      )
      parts.splice(last + 1, 0, node)
    }
    const named = (ref: string, list: readonly XNode[], from = 1) => {
      const reference = child(style, ref)
      const found = list[Number(attrsOf(reference ?? {}).idx) - from]
      return found && withColor(found, childrenOf(reference!)[0])
    }
    if (!parts.some((each) => FILL.test(nameOf(each) ?? '')))
      put(named('a:fillRef', fills) ?? named('a:fillRef', backgrounds, 1001), [GEOMETRY])
    const line = named('a:lnRef', lines)
    const own = child(look, 'a:ln')
    if (!own) put(line, [GEOMETRY, FILL])
    else if (line) {
      for (const [name, value] of Object.entries(attrsOf(line)))
        if (attrsOf(own)[name] === undefined) setAttribute(own, name, value)
      const [filled, dashed] = [FILL, /^a:(?:prstDash|custDash)$/].map((pattern) =>
        childrenOf(own).some((each) => pattern.test(nameOf(each) ?? ''))
          ? []
          : childrenOf(line).filter((each) => pattern.test(nameOf(each) ?? '')),
      )
      const at = childrenOf(own).findLastIndex((each) => FILL.test(nameOf(each) ?? '')) + 1
      childrenOf(own).splice(at, 0, ...filled!, ...dashed!)
    }
    const effect = childrenOf(named('a:effectRef', effects) ?? {}).find((each) =>
      EFFECT.test(nameOf(each) ?? ''),
    )
    if (!parts.some((each) => EFFECT.test(nameOf(each) ?? '')))
      put(effect, [GEOMETRY, FILL, /^a:ln$/])
  })
}

function withColor(format: XNode, color: XNode | undefined): XNode {
  const own = structuredClone(format)
  visit([own], (node, _, among) => {
    if (nameOf(node) !== 'a:schemeClr' || attrsOf(node).val !== 'phClr' || !color) return
    const drawn = structuredClone(color)
    childrenOf(drawn).push(...childrenOf(node))
    among[among.indexOf(node)] = drawn
  })
  return own
}
