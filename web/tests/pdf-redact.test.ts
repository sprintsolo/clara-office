import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFString } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { inFontWithoutFile, pdfOf, stream, text } from '../library/files/tests/pdfs'
import { redactForGood, type Area, type RedactOptions } from '../pdf/redact'
import { readPages } from '../pdf/redact/shown-pages'
import { partsOf } from './pdf-parts'
import {
  changedWith,
  everythingIn,
  NAME,
  named,
  ON_FIRST_PAGE,
  REFUSE,
  refusalOf,
} from './redacted-pdfs'

const KEEP: RedactOptions = { elsewhere: 'keep', unreadableFiles: 'refuse' }
const ANY_NAME = /harriet|blackwood/i

const textsOf = async (file: Uint8Array) =>
  (await readPages(file, await PDFDocument.load(file, { updateMetadata: false }))).map(
    ({ readings }) => readings[0]?.text ?? '',
  )
const rounded = (places: readonly { page: number; rect?: Area['rect'] }[]) =>
  places.map(({ page, rect }) => ({ page, rect: rect?.map(Math.round) }))

describe('a name that is removed where a page shows it', () => {
  test('is in no other place of the file, and what does not have it stays', async () => {
    const { bytes, stillShown, changed } = await redactForGood(
      await named(),
      [ON_FIRST_PAGE],
      REFUSE,
    )
    expect(await everythingIn(bytes)).not.toMatch(ANY_NAME)
    expect(stillShown).toEqual([])
    expect(await textsOf(bytes)).toEqual(['Paid to in May, 48,500 won.', 'Second page'])
    expect(await partsOf(bytes)).toMatchObject({
      bookmarks: ['About ■■■ → 1'],
      links: ['0 → 1'],
      attachments: ['■■■.csv: item;price\npaper;12'],
      layers: ['Copy for ■■■: shown'],
    })
    const document = await PDFDocument.load(bytes, { updateMetadata: false })
    expect([document.getTitle(), document.getSubject()]).toEqual(['Letter to ■■■', 'Payment'])
    expect(await everythingIn(bytes)).not.toMatch(/covered note/i)
    expect(changed).toEqual(
      expect.arrayContaining([
        { before: { property: 'Title' }, after: { property: 'Title' } },
        { before: { property: 'Keywords' }, after: { property: 'Keywords' } },
        { before: { bookmark: [0] }, after: { bookmark: [0] } },
        { before: { attachment: 'pay.csv' }, after: null },
        { before: { attachment: 'harriet-blackwood.csv' }, after: { attachment: '■■■.csv' } },
        { before: { page: 0, rect: [20, 20, 60, 32] }, after: null },
        { before: { page: 0, rect: [340, 20, 360, 40] }, after: null },
        {
          before: { page: 0, rect: [200, 20, 220, 40] },
          after: { page: 0, rect: [200, 20, 220, 40] },
        },
      ]),
    )
    expect(changed.filter(({ before }) => 'field' in before)).toHaveLength(1)
  })

  test('is not found again when the new file is redacted once more', async () => {
    const once = await redactForGood(await named(), [ON_FIRST_PAGE], REFUSE)
    const twice = await redactForGood(once.bytes, [ON_FIRST_PAGE], REFUSE)
    expect(twice.changed).toEqual([])
    expect(await partsOf(twice.bytes)).toEqual(await partsOf(once.bytes))
  })

  test('can be under several areas of a page', async () => {
    const areas: Area[] = [
      { page: 0, rect: [98, 196, 141, 212] },
      { page: 0, rect: [141, 196, 202, 212] },
      { page: 0, rect: [18, 196, 64, 212] },
    ]
    const { bytes } = await redactForGood(await named(), areas, REFUSE)
    expect(await everythingIn(bytes)).not.toMatch(ANY_NAME)
    expect((await textsOf(bytes))[0]).toBe('in May, 48,500 won.')
  })

  test('can be removed with more areas than a page has', async () => {
    const small = Array.from({ length: 520 }, (_, index): Area => {
      const [left, bottom] = [20 + (index % 40) * 5, 220 + Math.floor(index / 40) * 5]
      return { page: 0, rect: [left, bottom, left + 4, bottom + 4] }
    })
    const { bytes } = await redactForGood(await named(), [...small, ON_FIRST_PAGE], REFUSE)
    expect(await everythingIn(bytes)).not.toMatch(ANY_NAME)
  })
})

