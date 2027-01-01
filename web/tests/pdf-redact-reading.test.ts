import { PDFDocument, PDFRawStream } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { redactForGood, type Area } from '../pdf/redact'
import { readPages } from '../pdf/redact/shown-pages'
import {
  changedWith,
  everythingIn,
  glyphFont,
  inGlyphs,
  NAME,
  ON_FIRST_PAGE,
  REFUSE,
  refusalOf,
} from './redacted-pdfs'
import { trueTypeOf } from './small-fonts'

const textOf = async (file: Uint8Array) =>
  (await readPages(file, await PDFDocument.load(file)))[0]!.readings[0]?.text ?? ''
const titleOf = async (file: Uint8Array) => (await PDFDocument.load(file)).getTitle()
const titled = (file: Uint8Array, title: string) =>
  changedWith(file, (document) => document.setTitle(title))

describe('letters at the edge of an area', () => {
  test('stay when only their line reaches into it', async () => {
    const file = pdfOf([{ drawing: `${text(NAME, 100, 110)}${text('zero, now', 100, 100)}` }])
    const area: Area = { page: 0, rect: [98, 107.5, 202, 122] }
    const { bytes } = await redactForGood(file, [area], REFUSE)
    expect(await textOf(bytes)).toBe('zero, now')
  })

  test('do not reach into what is drawn black when they are of the next line', async () => {
    const file = pdfOf([{ drawing: `${text(NAME, 100, 110)}${text('Oliver', 100, 97)}` }])
    const { bytes, areas } = await redactForGood(
      file,
      [{ page: 0, rect: [98, 105, 202, 122] }],
      REFUSE,
    )
    expect(await textOf(bytes)).toBe('Oliver')
    const [left, bottom, right, top] = areas[0]!.rect
    expect([left, right, top]).toEqual([98, 202, 122])
    expect(bottom).toBeGreaterThan(105)
    expect(bottom).toBeLessThan(108)
  })

  const inKorean = (words: string, x: number, y: number) =>
    `BT /K 40 Tf ${x} ${y} Td <${Buffer.from(words, 'utf16le').swap16().toString('hex')}> Tj ET\n`
  const korean = (drawing: string) =>
    pdfOf(
      [{ drawing, fonts: '/K 100 0 R' }],
      [
        '<< /Type /Font /Subtype /Type0 /BaseFont /Batang /Encoding /UniKS-UTF16-H /DescendantFonts [101 0 R] >>',
        '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Batang /DW 1000 /FontDescriptor 102 0 R /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> >>',
        '<< /Type /FontDescriptor /FontName /Batang /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 80 >>',
      ],
    )

  test('go when the area covers most of them and nobody knows their shape', async () => {
    const file = await titled(korean(inKorean('제갈민서', 20, 100)), '제갈민서')
    const { bytes } = await redactForGood(file, [{ page: 0, rect: [22, 102, 178, 130] }], REFUSE)
    expect(await textOf(bytes)).toBe('')
    expect(await titleOf(bytes)).toBe('■■■')
  })

  test('stay when they begin where the area ends', async () => {
    const file = korean(inKorean('제갈민서', 20, 100))
    const { bytes } = await redactForGood(file, [{ page: 0, rect: [20, 98, 100, 138] }], REFUSE)
    expect(await textOf(bytes)).toBe('민서')
  })

  test('are told when letters beside the area would go with them', async () => {
    const file = korean(`${inKorean('갈', 20, 100)}${text('I', 22, 110)}`)
    const { message, places } = await refusalOf(file, [{ page: 0, rect: [35, 105, 70, 136] }])
    expect(message).toBe('Letters that stand outside of the areas would change as well')
    expect(places).toEqual([{ page: 0, rect: expect.any(Array) as Area['rect'] }])
  })
})

test('a name is found that a small letter above the line follows', async () => {
  const note = 'BT /F 7 Tf 118 24 Td (a) Tj ET\n'
  const file = pdfOf([
    { drawing: text(NAME, 100, 200) },
    { drawing: `${text(NAME, 20, 20)}${note}` },
  ])
  expect((await refusalOf(file, [ON_FIRST_PAGE])).places).toHaveLength(1)
})

