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
  paperShare: number
}

export interface PictureOfPage {
  png: Blob
  placement: Placement
}

export type FromRecognition =
  { type: 'ready' } | { type: 'read'; page: RecognizedPage } | { type: 'failed'; reason: string }
