import { ICommandService } from '@univerjs/core'
import * as original from '../../../apps/sheets/src/renderer/formula-view'
import { journalSuppression } from '../../../apps/sheets/src/renderer/univer-state'
import { rememberRecordsBeforeEdits } from '../../apps/sheets-undo-keeps-formulas'

export * from '../../../apps/sheets/src/renderer/formula-view'

export const installFormulaTextInterceptor: typeof original.installFormulaTextInterceptor = (
  runtime,
  workbook,
) => {
  const installed = original.installFormulaTextInterceptor(runtime, workbook)
  const remembering = rememberRecordsBeforeEdits(
    runtime.univer.__getInjector().get(ICommandService),
    {
      hasFormula: (sheetId, row, column) =>
        !!runtime.univerAPI
          .getActiveWorkbook()
          ?.getSheetBySheetId(sheetId)
          ?.getSheet()
          .getCellRaw(row, column)?.f,
    },
    () => (journalSuppression.active ? null : workbook.current),
  )
  return {
    dispose() {
      remembering.dispose()
      installed.dispose()
    },
  }
}
