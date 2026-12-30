import {
  builtInThemeFonts,
  EA_LANG_DEFAULT_FONT,
  themedRFonts,
  themeLangEaSlotFont,
} from '../../../../../packages/docx-engine/src/parse-props'
import {
  DEFAULT_THEME_COLORS,
  readThemeColors,
  readThemeFonts,
  readThemeFormat,
  resolveThemeColor,
} from '../../../../../packages/docx-engine/src/theme'
import { drawnPlainly, type Theme } from '../../append/drawing-theme'
import type { First, Second } from './files'
import { all, attrsOf, child, setAttribute, visit, type XNode } from './xml'

export function themeOf(file: First | Second): Theme {
  const xml = file.textOf('theme')
  const [language = ''] = /<w:themeFontLang\b[^>]*>/.exec(file.textOf('settings')) ?? []
  const languages = {
    eaLang: /\sw:eastAsia="([^"]+)"/.exec(language)?.[1],
    bidiLang: /\sw:bidi="([^"]+)"/.exec(language)?.[1],
  }
  const fonts = readThemeFonts(xml)
  const { name: _, ...colors } = readThemeColors(xml) ?? DEFAULT_THEME_COLORS
  return {
    fonts: fonts ? { ...fonts, ...languages } : builtInThemeFonts(languages),
    colors,
    format: readThemeFormat(xml)?.xml ?? '',
  }
}

const SLOTS = [
  ['w:ascii', 'w:asciiTheme', 'ascii'],
  ['w:hAnsi', 'w:hAnsiTheme', 'hAnsi'],
  ['w:eastAsia', 'w:eastAsiaTheme', 'eastAsia'],
  ['w:cs', 'w:cstheme', 'cs'],
] as const
const COLORS = [
  ['w:val', 'w:themeColor', 'w:themeTint', 'w:themeShade'],
  ['w:color', 'w:themeColor', 'w:themeTint', 'w:themeShade'],
  ['w:fill', 'w:themeFill', 'w:themeFillTint', 'w:themeFillShade'],
] as const

/** Word writes the color that it drew beside the name, and rounds in another way than GenOffice. */
export function isSameColor(one: string | undefined, other: string): boolean {
  const channels = (color: string) =>
    /^[\da-f]{6}$/i.test(color) ? color.match(/../g)!.map((each) => Number.parseInt(each, 16)) : []
  const [a, b] = [channels(one ?? ''), channels(other)]
  return a.length > 0 && a.every((value, at) => Math.abs(value - b[at]!) <= 2)
}

/** A file has one theme, so what another theme gives is written out where it is used. */
export function plainTheme(first: First, second: Second): ((tree: XNode[]) => void) | undefined {
  const [ours, theirs] = [themeOf(first), themeOf(second)]
  if (JSON.stringify(ours) === JSON.stringify(theirs)) return
  const { fonts, colors } = theirs
  const plainDrawings = drawnPlainly(theirs, ours)

  const plainFonts = (node: XNode) => {
    const attributes = attrsOf(node)
    const found = themedRFonts(attributes, fonts)
    for (const [plain, themed, slot] of SLOTS) {
      if (attributes[themed] === undefined) continue
      setAttribute(node, themed, undefined)
      setAttribute(node, plain, found[slot])
    }
  }
  /** GenOffice goes by the language of the text where the theme names no East Asian font. */
  const plainUsualFont = (usual: XNode | undefined) => {
    const node = child(usual, 'w:rFonts')
    const theme = node && attrsOf(node)['w:eastAsiaTheme']
    const language = attrsOf(child(usual, 'w:lang') ?? {})['w:eastAsia']?.toLowerCase() ?? ''
    const font = themeLangEaSlotFont(fonts, theme) ?? EA_LANG_DEFAULT_FONT[language]
    if (!font || !themedRFonts({ 'w:eastAsiaTheme': theme }, fonts).eaSlotEmpty) return
    setAttribute(node!, 'w:eastAsiaTheme', undefined)
    setAttribute(node!, 'w:eastAsia', font)
  }
  const plainColors = (node: XNode, name: string) => {
    const attributes = attrsOf(node)
    for (const [plain, themed, tint, shade] of COLORS) {
      const color = attributes[themed]
      if (color === undefined || (plain === 'w:val') !== (name === 'w:color')) continue
      const value = resolveThemeColor(color, colors, attributes[tint], attributes[shade])
      if (value && !isSameColor(attributes[plain], value)) setAttribute(node, plain, value)
    }
    for (const [, ...themed] of COLORS)
      for (const each of themed) setAttribute(node, each, undefined)
  }

  return (tree) => {
    plainDrawings(tree)
    for (const each of all(tree, 'w:rPrDefault')) plainUsualFont(child(each, 'w:rPr'))
    visit(tree, (node, name) => {
      if (name === 'w:rFonts') plainFonts(node)
      else if (name.startsWith('w:')) {
        const attributes = attrsOf(node)
        if ('w:themeColor' in attributes || 'w:themeFill' in attributes) plainColors(node, name)
      }
    })
  }
}
