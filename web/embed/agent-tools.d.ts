import type { EditorName } from './embed'

/** A command of `runAgentCommand`, in the form in which agents and MCP servers take tools. */
export interface AgentTool {
  name: string
  description: string
  /** A JSON Schema of an object. */
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
    additionalProperties: false
  }
}

/** The commands of each editor. No two editors have a command of the same name. */
export const agentTools: Record<EditorName, AgentTool[]>
