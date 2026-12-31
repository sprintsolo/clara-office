import type { Placement } from './layout'

/** The forms that GenOffice's `packages/pdf2docx/src/ocr.ts` takes. */
export interface Box {
  /** Shares of the page, from its bottom left. */
  x0: number
  y0: number
  x1: number
  y1: number
}
export interface RecognizedLine {
  text: string
  confidence: number
  box: Box
  /** Each letter has the box of its word. */
  chars: { text: string; box: Box }[]
}
export interface RecognizedPage {
  lines: RecognizedLine[]
  /** A photograph has little that is as bright as paper. */
  paperShare: number
}

export interface PictureOfPage {
  png: Blob
  placement: Placement
}

/** The first answer says that the engine is ready and has no page. */
export type FromRecognition = { page?: RecognizedPage } | { failure: string }
