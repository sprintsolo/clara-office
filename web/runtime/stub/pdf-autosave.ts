import * as original from '../../../apps/pdf/src/renderer/useAutosave'
import { isEmbedded } from '../embedded'

export * from '../../../apps/pdf/src/renderer/useAutosave'

const useNoAutosave: typeof original.useAutosave = () => {}

export const useAutosave = isEmbedded ? original.useAutosave : useNoAutosave
