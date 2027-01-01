import * as original from '../../../apps/pdf/src/renderer/print'

export * from '../../../apps/pdf/src/renderer/print'

/** A page cannot send a job to a printer. Without the size of the paper, a browser takes its own default. */
export const printPdf: typeof original.printPdf = (doc, pages, _job, options) =>
  original.printPdf(doc, pages, undefined, { ...options, sheetPaper: true })
