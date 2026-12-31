import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { fileOfStandIn, type FontStyle } from '../../../pdf/stand-in-fonts'

export { KOREAN_FONT, type FontStyle } from '../../../pdf/stand-in-fonts'

const loaded = new Map<string, Buffer>()

function load(name: string): Buffer {
  const known = loaded.get(name)
  if (known) return known
  const file = readFileSync(join(__dirname, 'fonts', name))
  const font = name.endsWith('.gz') ? gunzipSync(file) : file
  loaded.set(name, font)
  return font
}

export const loadKoreanFont = (): Buffer => load('ClaraSansKR-Regular.ttf.gz')

export function loadStandIn(family: string, style: FontStyle): Buffer | null {
  const file = fileOfStandIn(family, style)
  return file ? load(file) : null
}
