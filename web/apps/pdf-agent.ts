import { askPageForAgent } from '../runtime/agent-in-page'
import { PDF_COMMANDS_THAT_READ } from './agent-tools/pdf-reading'
import { forbiddenByOwner } from './pdf-password'
import { isReadOnly } from './pdf-read-only'

const LOCKED =
  'the PDF is protected with a password, and it takes changes only after the user opens it with a password that allows them'

function withLimitsOfOwner(answer: unknown): unknown {
  const forbidden = forbiddenByOwner()
  if (forbidden.length === 0) return answer
  const { output } = answer as { output: string }
  const limits = `The owner of the PDF does not allow this with the password that the user entered: ${forbidden.join(', ')}.`
  return { output: `${output}\n${limits}` }
}

export const commandsThatRead = PDF_COMMANDS_THAT_READ
export async function runAgentCommand(
  _webContentsId: number,
  name: string,
  input: unknown,
): Promise<unknown> {
  if (isReadOnly() && !commandsThatRead.includes(name)) throw new Error(LOCKED)
  const answer = await askPageForAgent('run', { name, input })
  return name === 'get_pdf_overview' ? withLimitsOfOwner(answer) : answer
}
