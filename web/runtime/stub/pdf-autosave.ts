import type * as original from '../../../apps/pdf/src/renderer/useAutosave'

export * from '../../../apps/pdf/src/renderer/useAutosave'

/** GenOffice's own ends with its file. The ribbon's goes on to the application. */
export const useAutosave: typeof original.useAutosave = () => {}
