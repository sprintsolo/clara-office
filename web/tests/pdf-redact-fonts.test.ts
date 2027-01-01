import {
  decodePDFRawStream,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  type PDFObject,
} from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { chainPdfium, loadPdfium, withDocument } from '../../apps/pdf/src/main/text-edit'
import { pdfOf, stream } from '../library/files/tests/pdfs'
import { redactForGood } from '../pdf/redact'
import { LeftoverError } from '../pdf/redact/area'
import { drawnCodesOf } from '../pdf/redact/drawn-codes'
import { drawnFontsOf, drawTheSame, emptyFonts } from '../pdf/redact/fonts'
import { pixelsOf } from '../pdf/redact/pixels'
import { everythingIn, glyphFont, inGlyphs, NAME, ON_FIRST_PAGE, REFUSE } from './redacted-pdfs'
import {
  cffByNumberOf,
  cffOf,
  decodedType1,
  FIRST_OWN_STRING,
  trueTypeOf,
  type1Of,
  type Letter,
} from './small-fonts'

const [ALPHA, BETA, GAMMA, DELTA] = [65, 66, 67, 68]
const LETTERS: readonly Letter[] = [
  { name: 'alpha', code: ALPHA, unicode: 0x3b1, width: 509, box: [40, 0, 401, 700] },
  { name: 'beta', code: BETA, unicode: 0x3b2, width: 613, box: [80, 90, 503, 607] },
  { name: 'gamma', code: GAMMA, unicode: 0x3b3, width: 709, box: [20, 300, 601, 211] },
  { name: 'delta', code: DELTA, unicode: 0x3b4, width: 811, box: [100, 10, 707, 409] },
]
const ALL = [ALPHA, BETA, GAMMA, DELTA]
const STILL_DRAWN = [ALPHA, GAMMA]
const OF_THE_GONE = /beta|delta|03b[24]|\b(?:613|811)\b/i

const hex = (value: number, digits: number) => value.toString(16).padStart(digits, '0')

type Kind = {
  codeOf?: (code: number) => string
  objects: readonly (string | Buffer)[]
}
const DESCRIPTOR =
  '/Type /FontDescriptor /FontName /AAAAAA+Letters /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 1000 /Descent 0 /CapHeight 700 /StemV 80'
const WIDTHS = `/FirstChar ${ALPHA} /LastChar ${DELTA} /Widths [${LETTERS.map(({ width }) => width).join(' ')}]`
const NAMES = `/Encoding << /Type /Encoding /Differences [${ALPHA} ${LETTERS.map(({ name }) => `/${name}`).join(' ')}] >>`
const toUnicode = (digits: number, codes = ALL) =>
  stream(`/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CMapName /Letters def
/CMapType 2 def
1 begincodespacerange
<${'0'.repeat(digits)}> <${'f'.repeat(digits)}>
endcodespacerange
1 beginbfrange
<${hex(codes[0]!, digits)}> <${hex(codes[2]!, digits)}> <03b1>
endbfrange
1 beginbfchar
<${hex(codes[3]!, digits)}> <03b400660069>
endbfchar
endcmap
end
end`)
const simple = (subtype: string, entries: string, file: string, program: Buffer): Kind => ({
  objects: [
    `<< /Type /Font /Subtype /${subtype} /BaseFont /AAAAAA+Letters ${WIDTHS} ${entries} /FontDescriptor 101 0 R /ToUnicode 102 0 R >>`,
    `<< ${DESCRIPTOR} /CharSet (/alpha/beta/gamma/delta) /${file} 103 0 R >>`,
    toUnicode(2),
    program,
  ],
})
const composite = (subtype: string, file: string, program: Buffer): Kind => ({
  codeOf: (code) => hex(code - ALPHA + 1, 4),
  objects: [
    '<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+Letters /Encoding /Identity-H /DescendantFonts [104 0 R] /ToUnicode 102 0 R >>',
    `<< ${DESCRIPTOR} /CIDSet 105 0 R /${file} 103 0 R >>`,
    toUnicode(4, [1, 2, 3, 4]),
    program,
    `<< /Type /Font /Subtype /${subtype} /BaseFont /AAAAAA+Letters /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 /W [1 [${LETTERS.map(({ width }) => width).join(' ')}]] /CIDToGIDMap /Identity /FontDescriptor 101 0 R >>`,
    stream(Buffer.of(0xf8)),
  ],
})

