import {
  NO_PICTURE_FROM_ANOTHER_SITE,
  PICTURE_NOT_READ,
  USER_IS_TYPING,
  wouldLoseTypedText,
} from '../../apps/docs-refusals-to-agents'
import { asLaterStepOfAgent } from '../../apps/docs-agent-undo'
import { takeEditorFrom } from '../../apps/docs-agent-page'
import * as original from '../../../apps/docs/src/renderer/mcp-bridge'

export * from '../../../apps/docs/src/renderer/mcp-bridge'

export const installMcpBridge: typeof original.installMcpBridge = (deps) => {
  takeEditorFrom(() => deps.getCtx().editor)
  return original.installMcpBridge({
    ...deps,
    async insertPictureAtSelection(editor, address) {
      if (wouldLoseTypedText(editor)) throw new Error(USER_IS_TYPING)
      if (!address.startsWith('data:')) throw new Error(NO_PICTURE_FROM_ANOTHER_SITE)
      const insert = () => deps.insertPictureAtSelection!(editor, address)
      if (await asLaterStepOfAgent(editor, insert)) return true
      throw new Error(PICTURE_NOT_READ)
    },
  })
}
