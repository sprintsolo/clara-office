import { decodePDFRawStream, PDFDocument, PDFRawStream } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { chainPdfium, loadPdfium, withDocument } from '../../apps/pdf/src/main/text-edit'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { LeftoverError, type Area } from '../pdf/redact/area'
import { operationsIn, replaced } from '../pdf/redact/content'
import { cutBehindShapes, cutDrawings } from '../pdf/redact/drawings'
import { redactForGood } from '../pdf/redact'
import { pixelsOf } from '../pdf/redact/pixels'

const [WIDTH, HEIGHT, SCALE] = [400, 300, 2]
const AREA: Area = { page: 0, rect: [100, 100, 200, 160] }

const load = (file: Uint8Array) => PDFDocument.load(file, { updateMetadata: false })
async function cut(file: Uint8Array, areas: readonly Area[] = [AREA], cutIn = cutDrawings) {
  const document = await load(file)
  const { count: changed } = await cutIn(document, areas)
  return { changed, bytes: await document.save() }
}

const pixels = (file: Uint8Array, page = 0) =>
  chainPdfium(async () => {
    const pdfium = await loadPdfium()
    return withDocument(pdfium, file, async (document) => pixelsOf(pdfium, document, page, SCALE))
  })

type Place = 'inside' | 'outside' | 'edge'
function placeOf(index: number, [left, bottom, right, top]: Area['rect']): Place {
  const x = ((index >> 2) % (WIDTH * SCALE)) / SCALE
  const y = HEIGHT - Math.floor((index >> 2) / (WIDTH * SCALE)) / SCALE
  if (x > left + 1 && x < right - 1 && y > bottom + 1 && y < top - 1) return 'inside'
  return x < left - 1 || x > right + 1 || y < bottom - 1 || y > top + 1 ? 'outside' : 'edge'
}
const SEEN = 64
const differing = (a: Uint8Array, b: Uint8Array, place: Place = 'outside') =>
  a.filter(
    (value, index) => Math.abs(value - b[index]!) > SEEN && placeOf(index, AREA.rect) === place,
  ).length

async function contentsOf(file: Uint8Array, page = 0): Promise<string[]> {
  const copy = await PDFDocument.create()
  copy.addPage((await copy.copyPages(await load(file), [page]))[0])
  await copy.flush()
  return copy.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) => (object instanceof PDFRawStream ? [object] : []))
    .map((object) => Buffer.from(decodePDFRawStream(object).decode()).toString('latin1'))
}

const DRAWINGS: Record<string, (inside: string) => string> = {
  'a line': (inside) => `2 w 60 120 m 104 130 l ${inside} 196 140 l 260 90 l S`,
  'a line of a drawing that stands on its head': (inside) =>
    `q -1 0 0 -1 300 260 cm 3 w 60 120 m 104 130 l ${inside} 196 140 l 260 90 l S Q`,
  'a surface': (inside) => `0 0 0.7 rg 60 120 m 104 130 l ${inside} 196 140 l 260 60 l h f`,
  'a surface with holes': (inside) =>
    `60 60 220 150 re 70 80 m 104 130 l ${inside} 196 140 l 260 70 l h f*`,
  'a surface with a line around': (inside) =>
    `0 0.6 0 rg 4 w 60 120 m 104 130 l ${inside} 196 140 l 260 60 l b`,
  'a clip': (inside) =>
    `q 60 120 m 104 130 l ${inside} 196 140 l 260 60 l h W n 0.6 g 0 0 400 300 re f Q`,
  'a drawing of its own': (inside) =>
    `0 0 0.7 RG 20 20 m 60 60 l S 104 130 m ${inside} S 10 10 20 20 re f`,
}
const INSIDE = ['120 155 l 150 105 l 170 150 l', '110 108 140 158 180 112 c 150 131 l']

