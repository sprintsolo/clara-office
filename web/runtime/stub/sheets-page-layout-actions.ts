import * as original from '../../../apps/sheets/src/renderer/page-layout-actions'
import { t } from '../../../apps/sheets/src/renderer/i18n/locale'
import { printRequest } from '../../../apps/sheets/src/renderer/print-html'
import { printDocument } from '../print'

export * from '../../../apps/sheets/src/renderer/page-layout-actions'

/** A browser does not say whether the user printed, saved a PDF file or cancelled. */
const NOTHING_TO_REPORT = ''

const print: original.PrintPreviewHost['exportPdf'] = async (job, pages) => {
  const isChosen = (page: number) => !pages || (page >= pages.from && page <= pages.to)
  const { html, fileName } = printRequest(job.documents, job.fileName, isChosen)
  await printDocument(html, fileName)
  return NOTHING_TO_REPORT
}

export const openPrintPreviewHost: typeof original.openPrintPreviewHost = async (ctx) => {
  const host = await original.openPrintPreviewHost(ctx)
  return host && { ...host, print: (job, { pages }) => print(job, pages), exportPdf: print }
}

/** A page cannot write a PDF file, but the browser's print dialog can. */
export const handleExportPdf: typeof original.handleExportPdf = async (ctx) => {
  try {
    const host = await openPrintPreviewHost(ctx)
    if (!host) return false
    ctx.setMessage(t('appPdfRendering'))
    ctx.setMessage(await host.exportPdf(await host.buildJob('active', {}), null))
    return true
  } catch (error) {
    ctx.setMessage(error instanceof Error ? error.message : t('appPdfExportFailed'))
    return false
  }
}
