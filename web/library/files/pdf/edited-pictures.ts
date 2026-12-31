import { transformRect, walkPageText } from '../../../../apps/pdf/src/main/form-text'
import { withPage, withPdf } from '../../pdf/open'
import { withPdfium, type Pdfium } from '../../pdf/pdfium'
import type { PdfRect } from '../contract'
import type { EffectOf } from './effect'
import { pageAsDrawn, type Picture } from './look'
import { picturesOn, type PictureOnPage } from './pictures-on-page'
import { turnFor, type Turns } from './read'
import { distance, rectFrom } from './rects'

type EditedPicture = EffectOf<'picture'>
export type Seen = {
  isSeen: boolean
  lettersUnderIt: number
  shapesUnderIt: number
  /** Its colors in a grid, without what else is on the page. */
  colors: readonly number[] | null
}
export type PageOfPictures = {
  withoutThem: Picture
  seen: ReadonlyMap<EditedPicture, Seen>
}

const [PATH, SHADING, FORM] = [2, 4, 5]
const INVISIBLE = 3
const CELLS = 8
const SMALLEST_FOR_A_GRID = 2 * CELLS
const FARTHEST = 2

function inOrder(pdfium: Pdfium, page: number): number[] {
  const all: number[] = []
  const walk = (count: number, get: (index: number) => number) => {
    for (let index = 0; index < count; index++) {
      const object = get(index)
      all.push(object)
      if (pdfium.FPDFPageObj_GetType(object) === FORM)
        walk(pdfium.FPDFFormObj_CountObjects(object), (at) =>
          pdfium.FPDFFormObj_GetObject(object, at),
        )
    }
  }
  walk(pdfium.FPDFPage_CountObjects(page), (index) => pdfium.FPDFPage_GetObject(page, index))
  return all
}

