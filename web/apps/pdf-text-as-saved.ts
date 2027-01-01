import { applyTextEdits } from '../../apps/pdf/src/main/text-edit'
import type { PagePreviewRequest, TextEditInput } from '../../apps/pdf/src/shared/ipc'
import { LONGEST_SIDE, lookAtPages } from './pdf-drawn-page'
import { editByName } from './pdf-font-choice'

export async function writtenAsSaved(
  file: Uint8Array,
  edits: TextEditInput[],
): Promise<{ file: Uint8Array; isWritten(edit: TextEditInput): boolean }> {
  const { bytes, skipped } = await applyTextEdits(file, edits.map(editByName))
  return {
    file: bytes,
    isWritten: ({ oldText }) => !skipped.some((left) => left.oldText === oldText),
  }
}

type Region = PagePreviewRequest['clip']
type Place = Pick<PagePreviewRequest, 'pageIndex' | 'rotate'>

async function drawn(file: Uint8Array, pageIndex: number) {
  const pages = await lookAtPages(file, [pageIndex], (page) => {
    const { width, height, pixelsInBgrx } = page.picture({ withAnnotations: false })
    const scale = page.longestSide / LONGEST_SIDE
    return { width, height, scale, colors: new Uint32Array(pixelsInBgrx.buffer) }
  })
  return pages.get(pageIndex)!
}

const turnedRight = ({ x, y, width, height }: Region, heightOfPage: number): Region => ({
  x: heightOfPage - y - height,
  y: x,
  width: height,
  height: width,
})

const MARGIN = 2

/** What follows a word in its line moves with it, and a longer word goes beyond the old one. */
export async function whereTheyDiffer(
  before: Uint8Array,
  after: Uint8Array,
  { pageIndex, rotate }: Place,
): Promise<Region | null> {
  const was = await drawn(before, pageIndex)
  const is = await drawn(after, pageIndex)
  let [left, top, right, bottom] = [Infinity, Infinity, 0, 0]
  is.colors.forEach((color, at) => {
    if (color === was.colors[at]) return
    const [column, row] = [at % is.width, Math.floor(at / is.width)]
    left = Math.min(left, column)
    top = Math.min(top, row)
    right = Math.max(right, column + 1)
    bottom = Math.max(bottom, row + 1)
  })
  if (right === 0) return null
  const { scale } = is
  left = Math.max(0, left - MARGIN)
  top = Math.max(0, top - MARGIN)
  right = Math.min(is.width, right + MARGIN)
  bottom = Math.min(is.height, bottom + MARGIN)
  let region = {
    x: left * scale,
    y: top * scale,
    width: (right - left) * scale,
    height: (bottom - top) * scale,
  }
  let [width, height] = [is.width * scale, is.height * scale]
  for (let turn = 0; turn < rotate; turn++) {
    region = turnedRight(region, height)
    ;[width, height] = [height, width]
  }
  return region
}

export function around(one: Region, other: Region | null): Region {
  if (!other) return one
  const x = Math.min(one.x, other.x)
  const y = Math.min(one.y, other.y)
  const right = Math.max(one.x + one.width, other.x + other.width)
  const bottom = Math.max(one.y + one.height, other.y + other.height)
  return { x, y, width: right - x, height: bottom - y }
}
