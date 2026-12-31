/** RGBA, like `ImageData`. */
export interface Pixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** A turned rectangle of the picture. Its edges are distances from the point, along and across the angle. */
export interface Strip {
  x: number
  y: number
  angle: number
  left: number
  right: number
  top: number
  bottom: number
}

export interface Size {
  width: number
  height: number
}

/** The mean and the deviation of blue, green and red that a model was trained with. */
export interface Levels {
  mean: readonly [number, number, number]
  deviation: readonly [number, number, number]
}

const WHITE = 255
const PAPER = 200
const PIXELS_LOOKED_AT = 200_000
const SHRINK_THAT_NEEDS_AVERAGING = 1.25

/** Draws the strip into the left of the canvas, as three planes of blue, green and red. */
export function drawStrip(
  { data, width, height }: Pixels,
  strip: Strip,
  drawn: Size,
  canvas: Size,
  { mean, deviation }: Levels,
): Float32Array<ArrayBuffer> {
  const plane = canvas.width * canvas.height
  const planes = new Float32Array(3 * plane)
  const stepAlong = (strip.right - strip.left) / drawn.width
  const stepAcross = (strip.bottom - strip.top) / drawn.height
  const samples = Math.max(stepAlong, stepAcross) > SHRINK_THAT_NEEDS_AVERAGING ? 2 : 1
  const cos = Math.cos(strip.angle)
  const sin = Math.sin(strip.angle)
  const sum = [0, 0, 0]

  const add = (column: number, row: number) => {
    const along = strip.left + (column / samples) * stepAlong
    const across = strip.top + (row / samples) * stepAcross
    const x = strip.x + along * cos - across * sin - 0.5
    const y = strip.y + along * sin + across * cos - 0.5
    const left = Math.floor(x)
    const top = Math.floor(y)
    const isInside = left >= 0 && top >= 0 && left < width - 1 && top < height - 1
    const toRight = x - left
    const down = y - top
    const at = (top * width + left) * 4
    const below = at + width * 4
    for (let color = 0; color < 3; color++) {
      const red = 2 - color
      sum[color]! += isInside
        ? (data[at + red]! * (1 - toRight) + data[at + 4 + red]! * toRight) * (1 - down) +
          (data[below + red]! * (1 - toRight) + data[below + 4 + red]! * toRight) * down
        : WHITE
    }
  }

  for (let row = 0; row < drawn.height; row++) {
    for (let column = 0; column < drawn.width; column++) {
      sum.fill(0)
      for (let down = 0; down < samples; down++) {
        for (let along = 0; along < samples; along++) {
          add(column * samples + along + 0.5, row * samples + down + 0.5)
        }
      }
      const at = row * canvas.width + column
      for (let color = 0; color < 3; color++) {
        const level = sum[color]! / (samples * samples * WHITE)
        planes[color * plane + at] = (level - mean[color]!) / deviation[color]!
      }
    }
  }
  return planes
}

export function paperShare({ data, width, height }: Pixels): number {
  const step = Math.max(1, Math.floor((width * height) / PIXELS_LOOKED_AT)) * 4
  let paper = 0
  let looked = 0
  for (let at = 0; at < width * height * 4; at += step) {
    if (Math.min(data[at]!, data[at + 1]!, data[at + 2]!) >= PAPER) paper++
    looked++
  }
  return looked ? paper / looked : 1
}
