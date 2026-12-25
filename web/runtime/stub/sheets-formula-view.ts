import { ICommandService } from '@univerjs/core'
import * as original from '../../../apps/sheets/src/renderer/formula-view'
import { journalSuppression } from '../../../apps/sheets/src/renderer/univer-state'
import { rememberRecordsBeforeEdits } from '../../apps/sheets-undo-keeps-formulas'

export * from '../../../apps/sheets/src/renderer/formula-view'

/** GenOffice installs this once for each grid, and hands it the workbook that is open. */
export const installFormulaTextInterceptor: typeof original.installFormulaTextInterceptor = (
  runtime,
  workbook,
) => {
  const installed = original.installFormulaTextInterceptor(runtime, workbook)
  const remembering = rememberRecordsBeforeEdits(
    runtime.univer.__getInjector().get(ICommandService),
    () => (journalSuppression.active ? null : workbook.current),
  )
  return {
    dispose() {
      remembering.dispose()
      installed.dispose()
    },
  }
}
