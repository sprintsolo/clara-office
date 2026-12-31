import type * as original from '../../../apps/pdf/src/renderer/ocr-layer'

export * from '../../../apps/pdf/src/renderer/ocr-layer'

/** Recognizing text takes a program of the operating system. */
export const runAutoOcr: typeof original.runAutoOcr = async () => ({
  stop: 'complete',
  done: 0,
  total: 0,
  remaining: 0,
  pending: null,
})
