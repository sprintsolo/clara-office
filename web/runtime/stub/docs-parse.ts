import { inPlainWords } from '../../apps/docs-refusals'
import * as original from '../../../apps/docs/src/renderer/parse-off-thread'

export * from '../../../apps/docs/src/renderer/parse-off-thread'

/** GenOffice gives the bytes away when it opens a file, and keeps them when it reads its own save again. */
export const parseDocxOffThread: typeof original.parseDocxOffThread = async (bytes, options) => {
  try {
    return await original.parseDocxOffThread(bytes, options)
  } catch (error) {
    throw options?.owned ? inPlainWords(error) : error
  }
}
