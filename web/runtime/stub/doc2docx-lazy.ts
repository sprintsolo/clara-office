import type * as original from '../../../packages/doc2docx/src'

export const convertLegacyDocToDocx: typeof original.convertLegacyDocToDocx = async (...args) =>
  (await import('../../../packages/doc2docx/src')).convertLegacyDocToDocx(...args)
