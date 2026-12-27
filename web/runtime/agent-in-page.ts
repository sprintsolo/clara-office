import { ask } from './electron-main'
import type { CommandInPage } from './protocol'

export async function askPageForAgent(
  command: CommandInPage,
  input: unknown = {},
): Promise<unknown> {
  const { value, error } = await ask<{ value?: unknown; error?: string }>('agent', {
    command,
    input,
  })
  if (error !== undefined) throw new Error(error)
  return value
}