describe.each(Object.entries(DRAWINGS))('%s that bends in an area', (_, drawing) => {
  const [one, other] = INSIDE.map((inside) => pdfOf([{ drawing: `${drawing(inside)}\n` }])) as [
    Uint8Array,
    Uint8Array,
  ]

  test('does not tell how it went there', async () => {
    expect(differing(await pixels(one), await pixels(other), 'inside')).toBeGreaterThan(0)
    const [left, leftOfOther] = [await cut(one), await cut(other)]
    expect(left.changed).toBeGreaterThan(0)
    expect(await contentsOf(left.bytes)).toEqual(await contentsOf(leftOfOther.bytes))
  })

  test('is as before outside of the area', async () => {
    expect(differing(await pixels(one), await pixels((await cut(one)).bytes))).toBe(0)
  })

  test('is not changed again when it is cut a second time', async () => {
    const { bytes } = await cut(one)
    const again = await cut(bytes)
    expect(again.changed).toBe(0)
    expect(await contentsOf(again.bytes)).toEqual(await contentsOf(bytes))
  })
})

describe('the drawings of a page', () => {
  test.each([
    ['a straight line through the area', '3 w 20 80 m 300 190 l S'],
    ['a box around the area', '0.8 g 50 90 250 90 re f'],
    ['the box over the area', '0 g 100 100 100 60 re f'],
    ['a line somewhere else', 'q 1 0 0 1 5 5 cm [3 2] 0 d 0 0 m 50.500 50 l 60 0 l S Q'],
    ['text', text('Paid', 120, 130)],
  ])('stay to the byte: %s', async (_, drawing) => {
    const file = pdfOf([{ drawing }])
    const { bytes, changed } = await cut(file)
    expect(changed).toBe(0)
    expect(await contentsOf(bytes)).toEqual(await contentsOf(file))
  })

  test('stay curves where they are outside of the area', async () => {
    const file = pdfOf([
      { drawing: '2 w 40 120 m 90 260 130 20 180 130 c 220 210 240 60 330 150 c S\n' },
    ])
    const { bytes, changed } = await cut(file)
    expect(changed).toBe(1)
    expect(differing(await pixels(file), await pixels(bytes))).toBe(0)
  })

  test('are cut in all areas, also where one goes over another', async () => {
    const areas: Area[] = [AREA, { page: 0, rect: [150, 130, 260, 220] }]
    const [one, other] = ['170 145 l', '190 120 l 210 200 l'].map((inside) =>
      pdfOf([{ drawing: `2 w 60 120 m 110 130 l ${inside} 255 180 l 300 170 l S\n` }]),
    )
    const { bytes } = await cut(one!, areas)
    expect(await contentsOf(bytes)).toEqual(await contentsOf((await cut(other!, areas)).bytes))
    expect((await cut(bytes, areas)).changed).toBe(0)
  })

  test('refuse when an area ends in the middle of a dashed line', async () => {
    const file = pdfOf([{ drawing: '[9 5] 0 d 50 130 m 150 130 l S\n' }])
    const refusal = await cut(file).catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(LeftoverError)
    expect(refusal).toMatchObject({ places: [{ page: 0, rect: [50, 130, 150, 130] }] })
    const whole: Area = { page: 0, rect: [40, 120, 260, 140] }
    expect((await cut(file, [whole])).changed).toBe(1)
  })
})

test('a frame that is filled in one go stays empty inside', async () => {
  const file = pdfOf([{ drawing: '0 0 0.7 rg 110 40 80 90 re 120 90 60 -40 re f' }])
  const { bytes, changed } = await cut(file)
  expect(changed).toBe(1)
  expect(differing(await pixels(file), await pixels(bytes))).toBe(0)
})

