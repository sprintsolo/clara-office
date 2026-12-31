import type * as Ort from 'onnxruntime-web/wasm'
import { drawStrip, type Levels, type Pixels, type Size, type Strip } from './picture'
import { runModel } from './run-model'

export interface FoundLines {
  strips: Strip[]
  /** The angle of the page, clockwise in radians. */
  tilt: number
}

/** Pixels of the model's map that touch each other. */
interface Patch {
  pixels: Int32Array
  x: number
  y: number
  slope: number
  spread: number
}

interface Edges {
  left: number
  right: number
  top: number
  bottom: number
}

const LONGEST_SIDE = 1536
const SIDE_STEP = 32
const COLOR_LEVELS: Levels = { mean: [0.485, 0.456, 0.406], deviation: [0.229, 0.224, 0.225] }

const IS_TEXT = 0.2
const IS_TEXT_ON_AVERAGE = 0.4
const FEWEST_PIXELS = 12
/** The model marks only the core of a line. This is the usual share of area to edge that brings the rest back. */
const GROWTH = 1.4

const FEWEST_PIXELS_FOR_TILT = 300
const STEEPEST_SLOPE = 0.35
const LONG_LINE = 8

const median = (sorted: number[]) => sorted[sorted.length >> 1]

function sizeForModel({ width, height }: Pixels): Size {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height))
  const side = (length: number) =>
    Math.max(SIDE_STEP, Math.round((length * scale) / SIDE_STEP) * SIDE_STEP)
  return { width: side(width), height: side(height) }
}

function patchFrom(pixels: Int32Array, width: number): Patch {
  let sumX = 0
  let sumY = 0
  let sumXX = 0
  let sumXY = 0
  for (const pixel of pixels) {
    const x = pixel % width
    const y = Math.floor(pixel / width)
    sumX += x
    sumY += y
    sumXX += x * x
    sumXY += x * y
  }
  const x = sumX / pixels.length
  const y = sumY / pixels.length
  const spread = sumXX / pixels.length - x * x
  const slope = spread > 0 ? (sumXY / pixels.length - x * y) / spread : 0
  return { pixels, x, y, slope, spread }
}

function patchesOf(map: Float32Array, { width, height }: Size): Patch[] {
  const isSeen = new Uint8Array(map.length)
  const queue = new Int32Array(map.length)
  const patches: Patch[] = []
  for (let start = 0; start < map.length; start++) {
    if (isSeen[start] || map[start]! <= IS_TEXT) continue
    let found = 0
    let sum = 0
    isSeen[start] = 1
    queue[found++] = start
    for (let next = 0; next < found; next++) {
      const pixel = queue[next]!
      const x = pixel % width
      const y = Math.floor(pixel / width)
      sum += map[pixel]!
      for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
        for (let column = Math.max(0, x - 1); column <= Math.min(width - 1, x + 1); column++) {
          const neighbor = row * width + column
          if (isSeen[neighbor] || map[neighbor]! <= IS_TEXT) continue
          isSeen[neighbor] = 1
          queue[found++] = neighbor
        }
      }
    }
    if (found >= FEWEST_PIXELS && sum / found >= IS_TEXT_ON_AVERAGE) {
      patches.push(patchFrom(queue.slice(0, found), width))
    }
  }
  return patches
}

function slopeOfPage(patches: Patch[]): number {
  const longest = patches
    .filter(
      ({ pixels, slope }) =>
        pixels.length > FEWEST_PIXELS_FOR_TILT && Math.abs(slope) < STEEPEST_SLOPE,
    )
    .sort((a, b) => b.spread - a.spread)
  const slopes = longest.slice(0, Math.max(5, longest.length >> 3)).map(({ slope }) => slope)
  return median(slopes.sort((a, b) => a - b)) ?? 0
}

function edgesOf({ pixels, x, y }: Patch, slope: number, width: number): Edges {
  const angle = Math.atan(slope)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const edges = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
  for (const pixel of pixels) {
    const fromX = (pixel % width) - x
    const fromY = Math.floor(pixel / width) - y
    const along = fromX * cos + fromY * sin
    const across = fromY * cos - fromX * sin
    edges.left = Math.min(edges.left, along - 0.5)
    edges.right = Math.max(edges.right, along + 0.5)
    edges.top = Math.min(edges.top, across - 0.5)
    edges.bottom = Math.max(edges.bottom, across + 0.5)
  }
  return edges
}

function stripOf(patch: Patch, pageSlope: number, map: Size, picture: Pixels): Strip {
  let slope = pageSlope
  let edges = edgesOf(patch, slope, map.width)
  const isLong = edges.right - edges.left >= LONG_LINE * (edges.bottom - edges.top)
  if (isLong && Math.abs(patch.slope) < STEEPEST_SLOPE) {
    slope = patch.slope
    edges = edgesOf(patch, slope, map.width)
  }
  const length = edges.right - edges.left
  const thickness = edges.bottom - edges.top
  const growth = (length * thickness * GROWTH) / (2 * (length + thickness))
  const scaleX = picture.width / map.width
  const scaleY = picture.height / map.height
  return {
    x: (patch.x + 0.5) * scaleX,
    y: (patch.y + 0.5) * scaleY,
    angle: Math.atan(slope),
    left: (edges.left - growth) * scaleX,
    right: (edges.right + growth) * scaleX,
    top: (edges.top - growth) * scaleY,
    bottom: (edges.bottom + growth) * scaleY,
  }
}

export async function findLines(
  ort: typeof Ort,
  model: Ort.InferenceSession,
  picture: Pixels,
): Promise<FoundLines> {
  const size = sizeForModel(picture)
  const wholePicture: Strip = {
    x: 0,
    y: 0,
    angle: 0,
    left: 0,
    right: picture.width,
    top: 0,
    bottom: picture.height,
  }
  const planes = drawStrip(picture, wholePicture, size, size, COLOR_LEVELS)
  const { data } = await runModel(ort, model, planes, size)
  const patches = patchesOf(data, size)
  const slope = slopeOfPage(patches)
  return {
    strips: patches.map((patch) => stripOf(patch, slope, size, picture)),
    tilt: Math.atan(slope),
  }
}