test('letters of Arabic that are drawn as one are read in their order', async () => {
  const name = 'الأحمد'
  const drawn = ['د', 'م', 'ح', 'لأ', 'ا']
  const [CODE, SIZE] = [65, 40]
  const program = trueTypeOf(
    drawn.map((_, index) => ({
      name: `g${index}`,
      code: CODE + index,
      unicode: CODE + index,
      width: 500,
      box: [50, 0, 400, 700],
    })),
  )
  const inUnicode = (words: string) => Buffer.from(words, 'utf16le').swap16().toString('hex')
  const file = pdfOf(
    [{ drawing: `BT /Arabic ${SIZE} Tf 100 100 Td (ABCDE) Tj ET\n`, fonts: '/Arabic 100 0 R' }],
    [
      `<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAA+Arabic /FirstChar ${CODE} /LastChar ${CODE + 4} /Widths [500 500 500 500 500] /FontDescriptor 101 0 R /ToUnicode 103 0 R >>`,
      '<< /Type /FontDescriptor /FontName /AAAAAA+Arabic /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 900 /Descent 0 /CapHeight 700 /StemV 80 /FontFile2 102 0 R >>',
      stream(program),
      stream(
        `begincmap 1 begincodespacerange <00> <ff> endcodespacerange 5 beginbfchar ${drawn
          .map((said, index) => `<${(CODE + index).toString(16)}> <${inUnicode(said)}>`)
          .join('\n')} endbfchar endcmap`,
      ),
    ],
  )
  const { bytes } = await redactForGood(
    await titled(file, `مرحبا ${name}`),
    [{ page: 0, rect: [98, 95, 210, 140] }],
    REFUSE,
  )
  expect(await titleOf(bytes)).toBe('مرحبا ■■■')
})

describe('a name that is drawn letter by letter', () => {
  const COVERED: Area = { page: 0, rect: [98, 195, 330, 215] }
  const letters = [...NAME].map((said, index) => ({ said, index }))
  const spaced = (room: number) =>
    text(NAME, 100, 200).replace('BT ', `BT ${room} Tc `).replace(' ET', ' 0 Tc ET')
  const widthOf = async (said: string) =>
    (await (await PDFDocument.create()).embedFont('Helvetica')).widthOfTextAtSize(said, 12)
  const inBoxes = async () =>
    (
      await Promise.all(
        letters.map(async ({ said, index }) =>
          said === ' ' ? '' : text(said, 107 + 13 * index - (await widthOf(said)) / 2, 200),
        ),
      )
    ).join('')
  const twice = async () =>
    (
      await Promise.all(
        letters.map(async ({ said, index }) => {
          const x = 100 + (await widthOf(NAME.slice(0, index)))
          return said === ' ' ? '' : text(said, x, 200) + text(said, x + 0.3, 200)
        }),
      )
    ).join('')

  test.each([
    ['with little room between its letters', () => spaced(2)],
    ['with much room between its letters', () => spaced(6)],
    ['with spaces between its letters', () => text('H a r r i e t   B l a c k w o o d', 100, 200)],
    ['in boxes', inBoxes],
    ['twice, to look bold', twice],
  ])('%s is found in other places', async (_, draw) => {
    const drawing = await draw()
    const file = await titled(pdfOf([{ drawing }]), 'For Blackwood')
    const { bytes } = await redactForGood(file, [COVERED], REFUSE)
    expect(await titleOf(bytes)).toBe('For ■■■')
    const shown = pdfOf([{ drawing: drawing + text('Mr. Blackwood signs', 100, 100) }])
    const { places } = await refusalOf(shown, [COVERED])
    expect(places).toEqual([{ page: 0, rect: expect.any(Array) as Area['rect'] }])
  })

  test('with spaces that the font names otherwise is found as well', async () => {
    const page = { drawing: inGlyphs([...NAME].join(' '), 100, 200), fonts: '/G 100 0 R' }
    const file = pdfOf([page], glyphFont(100, { space: '\u0001' }))
    const { bytes } = await redactForGood(await titled(file, 'For Blackwood'), [COVERED], REFUSE)
    expect(await titleOf(bytes)).toBe('For ■■■')
  })

  test('does not make one word of short words', async () => {
    const drawing = text('This is a man', 100, 200)
    const file = await titled(pdfOf([{ drawing }]), 'Isaman')
    const { bytes } = await redactForGood(file, [COVERED], REFUSE)
    expect(await titleOf(bytes)).toBe('Isaman')
  })
})