const KINDS: Record<string, Kind> = {
  'a Type 1 font': simple('Type1', NAMES, 'FontFile', stream(type1Of(LETTERS))),
  'a Type 1 font with its own codes': simple('Type1', '', 'FontFile', stream(type1Of(LETTERS))),
  'a CFF font': simple('Type1', '', 'FontFile3', stream(cffOf(LETTERS), '/Subtype /Type1C')),
  'a TrueType font': simple('TrueType', '', 'FontFile2', stream(trueTypeOf(LETTERS))),
  'a TrueType font for glyphs by number': composite(
    'CIDFontType2',
    'FontFile2',
    stream(trueTypeOf(LETTERS)),
  ),
  'a CFF font for glyphs by number': composite(
    'CIDFontType0',
    'FontFile3',
    stream(cffOf(LETTERS), '/Subtype /CIDFontType0C'),
  ),
  'a CFF font with nothing for the letters that it left out': composite(
    'CIDFontType0',
    'FontFile3',
    stream(cffByNumberOf(LETTERS), '/Subtype /CIDFontType0C'),
  ),
  'a Type 3 font': {
    objects: [
      `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] ${WIDTHS} ${NAMES} /ToUnicode 101 0 R /Resources << >> /CharProcs << ${LETTERS.map(({ name }, index) => `/${name} ${102 + index} 0 R`).join(' ')} >> >>`,
      toUnicode(2),
      ...LETTERS.map(({ width, box }) => stream(`${width} 0 d0 ${box.join(' ')} re f`)),
    ],
  },
}

const showing = (codes: readonly number[], codeOf = (code: number) => hex(code, 2)) =>
  codes.length ? `BT /Letters 40 Tf 20 100 Td <${codes.map(codeOf).join('')}> Tj ET\n` : ''
const fileOf = ({ objects, codeOf }: Kind, codes: readonly number[]) =>
  pdfOf([{ drawing: showing(codes, codeOf), fonts: '/Letters 100 0 R' }], objects)

const load = (file: Uint8Array) => PDFDocument.load(file, { updateMetadata: false })
async function emptied(file: Uint8Array, all: Uint8Array) {
  const document = await load(file)
  const fonts = await emptyFonts(document, drawnFontsOf(await load(all)))
  return { document, fonts, bytes: await document.save() }
}

const pagePixels = (file: Uint8Array) =>
  chainPdfium(async () => {
    const pdfium = await loadPdfium()
    return withDocument(pdfium, file, async (document) => pixelsOf(pdfium, document, 0, 1))
  })
const hasInk = (pixels: Uint8Array) => pixels.some((value, index) => index % 4 < 3 && value < 128)

const unpacked = (object: PDFObject) =>
  object instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(object).decode()) : undefined
const objectsOf = (document: PDFDocument) =>
  document.context.enumerateIndirectObjects().map(([, object]) => object)

async function everythingOf(file: Uint8Array): Promise<string> {
  const copy = await PDFDocument.create({ updateMetadata: false })
  copy.addPage((await copy.copyPages(await load(file), [0]))[0])
  await copy.flush()
  return objectsOf(copy)
    .map((object) => {
      const bytes = unpacked(object)
      const dict = object instanceof PDFRawStream ? object.dict : object
      const program = bytes?.includes('eexec\n') ? decodedType1(bytes) : ''
      return `${String(dict)}\n${bytes?.toString('latin1') ?? ''}\n${program}`
    })
    .join('\n')
}

const programIn = (document: PDFDocument) => {
  const keys = ['FontFile', 'FontFile2', 'FontFile3'].map((key) => PDFName.of(key))
  const descriptor = objectsOf(document).find(
    (object) => object instanceof PDFDict && keys.some((key) => object.has(key)),
  ) as PDFDict
  const key = keys.find((each) => descriptor.has(each))!
  return { descriptor, key, stream: descriptor.lookup(key) as PDFRawStream }
}

