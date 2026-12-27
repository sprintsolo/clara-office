import { z } from 'zod'
import {
  createSlidesTools,
  type SlidesTxnRequest,
} from '../../../apps/shell/src/main/mcp/tools/slides-tools'
import { ONLY_DOCUMENT, saveTool, toolsOfGenOffice, undoTool, type AgentTool } from './tool'

export interface PowerPointControl {
  readDeck(): Promise<unknown>
  applyOps(request: SlidesTxnRequest): Promise<unknown>
  undo(): Promise<unknown>
  inPage(command: 'selection' | 'goTo', input?: unknown): Promise<unknown>
  save(): Promise<unknown>
}

export function powerPointTools(control: PowerPointControl): AgentTool[] {
  const { inPage, save, undo } = control
  const tools = createSlidesTools(
    {
      defaultSaveDir: () => '',
      background: false,
      slides: {
        openBlankTab: async () => 0,
        readDeck: () => control.readDeck(),
        runTxn: (_id, request) => control.applyOps(request),
        saveDeck: async (_id, path) => ({ path }),
      },
    },
    ONLY_DOCUMENT,
  )
  return [
    ...toolsOfGenOffice(tools, { read_deck: { reads: true }, apply_slide_ops: {} }),
    undoTool('undo_deck', 'presentation', undo),
    {
      name: 'get_deck_selection',
      description:
        'What the user has selected in the open presentation: the slide index (0-based), and the ids and types of the ' +
        'selected objects.',
      input: {},
      reads: true,
      run: () => inPage('selection'),
    },
    {
      name: 'go_to_slide',
      description:
        'Show the user a slide of the open presentation, and select an object on it when `el` is given. ' +
        'Use read_deck for slide indexes and object ids.',
      input: {
        slide: z.number().int().describe('the slide index (0-based)'),
        el: z.string().optional().describe('the id of an object on that slide'),
      },
      reads: true,
      run: (input) => inPage('goTo', { kind: 'slide', ...input }),
    },
    saveTool('save_deck', 'presentation', save),
  ]
}
