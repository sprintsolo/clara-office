/** The worker's side of `EditorPage.answerAgent`. */
import { ask } from './electron-main'

export async function askPageForAgent(command: string, input: unknown = {}): Promise<unknown> {
  const { value, error } = await ask<{ value?: unknown; error?: string }>('agent', {
    command,
    input,
  })
  if (error !== undefined) throw new Error(error)
  return value
}
