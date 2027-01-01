import type { Area } from './area'

export type Rect = Area['rect']

export const meet = (a: Rect, b: Rect): boolean =>
  a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

export function hasMiddleOf([left, bottom, right, top]: Rect, [a, b, c, d]: Rect): boolean {
  const [x, y] = [(a + c) / 2, (b + d) / 2]
  return x > left && x < right && y > bottom && y < top
}

const surrounding = (one: Rect, other: Rect): Rect => [
  Math.min(one[0], other[0]),
  Math.min(one[1], other[1]),
  Math.max(one[2], other[2]),
  Math.max(one[3], other[3]),
]
export const around = (rects: readonly Rect[]): Rect => rects.reduce(surrounding)
