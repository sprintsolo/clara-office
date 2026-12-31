import { afterEach, describe, expect, test } from 'vitest'
import type { Edit, PdfRect } from '../contract'
import { editingProcesses, edits, sample } from './library'
import { done, insert, read, textsOf } from './pdf-edits'
import { pdfOf, stream, text } from './pdfs'
import { BLUE, GREEN, jpegOf, pngOf, RED, shown, WHITE, YELLOW, type Color } from './pictures'

const contract = sample('contract.pdf')

afterEach(() => expect(editingProcesses()).toEqual([]))

const change = (kind: string, more: object): Edit => ({
  op: 'addImageEdit',
  input: { kind, pageIndex: 0, ...more },
})
const put = (rect: PdfRect, more: object = {}) =>
  change('insertImage', { image: pngOf([[RED]]), rect, layer: 'aboveText', ...more })
const move = (oldRect: PdfRect, rect: PdfRect, more: object = {}) =>
  change('transformImage', { oldRect, rect, ...more })
const swap = (oldRect: PdfRect, image: Uint8Array, more: object = {}) =>
  change('replaceImage', { oldRect, rect: oldRect, image, ...more })
const remove = (oldRect: PdfRect) => change('deleteImage', { oldRect })
const drawStamp = (drawing: object): Edit => ({
  op: 'addDrawing',
  drawing: { kind: 'image', pageIndex: 0, ...drawing },
})
const stamp = (rect: PdfRect) => drawStamp({ rect, image: pngOf([[RED]]) })

const FIRST: PdfRect = [20, 20, 120, 70]
const SECOND: PdfRect = [200, 150, 300, 200]
const LINE_WITH_A_WORD = `${text('Below', 40, 40)}0 0 1 RG 5 w 0 280 m 400 280 l S\n`
const at = ([left, bottom, right, top]: PdfRect, name: string) =>
  `q ${right - left} 0 0 ${top - bottom} ${left} ${bottom} cm /${name} Do Q\n`
const pictureOf = (color: Color) =>
  stream(
    Buffer.from(color),
    '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8',
  )
const withPictures = (...places: PdfRect[]) =>
  pdfOf(
    [
      {
        drawing: places.map((place, index) => at(place, `P${index}`)).join('') + LINE_WITH_A_WORD,
        resources: `/XObject << ${places.map((_, index) => `/P${index} ${100 + index} 0 R`).join(' ')} >>`,
      },
    ],
    places.map((_, index) => pictureOf([GREEN, BLUE][index % 2]!)),
  )
const twoPictures = withPictures(FIRST, SECOND)
const inTemplate = pdfOf(
  [{ drawing: '/T Do', resources: '/XObject << /T 101 0 R >>' }],
  [
    pictureOf(GREEN),
    stream(
      at(FIRST, 'P0') + text('Over the picture', 25, 40),
      '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Resources << /XObject << /P0 100 0 R >> /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>',
    ),
  ],
)

const centerOf = ([left, bottom, right, top]: PdfRect) =>
  [(left + right) / 2, (bottom + top) / 2] as const
const placesOf = async (file: Uint8Array) =>
  (await read(file)).pages[0]!.pictures.map(({ place }) => place.rect.map(Math.round))

