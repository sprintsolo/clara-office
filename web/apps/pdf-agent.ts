import { askPageForAgent } from '../runtime/agent-in-page'
import { PDF_COMMANDS_THAT_READ } from './agent-tools/pdf-reading'
import { passwordOfShownPdf } from './pdf-password'
import { isReadOnly } from './pdf-read-only'

const LOCKED =
  'the PDF is protected with a password, and it takes changes only after the user opens it with a password that allows them'
/** GenOffice reads the file for these without its password. */
const NOT_FOR_LOCKED_PDFS = [
  'split_pdf',
  'split_pages',
  'merge_pages',
  'set_page_size',
  'crop_pages',
  'replace_pages',
]
const NOT_WHILE_LOCKED =
  'the editor cannot do this yet with a PDF that is protected with a password. Nothing was changed'

export const commandsThatRead = PDF_COMMANDS_THAT_READ
export async function runAgentCommand(
  _webContentsId: number,
  name: string,
  input: unknown,
): Promise<unknown> {
  if (isReadOnly() && !commandsThatRead.includes(name)) throw new Error(LOCKED)
  if (passwordOfShownPdf() !== null && NOT_FOR_LOCKED_PDFS.includes(name))
    throw new Error(NOT_WHILE_LOCKED)
  return askPageForAgent('run', { name, input })
}
