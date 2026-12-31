import type * as Ort from 'onnxruntime-web/wasm'
import type { OcrRecognition } from '../../packages/pdf2docx/src/ocr'
import { findLines } from './find-lines'
import { placeLines, type Placement } from './layout'
import { paperShare, type Pixels } from './picture'
import { readLine, type ReadStrip } from './read-lines'
import { linesFrom } from './words'

export type { Pixels, Placement }

export interface Models {
  findText: Uint8Array
  readKorean: Uint8Array
  /** The dictionary of the reading model, in its order. */
  letters: readonly string[]
}

export interface Engine {
  recognize(picture: Pixels, placement: Placement): Promise<OcrRecognition>
  release(): Promise<void>
}

const SESSION: Ort.InferenceSession.SessionOptions = {
  executionProviders: ['wasm'],
  logSeverityLevel: 3,
}

export async function createEngine(ort: typeof Ort, models: Models): Promise<Engine> {
  const finder = await ort.InferenceSession.create(models.findText, SESSION)
  const reader = await ort.InferenceSession.create(models.readKorean, SESSION)
  return {
    async recognize(picture, placement) {
      const { strips, tilt } = await findLines(ort, finder, picture)
      const reads: ReadStrip[] = []
      for (const strip of strips) {
        reads.push(await readLine(ort, reader, models.letters, picture, strip))
      }
      const lines = placeLines(linesFrom(reads), tilt, placement, picture)
      return { lines, paperShare: paperShare(picture) }
    },
    async release() {
      await finder.release()
      await reader.release()
    },
  }
}
