import { z } from 'zod'
import { AGENT_TOOLS } from '../../../apps/pdf/src/renderer/ai/tools'
import { PDF_COMMANDS_THAT_READ } from './pdf-reading'
import { saveTool, undoTool, type AgentTool } from './tool'

export interface PdfControl {
  runTool(name: string, input: Record<string, unknown>): Promise<unknown>
  overview(): Promise<unknown>
  selection(): Promise<unknown>
  undo(): Promise<unknown>
  save(): Promise<unknown>
}

const NEEDS_WHAT_A_PAGE_LACKS = ['image_search', 'generate_image', 'create_document']

const OPS_OF_GENOFFICE = 'apply_ops'
const OPS_OF_PDF = 'apply_pdf_ops'
export const withNamesOfThisList = (text: string): string =>
  text.replace(/\bapply_ops\b/g, OPS_OF_PDF)

const PICTURE = z
  .string()
  .describe('the picture as a data:image/png, jpeg or gif address in base64')

const ASKS_FIRST =
  'The user is asked first, and the command waits for the answer. When they agree, all earlier changes become part of ' +
  'the document, and undo_pdf no longer reaches them'
const DESCRIBED_FOR_A_DESKTOP: readonly (readonly [string, string])[] = [
  [
    'Download an image URL (from image_search or generate_image) and place it on a page',
    'Place a picture on a page',
  ],
  [
    "Swap an existing page image's pixels for a downloaded URL (from image_search or generate_image) in place",
    "Swap an existing page image's pixels for another picture in place",
  ],
  [
    ' This is the tool for "change/AI-edit this image": generate_image with the desired edit, then replace_image with the returned URL.',
    '',
  ],
  [
    'IRREVERSIBLE FILE OPERATION: the user is asked to confirm in a card first; on confirm every unsaved edit is saved and the file on disk is rewritten, which cannot be undone. Afterwards the document reloads and page numbers change;',
    `${ASKS_FIRST}; undo_pdf does take back this operation. Afterwards page numbers may have changed;`,
  ],
  [
    'IRREVERSIBLE FILE OPERATION: the user is asked to confirm in a card first; on confirm every unsaved edit is saved to disk (cannot be undone) and the result is written as a NEW file in the default save folder and opened in a new tab; the current document keeps its pages.',
    `${ASKS_FIRST}. The result is a new file, which the application receives or the browser downloads; the open document keeps its pages.`,
  ],
  [
    'A native folder picker opens for the user to choose where the files go; the current document keeps its pages. ',
    '',
  ],
]

function describedForAPage(): Omit<AgentTool, 'run'>[] {
  const unused = new Set(DESCRIBED_FOR_A_DESKTOP)
  const missing = NEEDS_WHAT_A_PAGE_LACKS.filter(
    (name) => !AGENT_TOOLS.some((tool) => tool.name === name),
  )
  const tools = AGENT_TOOLS.filter(({ name }) => !NEEDS_WHAT_A_PAGE_LACKS.includes(name)).map(
    ({ name, description, inputSchema }) => {
      let described = description
      for (const change of DESCRIBED_FOR_A_DESKTOP) {
        if (!described.includes(change[0])) continue
        described = described.replace(change[0], change[1])
        unused.delete(change)
      }
      const { shape } = z.fromJSONSchema(inputSchema) as z.ZodObject
      return {
        name,
        description: withNamesOfThisList(described),
        input: 'url' in shape ? { ...shape, url: PICTURE } : shape,
      }
    },
  )
  if (missing.length > 0 || unused.size > 0)
    throw new Error(
      `GenOffice changed its PDF tools: ${[...missing, ...[...unused].map(([text]) => text)].join('; ')}`,
    )
  return tools
}

export function pdfTools(control: PdfControl): AgentTool[] {
  const tools: AgentTool[] = [
    {
      name: 'get_pdf_overview',
      description:
        'What the open PDF is now: its name and number of pages, the page that the user looks at, the page order after ' +
        'pages were moved or deleted, the document properties, how many comments and markups it has, what is not saved ' +
        'yet, and what the user has selected. Start with it.',
      input: {},
      run: () => control.overview(),
    },
    ...describedForAPage().map((tool) => ({
      ...tool,
      name: tool.name === OPS_OF_GENOFFICE ? OPS_OF_PDF : tool.name,
      run: (input: Record<string, unknown>) => control.runTool(tool.name, input),
    })),
    undoTool('undo_pdf', 'PDF', () => control.undo()),
    {
      name: 'get_pdf_selection',
      description:
        'What the user has selected in the open PDF: the page (1-based) and the text. Without a selection it is the page ' +
        'that they look at.',
      input: {},
      run: () => control.selection(),
    },
    saveTool('save_pdf', 'PDF', () => control.save()),
  ]
  return tools.map((tool) =>
    PDF_COMMANDS_THAT_READ.includes(tool.name) ? { ...tool, worksWhileViewing: true } : tool,
  )
}