describe('letters are read that PDFium does not know', () => {
  const glyph = stream('500 0 0 0 500 700 d1 0 0 400 700 re f')
  const LETTERS = [...new Set(NAME.replace(' ', ''))]
  const codes = [...NAME].map((letter) => (letter === ' ' ? ' ' : LETTERS.indexOf(letter) + 65))
  const drawn = codes.map((code) => (code === ' ' ? ' ' : String.fromCharCode(code))).join('')
  const byNames = pdfOf(
    [{ drawing: `BT /N 12 Tf 100 200 Td (${drawn}) Tj ET`, fonts: '/N 100 0 R' }],
    [
      `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 32 /LastChar 90 /Widths [${'500 '.repeat(59)}] /Resources << >> /Encoding << /Differences [32 /space 65 ${LETTERS.map((letter) => `/${letter}`).join(' ')}] >> /CharProcs << /space 101 0 R ${LETTERS.map((letter) => `/${letter} 102 0 R`).join(' ')} >> >>`,
      stream('500 0 d0'),
      glyph,
    ],
  )
  const inGlyphFont = (font: (string | Buffer)[]) =>
    pdfOf([{ drawing: inGlyphs(NAME, 100, 200), fonts: '/G 100 0 R' }], font)

  const [font, below, ...rest] = glyphFont(100) as [string, string, ...Buffer[]]
  const sameCodes = font.replace('/ToUnicode 104 0 R', '/ToUnicode /Identity-H')
  const inUtf16 = `BT /G 12 Tf 100 200 Td <${Buffer.from(NAME, 'utf16le').swap16().toString('hex')}> Tj ET`
  const withCodes = (descendant: string) =>
    pdfOf(
      [{ drawing: inUtf16, fonts: '/G 100 0 R' }],
      [sameCodes, descendant, ...rest, stream(Buffer.alloc(512, Buffer.from([0, 1])))],
    )

  test.each([
    ['by the names of drawn glyphs', byNames],
    ['by a map that miscounts its entries', inGlyphFont(glyphFont(100, { map: 'miscounted' }))],
    ['by codes that are the letters', withCodes(below.replace('/Identity ', '105 0 R '))],
  ])('%s', async (_, file) => {
    expect(await textOf(file)).toBe(NAME)
    const { bytes } = await redactForGood(await titled(file, NAME), [ON_FIRST_PAGE], REFUSE)
    expect(await titleOf(bytes)).toBe('■■■')
    expect(await textOf(bytes)).toBe('')
  })

  test('but not by names that only repeat the codes, as those of bitmaps do', async () => {
    const name = 'Alice Goodwill'
    const letters = [...new Set(name.replace(' ', ''))].map((letter) => letter.charCodeAt(0))
    const differences = letters.map((code) => `${code} /a${code}`).join(' ')
    const drawings = letters.map((code) => `/a${code} 102 0 R`).join(' ')
    const file = pdfOf(
      [{ drawing: `BT /N 12 Tf 100 200 Td (${name}) Tj ET`, fonts: '/N 100 0 R' }],
      [
        `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 32 /LastChar 122 /Widths [${'500 '.repeat(91)}] /Resources << >> /Encoding << /Differences [32 /space ${differences}] >> /CharProcs << /space 101 0 R ${drawings} >> >>`,
        stream('500 0 d0'),
        glyph,
      ],
    )
    const { message } = await refusalOf(await titled(file, name), [ON_FIRST_PAGE])
    expect(message).toContain('does not say which letters stand in the areas')
  })

  test('but not by codes that can be numbers of glyphs', async () => {
    const { message } = await refusalOf(withCodes(below), [ON_FIRST_PAGE])
    expect(message).toContain('does not say which letters stand in the areas')
  })
})

test('a font that PDFium passes over is refused', async () => {
  const file = pdfOf([
    {
      drawing: `${text(NAME, 100, 200)}BT /State gs 100 100 Td (${NAME}) Tj ET`,
      resources:
        '/ExtGState << /State << /Font [<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >> 12] >> >>',
    },
  ])
  expect((await refusalOf(file, [ON_FIRST_PAGE])).message).toContain('font')
})

