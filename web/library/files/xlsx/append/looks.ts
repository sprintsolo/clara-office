import { applyTint } from '../../../../../apps/sheets/src/renderer/table-styles'
import {
  readThemeColors,
  readThemeFonts,
  readThemeFormat,
} from '../../../../../packages/docx-engine/src/theme'
import type { ThemeColors } from '../../../../../packages/docx-engine/src/types'
import { drawnPlainly, type Theme } from '../../append/drawing-theme'
import { CannotAppend } from '../../append/refusal'
import {
  all,
  attrsOf,
  child,
  childrenOf,
  FILL,
  make,
  nameOf,
  remove,
  setAttribute,
  visit,
  write,
  type XNode,
} from '../../append/xml'
import {
  allIn,
  childOf,
  childrenOf as elementsNamed,
  elementOf,
  elementsIn,
  type Element,
} from '../xml'
import type { Changes, Tag } from './tags'

const SLOTS = [
  'lt1',
  'dk1',
  'lt2',
  'dk2',
  'accent1',
  'accent2',
  'accent3',
  'accent4',
  'accent5',
  'accent6',
  'hlink',
  'folHlink',
] as const satisfies readonly (keyof ThemeColors)[]

/** The colors that a number below 64 stands for, when the workbook has none of its own. The first eight come twice. */
const USUAL_COLORS =
  '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(
    ' ',
  )

const COLORED = [
  'color',
  'fgColor',
  'bgColor',
  'tabColor',
  'colorSeries',
  'colorNegative',
  'colorAxis',
  'colorMarkers',
  'colorFirst',
  'colorLast',
  'colorHigh',
  'colorLow',
  'fillColor',
  'negativeFillColor',
  'borderColor',
  'negativeBorderColor',
  'axisColor',
]