const isOver = (a: PdfRect, b: PdfRect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

function lettersOn(pdfium: Pdfium, page: number): { object: number; rect: PdfRect }[] {
  const text = pdfium.FPDFText_LoadPage(page)
  const letters = Array.from({ length: pdfium.FPDFText_CountChars(text) }, (_, index) => {
    const object = pdfium.FPDFText_GetTextObject(text, index)
    if (!object || pdfium.FPDFTextObj_GetTextRenderMode(object) === INVISIBLE) return []
    const rect = rectFrom(pdfium, (at) => pdfium.FPDFText_GetLooseCharBox(text, index, at))
    return rect ? { object, rect } : []
  }).flat()
  pdfium.FPDFText_ClosePage(text)
  return letters
}

function shapesOn(pdfium: Pdfium, page: number): { object: number; rect: PdfRect }[] {
  const functions = pdfium.memory as unknown as Parameters<typeof walkPageText>[0]
  const found: { object: number; rect: PdfRect }[] = []
  for (const type of [PATH, SHADING])
    walkPageText(functions, page, type!, ({ obj, toPage }) => {
      const rect = rectFrom(pdfium, (start) =>
        pdfium.FPDFPageObj_GetBounds(obj, start, start + 12, start + 8, start + 4),
      )
      if (rect) found.push({ object: obj, rect: transformRect([...rect], toPage) })
    })
  return found
}

function isDrawnOtherwise(a: Picture, b: Picture): boolean {
  return Buffer.compare(a.pixelsInBgrx, b.pixelsInBgrx) !== 0
}

function colorsAt({ width, height, pixelsInBgrx, pixelsOf }: Picture, rect: PdfRect) {
  const [left, top, right, bottom] = pixelsOf(rect)
  const [wide, high] = [right - left, bottom - top]
  if (Math.min(wide, high) < SMALLEST_FOR_A_GRID) return null
  const sums = new Float64Array(CELLS * CELLS * 3)
  const counts = new Uint32Array(CELLS * CELLS)
  for (let y = Math.max(0, Math.ceil(top)); y < Math.min(height, Math.floor(bottom)); y++)
    for (let x = Math.max(0, Math.ceil(left)); x < Math.min(width, Math.floor(right)); x++) {
      const [column, row] = [(x - left) / wide, (y - top) / high].map((share) =>
        Math.floor(share * CELLS),
      ) as [number, number]
      const cell = row * CELLS + column
      counts[cell]!++
      for (const color of [0, 1, 2])
        sums[cell * 3 + color]! += pixelsInBgrx[(y * width + x) * 4 + color]!
    }
  return Array.from(sums, (sum, index) => sum / Math.max(1, counts[Math.floor(index / 3)]!))
}

/** Several pictures can have one place, such as a scan and a watermark. A new one is drawn after the others. */
function find(pictures: readonly PictureOnPage[], rect: PdfRect, taken: ReadonlySet<number>) {
  return pictures
    .filter(({ object, rect: other }) => !taken.has(object) && distance(other, rect) < FARTHEST)
    .toSorted((a, b) => distance(a.rect, rect) - distance(b.rect, rect))
    .findLast((each, _, [nearest]) => distance(each.rect, nearest!.rect) === 0)
}

function look(
  pdfium: Pdfium,
  page: number,
  effects: readonly EditedPicture[],
  side: 'before' | 'after',
): PageOfPictures {
  const pictures = picturesOn(pdfium, page)
  const taken = new Set<number>()
  const found = effects.flatMap((effect) => {
    const rect = effect[side]
    const picture = rect && find(pictures, rect, taken)
    if (!picture) return []
    taken.add(picture.object)
    return { effect, picture }
  })
  const all = inOrder(pdfium, page)
  const orderOf = new Map(all.map((object, index) => [object, index]))
  const leaves = all.filter((object) => pdfium.FPDFPageObj_GetType(object) !== FORM)
  const [letters, shapes] = [lettersOn(pdfium, page), shapesOn(pdfium, page)]
  const drawnWithout = (objects: readonly number[]) => {
    for (const object of objects) pdfium.FPDFPageObj_SetIsActive(object, false)
    const drawn = pageAsDrawn(pdfium, page)
    for (const object of objects) pdfium.FPDFPageObj_SetIsActive(object, true)
    return drawn
  }
  const whole = found.length ? drawnWithout([]) : null
  const seen = found.map(({ effect, picture: { object, rect } }): [EditedPicture, Seen] => {
    const area = effect.after ?? rect
    const amountUnderIt = (others: readonly { object: number; rect: PdfRect }[]) =>
      others.filter(
        (other) => orderOf.get(other.object)! < orderOf.get(object)! && isOver(other.rect, area),
      ).length
    return [
      effect,
      {
        isSeen: isDrawnOtherwise(whole!, drawnWithout([object])),
        lettersUnderIt: amountUnderIt(letters),
        shapesUnderIt: amountUnderIt(shapes),
        colors:
          effect.quarterTurns === undefined
            ? null
            : colorsAt(drawnWithout(leaves.filter((each) => each !== object)), rect),
      },
    ]
  })
  return { withoutThem: drawnWithout([...taken]), seen: new Map(seen) }
}

export const pagesOfPictures = (
  file: Uint8Array,
  password: string | undefined,
  effects: ReadonlyMap<number, readonly EditedPicture[]>,
  side: 'before' | 'after',
  turns?: Turns,
): Promise<ReadonlyMap<number, PageOfPictures>> =>
  withPdfium((pdfium) =>
    withPdf(
      pdfium,
      file,
      password,
      (pdf) =>
        new Map(
          [...effects].map(([index, ofPage]) => [
            index,
            withPage(pdfium, pdf, index, (page) => {
              turnFor(pdfium, page, turns?.get(index))
              return look(pdfium, page, ofPage, side)
            }),
          ]),
        ),
    ),
  )

const turned = (colors: readonly number[]) =>
  colors.map((_, index) => {
    const [cell, color] = [Math.floor(index / 3), index % 3]
    const [column, row] = [cell % CELLS, Math.floor(cell / CELLS)]
    return colors[((CELLS - 1 - column) * CELLS + row) * 3 + color]!
  })

const MOST_THAT_COLORS_DIFFER = 16
export function hasOtherColors(
  before: readonly number[] | null,
  after: readonly number[] | null,
  quarterTurns: number,
): boolean {
  if (!before || !after) return false
  let due = before
  for (let turn = 0; turn < quarterTurns; turn++) due = turned(due)
  const difference = due.reduce((sum, color, index) => sum + Math.abs(color - after[index]!), 0)
  return difference / due.length > MOST_THAT_COLORS_DIFFER
}
