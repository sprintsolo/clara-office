import { inPlainWords } from '../../apps/docs-refusals'
import * as original from '../../../apps/docs/src/renderer/parse-off-thread'

export * from '../../../apps/docs/src/renderer/parse-off-thread'

export const parseDocxOffThread: typeof original.parseDocxOffThread = async (bytes, options) => {
  const isOpeningFile = options?.owned === true
  try {
    return await original.parseDocxOffThread(bytes, options)
  } catch (error) {
    throw isOpeningFile ? inPlainWords(error) : error
  }
}
