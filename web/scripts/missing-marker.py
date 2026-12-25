#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
import opentype from 'opentype.js'

const { Font, Glyph, Path } = opentype
const EM = 1000
const WIDER_THAN_ANY_FONT = 3 * EM
const HIGHER_THAN_ANY_FONT = 10 * EM
const blank = (name, unicode, advanceWidth) =>
  new Glyph({ name, unicode, advanceWidth, path: new Path() })

const font = new Font({
  familyName: 'Missing Marker',
  styleName: 'Regular',
  unitsPerEm: EM,
  ascender: HIGHER_THAN_ANY_FONT,
  descender: -EM,
  glyphs: [
    blank('.notdef', undefined, EM),
    blank('space', 0x20, EM),
    ...[...'가あ一'].map((letter) =>
      blank(`wide${letter.codePointAt(0)}`, letter.codePointAt(0), WIDER_THAN_ANY_FONT),
    ),
  ],
})
writeFileSync(
  new URL('../apps/missing-marker.otf', import.meta.url),
  Buffer.from(font.toArrayBuffer()),
)
