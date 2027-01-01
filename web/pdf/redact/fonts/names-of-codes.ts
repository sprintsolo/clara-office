import { PDFDict, PDFName, PDFNumber } from 'pdf-lib'
import { at, dictAt, itemsAt } from '../../compose/objects'
import { ENCODINGS, standardName, type NameOfCode } from './names'

export function differencesIn(font: PDFDict): Map<number, PDFName> {
  const encoding = at(font, 'Encoding')
  const differences = new Map<number, PDFName>()
  let code = 0
  for (const item of itemsAt(encoding instanceof PDFDict ? encoding : undefined, 'Differences')) {
    const found = font.context.lookup(item)
    if (found instanceof PDFNumber) code = found.asNumber()
    else if (found instanceof PDFName) differences.set(code++, found)
  }
  return differences
}

export function baseEncodingOf(font: PDFDict): NameOfCode | undefined {
  const encoding = at(font, 'Encoding')
  const base = encoding instanceof PDFDict ? at(encoding, 'BaseEncoding') : encoding
  return base instanceof PDFName ? ENCODINGS.get(base.decodeText()) : undefined
}

export function nameOfCodes(font: PDFDict, builtIn?: NameOfCode): NameOfCode {
  const base = baseEncodingOf(font)
  const differences = differencesIn(font)
  return (code) =>
    differences.get(code)?.decodeText() ?? base?.(code) ?? builtIn?.(code) ?? standardName(code)
}

const IS_SYMBOL = 4
const SYMBOLS = ['Symbol', 'ZapfDingbats'].map((called) => PDFName.of(called))
export function isSymbol(font: PDFDict): boolean {
  const descriptor = dictAt(font, 'FontDescriptor')
  const flags = Number(String(at(descriptor, 'Flags')))
  return descriptor ? (flags & IS_SYMBOL) !== 0 : SYMBOLS.includes(at(font, 'BaseFont') as PDFName)
}

export function wayToGlyphsOf(font: PDFDict): { isNamed: boolean; isUnclear: boolean } {
  /** Viewers do not agree on whether the names or the codes lead to the glyphs of a symbol font with both. */
  const isUnclear = isSymbol(font) && differencesIn(font).size > 0
  return { isNamed: !isSymbol(font) || !!baseEncodingOf(font), isUnclear }
}

/** ISO 32000-2, 9.6.5.4. */
export function isDrawnByCodes(font: PDFDict): boolean {
  const { isNamed, isUnclear } = wayToGlyphsOf(font)
  return at(font, 'Subtype') === PDFName.of('TrueType') && !isNamed && !isUnclear
}
