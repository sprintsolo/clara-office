import { geomDispSize, pdfToView, viewToPdf } from '../../../../apps/pdf/src/renderer/annotations'
import {
  hasTransparency,
  inkBounds,
  pagingStripBox,
  pagingStripByPage,
  SEAL_DEFAULT_WIDTH_MM,
  SEAL_MAX_WIDTH_MM,
  SEAL_MIN_WIDTH_MM,
  sealWidthPt,
  whiteToAlpha,
  type SealImage,
} from '../../../../apps/pdf/src/renderer/seal'
import {
  buildStamps,
  DEFAULT_HEADER_FOOTER,
  DEFAULT_WATERMARK,
  type HeaderFooterConfig,
  type WatermarkConfig,
} from '../../../../apps/pdf/src/renderer/stamps'
import type { DrawingInput, StampInput } from '../../../../apps/pdf/src/shared/ipc'
import type { PdfContent, PdfPage } from '../contract'
import { WrongPlace } from '../editing'
import { bytes, either, flag, integer, like, list, number, object } from '../fields'
import { ofKind } from './effect'
import { cutOut, pixelsOf, pngOf, type Pixels } from './pixels'
import { around } from './rects'
import { assertOnPage, page, pageOf, point, rule, Unusable, type PdfRule } from './rule'
import { withTextCanvas } from './text-canvas'

type Stamps = {
  cfg: {
    wm?: Pick<WatermarkConfig, 'text'> & Partial<WatermarkConfig>
    hf?: Partial<HeaderFooterConfig>
  }
  drawn?: StampInput[]
}

const LARGEST_NUMBER_OF_A_PAGE = 1_000_000
const ONE_LINE = like('^[^\\u0000-\\u001f]*$')
const COLOR = like('^#[0-9A-Fa-f]{6}$')
const SLOTS = [
  ...(['headerLeft', 'headerCenter', 'headerRight'] as const),
  ...(['footerLeft', 'footerCenter', 'footerRight'] as const),
]

function wrongStamps({ cfg: { wm, hf } }: Stamps): string | false | undefined {
  if (!wm && !hf) return 'pass "wm" for a watermark, "hf" for a header or footer, or both.'
  if (!hf) return
  if (hf.pageNumber && hf.footerCenter?.trim())
    return '"pageNumber" stands in the middle of the footer, where "footerCenter" would be. Write {page} into "footerCenter" instead.'
  return (
    !hf.pageNumber && !SLOTS.some((slot) => hf[slot]?.trim()) && '"hf" has no text and no number.'
  )
}

async function drawnOnAllPages({ wm, hf }: Stamps['cfg'], pages: readonly PdfPage[]) {
  const sizes = pages.map(({ place, box: [left, bottom, right, top] }, index) => ({
    ...{ origIdx: place.page, displayNo: index + 1, pw: right - left, ph: top - bottom },
  }))
  const watermark = wm ? { ...DEFAULT_WATERMARK, ...wm } : null
  const header = hf ? { ...DEFAULT_HEADER_FOOTER, pageNumber: false, ...hf } : null
  const stamps = await withTextCanvas(() => buildStamps(sizes, watermark, header))
  return stamps.map(({ rect: [left, bottom, right, top], ...stamp }): StampInput => {
    const [x, y] = pages[stamp.pageIndex]!.box
    return { ...stamp, rect: [left + x, bottom + y, right + x, top + y] }
  })
}

type SealLook = { image: Uint8Array | string; widthMm?: number; removePaper?: boolean }
type SealPlace =
  | { pageIndex: number; center: readonly [number, number]; pages?: undefined }
  | { pages: readonly number[]; fromTop: number }
type Seal = { seal: SealLook & SealPlace; drawings?: (DrawingInput & { kind: 'image' })[] }

const seal = { image: bytes }
const looksOfSeal = {
  widthMm: number(SEAL_MIN_WIDTH_MM, SEAL_MAX_WIDTH_MM),
  removePaper: flag,
}

function sealFrom({ image, removePaper }: SealLook): Pixels {
  const picture = pixelsOf(image)
  const colors = new Uint8ClampedArray(
    picture.rgba.buffer,
    picture.rgba.byteOffset,
    picture.rgba.length,
  )
  if (removePaper ?? !hasTransparency(colors)) whiteToAlpha(colors)
  const ink = inkBounds(colors, picture.width, picture.height)
  if (!ink) throw new Unusable('the "image" has nothing on it but white paper.')
  return cutOut(picture, ink)
}

const geometryOf = ({ box: [left, bottom, right, top], rotation }: PdfPage) => ({
  ...{ pw: right - left, ph: top - bottom, rot: rotation, x0: left, y0: bottom },
})

function onPage(
  { place, ...page }: PdfPage,
  picture: Pixels,
  widthMm: number,
  boxOf: (
    scale: number,
    shown: { width: number; height: number },
  ) => { left: number; top: number; width: number; height: number },
): DrawingInput & { kind: 'image' } {
  const geometry = geometryOf({ place, ...page })
  const shown = geomDispSize(geometry)
  const scale = Math.min(
    sealWidthPt(widthMm) / picture.width,
    shown.width / picture.width,
    shown.height / picture.height,
  )
  const { left, top, width, height } = boxOf(scale, shown)
  const [a, b] = [viewToPdf(geometry, left, top), viewToPdf(geometry, left + width, top + height)]
  const rect = around([
    [...a, ...a],
    [...b, ...b],
  ])
  return { kind: 'image', pageIndex: place.page, image: '', rect: [...rect] }
}

