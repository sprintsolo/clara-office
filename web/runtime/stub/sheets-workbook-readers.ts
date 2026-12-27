import * as original from '../../../apps/sheets/src/renderer/ai/workbook-readers'
import { readWorkbookThrough } from '../../apps/sheets-agent-page'

export * from '../../../apps/sheets/src/renderer/ai/workbook-readers'

export const getActiveSheetInfo: typeof original.getActiveSheetInfo = (context, ...rest) => {
  readWorkbookThrough(context)
  return original.getActiveSheetInfo(context, ...rest)
}