describe.each(Object.entries(KINDS))('%s that drew letters which are gone', (_, kind) => {
  test('draws the others as before', async () => {
    const file = fileOf(kind, STILL_DRAWN)
    const { bytes, fonts } = await emptied(file, fileOf(kind, ALL))
    expect(hasInk(await pagePixels(file))).toBe(true)
    expect(await pagePixels(bytes)).toEqual(await pagePixels(file))
    expect(fonts).toHaveLength(1)
    expect(await drawTheSame(file, bytes, fonts)).toBe(true)
  })

  test('says nothing of the gone ones', async () => {
    const file = fileOf(kind, STILL_DRAWN)
    expect(await everythingOf(file)).toMatch(OF_THE_GONE)
    const { bytes } = await emptied(file, fileOf(kind, ALL))
    const left = await everythingOf(bytes)
    expect(left).not.toMatch(OF_THE_GONE)
    expect(left).toMatch(/03b3/i)
    expect(left).not.toMatch(/CharSet|CIDSet/)
  })
})

describe.each(
  Object.entries(KINDS).filter(([, { objects }]) => /FontFile/.test(String(objects[1]))),
)('the program of %s', (_, kind) => {
  test('draws nothing for a letter that is gone, whoever asks for it', async () => {
    const gone = fileOf(kind, [BETA, DELTA])
    expect(hasInk(await pagePixels(gone))).toBe(true)
    const { document } = await emptied(fileOf(kind, STILL_DRAWN), fileOf(kind, ALL))
    const asking = await load(gone)
    const { descriptor, key, stream: whole } = programIn(asking)
    const left = programIn(document).stream
    descriptor.set(key, asking.context.register(PDFRawStream.of(whole.dict.clone(), left.contents)))
    expect(hasInk(await pagePixels(await asking.save()))).toBe(false)
  })

  test('has the width of no letter that is gone', async () => {
    const { document } = await emptied(fileOf(kind, STILL_DRAWN), fileOf(kind, ALL))
    const left = unpacked(programIn(document).stream)!
    for (const width of [613, 811])
      expect(left.includes(Buffer.of(width >> 8, width & 0xff))).toBe(false)
  })
})

test.each([
  ['a CFF font', FIRST_OWN_STRING],
  ['a CFF font with nothing for the letters that it left out', 1],
])('the program of %s does not keep the list of names that HarfBuzz wrote', async (kind, first) => {
  const { document } = await emptied(fileOf(KINDS[kind]!, STILL_DRAWN), fileOf(KINDS[kind]!, ALL))
  const alphaToGamma = Buffer.of(1, first >> 8, first & 0xff, 2)
  expect(unpacked(programIn(document).stream)!.includes(alphaToGamma)).toBe(false)
})

describe('the letters of a removed name are in no font', () => {
  const [HEADER, H_OF_HARRIET] = ['beginbfchar', /<0048>/]
  const removedFrom = async (file: Uint8Array) => {
    const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
    const left = await load(bytes)
    return { maps: await everythingIn(bytes), program: unpacked(programIn(left).stream)! }
  }
  const letter = pdfOf(
    [{ drawing: inGlyphs(NAME, 100, 200) + inGlyphs('May', 20, 20), fonts: '/G 100 0 R' }],
    glyphFont(100),
  )

  test('when another page draws with the same program in a font of its own', async () => {
    const font = glyphFont(100)
    const file = pdfOf(
      [
        { drawing: inGlyphs(NAME, 100, 200), fonts: '/G 100 0 R' },
        { drawing: inGlyphs('May', 20, 20), fonts: '/G 105 0 R' },
      ],
      [...font, font[0]!],
    )
    const [alone, shared] = [await removedFrom(letter), await removedFrom(file)]
    expect(shared.program).toEqual(alone.program)
    expect(shared.maps).toContain(HEADER)
    expect(shared.maps).not.toMatch(H_OF_HARRIET)
  })

  test('when the file wrote the font a second time under its number', async () => {
    const again = Buffer.from(letter)
      .toString('latin1')
      .replace(/\b(10[0-4]) 0 (obj|R)/g, '$1 1 $2')
    const [once, twice] = [
      await removedFrom(letter),
      await removedFrom(Buffer.from(again, 'latin1')),
    ]
    expect(twice.program).toEqual(once.program)
    expect(twice.maps).not.toMatch(H_OF_HARRIET)
  })
})

