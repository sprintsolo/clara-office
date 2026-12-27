import * as original from '../../../apps/sheets/src/renderer/mcp-bridge'
import {
  noteBatchOfAgent,
  refuseWhatShowsHiddenCells,
  refuseWhileTyping,
  untilHiddenCellsAreKnown,
} from '../../apps/sheets-agent-page'

export * from '../../../apps/sheets/src/renderer/mcp-bridge'

const NOT_SAVED = 'the workbook could not be saved'

export const installSheetsMcpBridge: typeof original.installSheetsMcpBridge = (handlers) =>
  original.installSheetsMcpBridge({
    ...handlers,
    context() {
      untilHiddenCellsAreKnown()
      return handlers.context()
    },
    readCells(addresses, sheetId) {
      untilHiddenCellsAreKnown()
      return handlers.readCells(addresses, sheetId)
    },
    async applyOps(steps, dryRun, batch) {
      refuseWhileTyping()
      refuseWhatShowsHiddenCells(batch)
      noteBatchOfAgent(batch)
      return handlers.applyOps(steps, dryRun, batch)
    },
    /** What the user types next goes where the selection is. An agent that moves it gets that into its own cells. */
    focusSheet() {},
    async saveTo(path, overwrite) {
      refuseWhileTyping()
      const outcome = await handlers.saveTo(path, overwrite)
      return outcome.ok || outcome.error ? outcome : { ok: false, error: NOT_SAVED }
    },
  })
