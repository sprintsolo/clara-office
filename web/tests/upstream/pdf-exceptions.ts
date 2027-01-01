import type { ExceptionGroup } from './exceptions'

export const pdfExceptions: ExceptionGroup[] = [
  {
    reason: 'a browser cannot do it',
    because:
      "a browser page cannot listen on a local TCP port to host GenOffice's desktop HTTP MCP server",
    fails: ['connect ECONNREFUSED 127.0.0.1'],
    tests: ['mcp-read-pdf.spec.ts › MCP read_pdf › extracts pdf text through the real app server'],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it waits for the tool that gives a part of a page to the built-in assistant',
    fails: ['Test timeout of 180000ms exceeded.'],
    tests: [
      'pdf-ai-region.spec.ts › a dragged region becomes the AI scope, as text or as a picture',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it reads what the built-in assistant sends',
    fails: ['the page gives a test no electron.ipcMain handler ai:stream'],
    tests: [
      'pdf-ai-region.spec.ts › a Selection only request on a picture region sends only that region, with its picture',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'it puts its own answers in the place of the text recognition of the operating system, and a browser page has an engine of its own. The steps before that pass',
    fails: ['the page gives a test no electron.ipcMain handler pdf:ocr-page'],
    tests: [
      'pdf-recognize-text-unsaved.spec.ts › Recognize text run by hand reports what it recognized and leaves the document unsaved until Save writes the layer',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: "voice control is a window of GenOffice's built-in assistant",
    fails: ['the page gives a test no window at voice.html'],
    tests: ['voice-quick.spec.ts › voice commands that need no model › a PDF turns its pages'],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'it asks the page for the path of the redacted copy on the disk. The first redaction and its cancelled save pass before that',
    fails: ['Received: "/work/redacted.pdf"\npdf-redaction-workflow.spec.ts:54'],
    tests: [
      'pdf-redaction-workflow.spec.ts › redaction stays in the current tab and accumulates on its working copy',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'it counts the files that an undo needs in the temporary folder of the computer, and the page keeps them in memory. Undo and redo of the page size pass before that',
    fails: ['pdf-undo-page-size.spec.ts:64'],
    tests: [
      'pdf-undo-page-size.spec.ts › Page size, written to the file at once, is undone and redone in the file',
    ],
  },
]
