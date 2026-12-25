import * as original from '../../../apps/slides/src/renderer/file-actions'

export * from '../../../apps/slides/src/renderer/file-actions'

/** The browser's print dialog asks for the name of the file, and does not say whether one was written. */
export const exportPdf: typeof original.exportPdf = async (ctx, outPath) => {
  if (outPath) return original.exportPdf(ctx, outPath)
  const wasOffered = await original.exportPdf(ctx, `${original.exportBaseName(ctx)}.pdf`)
  if (wasOffered) ctx.setStatus('')
  return wasOffered
}
