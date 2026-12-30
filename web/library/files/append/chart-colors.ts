import { parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import { parseChartPartXml } from '../../../../packages/docx-engine/src/chart'
import type { ThemeColors } from '../../../../packages/docx-engine/src/types'
import { CannotAppend } from './refusal'
import {
  all,
  attrsOf,
  child,
  childrenOf,
  FILL,
  make,
  nameOf,
  textOf,
  write,
  type XNode,
} from './xml'

const CHART = /^c:\w+Chart$/
const IN_SLICES = /^c:(?:pie|pie3D|ofPie|doughnut)Chart$/
const SHADED = /^c:surface(?:3D)?Chart$/
const BY_PART = /^(?:treemap|sunburst|waterfall|regionMap)$/

const colored = (color: string) => make('a:solidFill', {}, [make('a:srgbClr', { val: color })])

function put(parent: XNode, node: XNode, after: RegExp): XNode {
  const inside = childrenOf(parent)
  inside.splice(inside.findLastIndex((each) => after.test(nameOf(each) ?? '')) + 1, 0, node)
  return node
}
const childAfter = (parent: XNode, name: string, after: RegExp) =>
  child(parent, name) ?? put(parent, make(name), after)

function fill(look: XNode, color: string): void {
  if (!childrenOf(look).some((each) => FILL.test(nameOf(each) ?? '')))
    put(look, colored(color), /^a:(?:xfrm|custGeom|prstGeom)$/)
}
const lineOf = (look: XNode) => childAfter(look, 'a:ln', /^a:(?:xfrm|custGeom|prstGeom|\w+Fill)$/)
const outline = (look: XNode, color: string) => fill(lineOf(look), color)

const BEFORE_LOOK = /^c:(?:idx|order|tx)$/
const BEFORE_POINTS =
  /^c:(?:idx|order|tx|spPr|invertIfNegative|pictureOptions|marker|explosion|dPt)$/
const val = (node: XNode | undefined) => node && attrsOf(node).val

const MOST_POINTS = 10_000
/** A program that only writes files stores no values, and then only the reference says how many there are. */
function countOf(series: XNode): number {
  const points = childrenOf(series).filter((each) => nameOf(each) !== 'c:tx')
  const stored = Math.max(0, ...all(points, 'c:ptCount').map((each) => Number(val(each))))
  if (stored) return stored
  const values = child(series, 'c:val') ?? child(series, 'c:yVal')
  const [reference] = all(values ? [values] : [], 'c:f')
  const [, range] =
    /!(\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?)$/.exec(reference ? textOf(reference) : '') ?? []
  if (range) {
    const { startRow, endRow, startColumn, endColumn } = parseRange(range.replaceAll('$', ''))
    const count = Math.max(endRow - startRow, endColumn - startColumn) + 1
    if (count <= MOST_POINTS) return count
  }
  throw new CannotAppend(
    'it has a chart that takes a color of the theme for each point, and does not say how many there are.',
  )
}

type Drawn = { isFilled: boolean; hasLine: boolean; hasMarkers: boolean }
/** As GenOffice reads the kind of a chart. */
function drawnAs(chart: XNode, kind: string): Drawn {
  const isLine = { isFilled: false, hasLine: true, hasMarkers: true }
  if (kind === 'c:lineChart' || kind === 'c:stockChart')
    return { ...isLine, hasMarkers: isOn(chart, 'c:marker', false) }
  if (kind === 'c:scatterChart') {
    const style = val(child(chart, 'c:scatterStyle')) ?? 'lineMarker'
    return { ...isLine, hasLine: /line|smooth/i.test(style), hasMarkers: /marker/i.test(style) }
  }
  const style = val(child(chart, 'c:radarStyle')) ?? 'standard'
  if (kind === 'c:radarChart' && style !== 'filled')
    return { ...isLine, hasMarkers: style === 'marker' }
  return { isFilled: true, hasLine: false, hasMarkers: false }
}
const isOn = (chart: XNode, name: string, usual: boolean) => {
  const said = child(chart, name)
  return said ? !/^(?:0|false)$/.test(val(said) ?? '1') : usual
}

function writeSeries(
  series: XNode,
  colors: readonly string[],
  number: number,
  { isFilled, hasLine, hasMarkers }: Drawn,
  vary: boolean,
) {
  if (vary) {
    const count = countOf(series)
    const points = childrenOf(series).filter((each) => nameOf(each) === 'c:dPt')
    for (let index = 0; index < count; index++) {
      const known = points.find((point) => Number(val(child(point, 'c:idx'))) === index)
      const point =
        known ??
        put(
          series,
          make('c:dPt', {}, [make('c:idx', { val: `${index}` }), make('c:bubble3D', { val: '0' })]),
          BEFORE_POINTS,
        )
      fill(
        childAfter(point, 'c:spPr', /^c:(?:idx|invertIfNegative|marker|bubble3D|explosion)$/),
        colors[index % colors.length]!,
      )
    }
    return
  }
  const color = colors[number % colors.length]!
  const look = childAfter(series, 'c:spPr', BEFORE_LOOK)
  if (isFilled) return fill(look, color)
  if (hasLine) outline(look, color)
  else {
    fill(look, color)
    if (!childrenOf(lineOf(look)).length) childrenOf(lineOf(look)).push(make('a:noFill'))
  }
  if (!hasMarkers && !child(series, 'c:marker')) return
  const marker = childAfter(series, 'c:marker', /^c:(?:idx|order|tx|spPr)$/)
  if (val(child(marker, 'c:symbol')) === 'none') return
  const mark = childAfter(marker, 'c:spPr', /^c:(?:symbol|size)$/)
  fill(mark, color)
  outline(mark, color)
}

export const accentsOf = (theme: ThemeColors): string[] =>
  ([1, 2, 3, 4, 5, 6] as const).flatMap((number) => theme[`accent${number}`] ?? [])

const ONE_VALUE =
  '<c:chart><c:plotArea><c:barChart><c:ser><c:val><c:numLit><c:pt idx="0"><c:v>1</c:v></c:pt></c:numLit></c:val></c:ser></c:barChart></c:plotArea></c:chart>'
/** GenOffice gives the colors only for a chart with stored values, and only its style decides on them. */
function paletteOf(space: XNode, theme: ThemeColors): readonly string[] | undefined {
  const style = childrenOf(space).filter((each) =>
    /^(?:c:style|mc:AlternateContent)$/.test(nameOf(each) ?? ''),
  )
  const sample = `<c:chartSpace>${write(style)}${ONE_VALUE}</c:chartSpace>`
  return parseChartPartXml(sample, '', theme)?.palette
}

/** A series that names no color is drawn in one of the theme. A treemap and a surface have more than one. */
export function writeChartColors(tree: XNode[], theme: ThemeColors): void {
  const accents = accentsOf(theme)
  for (const [number, series] of all(tree, 'cx:series').entries()) {
    const { layoutId = '' } = attrsOf(series)
    if (BY_PART.test(layoutId)) continue
    const draw = layoutId === 'paretoLine' ? outline : fill
    draw(childAfter(series, 'cx:spPr', /^cx:tx$/), accents[number % accents.length]!)
  }
  const [space] = all(tree, 'c:chartSpace')
  const colors = space && paletteOf(space, theme)
  if (!colors) return
  for (const area of all(tree, 'c:plotArea'))
    for (const chart of childrenOf(area)) {
      const kind = nameOf(chart) ?? ''
      if (!CHART.test(kind) || SHADED.test(kind)) continue
      const all = childrenOf(chart).filter((each) => nameOf(each) === 'c:ser')
      const varies = IN_SLICES.test(kind)
        ? isOn(chart, 'c:varyColors', true)
        : isOn(chart, 'c:varyColors', false) && all.length === 1
      for (const series of all) {
        const number = Number(val(child(series, 'c:idx'))) || 0
        writeSeries(series, colors, number, drawnAs(chart, kind), varies)
      }
    }
}
