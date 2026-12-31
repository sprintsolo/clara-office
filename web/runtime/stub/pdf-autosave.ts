import type * as original from '../../../apps/pdf/src/renderer/useAutosave'

export * from '../../../apps/pdf/src/renderer/useAutosave'

const useNoAutosave: typeof original.useAutosave = () => {}

export { useNoAutosave as useAutosave }
