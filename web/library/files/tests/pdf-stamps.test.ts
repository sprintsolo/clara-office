import { afterEach, describe, expect, test } from 'vitest'
import type { Edit, PdfRect } from '../contract'
import { editingProcesses, edits, sample } from './library'
import { done, read, replace } from './pdf-edits'
import { onCalibratedGrey, pdfOf } from './pdfs'
import { GREEN, pngOf, RED, shown, WHITE, type Color } from './pictures'

const contract = sample('contract.pdf')
const [WIDE, HIGH] = [400, 300]
const empty = pdfOf([{}])

afterEach(() => expect(editingProcesses()).toEqual([]))

const setStamps = (cfg: object): Edit => ({ op: 'setStamps', cfg })
const seal = (more: object): Edit => ({
  op: 'addSeal',
  seal: { image: pngOf([[RED]]), widthMm: 20, ...more },
})
const TWENTY_MM = (20 * 72) / 25.4
const middleOf = ([left, bottom, right, top]: PdfRect) => [(left + right) / 2, (bottom + top) / 2]

describe('a header and a footer', () => {
  test('stand on every page, with its number, in Korean and Latin', async () => {
    const file = pdfOf([{}, {}, {}])
    const header = { headerLeft: '대외비', headerRight: 'Draft {page}/{total}' }
    const answer = done(
      await edits(file, setStamps({ hf: { ...header, pageNumber: true, startAt: 5 } })),
    )
    expect(answer.changes).toHaveLength(6)
    const [first, last] = [await shown(answer.bytes), await shown(answer.bytes, 2)]
    const room = [0, HIGH - 32, WIDE, HIGH] as const
    const headerOf = ({ ink }: typeof first, from: number, to: number) =>
      ink([from, room[1], to, room[3]])!
    const left = headerOf(first, 0, WIDE / 2)
    expect(left[0]).toBeCloseTo(WIDE * 0.06, -0.5)
    expect(left[2] - left[0]).toBeGreaterThan(20)
    expect(headerOf(first, WIDE / 2, WIDE)[2]).toBeCloseTo(WIDE * 0.94, -0.5)
    const footer = first.ink([0, 0, WIDE, 40])!
    expect(middleOf(footer)[0]).toBeCloseTo(WIDE / 2, -0.5)
    expect(last.ink([0, 0, WIDE, 40])).not.toBeNull()
    expect(first.ink([0, 40, WIDE, HIGH - 40])).toBeNull()
  })

  test('take their size and color', async () => {
    const inkOf = async (more: object) => {
      const { bytes } = done(await edits(empty, setStamps({ hf: { footerLeft: 'HHH', ...more } })))
      return shown(bytes).then(({ ink, color }) => {
        const area = ink([0, 0, WIDE, 80])!
        const dark = Array.from({ length: 40 }, (_, index) =>
          color(area[0] + index / 2, (area[1] + area[3]) / 2),
        )
        return { height: area[3] - area[1], colors: dark }
      })
    }
    const [small, large] = [await inkOf({}), await inkOf({ fontSize: 27, color: '#ff0000' })]
    expect(large.height / small.height).toBeCloseTo(3, 0)
    expect(large.colors).toContainEqual(RED)
  })

  test('stand on the visible part of a page', async () => {
    const cropped = pdfOf([{ size: [600, 500], entries: '/CropBox [100 100 500 400]' }])
    const { bytes } = done(
      await edits(cropped, setStamps({ hf: { headerLeft: 'Top', footerLeft: 'End' } })),
    )
    const { ink } = await shown(bytes)
    expect(ink([0, HIGH - 32, WIDE, HIGH])![0]).toBeCloseTo(WIDE * 0.06, -0.5)
    expect(ink([0, 0, WIDE, 32])![0]).toBeCloseTo(WIDE * 0.06, -0.5)
  })
})

describe('a watermark', () => {
  test('lies over each page, and the text of the file is as it was', async () => {
    const before = await read(contract)
    const { bytes } = done(
      await edits(
        contract,
        setStamps({ wm: { text: '사본 COPY', color: '#0000ff', opacity: 0.5 } }),
      ),
    )
    const after = await read(bytes)
    expect(after.pages.map(({ lines }) => lines)).toEqual(before.pages.map(({ lines }) => lines))
    for (const [index, { pictures }] of after.pages.entries())
      expect(pictures).toHaveLength(before.pages[index]!.pictures.length + 1)
  })

  test('does not hide that another edit harms the page', async () => {
    const file = onCalibratedGrey()
    const text = replace(await read(file), 'Total', 'Sum')
    expect(await edits(file, text, setStamps({ wm: { text: 'COPY' } }))).toMatchObject({
      ...{ status: 'failed', step: 'check' },
      reason: expect.stringContaining('a colour, a line or a picture'),
    })
  })

  test('is in the file once for all pages of a size', async () => {
    const file = pdfOf([{}, {}, {}, { size: [300, 400] }])
    const { bytes } = done(await edits(file, setStamps({ wm: { text: '사본' } })))
    const words = Buffer.from(bytes).toString('latin1')
    expect(words.match(/\/SMask /g)).toHaveLength(2)
  })

  test('is turned to the left and half transparent', async () => {
    const wm = { text: 'HHHHHH', color: '#0000ff', opacity: 0.5, angle: 45, sizeRatio: 0.1 }
    const { bytes } = done(await edits(empty, setStamps({ wm })))
    const { ink, color } = await shown(bytes)
    const all = ink([0, 0, WIDE, HIGH])!
    expect(middleOf(all).map((each, axis) => each - [WIDE, HIGH][axis]! / 2)).toEqual([
      expect.closeTo(0, -1),
      expect.closeTo(0, -1),
    ])
    expect(ink([0, 0, WIDE / 2 - 30, HIGH / 2])).not.toBeNull()
    expect(ink([0, HIGH / 2 + 10, WIDE / 2 - 30, HIGH])).toBeNull()
    const colors: Color[] = []
    for (let x = all[0]; x < all[2]; x += 0.5) colors.push(color(x, HIGH / 2))
    const strongest = colors.toSorted(([a], [b]) => a! - b!)[0]!
    expect(strongest).toEqual([expect.closeTo(127, -1), expect.closeTo(127, -1), 255])
  })
})