const paletteIn = (styles: string): readonly string[] | undefined => {
  const [, colors] = /<indexedColors\b[^>]*>([\s\S]*?)<\/indexedColors>/.exec(styles) ?? []
  return colors === undefined
    ? undefined
    : [...colors.matchAll(/\srgb\s*=\s*["']([\dA-Fa-f]{6,8})["']/g)].map(([, color]) =>
        color!.slice(-6),
      )
}

function themeIn(xml: string): Theme | undefined {
  const [fonts, colors] = [readThemeFonts(xml), readThemeColors(xml)]
  if (!fonts || !colors) return
  const { name: _, ...own } = colors
  return { fonts, colors: own, format: readThemeFormat(xml)?.xml ?? '' }
}

export type Looks = {
  plainColors: Changes
  plainDrawings?: (tree: XNode[]) => void
  plainFont(font: XNode): void
  faces?: Readonly<Record<string, string>>
  colorOf?: (slot: number, tint?: number) => string
}

type Source = { theme: string; styles: string }
export type NamedColor = { theme?: string; indexed?: string; tint?: string }
export function colorsIn({ theme, styles }: Source) {
  const [colors, palette] = [readThemeColors(theme), paletteIn(styles)]
  return ({ theme, indexed, tint }: NamedColor): string | undefined => {
    const color =
      theme === undefined
        ? indexed === undefined || Number(indexed) >= USUAL_COLORS.length
          ? undefined
          : (palette?.[Number(indexed)] ?? USUAL_COLORS[Number(indexed)])
        : (colors?.[SLOTS[Number(theme)]!] as string | undefined)
    return (
      color &&
      applyTint(color, Number(tint ?? 0))
        .slice(1)
        .toUpperCase()
    )
  }
}

const FILLS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'])
export function themeColorsIn(chart: Element): number {
  const named = allIn(chart, new Set(['schemeClr'])).length
  const kinds = elementsIn(childOf(childOf(chart, 'chart') ?? chart, 'plotArea') ?? chart)
  const series = kinds
    .filter(({ name }) => /Chart$/.test(name) && !name.startsWith('surface'))
    .flatMap((kind) => elementsNamed(kind, 'ser'))
  const isColored = (each: Element) =>
    [...elementsNamed(each, 'spPr'), ...elementsNamed(each, 'dPt')].some(
      (look) => allIn(look, FILLS).length > 0,
    )
  return named + series.filter((each) => !isColored(each)).length
}

const NO_THEME =
  'it uses colors or fonts of a theme that it does not hold, and would get those of the first file. Save it in Excel before.'
function assertPlain(tree: XNode[]): void {
  const xml = write(tree)
  if (/\stypeface="\+/.test(xml) || themeColorsIn(elementOf(xml))) throw new CannotAppend(NO_THEME)
}

/** Excel writes the font that it takes from the theme, and in Korean, Chinese or Japanese that is another than the Latin one. */
function facesIn({ fonts }: Theme, styles: string) {
  const written = [...styles.matchAll(/<font>([\s\S]*?)<\/font>/g)].map(([, font]) => {
    const [name, scheme] = ['name', 'scheme'].map(
      (tag) => new RegExp(`<${tag}\\s[^>]*?\\bval\\s*=\\s*["']([^"']*)`).exec(font!)?.[1],
    )
    return { name, scheme }
  })
  const faceOf = (kind: string, latin: string, others: readonly (string | undefined)[]) =>
    written.find(({ name, scheme }) => scheme === kind && name && others.includes(name))?.name ??
    latin
  return {
    major: faceOf('major', fonts.major, [
      fonts.majorEastAsia,
      ...Object.values(fonts.majorScripts ?? {}),
    ]),
    minor: faceOf('minor', fonts.minor, [
      fonts.eastAsia,
      ...Object.values(fonts.minorScripts ?? {}),
    ]),
  }
}

export function looksOf(first: Source, second: Source): Looks {
  const [ours, theirs] = [themeIn(first.theme), themeIn(second.theme)]
  const isOtherTheme = theirs
    ? JSON.stringify(ours) !== JSON.stringify(theirs)
    : first.theme !== second.theme
  const faces = theirs && facesIn(theirs, second.styles)
  const [ourPalette, palette] = [paletteIn(first.styles), paletteIn(second.styles)]
  const isOtherPalette = JSON.stringify(ourPalette) !== JSON.stringify(palette)

  const colorIn = colorsIn(second)
  const colorOf = (slot: number, tint = 0): string => {
    const color = colorIn({ theme: `${slot}`, tint: `${tint}` })
    if (color === undefined) throw new CannotAppend(NO_THEME)
    return color
  }
  const plainColor = (tag: Tag) => {
    const [theme, indexed, tint] = ['theme', 'indexed', 'tint'].map((name) => tag.get(name))
    let color: string | undefined
    if (isOtherTheme && theme !== undefined && Number(theme) < SLOTS.length)
      color = colorOf(Number(theme), Number(tint ?? 0))
    else if (isOtherPalette && theme === undefined) color = colorIn({ indexed, tint })
    if (color === undefined) return
    for (const each of ['theme', 'tint', 'indexed', 'auto']) tag.set(each, undefined)
    tag.set('rgb', `FF${color}`)
  }
  const plainFont = (font: XNode) => {
    const scheme = child(font, 'scheme')
    if (!isOtherTheme || !scheme) return
    const face = faces?.[attrsOf(scheme).val as keyof typeof faces]
    const inside = childrenOf(font)
    if (face === undefined || child(font, 'rFont')) return remove(inside, scheme)
    const name = child(font, 'name')
    if (name) remove(inside, scheme)
    else inside[inside.indexOf(scheme)] = make('name')
    setAttribute(child(font, 'name')!, 'val', face)
  }
  return {
    plainColors:
      isOtherTheme || isOtherPalette
        ? Object.fromEntries(COLORED.map((name) => [name, plainColor]))
        : {},
    plainFont,
    ...(isOtherTheme && { colorOf, faces }),
    ...(isOtherTheme && {
      plainDrawings: theirs ? withTextColors(drawnPlainly(theirs)) : assertPlain,
    }),
  }
}

const hasFill = (look: XNode) => childrenOf(look).some((each) => FILL.test(nameOf(each) ?? ''))
/** GenOffice reads the color that a shape gives its text only as one of the theme, and else from the text. */
const withTextColors = (draw: (tree: XNode[]) => void) => (tree: XNode[]) => {
  draw(tree)
  visit(tree, (shape, name) => {
    if (!/^\w+:sp$/.test(name)) return
    const style = childrenOf(shape).find((each) => /^\w+:style$/.test(nameOf(each) ?? ''))
    const [color] = childrenOf(child(style, 'a:fontRef') ?? {})
    if (!color || all([shape], 'a:defRPr').some(hasFill)) return
    for (const run of all([shape], 'a:r', 'a:fld')) {
      if (!child(run, 'a:rPr')) childrenOf(run).unshift(make('a:rPr'))
      if (hasFill(child(run, 'a:rPr')!)) continue
      const look = childrenOf(child(run, 'a:rPr')!)
      const line = look.findIndex((each) => nameOf(each) === 'a:ln')
      look.splice(line + 1, 0, make('a:solidFill', {}, [structuredClone(color)]))
    }
  })
}

/** Columns are counted in digits of the usual font. */
const DIGITS: Readonly<Record<string, number>> = {
  Calibri: 0.507,
  Arial: 0.556,
  Helvetica: 0.556,
  'Aptos Narrow': 0.545,
  Aptos: 0.561,
  Verdana: 0.636,
  Tahoma: 0.546,
  'Segoe UI': 0.539,
  'Times New Roman': 0.5,
  Cambria: 0.554,
  'Century Gothic': 0.554,
  Georgia: 0.614,
  Consolas: 0.55,
  'Courier New': 0.6,
  'Malgun Gothic': 0.551,
  '맑은 고딕': 0.551,
  Meiryo: 0.621,
  メイリオ: 0.621,
  'Meiryo UI': 0.621,
}
const OF_OTHER_LATIN = 0.55
/** The older fonts for Korean, Chinese and Japanese text have digits of half a square, drawn a little wider. */
const OF_HALF_A_SQUARE = 0.545
const FOR_EAST_ASIA =
  /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]|^(?:MS P?(?:Gothic|Mincho)|N?SimSun|P?MingLiU|Gulim|Dotum|Batang)/

export function digitWidth(family = 'Calibri', points = 11): number {
  const own = DIGITS[family] ?? (FOR_EAST_ASIA.test(family) ? OF_HALF_A_SQUARE : OF_OTHER_LATIN)
  return Math.max(1, Math.round((own * points * 96) / 72))
}