describe('a picture that shapes are drawn with', () => {
  const cutBehind = (file: Uint8Array) => cut(file, [AREA], cutBehindShapes)
  const [COLUMNS, ROWS] = [40, 30]
  type Dot = (column: number, row: number) => number
  const isInArea: Dot = (column, row) =>
    Number(column >= 10 && column < 20 && row >= 14 && row < 20)
  const pictureOf = (dot: Dot) =>
    stream(
      Buffer.from(
        Array.from({ length: COLUMNS * ROWS }, (_, at) =>
          dot(at % COLUMNS, Math.floor(at / COLUMNS)),
        ),
      ),
      `/Type /XObject /Subtype /Image /Width ${COLUMNS} /Height ${ROWS} /ColorSpace /DeviceGray /BitsPerComponent 8`,
    )
  const withSecret =
    (inside: Dot): Dot =>
    (column, row) =>
      isInArea(column, row) ? inside(column, row) : 100 + column * 3
  const checks: Dot = (column, row) => ((column + row) % 2) * 255
  const stripes: Dot = (column) => (column % 2) * 255
  const plain: Dot = () => 200

  const seenThrough = (dot: Dot, matrix = '1 0 0 1 0 0') =>
    pdfOf(
      [
        {
          drawing: `q ${matrix} cm /Soft gs 0 0 0.7 rg 20 20 360 260 re f Q`,
          resources: '/ExtGState << /Soft << /SMask << /S /Luminosity /G 100 0 R >> >> >>',
        },
      ],
      [
        stream(
          'q 400 0 0 300 0 0 cm /Picture Do Q',
          '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Group << /S /Transparency /CS /DeviceGray >> /Resources << /XObject << /Picture 101 0 R >> >>',
        ),
        pictureOf(dot),
      ],
    )
  const filledWith = (dot: Dot, [width, height] = [400, 300]) =>
    pdfOf(
      [
        {
          drawing: '/Pattern cs /Tile scn 20 20 360 260 re f',
          resources: '/Pattern << /Tile 100 0 R >>',
        },
      ],
      [
        stream(
          `q ${width} 0 0 ${height} 0 0 cm /Picture Do Q`,
          `/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 ${width} ${height}] /XStep ${width} /YStep ${height} /Resources << /XObject << /Picture 101 0 R >> >>`,
        ),
        pictureOf(dot),
      ],
    )

  test('loses the part under the area when they are seen through it', async () => {
    const [one, other] = [seenThrough(withSecret(checks)), seenThrough(withSecret(stripes))]
    const [left, leftOfOther] = [await cutBehind(one), await cutBehind(other)]
    expect(left.changed).toBeGreaterThan(0)
    expect(await contentsOf(left.bytes)).toEqual(await contentsOf(leftOfOther.bytes))
    expect(differing(await pixels(one), await pixels(left.bytes))).toBe(0)
    expect((await cutBehind(left.bytes)).changed).toBe(0)
  })

  test('is nowhere in the finished file, also when the page is drawn on its head', async () => {
    const written = async (dot: Dot) => {
      const file = seenThrough(withSecret(dot), '1 0 0 -1 0 260')
      const { bytes } = await redactForGood(file, [AREA], {
        ...{ elsewhere: 'refuse', unreadableFiles: 'refuse' },
      })
      return contentsOf(bytes)
    }
    expect(await written(checks)).toEqual(await written(stripes))
  })

  test('may be text, which is refused as well', async () => {
    const group = (words: string) =>
      stream(
        `1 g BT /F 12 Tf 105 105 Td (${words}) Tj ET`,
        '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Group << /S /Transparency /CS /DeviceGray >> /Resources << /Font << /F 101 0 R >> >>',
      )
    const file = (words: string) =>
      pdfOf(
        [
          {
            drawing: '/Soft gs 0 0 0.7 rg 20 20 360 260 re f',
            resources:
              '/ExtGState << /Soft << /SMask << /Type /Mask /S /Luminosity /G 100 0 R >> >> >>',
          },
        ],
        [group(words), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
      )
    await expect(cutBehind(file('Harriet'))).rejects.toThrow('text that a shape is')
    expect((await cutBehind(file('          Harriet'.padStart(60)))).changed).toBe(0)
  })

  test('may be lines, which are refused as well', async () => {
    const lines = stream(
      '2 w 110 110 m 130 150 150 110 190 150 c S 5 5 20 20 re f',
      '/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 400 300] /XStep 400 /YStep 300 /Resources << >>',
    )
    const filled = {
      drawing: '/Pattern cs /Tile scn 20 20 360 260 re f',
      resources: '/Pattern << /Tile 100 0 R >>',
    }
    await expect(cutBehind(pdfOf([filled], [lines]))).rejects.toThrow('a drawing that a shape is')
  })

  test('is refused with its place when they are filled with it', async () => {
    const refusal = await cutBehind(filledWith(withSecret(checks))).catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(LeftoverError)
    expect(refusal).toMatchObject({ places: [{ page: 0, rect: [20, 20, 380, 280] }] })
  })

  test.each([
    ['of one color under the area, that they are seen through', seenThrough(withSecret(plain))],
    ['of one color under the area, that they are filled with', filledWith(withSecret(plain))],
    ['that is also seen beside the area', filledWith(checks, [40, 30])],
  ])('stays when it is one %s', async (_, file) => {
    expect((await cutBehind(file)).changed).toBe(0)
  })
})

describe('a form that two pages draw', () => {
  const file = pdfOf(
    [0, 1].map(() => ({ drawing: '/Shared Do\n', resources: '/XObject << /Shared 100 0 R >>' })),
    [
      stream(
        'q 1 0 0 1 50 50 cm 0 0 200 100 re f Q /Inner Do',
        '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Resources << /XObject << /Inner 101 0 R >> >>',
      ),
      stream(
        '5 w 0 0 m 50 50 l 100 10 l 250 60 l S',
        '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Matrix [1 0 0 1 90 80]',
      ),
    ],
  )

  test('is cut on the page of the area alone', async () => {
    const { bytes, changed } = await cut(file)
    expect(changed).toBe(1)
    expect(differing(await pixels(file), await pixels(bytes))).toBe(0)
    expect((await contentsOf(bytes)).join()).not.toMatch(/50 50 l/)
    expect(await contentsOf(bytes, 1)).toEqual(await contentsOf(file, 1))
  })

  test('is not changed again', async () => {
    expect((await cut((await cut(file)).bytes)).changed).toBe(0)
  })
})

describe('the operations of a content stream', () => {
  const CONTENT = Buffer.from(
    [
      'q % a ) comment',
      '1 0 0 -1.50 .5 +3 cm',
      '/A#20name gs',
      'BT (a \\) (nested) \\101) Tj [<48 65 6> -20 (x)] TJ ET',
      '/Tag << /MCID 3 /Of [true null] >> BDC EMC',
      'BI /W 2 /H 1 /BPC 8 /CS /G ID EI EI',
      '10 20 30 40re f*Q',
    ].join('\n'),
    'latin1',
  )

  test('are read with their places', () => {
    const operations = operationsIn(CONTENT)
    expect(operations.map(({ operator }) => operator).join(' ')).toBe(
      'q cm gs BT Tj TJ ET BDC EMC BI re f* Q',
    )
    expect(operations[1]!.operands).toEqual([1, 0, 0, -1.5, 0.5, 3])
    expect(operations[4]!.operands).toMatchObject([
      { bytes: new Uint8Array(Buffer.from('a ) (nested) A')) },
    ])
    expect(operations[5]!.operands).toMatchObject([
      [{ bytes: new Uint8Array(Buffer.from('He`')) }, -20, { bytes: new Uint8Array([120]) }],
    ])
    const box = operations.at(-3)!
    expect(CONTENT.toString('latin1', box.start, box.end)).toBe('10 20 30 40re')
  })

  test('stay as they are but for those that are replaced', () => {
    const box = operationsIn(CONTENT).at(-3)!
    const left = replaced(CONTENT, [{ start: box.start, end: box.end, by: 'n' }])
    const [before, after] = [CONTENT, left].map((content) =>
      Buffer.from(content).toString('latin1'),
    )
    expect(after).toBe(before!.replace('10 20 30 40re', 'n'))
  })
})
