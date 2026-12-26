import {
  NO_PICTURE_FROM_ANOTHER_SITE,
  PICTURE_NOT_READ,
  USER_IS_TYPING,
  wouldInterruptTheUser,
} from '../../apps/docs-refusals-to-agents'
import * as original from '../../../apps/docs/src/renderer/mcp-bridge'

export * from '../../../apps/docs/src/renderer/mcp-bridge'

export const installMcpBridge: typeof original.installMcpBridge = (deps) =>
  original.installMcpBridge({
    ...deps,
    async insertPictureAtSelection(editor, address) {
      if (wouldInterruptTheUser(editor)) throw new Error(USER_IS_TYPING)
      if (!address.startsWith('data:')) throw new Error(NO_PICTURE_FROM_ANOTHER_SITE)
      if (await deps.insertPictureAtSelection!(editor, address)) return true
      throw new Error(PICTURE_NOT_READ)
    },
  })
