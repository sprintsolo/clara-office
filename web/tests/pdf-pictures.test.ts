import { readFileSync } from 'node:fs'
import { nativeImage } from 'electron'
import {
  clip,
  degrees,
  endPath,
  PDFDocument,
  PDFOperator,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  type PDFImage,
  type PDFOperatorNames,
  type PDFPage,
} from 'pdf-lib'
import { getDocument, OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import {
  applyImageEdits,
  listPageImages,
  renderImagePng,
  renderPagePreviewPng,
} from '../../apps/pdf/src/main/image-edit'
import type { ImageEditInput } from '../../apps/pdf/src/shared/ipc'
import { createNativeImage } from '../runtime/image'
import { loadImageCodecFromBytes } from '../runtime/image-codec'

vi.mock('electron', async () => {
  const { createNativeImage } = await import('../runtime/image')
  return { nativeImage: createNativeImage(() => new Uint8Array(0)) }
})

type Rect = [number, number, number, number]
const PAGE = { width: 400, height: 400 }
const PLACE: Rect = [50, 250, 150, 350]
const RED = [200, 60, 20]
const HALF = 128
/** LibreOffice rounds the frame of a picture. PDFium drops a frame that cuts nothing off. */
const ROUNDED = 0.05

const pictures = createNativeImage(() => new Uint8Array(0))
const pictureOf = (alpha: number): string => {
  const [red, green, blue] = RED
  const pixels = Array.from({ length: 100 }, () => [blue!, green!, red!, alpha]).flat()
  const picture = pictures.createFromBitmap(new Uint8Array(pixels), { width: 10, height: 10 })
  return picture.toPNG().toString('base64')
}
const colorIn = (png: string, x = 0.5, y = 0.5) => {
  const picture = pictures.createFromBuffer(Buffer.from(png, 'base64'))
  const { width, height } = picture.getSize()
  const at = 4 * (Math.floor(y * height) * width + Math.floor(x * width))
  const [blue, green, red, alpha] = picture.toBitmap().subarray(at, at + 4)
  const straight = (value: number) => Math.round((value * 255) / alpha!)
  return { alpha, color: [red!, green!, blue!].map(straight) }
}
const isNear = (color: number[], wanted: number[]) =>
  color.every((value, index) => Math.abs(value - wanted[index]!) <= 2)

async function pageWithPictures(alpha: number, ...places: Rect[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([PAGE.width, PAGE.height])
  const picture = await pdf.embedPng(pictureOf(alpha))
  for (const [x, y, right, top] of places) {
    const width = right - x
    const height = top - y
    const frame = rectangle(x, y, width - ROUNDED, height - ROUNDED)
    page.pushOperators(pushGraphicsState(), frame, clip(), endPath())
    page.drawImage(picture, { x, y, width, height })
    page.pushOperators(popGraphicsState())
  }
  return pdf.save()
}
async function edited(bytes: Uint8Array, ...edits: ImageEditInput[]): Promise<Uint8Array> {
  const result = await applyImageEdits(bytes, edits)
  expect(result.skipped).toEqual([])
  return result.bytes
}
async function colorOnPage(bytes: Uint8Array, x: number, y: number) {
  const shown = await renderPagePreviewPng(bytes, {
    pageIndex: 0,
    excludeRects: [],
    clip: { x: 0, y: 0, ...PAGE },
    pxWidth: PAGE.width,
    rotate: 0,
  })
  return colorIn(shown!.png, x / PAGE.width, 1 - y / PAGE.height).color
}

async function matrixOfPicture(bytes: Uint8Array): Promise<number[]> {
  const loading = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  const page = await (await loading.promise).getPage(1)
  const { fnArray, argsArray } = await page.getOperatorList()
  await loading.destroy()
  const matrices = argsArray.filter((_, index) => fnArray[index] === OPS.transform) as number[][]
  return matrices.reduce((all, matrix) => Util.transform(all, matrix), [1, 0, 0, 1, 0, 0])
}

beforeAll(() => {
  loadImageCodecFromBytes(readFileSync(new URL('../engine/dist/image-codec.wasm', import.meta.url)))
})

describe('GenOffice alone (docs/upstream.md says what to remove when it fails)', () => {
  test('hands colors over that are not multiplied, though Electron takes them for multiplied', async () => {
    const handedOver = vi.spyOn(nativeImage, 'createFromBitmap')
    await renderImagePng(await pageWithPictures(HALF, PLACE), 0, PLACE)
    const [blue, green, red, alpha] = handedOver.mock.lastCall![0]
    handedOver.mockRestore()
    expect(alpha).toBe(HALF)
    expect(isNear([red!, green!, blue!], RED)).toBe(true)
  })
})

describe('a half transparent picture keeps its color', () => {
  test('when it is taken out of the page, to change its opacity or to crop it', async () => {
    const png = await renderImagePng(await pageWithPictures(HALF, PLACE), 0, PLACE)
    const { alpha, color } = colorIn(png!)
    expect(alpha).toBe(HALF)
    expect(isNear(color, RED), String(color)).toBe(true)
  })

  test('when it is put into the page', async () => {
    const image = pictureOf(HALF)
    const bytes = await edited(await pageWithPictures(255), {
      kind: 'insertImage',
      pageIndex: 0,
      image,
      rect: PLACE,
      layer: 'aboveText',
    })
    const { alpha, color } = colorIn((await renderImagePng(bytes, 0, PLACE))!)
    expect(alpha).toBe(HALF)
    expect(isNear(color, RED), String(color)).toBe(true)
  })
})

describe('a picture that the page clips to its place', () => {
  const NEIGHBOR: Rect = [50, 50, 150, 150]

  test('is whole after it was moved and made larger, and the others stay', async () => {
    const bytes = await edited(await pageWithPictures(255, PLACE, NEIGHBOR), {
      kind: 'transformImage',
      pageIndex: 0,
      oldRect: PLACE,
      rect: [200, 180, 380, 360],
    })
    for (const [x, y] of [
      [205, 185],
      [375, 355],
      [100, 100],
    ] as const)
      expect(isNear(await colorOnPage(bytes, x, y), RED), `${x}, ${y}`).toBe(true)
    expect(await colorOnPage(bytes, 100, 300)).toEqual([255, 255, 255])
    expect((await listPageImages(bytes)).map(({ rect }) => rect.map(Math.round))).toContainEqual(
      NEIGHBOR,
    )
  })

  test('is whole after it was turned', async () => {
    const wide: Rect = [50, 200, 250, 300]
    const bytes = await edited(await pageWithPictures(255, wide), {
      kind: 'transformImage',
      pageIndex: 0,
      oldRect: wide,
      rect: [100, 150, 200, 350],
      quarterTurns: 1,
    })
    expect(isNear(await colorOnPage(bytes, 150, 345), RED)).toBe(true)
    expect(isNear(await colorOnPage(bytes, 150, 155), RED)).toBe(true)
  })
})

describe('the saved page shows new pixels of a picture as the screen did', () => {
  const BLUE = [20, 60, 200]
  const twoColors = (left: number[], right: number[]) => {
    const row = [left, right].flatMap(([red, green, blue]) =>
      Array.from({ length: 5 }, () => [blue!, green!, red!, 255]),
    )
    const pixels = Array.from({ length: 10 }, () => row).flat(2)
    const size = { width: 10, height: 10 }
    return pictures.createFromBitmap(new Uint8Array(pixels), size).toPNG().toString('base64')
  }
  async function pageWith(draw: (page: PDFPage, picture: PDFImage) => void): Promise<Uint8Array> {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([PAGE.width, PAGE.height])
    draw(page, await pdf.embedPng(twoColors(RED, BLUE)))
    return pdf.save()
  }
  const replaced = (bytes: Uint8Array, oldRect: Rect, image: string, rect = oldRect) =>
    edited(bytes, { kind: 'replaceImage', pageIndex: 0, oldRect, rect, image })
  const WIDE: Rect = [50, 250, 250, 350]
  const halfShown = () =>
    pageWith((page, picture) => {
      page.pushOperators(pushGraphicsState(), rectangle(50, 250, 100, 100), clip(), endPath())
      page.drawImage(picture, { x: 50, y: 250, width: 200, height: 100 })
      page.pushOperators(popGraphicsState())
    })

  test('after the hidden half of a clipped one was cropped away', async () => {
    const bytes = await replaced(await halfShown(), WIDE, pictureOf(255), PLACE)
    for (const x of [55, 145]) expect(isNear(await colorOnPage(bytes, x, 300), RED)).toBe(true)
  })

  test('after a clipped one was flipped', async () => {
    const bytes = await replaced(await halfShown(), WIDE, twoColors(BLUE, RED))
    expect(isNear(await colorOnPage(bytes, 60, 300), BLUE)).toBe(true)
    expect(isNear(await colorOnPage(bytes, 240, 300), RED)).toBe(true)
  })

  test.each([
    ['in the shape of an L', '50 250 m 150 250 l 150 280 l 80 280 l 80 350 l 50 350 l h W n'],
    ['with a hole', '50 250 100 100 re 70 270 60 60 re W* n'],
    ['in two parts', '50 250 40 100 re 110 250 40 100 re W n'],
  ])('and one that is clipped %s does not disappear', async (_, frame) => {
    const page = await pageWith((page, picture) => {
      page.pushOperators(pushGraphicsState(), PDFOperator.of(frame as PDFOperatorNames))
      page.drawImage(picture, { x: 50, y: 250, width: 100, height: 100 })
      page.pushOperators(popGraphicsState())
    })
    const bytes = await replaced(page, PLACE, pictureOf(255))
    expect(isNear(await colorOnPage(bytes, 55, 265), RED)).toBe(true)
  })

  test('after one in a round frame was cropped', async () => {
    const page = await pageWith((page, picture) => {
      const frame =
        '150 300 m 150 327.6 127.6 350 100 350 c 72.4 350 50 327.6 50 300 c 50 272.4 72.4 250 100 250 c 127.6 250 150 272.4 150 300 c h W n'
      page.pushOperators(pushGraphicsState(), PDFOperator.of(frame as PDFOperatorNames))
      page.drawImage(picture, { x: 50, y: 250, width: 100, height: 100 })
      page.pushOperators(popGraphicsState())
    })
    const bytes = await replaced(page, PLACE, pictureOf(255), [50, 250, 100, 350])
    expect(isNear(await colorOnPage(bytes, 97, 347), RED)).toBe(true)
  })

  test('when it had been turned and saved before', async () => {
    const page = await pageWith((page, picture) =>
      page.drawImage(picture, { x: 50, y: 250, width: 100, height: 100 }),
    )
    const turned = await edited(page, {
      kind: 'transformImage',
      pageIndex: 0,
      oldRect: PLACE,
      rect: PLACE,
      quarterTurns: 1,
    })
    const bytes = await replaced(turned, PLACE, (await renderImagePng(turned, 0, PLACE, 3))!)
    for (const [y, color] of [
      [340, RED],
      [260, BLUE],
    ] as const) {
      expect(isNear(await colorOnPage(turned, 100, y), color)).toBe(true)
      expect(isNear(await colorOnPage(bytes, 100, y), color)).toBe(true)
    }
  })

  test('when a file takes its place on a turned page', async () => {
    const pdf = await PDFDocument.create()
    pdf.addPage([PAGE.width, PAGE.height]).setRotation(degrees(90))
    const image = twoColors(RED, BLUE)
    const page = await edited(await pdf.save(), {
      kind: 'insertImage',
      pageIndex: 0,
      image,
      rect: PLACE,
      layer: 'aboveText',
      rotate: 90,
    })
    const bytes = await replaced(page, PLACE, image)
    const matrices = await Promise.all([page, bytes].map((each) => matrixOfPicture(each)))
    expect(matrices[0]).toEqual([0, 100, -100, 0, 150, 250])
    expect(matrices[1]).toEqual(matrices[0])
  })

  test('when the page draws it half transparent', async () => {
    const page = await pageWith((page, picture) =>
      page.drawImage(picture, { x: 50, y: 250, width: 100, height: 100, opacity: 0.5 }),
    )
    const bytes = await replaced(page, PLACE, (await renderImagePng(page, 0, PLACE, 3))!)
    expect(isNear(await colorOnPage(bytes, 60, 300), await colorOnPage(page, 60, 300))).toBe(true)
  })

  test('and one in a page that lies on another moves whole', async () => {
    const pdf = await PDFDocument.create()
    const [sheet] = await pdf.embedPdf(await halfShown())
    pdf.addPage([PAGE.width, PAGE.height]).drawPage(sheet!, { xScale: 0.5, yScale: 0.5 })
    const bytes = await edited(await pdf.save(), {
      kind: 'transformImage',
      pageIndex: 0,
      oldRect: [25, 125, 125, 175],
      rect: [225, 25, 325, 75],
    })
    for (const y of [30, 70])
      expect(isNear(await colorOnPage(bytes, 230, y), RED), String(y)).toBe(true)
    expect(await colorOnPage(bytes, 320, 50)).toEqual([255, 255, 255])
  })
})
