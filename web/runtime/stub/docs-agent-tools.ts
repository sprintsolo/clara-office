import { USER_IS_TYPING, wouldInterruptTheUser } from '../../apps/docs-user-typing'
import * as original from '../../../apps/docs/src/renderer/ai/tools'

export * from '../../../apps/docs/src/renderer/ai/tools'

const REWRITES = ['replace_blocks', 'apply_ops']

export const executeTool: typeof original.executeTool = (editor, call, ...rest) => {
  if (REWRITES.includes(call.name) && wouldInterruptTheUser(editor))
    return { output: USER_IS_TYPING, isError: true, mutated: false, summary: '' }
  return original.executeTool(editor, call, ...rest)
}