describe('a picture', () => {
  test('is added, and the rest of the file is as it was', async () => {
    const place: PdfRect = [300, 700, 400, 750]
    const before = await read(contract)
    const answer = done(await edits(contract, put(place)))
    expect(answer.changes).toEqual([{ edit: 0, before: null, after: { page: 0, rect: place } }])
    const after = await read(answer.bytes)
    expect(after.pages[0]!.pictures).toHaveLength(before.pages[0]!.pictures.length + 1)
    expect(after.pages.map(({ pictures: _, ...rest }) => rest)).toEqual(
      before.pages.map(({ pictures: _, ...rest }) => rest),
    )
    expect((await shown(answer.bytes)).color(...centerOf(place))).toEqual(RED)
  })

  test('goes below the text or over it', async () => {
    const page = pdfOf([{ drawing: text('MMMM', 40, 40) }])
    const over = done(await edits(page, put(FIRST)))
    const below = done(await edits(page, put(FIRST, { layer: 'belowText' })))
    const words: PdfRect = [40, 41, 60, 47]
    const isDark = async (file: Uint8Array) => {
      const { color } = await shown(file)
      return Array.from({ length: 40 }, (_, index) => color(words[0] + index / 2, 44)).some(
        ([red]) => red! < 128,
      )
    }
    expect(await isDark(over.bytes)).toBe(false)
    expect(await isDark(below.bytes)).toBe(true)
  })

  test('stands upright on a turned page', async () => {
    const turned = pdfOf([{ entries: '/Rotate 90' }])
    const { bytes } = done(
      await edits(turned, put([100, 100, 150, 200], { image: pngOf([[RED, GREEN]]) })),
    )
    const { color } = await shown(bytes)
    expect(color(125, 275)).toEqual(RED)
    expect(color(175, 275)).toEqual(GREEN)
  })

  test.each([
    [1, [RED, GREEN, BLUE, YELLOW]],
    [2, [GREEN, RED, YELLOW, BLUE]],
    [3, [YELLOW, BLUE, GREEN, RED]],
    [4, [BLUE, YELLOW, RED, GREEN]],
    [5, [RED, BLUE, GREEN, YELLOW]],
    [6, [BLUE, RED, YELLOW, GREEN]],
    [7, [YELLOW, GREEN, BLUE, RED]],
    [8, [GREEN, YELLOW, RED, BLUE]],
  ])('from a phone that was held in way %i stands as it was seen', async (way, due) => {
    const photo = jpegOf(
      [
        [RED, GREEN],
        [BLUE, YELLOW],
      ],
      way,
    )
    const { bytes } = done(await edits(pdfOf([{}]), put([100, 100, 200, 200], { image: photo })))
    const { color } = await shown(bytes)
    const corners = [color(120, 180), color(180, 180), color(120, 120), color(180, 120)]
    const rounded = corners.map((each) => each.map((share) => (share > 127 ? 255 : 0)))
    expect(rounded).toEqual(due)
  })

  test('is replaced, moved, turned and deleted without the others', async () => {
    const [there, wide]: PdfRect[] = [
      [20, 200, 70, 270],
      [320, 20, 390, 90],
    ]
    const moved = done(await edits(twoPictures, move(FIRST, there!, { quarterTurns: 1 })))
    expect(await placesOf(moved.bytes)).toEqual([there, SECOND])
    expect(moved.changes).toEqual([
      { edit: 0, before: { page: 0, rect: FIRST }, after: { page: 0, rect: there } },
    ])
    const page = await shown(moved.bytes)
    expect(page.color(...centerOf(there!))).toEqual(GREEN)
    expect(page.color(100, 60)).toEqual(WHITE)

    const replaced = done(
      await edits(twoPictures, swap(FIRST, pngOf([[YELLOW]]), { rect: wide }), remove(SECOND)),
    )
    expect(await placesOf(replaced.bytes)).toEqual([wide])
    expect(textsOf(await read(replaced.bytes))).toEqual(['Below'])
    const other = await shown(replaced.bytes)
    expect(other.color(...centerOf(wide!))).toEqual(YELLOW)
    expect(other.color(...centerOf(SECOND))).toEqual(WHITE)
  })

  test('that is deleted or replaced is no longer in the file', async () => {
    const secret = Buffer.from([1, 2, 3, 250, 251, 252])
    const file = pdfOf(
      [{ drawing: at(FIRST, 'P0'), resources: '/XObject << /P0 100 0 R >>' }],
      [
        Buffer.concat([
          Buffer.from(
            '<< /Type /XObject /Subtype /Image /Width 2 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length 6 >>\nstream\n',
          ),
          secret,
          Buffer.from('\nendstream'),
        ]),
      ],
    )
    expect(Buffer.from(file).includes(secret)).toBe(true)
    for (const edit of [remove(FIRST), swap(FIRST, pngOf([[RED]]))]) {
      const { bytes } = done(await edits(file, edit))
      expect(Buffer.from(bytes).includes(secret)).toBe(false)
    }
  })

  test('that is deleted is no longer in the preview of its page', async () => {
    const file = pdfOf(
      [
        {
          drawing: at(FIRST, 'P0'),
          resources: '/XObject << /P0 100 0 R >>',
          entries: '/Thumb 100 0 R',
        },
      ],
      [pictureOf(GREEN)],
    )
    const { bytes } = done(await edits(file, remove(FIRST)))
    const words = Buffer.from(bytes).toString('latin1')
    expect(words).not.toMatch(/\/Thumb|\/Image/)
  })

  test('is changed beside a picture of the whole page', async () => {
    const page: PdfRect = [0, 0, 400, 300]
    const { bytes } = done(
      await edits(withPictures(page, FIRST), move(FIRST, [30.5, 21.25, 130.5, 71.25])),
    )
    const { color } = await shown(bytes)
    expect([color(25, 40), color(125, 70)]).toEqual([GREEN, BLUE])
  })

  test('goes with a new text on the same page', async () => {
    const { bytes, changes } = done(
      await edits(twoPictures, insert('Beside', { origin: [150, 40] }), remove(FIRST)),
    )
    expect(await placesOf(bytes)).toEqual([SECOND])
    expect(textsOf(await read(bytes)).join(' ')).toContain('Beside')
    expect(changes.map(({ edit }) => edit)).toEqual([0, 1])
  })

  test.each<[string, Uint8Array, Edit[], object]>([
    [
      'at a place without one',
      twoPictures,
      [remove([0, 0, 50, 50])],
      { step: 'address', edit: 0, reason: expect.stringContaining('no picture at 0, 0, 50, 50') },
    ],
    [
      'of two at the same place',
      withPictures(FIRST, FIRST),
      [remove(FIRST)],
      { step: 'address', edit: 0, reason: expect.stringContaining('Several pictures') },
    ],
    [
      'that an earlier edit changes',
      twoPictures,
      [move(FIRST, [30, 20, 130, 70]), remove(FIRST)],
      { step: 'address', edit: 1, earlierEdit: 0 },
    ],
    [
      'below one that an earlier edit puts there',
      twoPictures,
      [put(FIRST), remove(FIRST)],
      { step: 'address', edit: 1, earlierEdit: 0, reason: expect.stringContaining('before') },
    ],
    [
      'outside of the page',
      twoPictures,
      [put([500, 20, 600, 70])],
      { step: 'address', edit: 0, reason: expect.stringContaining('outside of page 0') },
    ],
    [
      'without a height',
      twoPictures,
      [put([20, 20, 120, 20])],
      { step: 'apply', edit: 0, reason: expect.stringContaining('a width and a height') },
    ],
    [
      'below the words behind a scan',
      pdfOf(
        [
          {
            drawing: `${text('Behind', 40, 40)}${at([0, 0, 400, 300], 'P0')}`,
            resources: '/XObject << /P0 100 0 R >>',
          },
        ],
        [pictureOf(GREEN)],
      ),
      [put(FIRST, { layer: 'belowText' })],
      { step: 'check', edit: 0, reason: expect.stringContaining('would not be seen') },
    ],
    [
      'that would come to lie over the words of its template',
      inTemplate,
      [move(FIRST, [20, 30, 120, 80])],
      { step: 'check', edit: 0, reason: expect.stringContaining('would cover') },
    ],
    [
      'that is not a picture',
      twoPictures,
      [put(FIRST, { image: 'SGVsbG8=' })],
      { step: 'apply', edit: 0, reason: expect.stringContaining('PNG or JPEG') },
    ],
  ])('%s is refused', async (_, file, list, due) => {
    expect(await edits(file, ...list)).toMatchObject({ status: 'failed', ...due })
  })
})

