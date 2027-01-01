import { PDFDict, PDFName, PDFStream, PDFWriter, type PDFDocument } from 'pdf-lib'
import { at, dictOf, dictsIn, itemsAt, name } from '../compose/objects'
import { writtenMap } from './fonts/character-map'
import { letterNamed } from './fonts/names'
import { differencesIn } from './fonts/names-of-codes'
import { open } from './open'
import { unpackedIfPossible } from './text-bytes'

const AS_THE_CODES = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Letters def /CMapType 2 def
1 begincodespacerange <0000> <FFFF> endcodespacerange
1 beginbfrange <0000> <FFFF> <0000> endbfrange
endcmap CMapName currentdict /CMap defineresource pop end end`

function lettersByName(font: PDFDict): string | undefined {
  const texts = Array.from(differencesIn(font), ([code, called]) => {
    const letter = letterNamed(called.decodeText())
    const text = Buffer.from(letter ? String.fromCodePoint(letter) : '', 'utf16le').swap16()
    return { code, length: 1, text }
  }).filter(({ text }) => text.length)
  return texts.length
    ? writtenMap({ name: 'Letters', spaces: [{ low: 0, high: 255, length: 1 }], texts })
    : undefined
}

const BLOCKS = /(\d+)(\s+beginbf(char|range)\b([^]*?))(?=endbf\3)/g
/** PDFium leaves out each block of a map that has another number of entries than it says. */
function withRightCounts(map: string): string {
  return map.replace(BLOCKS, (_, count: string, block: string, kind: string, entries: string) => {
    const texts = entries.replace(/\[[^\]]*\]/g, '<>').split('<').length - 1
    const right = texts / (kind === 'char' ? 2 : 3)
    return `${Number.isInteger(right) ? right : count}${block}`
  })
}

function hasOwnCodes(font: PDFDict): boolean {
  const below = dictOf(font.context.lookup(itemsAt(font, 'DescendantFonts')[0]))
  return [at(font, 'Encoding'), at(below, 'CIDToGIDMap')].some((map) => map instanceof PDFStream)
}

/** What the font says of its letters in a way that PDFium does not read (ISO 32000-2, 9.10.2). */
function lettersOf(font: PDFDict): string | undefined {
  const map = at(font, 'ToUnicode')
  if (at(font, 'Subtype') === name('Type3') && !map) return lettersByName(font)
  if (map instanceof PDFStream) {
    const content = Buffer.from(unpackedIfPossible(map) ?? []).toString('latin1')
    const counted = withRightCounts(content)
    return counted === content ? undefined : counted
  }
  const isIdentity = map instanceof PDFName && /^Identity-[HV]$/.test(map.decodeText())
  return isIdentity && hasOwnCodes(font) ? AS_THE_CODES : undefined
}

export async function withLettersOfFonts(
  bytes: Uint8Array,
  document: PDFDocument,
): Promise<{ bytes: Uint8Array; document: PDFDocument }> {
  const isFont = (dict: PDFDict) => at(dict, 'Type') === name('Font')
  if (![...dictsIn(document)].some((dict) => isFont(dict) && lettersOf(dict)))
    return { bytes, document }
  const copy = await open(bytes)
  const { context } = copy
  for (const font of [...dictsIn(copy)].filter(isFont)) {
    const letters = lettersOf(font)
    if (letters) font.set(name('ToUnicode'), context.register(context.stream(letters)))
  }
  return {
    bytes: await PDFWriter.forContext(context, Infinity).serializeToBuffer(),
    document: copy,
  }
}
