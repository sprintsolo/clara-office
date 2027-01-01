import { pdfOf, stream } from '../library/files/tests/pdfs'
import { cffByNumberOf, cffOf, trueTypeOf, type1Of, type Letter } from './small-fonts'

export type Kind = {
  codeOf?: (code: number) => string
  objects: readonly (string | Buffer)[]
}
/** The texts of the codes, each of which has this many hexadecimal digits. */
export type MapOfTexts = (codes: readonly number[], digits: number) => Buffer

export const hex = (value: number, digits: number) => value.toString(16).padStart(digits, '0')

const DESCRIPTOR =
  '/Type /FontDescriptor /FontName /AAAAAA+Letters /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 1000 /Descent 0 /CapHeight 700 /StemV 80'

export function kindsOf(letters: readonly Letter[], mapOfTexts: MapOfTexts) {
  const codes = letters.map(({ code }) => code)
  const [first, last] = [Math.min(...codes), Math.max(...codes)]
  const widths = Array.from({ length: last - first + 1 }, (_, index) => {
    const letter = letters.find(({ code }) => code === first + index)
    return letter?.width ?? 0
  })
  const ofCodes = `/FirstChar ${first} /LastChar ${last} /Widths [${widths.join(' ')}]`
  const ofNames = `/Encoding << /Type /Encoding /Differences [${letters.map(({ code, name }) => `${code} /${name}`).join(' ')}] >>`
  const names = letters.map(({ name }) => `/${name}`).join('')
  const ordered = letters.map(({ width }) => width).join(' ')

  const simple = (subtype: string, entries: string, file: string, program: Buffer): Kind => ({
    objects: [
      `<< /Type /Font /Subtype /${subtype} /BaseFont /AAAAAA+Letters ${ofCodes} ${entries} /FontDescriptor 101 0 R /ToUnicode 102 0 R >>`,
      `<< ${DESCRIPTOR} /CharSet (${names}) /${file} 103 0 R >>`,
      mapOfTexts(codes, 2),
      program,
    ],
  })
  const numbers = letters.map((_, index) => index + 1)
  const byNumber = (subtype: string, file: string, program: Buffer): Kind => ({
    codeOf: (code) => hex(codes.indexOf(code) + 1, 4),
    objects: [
      '<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+Letters /Encoding /Identity-H /DescendantFonts [104 0 R] /ToUnicode 102 0 R >>',
      `<< ${DESCRIPTOR} /CIDSet 105 0 R /${file} 103 0 R >>`,
      mapOfTexts(numbers, 4),
      program,
      `<< /Type /Font /Subtype /${subtype} /BaseFont /AAAAAA+Letters /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 /W [1 [${ordered}]] /CIDToGIDMap /Identity /FontDescriptor 101 0 R >>`,
      stream(Buffer.of(0xf8)),
    ],
  })
  const drawings = letters.map(({ width, box }) => stream(`${width} 0 d0 ${box.join(' ')} re f`))
  const procs = letters.map(({ name }, index) => `/${name} ${102 + index} 0 R`).join(' ')

  return {
    'a Type 1 font': simple('Type1', ofNames, 'FontFile', stream(type1Of(letters))),
    'a Type 1 font with its own codes': simple('Type1', '', 'FontFile', stream(type1Of(letters))),
    'a CFF font': simple('Type1', '', 'FontFile3', stream(cffOf(letters), '/Subtype /Type1C')),
    'a TrueType font': simple('TrueType', '', 'FontFile2', stream(trueTypeOf(letters))),
    'a TrueType font whose codes have names': simple(
      'TrueType',
      ofNames,
      'FontFile2',
      stream(trueTypeOf(letters)),
    ),
    'a TrueType font for glyphs by number': byNumber(
      'CIDFontType2',
      'FontFile2',
      stream(trueTypeOf(letters)),
    ),
    'a CFF font for glyphs by number': byNumber(
      'CIDFontType0',
      'FontFile3',
      stream(cffOf(letters), '/Subtype /CIDFontType0C'),
    ),
    'a CFF font with nothing for the letters that it left out': byNumber(
      'CIDFontType0',
      'FontFile3',
      stream(cffByNumberOf(letters), '/Subtype /CIDFontType0C'),
    ),
    'a Type 3 font': {
      objects: [
        `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] ${ofCodes} ${ofNames} /ToUnicode 101 0 R /Resources << >> /CharProcs << ${procs} >> >>`,
        mapOfTexts(codes, 2),
        ...drawings,
      ],
    },
  } satisfies Record<string, Kind>
}

export const showing = (
  codes: readonly number[],
  codeOf = (code: number) => hex(code, 2),
  { size = 40, x = 20, y = 100 } = {},
) =>
  codes.length ? `BT /Letters ${size} Tf ${x} ${y} Td <${codes.map(codeOf).join('')}> Tj ET\n` : ''
export const fileOf = ({ objects, codeOf }: Kind, codes: readonly number[]) =>
  pdfOf([{ drawing: showing(codes, codeOf), fonts: '/Letters 100 0 R' }], objects)
