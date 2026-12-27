import { z } from 'zod'
import {
  createSheetsTools,
  type SheetsControl,
} from '../../../apps/shell/src/main/mcp/tools/sheets-tools'
import { unavailable } from '../../runtime/unavailable'
import { ONLY_DOCUMENT, saveTool, toolsOfGenOffice, undoTool, type AgentTool } from './tool'

export interface ExcelControl {
  runCommand(command: Parameters<SheetsControl['runCommand']>[1], input: unknown): Promise<unknown>
  inPage(command: 'selection' | 'goTo' | 'undo', input?: unknown): Promise<unknown>
  save(): Promise<unknown>
}

const MOVES_THE_VIEW = 'The target sheet is brought into view so the user sees the edit. '

export function excelTools({ runCommand, inPage, save }: ExcelControl): AgentTool[] {
  const tools = createSheetsTools(
    {
      defaultSaveDir: () => '',
      background: false,
      sheets: {
        openBlankTab: unavailable('openBlankTab'),
        runCommand: (_id, command, input) => runCommand(command, input),
      },
    },
    ONLY_DOCUMENT,
  )
  const { description } = tools.find(({ name }) => name === 'apply_sheet_ops')!
  if (!description.includes(MOVES_THE_VIEW))
    throw new Error('GenOffice describes apply_sheet_ops in other words')
  return [
    ...toolsOfGenOffice(tools, {
      read_sheet: { worksWhileViewing: true },
      apply_sheet_ops: {
        description: description.replace(
          MOVES_THE_VIEW,
          'The view and the selection of the user stay where they are; go_to_range shows the user a place. ',
        ),
      },
    }),
    undoTool('undo_sheet', 'workbook', () => inPage('undo')),
    {
      name: 'get_sheet_selection',
      description:
        'What the user has selected in the open workbook: the sheet, the range and, up to 200 cells, the values.',
      input: {},
      worksWhileViewing: true,
      run: () => inPage('selection'),
    },
    {
      name: 'go_to_range',
      description:
        'Show the user a cell or a range of the open workbook: switch to its sheet, scroll to it and select it.',
      input: {
        range: z.string().describe('an A1 range such as B2:D5 or Sheet1!B2:D5'),
        sheet: z.string().optional().describe('worksheet name; default is the active sheet'),
      },
      worksWhileViewing: true,
      run: (input) => inPage('goTo', { kind: 'range', ...input }),
    },
    saveTool('save_sheet', 'workbook', save),
  ]
}
