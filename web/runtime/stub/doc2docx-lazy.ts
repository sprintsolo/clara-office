import type * as original from '../../../packages/doc2docx/src'
export { sniffDocContent } from '../../../packages/doc2docx/src/sniff'
export { unpackMhtml } from '../../../packages/doc2docx/src/mhtml'

export const convertLegacyDocToDocx: typeof original.convertLegacyDocToDocx = async (...args) =>
  (await import('../../../packages/doc2docx/src')).convertLegacyDocToDocx(...args)

export const convertRtfToDocx: typeof original.convertRtfToDocx = async (...args) =>
  (await import('../../../packages/doc2docx/src')).convertRtfToDocx(...args)