test.each<[string, object, object]>([
  [
    'a text that a page would cut off',
    { wm: { text: 'Not to be copied by anybody', angle: 0 } },
    { step: 'apply', reason: expect.stringContaining('no room for "Not to be copied by anybody"') },
  ],
  [
    'texts over each other',
    { hf: { headerLeft: 'L'.repeat(50), headerCenter: 'C'.repeat(30) } },
    { step: 'apply', reason: expect.stringContaining('over each other') },
  ],
  [
    'a letter that no font has',
    { wm: { text: '사본 🎉' } },
    { step: 'apply', reason: expect.stringContaining('no font here can write 🎉') },
  ],
  [
    'a text from the right',
    { hf: { headerLeft: 'שלום' } },
    { step: 'apply', reason: expect.stringContaining('from the right') },
  ],
  [
    'a watermark of two lines',
    { wm: { text: '초안\n사본' } },
    { step: 'apply', reason: expect.stringContaining('"cfg.wm.text" must be') },
  ],
  [
    'a text without a letter to see',
    { wm: { text: '\u200b' } },
    { step: 'apply', reason: expect.stringContaining('no letter that can be seen') },
  ],
  [
    'nothing to write',
    { hf: { startAt: 3 } },
    { step: 'apply', reason: expect.stringContaining('no text and no number') },
  ],
  [
    'two texts for one place',
    { hf: { pageNumber: true, footerCenter: 'Page' } },
    { step: 'apply', reason: expect.stringContaining('{page}') },
  ],
])('%s is refused', async (_, cfg, due) => {
  expect(await edits(empty, setStamps(cfg))).toMatchObject({ status: 'failed', edit: 0, ...due })
})

test('a second header is refused', async () => {
  const header = setStamps({ hf: { headerLeft: 'A' } })
  expect(await edits(empty, header, header)).toMatchObject({
    ...{ status: 'failed', step: 'address', edit: 1, earlierEdit: 0 },
  })
})

describe('a seal', () => {
  test('is as wide as it is on paper, without the paper around it', async () => {
    const image = pngOf([
      [WHITE, WHITE, WHITE],
      [WHITE, RED, WHITE],
      [WHITE, WHITE, WHITE],
    ])
    const colored = pdfOf([{ drawing: '0 1 0 rg 0 0 400 300 re f' }])
    const { bytes, changes } = done(
      await edits(colored, seal({ image, pageIndex: 0, center: [200, 150] })),
    )
    const half = TWENTY_MM / 2
    const rect = [200 - half, 150 - half, 200 + half, 150 + half].map((side) =>
      expect.closeTo(side, 1),
    )
    expect(changes).toEqual([{ edit: 0, before: null, after: { page: 0, rect } }])
    const { color } = await shown(bytes)
    expect(color(200, 150)).toEqual(RED)
    expect(color(200 - half - 3, 150)).toEqual(GREEN)
  })

  test('keeps its paper when asked to, and stays on the page', async () => {
    const image = pngOf([[WHITE, RED]])
    const { bytes, changes } = done(
      await edits(
        pdfOf([{ drawing: '0 1 0 rg 0 0 400 300 re f' }]),
        seal({ image, removePaper: false, pageIndex: 0, center: [1, 1] }),
      ),
    )
    const [change] = changes
    expect(change!.after).toMatchObject({
      rect: [0, 0, expect.closeTo(TWENTY_MM, 1), expect.any(Number)],
    })
    expect((await shown(bytes)).color(5, 5)).toEqual(WHITE)
  })

  test.each([0, 90, 180, 270])(
    'goes across the right edges of pages turned by %i',
    async (turn) => {
      const pages = pdfOf([0, 1].map(() => ({ size: [300, 300], entries: `/Rotate ${turn}` })))
      const image = pngOf([[RED, GREEN]])
      const { bytes, changes } = done(
        await edits(pages, seal({ image, pages: [0, 1], fromTop: 100 })),
      )
      expect(changes.map(({ after }) => (after as { page: number }).page)).toEqual([0, 1])
      const [first, second] = [await shown(bytes), await shown(bytes, 1)]
      const [x, y] = [300 - TWENTY_MM / 4, 200]
      expect(first.color(x, y)).toEqual(RED)
      expect(second.color(x, y)).toEqual(GREEN)
      expect(first.color(300 - TWENTY_MM / 2 - 3, y)).toEqual(WHITE)
    },
  )

  test.each<[string, object, object]>([
    [
      'of nothing but paper',
      { image: pngOf([[WHITE]]), pageIndex: 0, center: [50, 50] },
      { step: 'apply', reason: expect.stringContaining('white paper') },
    ],
    ['on a page that is not there', { pages: [0, 7], fromTop: 9 }, { step: 'address' }],
    [
      'twice on a page',
      { pages: [0, 0], fromTop: 9 },
      { step: 'apply', reason: expect.stringContaining('twice') },
    ],
    ['outside of the page', { pageIndex: 0, center: [900, 9] }, { step: 'address' }],
  ])('%s is refused', async (_, more, due) => {
    expect(await edits(empty, seal(more))).toMatchObject({ status: 'failed', edit: 0, ...due })
  })
})
