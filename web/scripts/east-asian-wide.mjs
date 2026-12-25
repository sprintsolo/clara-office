#!/usr/bin/env node
/**
 * Writes apps/east-asian-wide.otf: blank glyphs, three times as wide as in any other font, for one
 * letter each of Hangul, kana and Han. Placed after a font, it shows by the width which it lacks.
 */
import { writeFileSync } from 'node:fs'
import opentype from 'opentype.js'

const { Font, Glyph, Path } = opentype
const blank = (name, unicode, advanceWidth) =>
  new Glyph({ name, unicode, advanceWidth, path: new Path() })

const font = new Font({
  familyName: 'East Asian Wide',
  styleName: 'Regular',
  unitsPerEm: 1000,
  ascender: 800,
  descender: -200,
  glyphs: [
    blank('.notdef', undefined, 1000),
    ...[...'가あ一'].map((letter) =>
      blank(`wide${letter.codePointAt(0)}`, letter.codePointAt(0), 3000),
    ),
  ],
})
writeFileSync(
  new URL('../apps/east-asian-wide.otf', import.meta.url),
  Buffer.from(font.toArrayBuffer()),
)
