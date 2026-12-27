import * as original from '../../../apps/docs/src/renderer/doc-dirty'
import { documentStateIs } from '../../apps/docs-edited'

export * from '../../../apps/docs/src/renderer/doc-dirty'

/** The editor asks this each time it draws itself, with everything it knows about its edits. */
export const isDocDirty: typeof original.isDocDirty = (state) => {
  documentStateIs(state)
  return original.isDocDirty(state)
}
