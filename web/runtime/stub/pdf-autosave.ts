import type * as original from '../../../apps/pdf/src/renderer/useAutosave'

export * from '../../../apps/pdf/src/renderer/useAutosave'

/** GenOffice's own ends with its file. */
const useNoAutosave: typeof original.useAutosave = () => {}

export { useNoAutosave as useAutosave }