test('a font whose letters are told by a map of the standard still has them told', async () => {
  const kind = KINDS['a TrueType font for glyphs by number']!
  const objects = [...kind.objects]
  objects[2] = stream(
    Buffer.from(
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /Adobe-Korea1-UCS2 usecmap 1 beginbfchar <0002> <03b2> endbfchar endcmap end end',
    ),
  )
  const { bytes } = await emptied(
    fileOf({ ...kind, objects }, STILL_DRAWN),
    fileOf({ ...kind, objects }, ALL),
  )
  const left = await everythingOf(bytes)
  expect(left).toContain('/Adobe-Korea1-UCS2 usecmap')
  expect(left).not.toMatch(/03b2/i)
})

describe('a font of a cleared file', () => {
  const trueType = KINDS['a TrueType font']!

  test('stays as it is when none of its letters is gone', async () => {
    const file = fileOf(trueType, STILL_DRAWN)
    const { document, fonts } = await emptied(file, file)
    expect(fonts).toEqual([])
    expect(unpacked(programIn(document).stream)).toEqual(trueTypeOf(LETTERS))
  })

  test('has nothing left when no letter of it is drawn', async () => {
    const { bytes } = await emptied(fileOf(trueType, []), fileOf(trueType, ALL))
    expect(await everythingOf(bytes)).not.toMatch(/alpha|beta|gamma|delta|03b\d/i)
  })

  test('keeps the letters that another font draws with the same program', async () => {
    const pages = (first: readonly number[]) =>
      pdfOf(
        [
          {
            drawing: showing(first) + showing([BETA]).replace('/Letters', '/Others'),
            fonts: '/Letters 100 0 R /Others 104 0 R',
          },
        ],
        [...trueType.objects, trueType.objects[0]!],
      )
    const file = pages([ALPHA])
    const { bytes, fonts } = await emptied(file, pages([ALPHA, DELTA]))
    expect(await pagePixels(bytes)).toEqual(await pagePixels(file))
    expect(await drawTheSame(file, bytes, fonts)).toBe(true)
    const left = await everythingOf(bytes)
    expect(left).toMatch(/beta/)
    expect(left).not.toMatch(/gamma|delta/)
  })

  test('stays whole when somebody types with it in the fields', async () => {
    const objects = trueType.objects.map((object) =>
      typeof object === 'string' ? object.replaceAll('AAAAAA+', '') : object,
    )
    const withField = (codes: readonly number[]) =>
      pdfOf(
        [{ drawing: showing(codes), fonts: '/Letters 100 0 R' }],
        objects,
        '/AcroForm << /Fields [] /DR << /Font << /Letters 100 0 R >> >> >>',
      )
    const { document, fonts } = await emptied(withField(STILL_DRAWN), withField(ALL))
    expect(fonts).toEqual([])
    expect(unpacked(programIn(document).stream)).toEqual(trueTypeOf(LETTERS))
  })

  test('refuses when its program cannot be read', async () => {
    const broken = simple('TrueType', '', 'FontFile2', stream('not a font'))
    const refused = emptied(fileOf(broken, STILL_DRAWN), fileOf(broken, ALL))
    await expect(refused).rejects.toThrow(LeftoverError)
    await expect(refused).rejects.toMatchObject({ places: [{ page: 0 }] })
  })

  test('is not the same when one of its letters is drawn in another way', async () => {
    const taller = LETTERS.map((letter) =>
      letter.code === GAMMA ? { ...letter, box: [20, 300, 601, 311] as const } : letter,
    )
    const other = simple('TrueType', '', 'FontFile2', stream(trueTypeOf(taller)))
    const file = fileOf(trueType, STILL_DRAWN)
    const [font] = [...drawnCodesOf(await load(file)).keys()]
    expect(await drawTheSame(file, fileOf(other, STILL_DRAWN), [font as never])).toBe(false)
  })
})
