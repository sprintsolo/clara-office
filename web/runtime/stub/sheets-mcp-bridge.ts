import * as original from '../../../apps/sheets/src/renderer/mcp-bridge'
import {
  areResultsOfHiddenCellsKnown,
  noteBatchOfAgent,
  idOfActiveSheet,
  readFormulasInFile,
  refuseOps,
  refuseWhileUserIsAtIt,
  untilHiddenCellsAreKnown,
  withoutResultsOfHiddenCells,
} from '../../apps/sheets-agent-page'

export * from '../../../apps/sheets/src/renderer/mcp-bridge'

type Outcome = {
  formulaValues?: { sheetId: string; address: string; value: unknown; formula?: string }[]
}
const { desktopApi } = window
const { onMcpCommand } = desktopApi
Object.assign(desktopApi, {
  onMcpCommand: (run) =>
    onMcpCommand((command) => void readFormulasInFile().finally(() => run(command))),
} satisfies Partial<typeof desktopApi>)

const NOT_SAVED = 'the workbook could not be saved'

const keepWhatTheUserTypesOutOfTheCellsOfTheAgent = () => {}

export const installSheetsMcpBridge: typeof original.installSheetsMcpBridge = (handlers) =>
  original.installSheetsMcpBridge({
    ...handlers,
    context() {
      untilHiddenCellsAreKnown()
      return handlers.context()
    },
    readCells(addresses, sheetId) {
      untilHiddenCellsAreKnown()
      const asAgentSees = withoutResultsOfHiddenCells()
      return Object.fromEntries(
        Object.entries(handlers.readCells(addresses, sheetId)).map(([address, cell]) => [
          address,
          asAgentSees(cell, address, sheetId ?? idOfActiveSheet()),
        ]),
      )
    },
    async applyOps(steps, dryRun, batch) {
      refuseWhileUserIsAtIt()
      refuseOps(batch)
      noteBatchOfAgent(batch)
      const outcome = (await handlers.applyOps(steps, dryRun, batch)) as Outcome
      if (!(await areResultsOfHiddenCellsKnown())) return { ...outcome, formulaValues: undefined }
      const asAgentSees = withoutResultsOfHiddenCells()
      const formulaValues = outcome.formulaValues?.map((cell) =>
        asAgentSees(cell, cell.address, cell.sheetId),
      )
      return { ...outcome, ...(formulaValues && { formulaValues }) }
    },
    focusSheet: keepWhatTheUserTypesOutOfTheCellsOfTheAgent,
    async saveTo(path, overwrite) {
      refuseWhileUserIsAtIt()
      const outcome = await handlers.saveTo(path, overwrite)
      return outcome.ok || outcome.error ? outcome : { ok: false, error: NOT_SAVED }
    },
  })
