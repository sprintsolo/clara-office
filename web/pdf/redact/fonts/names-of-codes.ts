import { PDFDict, PDFName, PDFNumber } from 'pdf-lib'
import { at, itemsAt } from '../../compose/objects'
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
