import type { CommandId } from '../../apps/docs/src/shared/commands'

/** Every other command is refused while the application lets the person only view the document. */
export const COMMANDS_WHILE_VIEWING: readonly CommandId[] = [
  'save',
  'save-as',
  'print',
  'export-pdf',
  'export-html',
  'export-markdown',
  'copy',
  'select-all',
  'word-count',
  'zoom-in',
  'zoom-out',
  'zoom-100',
  'zoom-set',
  'zoom-page-width',
  'zoom-whole-page',
  'zoom-dialog',
  'shortcuts',
]
