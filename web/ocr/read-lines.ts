import type * as Ort from 'onnxruntime-web/wasm'
import { inkIn, type Ink } from './ink'
import { drawStrip, type Levels, type Pixels, type Strip } from './picture'
import { runModel, type Answer } from './run-model'

export interface Letter {
  text: string
  confidence: number
  /** The column of the drawn strip where the model saw the letter. */
  column: number
}

export interface ReadStrip {
  strip: Strip
  letters: Letter[]
  ink: Ink
}

const DRAWN_HEIGHT = 48
const NARROWEST = 16
const WIDEST = 3200
/** Widths in steps: the runtime keeps memory for every new width that it meets. */
const WIDTH_STEP = 160
const NARROWEST_CANVAS = 320
const COLOR_LEVELS: Levels = { mean: [0.5, 0.5, 0.5], deviation: [0.5, 0.5, 0.5] }
const NO_LETTER = 0

function drawnWidth({ left, right, top, bottom }: Strip): number {
  const width = Math.ceil(((right - left) * DRAWN_HEIGHT) / (bottom - top))
  return Math.min(WIDEST, Math.max(NARROWEST, width))
}

function lettersIn(
  { data, dims }: Answer,
  letters: readonly string[],
  canvasWidth: number,
): Letter[] {
  const [, steps, choices] = dims as [number, number, number]
  const found: (Letter & { first: number })[] = []
  let previous = NO_LETTER
  for (let step = 0; step < steps; step++) {
    const from = step * choices
    let best = 0
    for (let choice = 1; choice < choices; choice++) {
      if (data[from + choice]! > data[from + best]!) best = choice
    }
    const confidence = data[from + best]!
    const column = ((step + 0.5) * canvasWidth) / steps
    if (best !== NO_LETTER && best === previous) {
      const letter = found.at(-1)!
      letter.confidence = Math.max(letter.confidence, confidence)
      letter.column = (letter.first + column) / 2
    } else if (best !== NO_LETTER) {
      found.push({ text: letters[best - 1] ?? ' ', confidence, column, first: column })
    }
    previous = best
  }
  return found
}

export async function readLine(
  ort: typeof Ort,
  model: Ort.InferenceSession,
  letters: readonly string[],
  picture: Pixels,
  strip: Strip,
): Promise<ReadStrip> {
  const drawn = { width: drawnWidth(strip), height: DRAWN_HEIGHT }
  const canvas = {
    width: Math.max(NARROWEST_CANVAS, Math.ceil(drawn.width / WIDTH_STEP) * WIDTH_STEP),
    height: DRAWN_HEIGHT,
  }
  const planes = drawStrip(picture, strip, drawn, canvas, COLOR_LEVELS)
  const ink = inkIn(planes, drawn, canvas)
  const answer = await runModel(ort, model, planes, canvas)
  return { strip, letters: lettersIn(answer, letters, canvas.width), ink }
}
