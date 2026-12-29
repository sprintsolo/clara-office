import type * as original from '../../../packages/odf2ooxml/src'

export const convertOdtToDocx: typeof original.convertOdtToDocx = async (...args) =>
  (await import('../../../packages/odf2ooxml/src')).convertOdtToDocx(...args)