const within = (start: number, size: number, room: number) =>
  Math.min(Math.max(start, 0), Math.max(room - size, 0))

function sealed({ seal }: Seal, file: PdfContent): (DrawingInput & { kind: 'image' })[] {
  const picture = sealFrom(seal)
  const { widthMm = SEAL_DEFAULT_WIDTH_MM } = seal
  if (seal.pages === undefined) {
    const page = pageOf(file, seal.pageIndex)
    const [x, y] = pdfToView(geometryOf(page), ...seal.center)
    const drawing = onPage(page, picture, widthMm, (scale, shown) => {
      const [width, height] = [picture.width * scale, picture.height * scale]
      const left = within(x - width / 2, width, shown.width)
      return { left, top: within(y - height / 2, height, shown.height), width, height }
    })
    return [{ ...drawing, image: pngOf(picture) }]
  }
  const { pages, fromTop } = seal
  const whole: SealImage = { kind: 'image', image: '', sealWidthMm: widthMm, ...picture }
  const strips = pagingStripByPage({ ...whole, pagingPages: [...pages] })
  if (!strips.size) throw new Unusable('the "image" is too narrow for a part on each page.')
  return [...strips].map(([index, strip]) => ({
    ...onPage(pageOf(file, index), picture, widthMm, (scale, shown) =>
      pagingStripBox(picture, strip, shown, fromTop, scale),
    ),
    image: pngOf(cutOut(picture, [strip[0], 0, strip[1], picture.height])),
  }))
}

const pagesOf = ({ seal }: Seal) => (seal.pages === undefined ? [seal.pageIndex] : seal.pages)

export const STAMP_EDITS: Readonly<Record<string, PdfRule>> = {
  setStamps: rule<Stamps>(
    {
      cfg: object(
        {},
        {
          wm: object(
            { text: like('^(?=.*\\S)[^\\u0000-\\u001f]*$') },
            {
              angle: number(-360, 360),
              opacity: number(0.01, 1),
              color: COLOR,
              sizeRatio: number(0.02, 0.5),
            },
          ),
          hf: object(
            {},
            {
              ...Object.fromEntries(SLOTS.map((slot) => [slot, ONE_LINE])),
              pageNumber: flag,
              startAt: integer(1, LARGEST_NUMBER_OF_A_PAGE),
              fontSize: number(4, 72),
              color: COLOR,
            },
          ),
        },
      ),
    },
    {},
    {
      usage:
        '{cfg:{wm?:{text,angle?,opacity?,color?,sizeRatio?},hf?:{headerLeft?,headerCenter?,headerRight?,footerLeft?,footerCenter?,footerRight?,pageNumber?,startAt?,fontSize?,color?}}}',
      limits:
        'A watermark, a header and a footer go on every page of the file, over what is there, and not on some of its pages alone. No edit of the same list can add, take out or sort pages: change them first. They are pictures: nobody can search or select their words. In a header or footer, {page} is the number of the page and {total} how many there are, and "pageNumber" writes both in the middle of the footer. The numbers start at "startAt". "angle" turns to the left, and "sizeRatio" is the size of the letters as a share of the width of the page. On a page that is turned they turn with it. Korean letters are in Clara Sans KR, which has one weight.',
      problem: wrongStamps,
      placesOf: () => [],
      prepare: async ({ op, cfg }, { pages }) => ({
        ...{ op, cfg, drawn: await drawnOnAllPages(cfg, pages) },
      }),
      effectOf({ drawn }, _, earlier) {
        const [other] = ofKind(earlier, 'stamps')
        if (other)
          throw new WrongPlace(
            `Edit ${other.edit} sets the watermark, the header and the footer already.`,
            other.edit,
          )
        const pictures = drawn!.map(({ pageIndex, rect }) => ({
          ...({ kind: 'picture', page: pageIndex, before: null, after: rect } as const),
        }))
        return [{ kind: 'stamps' }, ...pictures]
      },
      requestOf: ({ drawn }) => ({ stamps: drawn }),
    },
  ),
  addSeal: rule<Seal>(
    {
      seal: either(
        object({ ...seal, pageIndex: page, center: point }, looksOfSeal),
        object({ ...seal, pages: list(page, 2), fromTop: number(0) }, looksOfSeal),
      ),
    },
    {},
    {
      usage:
        '{seal:{image,widthMm?,removePaper?,pageIndex,center:[x,y]}|{image,widthMm?,removePaper?,pages:[pageIndex,…],fromTop}}',
      limits:
        'Puts a scanned seal over the page as a stamp, "widthMm" wide (40 without it). "removePaper" takes the white out, and does so by itself for a picture without transparent parts. With "pages" the seal is cut into strips, one at the right edge of each page, "fromTop" points below the top of the page as it is shown.',
      annotates: true,
      problem: ({ seal }) =>
        seal.pages !== undefined &&
        new Set(seal.pages).size < seal.pages.length &&
        '"pages" names a page twice.',
      placesOf: (edit) => pagesOf(edit).map((index) => ({ page: index })),
      prepare: ({ op, seal }, file) => {
        for (const index of pagesOf({ seal })) pageOf(file, index)
        if (seal.pages === undefined) assertOnPage(pageOf(file, seal.pageIndex), [seal.center])
        return { op, seal, drawings: sealed({ seal }, file) }
      },
      effectOf: ({ drawings }) =>
        drawings!.map(({ pageIndex, rect }) => ({
          ...({
            kind: 'annotation',
            page: pageIndex,
            annotation: 'stamp',
            text: '',
            rect,
          } as const),
        })),
      requestOf: ({ drawings }) => ({ drawings }),
    },
  ),
}
