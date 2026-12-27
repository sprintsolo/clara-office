import { z } from 'zod'
import {
  createDocumentTools,
  type McpEditorCommandName,
} from '../../../apps/shell/src/main/mcp/tools/document-tools'
import { unavailable } from '../../runtime/unavailable'
import { ONLY_DOCUMENT, saveTool, toolsOfGenOffice, undoTool, type AgentTool } from './tool'

export interface WordControl {
  runCommand(command: McpEditorCommandName, input: unknown): Promise<unknown>
  inPage(command: 'selection' | 'goTo' | 'undo', input?: unknown): Promise<unknown>
  save(input: unknown): Promise<unknown>
}

const PICTURE = z
  .string()
  .describe('the picture as a data:image/png, jpeg or gif address in base64')

export function wordTools({ runCommand, inPage, save }: WordControl): AgentTool[] {
  const tools = createDocumentTools(
    {
      version: '',
      defaultSaveDir: () => '',
      background: false,
      docs: {
        openBlankTab: unavailable('openBlankTab'),
        runCommand: (_id, command, input) => runCommand(command, input),
      },
    },
    ONLY_DOCUMENT,
  )
  return [
    ...toolsOfGenOffice(tools, {
      read_document: { worksWhileViewing: true },
      read_blocks: { worksWhileViewing: true },
      insert_content: {},
      replace_blocks: {},
      apply_ops: {},
      insert_picture: {
        input: { url: PICTURE },
        description:
          'Insert a picture into the visible document at a given size, inline after a block or floating at a position ' +
          'with text wrap. Web addresses are refused. Use read_document for block indexes.',
      },
    }),
    {
      name: 'insert_picture_at_selection',
      description: 'Insert a picture where the caret of the user is.',
      input: { dataUrl: PICTURE },
      run: (input) => runCommand('insert_picture_at_selection', input),
    },
    undoTool('undo_document', 'Word document', () => inPage('undo')),
    {
      name: 'get_document_selection',
      description:
        'What the user has selected in the open Word document: the first and last block index, and the selected text. ' +
        '`collapsed` is true when it is only a caret.',
      input: {},
      worksWhileViewing: true,
      run: () => inPage('selection'),
    },
    {
      name: 'go_to_block',
      description:
        'Show the user a block of the open Word document: scroll to it and select it. Use read_document for block indexes.',
      input: { block: z.number().int().describe('the block index (0-based)') },
      worksWhileViewing: true,
      run: (input) => inPage('goTo', { kind: 'block', ...input }),
    },
    {
      ...saveTool('save_document', 'Word document', save),
      input: {
        path: z
          .string()
          .optional()
          .describe(
            'another file name that ends in .docx, without a folder, under which the document goes on; default is its own name',
          ),
        overwrite: z
          .boolean()
          .optional()
          .describe('allow replacing a file that already has the name in `path`; default false'),
      },
    },
  ]
}
