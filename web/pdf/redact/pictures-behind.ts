import { PDFName, PDFNumber, type PDFDocument, type PDFRef, type PDFStream } from 'pdf-lib'
import { chainPdfium, loadPdfium, withDocument } from '../../../apps/pdf/src/main/text-edit'
import { at, name } from '../compose/objects'
import { asPages } from './as-pages'
import { withContent } from './content'
import { isInside, moved, type Box, type Matrix, type Point } from './cut'
import { pixelsOf } from './pixels'

export type Goes = (point: Point) => boolean

/** A pattern is the same wherever it is painted, so what one of its shapes shows outside of the areas stays. */
export function onlySeenIn(
  areas: readonly Box[],
  shapes: readonly Box[],
  [a, b, c, d]: Matrix,
  [across, up]: Point,
): Goes {
  const steps = [a * across, b * across, c * up, d * up] as const
  const size = steps[0] * steps[3] - steps[1] * steps[2]
  const inSteps = ([x, y]: Point): Point =>
    size ? [(x * steps[3] - y * steps[2]) / size, (y * steps[0] - x * steps[1]) / size] : [0, 0]
  const all = shapes.map((shape) => {
    const [left, bottom, right, top] = shape
    const corners = [left, right].flatMap((x) => [bottom, top].map((y) => inSteps([x, y])))
    return { shape, corners }
  })
  return (point) => {
    const inPoint = inSteps(point)
    let isCovered = false
    for (const { shape, corners } of all) {
      const [across, up] = ([0, 1] as const).map((side) => {
        const sides = corners.map((corner) => corner[side] - inPoint[side])
        return size ? [Math.ceil(Math.min(...sides)), Math.floor(Math.max(...sides))] : [0, 0]
      }) as [[number, number], [number, number]]
      for (let i = across[0]; i <= across[1]; i++)
        for (let j = up[0]; j <= up[1]; j++) {
          const copy: Point = [
            point[0] + i * steps[0] + j * steps[2],
            point[1] + i * steps[1] + j * steps[3],
          ]
          if (!isInside(copy, shape)) continue
          if (!areas.some((area) => isInside(copy, area))) return false
          isCovered = true
        }
    }
    return isCovered
  }
}

export function dotsThatGo(width: number, height: number, matrix: Matrix, goes: Goes): number[] {
  const dots: number[] = []
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++)
      if (goes(moved([(column + 0.5) / width, 1 - (row + 0.5) / height], matrix)))
        dots.push(row * width + column)
  return dots
}

const IN_BGRX = 4

async function colorsOf(
  document: PDFDocument,
  picture: PDFStream,
  size: readonly [width: number, height: number],
  behind: 'white' | 'black' = 'white',
): Promise<Uint8Array> {
  const drawing = `${behind === 'white' ? 1 : 0} g 0 0 ${size.join(' ')} re f ${size[0]} 0 0 ${size[1]} 0 0 cm /Picture Do`
  const file = await asPages(document, [
    (into) => ({
      contents: into.stream(drawing),
      resources: into.obj({ XObject: { Picture: into.register(picture) } }),
      size,
    }),
  ])
  return chainPdfium(async () => {
    const pdfium = await loadPdfium()
    return withDocument(pdfium, file, async (opened) => pixelsOf(pdfium, opened, 0, 1))
  })
}

const COLOR_TOLERANCE = 2
function areOneColor(colors: Uint8Array, dots: readonly number[]): boolean {
  return [0, 1, 2].every((color) => {
    let [lowest, highest] = [255, 0]
    for (const dot of dots) {
      const value = colors[dot * IN_BGRX + color]!
      lowest = Math.min(lowest, value)
      highest = Math.max(highest, value)
    }
    return highest - lowest <= COLOR_TOLERANCE
  })
}

const LOOKS_THROUGH = ['ImageMask', 'SMask', 'Mask'].map(name)
const OF_ITS_COLORS = ['ColorSpace', 'Decode', 'BitsPerComponent', 'ColorTransform', 'Intent']

export async function pictureWithout(
  document: PDFDocument,
  picture: PDFStream,
  matrix: Matrix,
  goes: Goes,
): Promise<PDFRef | 'as it is' | 'cannot be written'> {
  const [width, height] = ['Width', 'Height'].map((key) => {
    const size = at(picture.dict, key)
    return size instanceof PDFNumber ? size.asNumber() : 0
  }) as [number, number]
  const dots = dotsThatGo(width, height, matrix, goes)
  if (!dots.length) return 'as it is'
  const looksThrough = LOOKS_THROUGH.some((key) => picture.dict.has(key))
  const colors = await colorsOf(document, picture, [width, height])
  const onBlack = looksThrough && (await colorsOf(document, picture, [width, height], 'black'))
  if (areOneColor(colors, dots) && (!onBlack || areOneColor(onBlack, dots))) return 'as it is'
  if (looksThrough) return 'cannot be written'

  for (const dot of dots) colors.fill(0, dot * IN_BGRX, (dot + 1) * IN_BGRX)
  const inRgb = new Uint8Array(width * height * 3)
  for (let dot = 0; dot < width * height; dot++)
    for (let color = 0; color < 3; color++)
      inRgb[dot * 3 + color] = colors[dot * IN_BGRX + 2 - color]!
  const dict = picture.dict.clone(document.context)
  for (const key of OF_ITS_COLORS) dict.delete(name(key))
  dict.set(PDFName.of('ColorSpace'), name('DeviceRGB'))
  dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8))
  return withContent(document, dict, inRgb)
}