describe('letters that the file does not name, outside of the areas', () => {
  const unnamed = [
    `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 65 /LastChar 90 /Widths [${'500 '.repeat(26)}] /Resources << >> /Encoding << /Differences [65 ${Array.from({ length: 26 }, (_, index) => `/g${index}`).join(' ')}] >> /CharProcs << ${Array.from({ length: 26 }, (_, index) => `/g${index} 101 0 R`).join(' ')} >> >>`,
    stream('500 0 0 0 500 700 d1 0 0 400 700 re f'),
  ]
  const beside = (drawing: string) =>
    pdfOf(
      [
        { drawing: text(NAME, 100, 200) },
        { drawing: `${text('Second page', 20, 250)}${drawing}`, fonts: '/U 100 0 R' },
      ],
      unnamed,
    )
  const signs = (letters: string) => `BT /U 12 Tf 20 100 Td (${letters}) Tj ET\n`
  const griffith = pdfOf(
    [
      { drawing: text('Griffith', 100, 200) },
      {
        drawing: 'BT /F 12 Tf 20 100 Td (Gri) Tj /U 12 Tf (A) Tj /F 12 Tf (th) Tj ET',
        fonts: '/U 100 0 R',
      },
    ],
    unnamed,
  )
  const UNNAMED = [{ page: 1, rect: expect.any(Array) as Area['rect'] }]

  test.each([
    ['as many as the word has', beside(signs('ABCDEFG'))],
    ['each in a cell of its own', beside(signs('ABCDEFG').replace('12 Tf', '12 Tf 8 Tc'))],
    ['one inside of the word', griffith],
    [
      'in a pattern',
      pdfOf(
        [
          {
            drawing: `${text(NAME, 100, 200)}/Pattern cs /P scn 0 0 90 90 re f`,
            resources: '/Pattern << /P 102 0 R >>',
          },
        ],
        [
          ...unnamed,
          stream(
            signs('ABCDEFG'),
            '/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 90 120] /XStep 90 /YStep 120 /Resources << /Font << /U 100 0 R >> >>',
          ),
        ],
      ),
    ],
  ])('are refused with their place, or listed: %s', async (_, file) => {
    const { message, places } = await refusalOf(file, [ON_FIRST_PAGE])
    expect(message).toContain('letters that the file does not name')
    const { unread, stillShown } = await redactForGood(file, [ON_FIRST_PAGE], {
      ...REFUSE,
      elsewhere: 'keep',
    })
    expect(unread).toEqual(places)
    expect(stillShown).toEqual([])
  })

  test('are told with the page and the rectangle', async () => {
    const { places } = await refusalOf(beside(signs('ABCDEFG')), [ON_FIRST_PAGE])
    expect(places).toEqual(UNNAMED)
  })

  test('are let be when they are too few to be the word', async () => {
    const file = beside(`${signs('AB')}BT /U 12 Tf 20 50 Td (C) Tj /F 12 Tf (Deliver) Tj ET`)
    expect((await redactForGood(file, [ON_FIRST_PAGE], REFUSE)).unread).toEqual([])
  })
})

describe('a sign that the file does not name, inside of an area', () => {
  const BULLET = 0
  const signs = (codes: string, x: number) => `BT /S 12 Tf ${x} 200 Td <${codes}> Tj ET\n`
  const listed = (codes: string, name = text(NAME, 120, 200)) => {
    const glyph = (box: [number, number, number, number], index: number) => ({
      name: `s${index}`,
      code: 0xf0b7 + index,
      unicode: 0xf0b7 + index,
      width: 500,
      box,
    })
    const program = trueTypeOf([
      glyph([100, 200, 300, 400], BULLET),
      glyph([0, 0, 0, 0], 1),
      glyph([100, 0, 400, 700], 2),
    ])
    return pdfOf(
      [{ drawing: signs(codes, 100) + name, fonts: '/S 100 0 R' }],
      [
        '<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+S /Encoding /Identity-H /DescendantFonts [101 0 R] >>',
        '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+S /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 /CIDToGIDMap /Identity /FontDescriptor 102 0 R >>',
        '<< /Type /FontDescriptor /FontName /AAAAAA+S /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 900 /Descent 0 /CapHeight 700 /StemV 80 /FontFile2 103 0 R >>',
        stream(program),
      ],
    )
  }
  const area: Area = { page: 0, rect: [98, 196, 230, 212] }

  test.each([
    ['a bullet', '0001'],
    ['a bullet and a letter without a drawing', '00010002'],
  ])('is no reason to refuse: %s', async (_, codes) => {
    const { bytes } = await redactForGood(listed(codes), [area], REFUSE)
    expect(await textOf(bytes)).toBe('')
  })

  test('is one when it can be a letter of a word', async () => {
    const { message } = await refusalOf(listed('00010003'), [area])
    expect(message).toContain('does not say which letters stand in the areas')
  })
})

