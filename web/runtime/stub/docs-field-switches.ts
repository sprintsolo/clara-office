import * as original from '../../../apps/docs/src/renderer/editor/field-switches'

export * from '../../../apps/docs/src/renderer/editor/field-switches'

const FOLDER_OF_THE_MEMORY_DISK = /^\/work\/(?:\d+\/)?/

export const formatFieldText: typeof original.formatFieldText = (code, value) =>
  original.formatFieldText(code, value.replace(FOLDER_OF_THE_MEMORY_DISK, ''))
