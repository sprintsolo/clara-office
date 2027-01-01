import {
  fileAdvanceWidths,
  type advanceWidths as advanceWidthsOfComputer,
} from '@genoffice/font-metrics'
import { existsSync, placeFile } from '../node/fs'
import { loadStandIn, type FontStyle } from '../pdf-fonts'

export * from '@genoffice/font-metrics'

const ON_MOST_COMPUTERS = [
  'arial',
  'helvetica',
  'timesnewroman',
  'times',
  'couriernew',
  'courier',
  'calibri',
  'cambria',
]
const compact = (family: string) => family.toLowerCase().replace(/[\s_-]/g, '')

function placeStandIn(family: string, style: FontStyle): string | null {
  const path = `/tmp/measured-${compact(family)}-${style}.ttf`
  if (existsSync(path)) return path
  const font = loadStandIn(compact(family), style)
  if (font) placeFile(path, font)
  return font ? path : null
}

/** The converter names an installed font in the new file, which people open on other computers, too. */
export const isFamilyInstalled = (family: string): boolean =>
  ON_MOST_COMPUTERS.includes(compact(family))

export const advanceWidths: typeof advanceWidthsOfComputer = (family, text, sizePt, style = {}) => {
  const { bold, italic } = style
  const path = placeStandIn(
    family,
    bold ? (italic ? 'BoldItalic' : 'Bold') : italic ? 'Italic' : 'Regular',
  )
  return path === null ? null : fileAdvanceWidths(path, text, sizePt)
}
