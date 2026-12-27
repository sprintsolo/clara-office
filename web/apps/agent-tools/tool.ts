import { z } from 'zod'

type Input = Record<string, unknown>

export interface AgentTool {
  name: string
  description: string
  input: z.ZodRawShape
  /** Leaves the document as it is, and so works while the person may only view it. */
  reads?: true
  run(input: Input): Promise<unknown>
}

interface ToolOfGenOffice {
  name: string
  description: string
  inputSchema: z.ZodRawShape
  handler(input: Input): unknown
}

/** GenOffice's tools choose between open tabs. An editor in a page holds one document. */
export const ONLY_DOCUMENT = {
  begin() {},
  current: () => null,
  require: () => 0,
  end() {},
}

export function toolsOfGenOffice(
  tools: readonly ToolOfGenOffice[],
  changes: Record<string, Partial<Omit<AgentTool, 'name' | 'run'>>>,
): AgentTool[] {
  return Object.entries(changes).map(([name, change]) => {
    const tool = tools.find((each) => each.name === name)
    if (!tool) throw new Error(`GenOffice no longer has the tool ${name}`)
    const { document: _, ...input } = tool.inputSchema
    return {
      description: tool.description,
      ...change,
      name,
      input: { ...input, ...change.input },
      run: async (given) => tool.handler(given),
    }
  })
}

export const namesOfReadingTools = (tools: readonly AgentTool[]): string[] =>
  tools.filter(({ reads }) => reads).map(({ name }) => name)

export async function runTool(
  tools: readonly AgentTool[],
  name: string,
  input: unknown = {},
): Promise<unknown> {
  const tool = tools.find((each) => each.name === name)
  if (!tool)
    throw new Error(
      `this editor has no command "${name}"; it has ${tools.map((each) => each.name).join(', ')}`,
    )
  const parsed = z.strictObject(tool.input).safeParse(input)
  if (!parsed.success) throw new Error(`${name}: ${z.prettifyError(parsed.error)}`)
  return tool.run(parsed.data)
}

export const definitionsOf = (tools: readonly AgentTool[]) =>
  tools.map(({ name, description, input }) => {
    const { $schema: _, ...inputSchema } = z.toJSONSchema(z.strictObject(input))
    return { name, description, inputSchema }
  })

export const saveTool = (name: string, what: string, run: AgentTool['run']): AgentTool => ({
  name,
  description: `Save the open ${what}. The application that shows it receives the file, as when the user saves.`,
  input: {},
  run,
})

const UNDO =
  'It works only while your change is the latest one. When the user has edited since, it refuses and changes nothing, ' +
  'because undoing would take back what the user did. Call it again to take back the change before.'
export const undoTool = (name: string, what: string, run: () => Promise<unknown>): AgentTool => ({
  name,
  description: `Take back your own latest change to the open ${what}. ${UNDO}`,
  input: {},
  run,
})
