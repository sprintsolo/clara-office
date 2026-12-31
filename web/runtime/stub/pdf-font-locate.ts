import { fontCoversText } from '../../../apps/pdf/src/main/font-cmap'
import type * as original from '../../../apps/pdf/src/main/font-locate'
import { KOREAN_FONT, loadKoreanFont, loadStandIn, type FontStyle } from '../pdf-fonts'

export { isTruetype } from '@genoffice/font-metrics'

const compact = (name: string) => name.toLowerCase().replace(/[\s,_-]/g, '')
const STYLE_WORDS = /(?:psmt|ps|mt)?(?:regular|bold|italic|oblique)*(?:psmt|ps|mt)?$/

const isSerif = (name: string) =>
  !/sans/i.test(name) && /serif|roman|times|georgia|garamond|palatino|minion|book/i.test(name)

function styleIn(name: string): FontStyle {
  const isBold = /bold|black|heavy/i.test(name)
  const isItalic = /italic|oblique/i.test(name)
  return isBold ? (isItalic ? 'BoldItalic' : 'Bold') : isItalic ? 'Italic' : 'Regular'
}

/** Without a font, GenOffice draws the line in one of the regular weight. */
export const findSystemFont: typeof original.findSystemFont = (psName, family) => {
  const names = [psName, family].map((name) => compact(name).replace(STYLE_WORDS, ''))
  if (names.includes(compact(KOREAN_FONT))) return loadKoreanFont()
  for (const name of names) {
    const font = loadStandIn(name, styleIn(`${psName} ${family}`))
    if (font) return font
  }
  const style = styleIn(`${psName} ${family}`)
  if (style === 'Regular') return null
  return loadStandIn(isSerif(`${psName} ${family}`) ? 'times' : 'arial', style)
}

export const findFontCovering: typeof original.findFontCovering = (text) => {
  const font = loadKoreanFont()
  return fontCoversText(font, text) ? font : null
}

export const installedFamilies: typeof original.installedFamilies = () => [KOREAN_FONT]