describe('a stamp', () => {
  test('is added over the page, moved and deleted', async () => {
    const place: PdfRect = [200, 600, 260, 660]
    const before = await read(contract)
    const added = done(await edits(contract, stamp(place)))
    expect(added.changes).toEqual([{ edit: 0, before: null, after: { page: 0, rect: place } }])
    expect((await shown(added.bytes)).color(...centerOf(place))).toEqual(RED)

    const withStamp = await read(added.bytes)
    const { annot } = withStamp.pages[0]!.annotations.at(-1)!
    expect(annot).toMatchObject({ type: 'stamp', rect: place })
    const there: PdfRect = [300, 500, 400, 600]
    const moved = done(await edits(added.bytes, drawStamp({ rect: there, saved: annot })))
    expect(moved.changes).toEqual([
      { edit: 0, before: { page: 0, rect: place }, after: { page: 0, rect: there } },
    ])
    expect((await shown(moved.bytes)).color(...centerOf(there))).toEqual(RED)

    const last = (await read(moved.bytes)).pages[0]!.annotations.at(-1)!.annot
    const gone = done(await edits(moved.bytes, { op: 'deleteSavedAnnot', annot: last }))
    expect(await read(gone.bytes)).toEqual(before)
  })

  test('of the file is not moved and deleted at once', async () => {
    const added = done(await edits(contract, stamp([200, 600, 260, 660])))
    const { annot } = (await read(added.bytes)).pages[0]!.annotations.at(-1)!
    const moving = drawStamp({ rect: [0, 0, 9, 9], saved: annot })
    const deleting = { op: 'deleteSavedAnnot', annot }
    for (const list of [
      [moving, deleting],
      [deleting, moving],
    ])
      expect(await edits(added.bytes, ...list)).toMatchObject({
        ...{ status: 'failed', step: 'address', edit: 1, earlierEdit: 0 },
      })
  })

  test('needs a picture or a stamp of the file', async () => {
    expect(await edits(contract, drawStamp({ rect: [0, 0, 9, 9] }))).toMatchObject({
      ...{ status: 'failed', step: 'apply', edit: 0 },
      reason: expect.stringContaining('"saved"'),
    })
  })
})
