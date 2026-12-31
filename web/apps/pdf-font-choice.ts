import { fontCoversText } from '../../apps/pdf/src/main/font-cmap'
import {
  EDIT_FONTS,
  systemFontId,
  type TextEditInput,
  type TextInsertInput,
} from '../../apps/pdf/src/shared/ipc'
import { KOREAN_FONT } from '../runtime/pdf-fonts'
import { findSystemFont } from '../runtime/stub/pdf-font-locate'

const DEFAULT_FAMILY = 'Arial'
const familyOf = new Map<string, string>(EDIT_FONTS.map(({ id, label }) => [id, label]))

export const OFFERED_FONTS = [...familyOf.keys()]

/** GenOffice reads the fonts that it offers on every computer from folders, and those of this computer by their name. */
export const byName = (font: string | undefined) => {
  const family = font && familyOf.get(font)
  return family ? systemFontId(family) : font
}

/** The name of a file of a Mac has its syllables in parts, and so has text that is copied from it. */
export const inWholeSyllables = (text: string) => text.normalize('NFC')

export const editByName = (edit: TextEditInput): TextEditInput => ({
  ...edit,
  newText: edit.styleRuns || edit.colorRuns ? edit.newText : inWholeSyllables(edit.newText),
  newFont: byName(edit.newFont),
  styleRuns: edit.styleRuns?.map((run) => ({ ...run, font: byName(run.font) })),
})

/** GenOffice draws all new texts of one font in the font that has the letters of every one. */
export function insertByName(given: TextInsertInput): TextInsertInput {
  const insert = { ...given, text: inWholeSyllables(given.text) }
  const family = insert.font ? familyOf.get(insert.font) : DEFAULT_FAMILY
  if (!family) return insert
  const font = findSystemFont('', family)
  const isCovered = font && fontCoversText(font, insert.text)
  return { ...insert, font: systemFontId(isCovered ? family : KOREAN_FONT) }
}