describe('a word that is also a name of the format', () => {
  const WORD = 'AcroForm'
  const area: Area = { page: 0, rect: [98, 196, 202, 212] }
  const fileWith = (ordering: string) =>
    pdfOf(
      [{ drawing: text(WORD, 100, 200), entries: '/Tool 100 0 R' }],
      [`<< /Registry (Adobe) /Ordering (${ordering}) >>`],
      '/AcroForm << /Fields [] >>',
    )

  test('is no leftover as a name', async () => {
    const { bytes } = await redactForGood(fileWith('Identity'), [area], REFUSE)
    expect(await textOf(bytes)).toBe('')
  })

  test('is one in a text', async () => {
    expect((await refusalOf(fileWith(WORD), [area])).message).toContain(
      'still in the bytes of the file',
    )
  })
})

describe('a text that only begins as the removed one', () => {
  test.each([
    ['Section 1', 'Section 12 applies', 'Section 12'],
    ['Bill', 'Billing', 'Billing'],
    ['Agreement', 'Agreements', 'Agreements'],
  ])('stays: %s, %s', async (removed, other, title) => {
    const drawing = text(removed, 100, 200) + text(other, 100, 100)
    const file = await titled(pdfOf([{ drawing }]), title)
    const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], { ...REFUSE, elsewhere: 'keep' })
    expect(await textOf(bytes)).toBe(other)
    expect(await titleOf(bytes)).toContain(title.replace('Section', ''))
  })
})

describe('a file that is not whole', () => {
  const named = (entries = '', more: string[] = []) =>
    pdfOf([{ drawing: text(NAME, 100, 200), entries }], more)
  const written = (file: Uint8Array, from: string, to: string) =>
    new Uint8Array(Buffer.from(Buffer.from(file).toString('latin1').replace(from, to), 'latin1'))

  test.each([
    ['has no catalog', '/Type /Catalog /Pages', '/Tipe /Catalog /Pages'],
    ['has no start', 'startxref\n', 'startxref\nx'],
  ])('is refused as damaged when it %s', async (_, from, to) => {
    const refusal = await refusalOf(written(named(), from, to), [ON_FIRST_PAGE])
    expect(refusal.message).toBe('The file is damaged, and not all of it can be read')
    expect(refusal.cause).toBeInstanceOf(Error)
  })

  test('is read when a part of a page is packed and has nothing in it', async () => {
    const file = await changedWith(named(), (document) => {
      const packed = document.context.obj({ Filter: 'FlateDecode' })
      const empty = PDFRawStream.of(packed, new Uint8Array())
      document.getPage(0).node.addContentStream(document.context.register(empty))
    })
    const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
    expect(await everythingIn(bytes)).not.toContain('Harriet')
  })

  test('is told from one with a password', async () => {
    const locked = written(named(), '/Root 1 0 R', '/Root 1 0 R /Encrypt << /Filter /Standard >>')
    await expect(redactForGood(locked, [ON_FIRST_PAGE], REFUSE)).rejects.toThrow('is encrypted')
  })

  test('is read when a comment of its list is missing', async () => {
    const { bytes } = await redactForGood(
      named('/Annots [100 0 R]', ['null']),
      [ON_FIRST_PAGE],
      REFUSE,
    )
    expect(await everythingIn(bytes)).not.toContain(NAME)
  })
})