describe('a name that a page shows in another place as well', () => {
  const twice = pdfOf([
    { drawing: text(NAME, 100, 200) },
    { drawing: `${text('Signed by Harriet', 20, 200)}${text('Blackwood in May', 20, 180)}` },
  ])

  test('is refused with the places, one for each line', async () => {
    const { places } = await refusalOf(twice, [ON_FIRST_PAGE])
    expect(rounded(places as Area[])).toEqual([
      { page: 1, rect: [77, 197, 113, 211] },
      { page: 1, rect: [20, 177, 78, 191] },
    ])
  })

  test('is kept there when that is wanted, and is told', async () => {
    const titled = await changedWith(twice, (document) => document.setTitle(NAME))
    const { bytes, stillShown } = await redactForGood(titled, [ON_FIRST_PAGE], KEEP)
    expect(stillShown.map(({ text, places }) => [text, places.length])).toEqual([[NAME, 2]])
    expect(await textsOf(bytes)).toEqual(['', 'Signed by Harriet\r\nBlackwood in May'])
    expect((await PDFDocument.load(bytes)).getTitle()).toBe('■■■')
  })

  test('is told when it stands in a pattern', async () => {
    const pattern = (area: string) =>
      pdfOf(
        [
          {
            drawing: `${text(NAME, 100, 200)}/Pattern cs /Fill scn ${area} re f`,
            resources: '/Pattern << /Fill 100 0 R >>',
          },
        ],
        [
          stream(
            text(NAME, 0, 0),
            '/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 120 20] /XStep 120 /YStep 20 /Resources << /Font << /F 101 0 R >> >>',
          ),
          '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        ],
      )
    const { places } = await refusalOf(pattern('20 20 200 100'), [ON_FIRST_PAGE])
    expect(places).toEqual([{ page: 0 }])
    const { stillShown } = await redactForGood(pattern('20 20 200 100'), [ON_FIRST_PAGE], KEEP)
    expect(stillShown).toEqual([{ text: NAME, places: [{ page: 0 }] }])
  })
})

describe('each of several texts that were removed is looked for on its own', () => {
  const NAMES = ['Harriet Blackwood', 'Oliver Fairbanks', 'Peter Quill', 'Ruth Achterberg']
  const areaAt = (left: number, bottom: number, right = left + 110): Area => ({
    page: 0,
    rect: [left, bottom - 4, right, bottom + 12],
  })
  const inRow = NAMES.map((name, index) => text(name, 20 + 120 * index, 200)).join('')
  const inColumn = NAMES.map((name, index) => text(name, 100, 200 - 16 * index)).join('')
  const PROSE = [
    'Reasons for the dismissal',
    'the work that was given to them was not done in time',
  ]

  test.each([
    [
      'names in a row, with an area for each',
      inRow,
      NAMES.map((_, i) => areaAt(20 + 120 * i, 200)),
    ],
    ['names in a row under one area', inRow, [areaAt(18, 200, 500)]],
    [
      'names in a column, with an area for each',
      inColumn,
      NAMES.map((_, i) => areaAt(98, 200 - 16 * i)),
    ],
    ['names in a column under one area', inColumn, [{ page: 0, rect: [98, 148, 210, 212] }]],
  ] satisfies [string, string, Area[]][])('%s', async (_, drawing, areas) => {
    const lower = drawing.replace(/\((.*?)\)/g, (all) => all.toLowerCase())
    const file = await changedWith(pdfOf([{ drawing: lower, size: [520, 300] }]), (document) =>
      document.setTitle('oliver fairbanks'),
    )
    const { bytes } = await redactForGood(file, areas, REFUSE)
    expect((await PDFDocument.load(bytes)).getTitle()).toBe('■■■')
  })

  test('and can be kept in another place', async () => {
    const other = pdfOf([
      { drawing: `${text('Harriet', 100, 200)}${text('Blackwood', 145, 200)}` },
      { drawing: text(`Signed by ${NAME}`, 100, 200) },
    ])
    const { stillShown } = await redactForGood(
      other,
      [areaAt(98, 200, 141), areaAt(143, 200)],
      KEEP,
    )
    expect(stillShown.map((each) => each.text)).toEqual([NAME])
  })

  test('a heading over a text', async () => {
    const drawing = `${text(PROSE[0]!, 100, 200)}${text(PROSE[1]!, 100, 170)}`
    const file = await changedWith(pdfOf([{ drawing, size: [520, 300] }]), (document) =>
      document.setTitle(PROSE[0]!),
    )
    const { bytes } = await redactForGood(file, [{ page: 0, rect: [98, 160, 500, 212] }], REFUSE)
    expect((await PDFDocument.load(bytes)).getTitle()).toBe('■■■')
  })
})

describe('a picture that is removed', () => {
  const picture = (red = 255) =>
    stream(
      Buffer.from([red, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9]),
      '/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8',
    )
  const AREA: Area = { page: 0, rect: [90, 90, 170, 170] }
  const drawn = (mark: number, left: number) =>
    `/Figure << /MCID ${mark} >> BDC q 60 0 0 60 ${left} 100 cm /P${mark} Do Q EMC\n`

  test('leaves no small picture of the page', async () => {
    const page = { resources: '/XObject << /P 100 0 R >>', entries: '/Thumb 101 0 R' }
    const file = pdfOf(
      [{ ...page, drawing: 'q 60 0 0 60 100 100 cm /P Do Q' }, { entries: '/Thumb 101 0 R' }],
      [picture(), picture(200)],
    )
    const { bytes } = await redactForGood(file, [AREA], REFUSE)
    const pages = (await PDFDocument.load(bytes)).getPages()
    expect(pages.map(({ node }) => node.has(PDFName.of('Thumb')))).toEqual([false, true])
  })

  test('may not be in the look of a comment as well', async () => {
    const withStamp = (red: number) =>
      pdfOf(
        [
          { drawing: 'q 60 0 0 60 100 100 cm /P Do Q', resources: '/XObject << /P 100 0 R >>' },
          { entries: '/Annots [101 0 R]' },
        ],
        [
          picture(),
          '<< /Type /Annot /Subtype /Stamp /Rect [20 20 80 80] /F 4 /AP << /N 102 0 R >> >>',
          stream(
            'q 60 0 0 60 0 0 cm /P Do Q',
            '/Type /XObject /Subtype /Form /BBox [0 0 60 60] /Resources << /XObject << /P 103 0 R >> >>',
          ),
          picture(red),
        ],
      )
    const { message, places } = await refusalOf(withStamp(255), [AREA])
    expect(message).toContain('picture')
    expect(places).toEqual([{ page: 1, rect: [20, 20, 80, 80] }])
    await redactForGood(withStamp(200), [AREA], REFUSE)
  })

  test('leaves no title in its tag, and leaves that of others', async () => {
    const tag = (mark: number, more: string) =>
      `<< /Type /StructElem /S /Figure /P 102 0 R /Pg 3 0 R /K ${mark} ${more} >>`
    const file = pdfOf(
      [
        {
          drawing: drawn(0, 100) + drawn(1, 200),
          resources: '/XObject << /P0 100 0 R /P1 106 0 R >>',
          entries: '/StructParents 0',
        },
      ],
      [
        picture(),
        '<< /Type /StructTreeRoot /K [102 0 R] /ParentTree 105 0 R >>',
        '<< /Type /StructElem /S /Document /P 101 0 R /K [103 0 R 104 0 R] >>',
        tag(0, '/T (The signature of Harriet)'),
        tag(1, '/T (The logo)'),
        '<< /Nums [0 [103 0 R 104 0 R]] >>',
        picture(200),
      ],
      '/MarkInfo << /Marked true >> /StructTreeRoot 101 0 R',
    )
    const said = await everythingIn((await redactForGood(file, [AREA], REFUSE)).bytes)
    expect(said).not.toContain('Harriet')
    expect(said.split('\n').filter((each) => each === 'The logo')).toHaveLength(1)
  })
})

describe('a field', () => {
  const look = (words: string) =>
    stream(
      text(words, 2, 4),
      '/Type /XObject /Subtype /Form /BBox [0 0 160 20] /Resources << /Font << /F 109 0 R >> >>',
    )
  const widget = (bottom: number, more: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Rect [20 ${bottom} 180 ${bottom + 20}] /AP << /N 105 0 R >> ${more} >>`
  const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  const withField = (places: string, field: string) =>
    pdfOf(
      [{ drawing: text('Name of the owner', 20, 250), entries: `/Annots [${places}]` }],
      [
        field,
        widget(100, '/Parent 100 0 R'),
        widget(60, '/Parent 100 0 R'),
        widget(20, `/FT /Tx /T (other) /V (${NAME})`),
        `<< /FT /Tx /T (kept) /V (Yes) >>`,
        look(NAME),
        ...['null', 'null', 'null'],
        FONT,
      ],
      `/AcroForm << /Fields [100 0 R 103 0 R 104 0 R] /CO [100 0 R] /DA (/F 12 Tf 0 g) /DR << /Font << /F 109 0 R >> >> >>`,
    )
  const FIELD = `<< /FT /Tx /T (owner) /V (${NAME}) /Kids [101 0 R 102 0 R] >>`
  const AREA: Area = { page: 0, rect: [30, 105, 60, 115] }

  test('goes with its value when an area is on it', async () => {
    const file = withField('101 0 R', FIELD.replace(' 102 0 R', ''))
    const { bytes, changed } = await redactForGood(file, [AREA], REFUSE)
    expect(await everythingIn(bytes)).not.toMatch(/harriet|blackwood|owner$/im)
    expect(
      (await PDFDocument.load(bytes))
        .getForm()
        .getFields()
        .map((each) => each.getName()),
    ).toEqual(['other', 'kept'])
    expect(changed).toEqual([{ before: { field: 'other' }, after: { field: 'other' } }])
  })

  test('that shows its value in another place is refused, or keeps it there', async () => {
    const file = withField('101 0 R 102 0 R', FIELD)
    const { places } = await refusalOf(file, [AREA])
    expect(rounded(places as Area[])).toEqual([{ page: 0, rect: [22, 61, 119, 75] }])
    const { bytes, stillShown } = await redactForGood(file, [AREA], KEEP)
    expect(stillShown).toHaveLength(1)
    const form = (await PDFDocument.load(bytes)).getForm()
    expect(form.getTextField('owner').getText()).toBe(NAME)
    expect(form.getTextField('other').getText()).toBe('■■■')
  })
})

describe('what cannot be made sure of is refused', () => {
  test('a page that the file does not have', async () => {
    const file = pdfOf([{ drawing: text(NAME, 100, 200) }])
    await expect(redactForGood(file, [{ ...ON_FIRST_PAGE, page: 1 }], REFUSE)).rejects.toThrow(
      'a page that the file does not have',
    )
  })

  test('a form that the file holds a second time', async () => {
    const file = pdfOf(
      [{ drawing: text(NAME, 100, 200) }],
      [stream(`<xdp><field>${NAME}</field></xdp>`)],
      '/AcroForm << /Fields [] /XFA 100 0 R >>',
    )
    expect((await refusalOf(file, [ON_FIRST_PAGE])).message).toContain('XFA')
  })

  test('letters of which the file does not say what they are', async () => {
    const file = inFontWithoutFile('AB', 'Unknown', 'Identity', 'Identity-H')
    const { places } = await refusalOf(file, [{ page: 0, rect: [0, 80, 400, 160] }])
    expect(places[0]).toMatchObject({ page: 0 })
  })

  test('a page that is kept aside', async () => {
    const file = pdfOf(
      [{ drawing: text(NAME, 100, 200) }],
      [
        '<< /Type /Template /MediaBox [0 0 400 300] /Contents 101 0 R /Resources << /Font << /F 102 0 R >> >> >>',
        stream(text(NAME, 100, 200)),
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      ],
      '/Names << /Templates << /Names [(form) 100 0 R] >> >>',
    )
    await refusalOf(file, [ON_FIRST_PAGE])
  })

  test('a picture that the file shows twice', async () => {
    const draw = 'q 50 0 0 50 100 180 cm /Same Do Q'
    const resources = '/XObject << /Same 100 0 R >>'
    const file = pdfOf(
      [
        { drawing: draw, resources },
        { drawing: draw, resources },
      ],
      [
        stream(
          Buffer.alloc(300),
          '/Type /XObject /Subtype /Image /Width 10 /Height 10 /ColorSpace /DeviceRGB /BitsPerComponent 8',
        ),
      ],
    )
    expect((await refusalOf(file, [ON_FIRST_PAGE])).places).toEqual([{ page: 0 }])
  })
})

test('one letter is looked for only beside the words around it', async () => {
  const file = pdfOf([
    { drawing: `${text('Plan', 20, 200)}${text('B', 50, 200)}${text('holds.', 62, 200)}` },
    { drawing: text('B is a letter, and so is A.', 20, 200) },
  ])
  const { bytes } = await redactForGood(file, [{ page: 0, rect: [49, 196, 59, 212] }], REFUSE)
  expect(await textsOf(bytes)).toEqual(['Plan holds.', 'B is a letter, and so is A.'])
})

test('a drawing that is only offered to the pages goes when it has the name', async () => {
  const file = await changedWith(
    pdfOf(
      [{ drawing: text(NAME, 100, 200) }, { drawing: text('Second page', 20, 200) }],
      [
        stream(text(NAME, 0, 0), '/Type /XObject /Subtype /Form /BBox [0 0 160 20]'),
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      ],
    ),
    ({ catalog, context }) => {
      const [drawing, font] = [PDFRef.of(100), PDFRef.of(101)]
      const offered = context.obj({ XObject: { Unused: drawing }, Font: { F: font } })
      catalog.Pages().set(PDFName.Resources, offered)
      catalog.Pages().traverse((node) => node.delete(PDFName.Resources))
    },
  )
  const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
  expect(await everythingIn(bytes)).not.toMatch(ANY_NAME)
  expect(await textsOf(bytes)).toEqual(['', 'Second page'])
})

test('names of parts that a program chose are changed wherever they are used', async () => {
  const file = pdfOf(
    [
      {
        drawing: `${text(NAME, 100, 200)}q 1 0 0 1 20 20 cm /HarrietPhoto Do Q /Harriet BMC ${text('Seen', 20, 100)} EMC`,
        resources: '/XObject << /HarrietPhoto 100 0 R >>',
      },
    ],
    [stream('0 0 50 50 re f', '/Type /XObject /Subtype /Form /BBox [0 0 50 50]')],
  )
  const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
  expect(await everythingIn(bytes)).not.toMatch(ANY_NAME)
  const { node } = (await PDFDocument.load(bytes)).getPage(0)
  const pictures = node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  expect(pictures.keys()).toHaveLength(1)
  expect(await everythingIn(bytes)).toContain(`${pictures.keys()[0]!.asString()} Do`)
})

test.each([
  ['in a remark of a program', '% Prepared for harriet blackwood\n'],
  ['in an operation that nobody knows', 'BX (Blackwood) CUSTOMOP EX\n'],
])('goes where only the content of a page has it, %s', async (_, unseen) => {
  const file = pdfOf([
    { drawing: text(NAME, 100, 200) },
    { drawing: `${unseen}${text('Second page', 20, 20)}` },
  ])
  const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
  expect(await everythingIn(bytes)).not.toMatch(ANY_NAME)
  expect(await textsOf(bytes)).toEqual(['', 'Second page'])
})

test('the rest of the file is as it was', async () => {
  const file = await changedWith(await named(), (document) => {
    document.setProducer('A program')
    document.catalog.set(PDFName.of('Lang'), PDFString.of('en-GB'))
  })
  const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
  const [before, after] = await Promise.all(
    [file, bytes].map((each) => PDFDocument.load(each, { updateMetadata: false })),
  )
  expect(after!.getProducer()).toBe(before!.getProducer())
  expect(String(after!.catalog.get(PDFName.of('Lang')))).toBe('(en-GB)')
  expect(after!.getPageCount()).toBe(2)
  const tags = after!.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict)
  const [element] = tags.lookup(PDFName.of('K'), PDFArray).asArray()
  const role = after!.context.lookup(element, PDFDict).lookup(PDFName.of('S'), PDFName)
  expect(tags.lookup(PDFName.of('RoleMap'), PDFDict).lookup(role)).toBe(PDFName.of('P'))
})

test('the properties stay when the file does not say rightly where its objects are', async () => {
  const letter = pdfOf([{ drawing: text(NAME, 20, 200) }])
  const file = await changedWith(letter, (document) => document.setProducer('A program'))
  const wrong = Buffer.from(file)
    .toString('latin1')
    .replace(/startxref\s+\d+/, 'startxref\n9')
  const area: Area = { page: 0, rect: [18, 196, 200, 214] }
  const { bytes } = await redactForGood(Buffer.from(wrong, 'latin1'), [area], REFUSE)
  const after = await PDFDocument.load(bytes, { updateMetadata: false })
  expect(after.getProducer()).toBe('A program')
})
