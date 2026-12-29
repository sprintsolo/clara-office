import type { agentTools as tools } from '../embed/agent-tools'

export function agentTools(): Promise<typeof tools>
export function writeAgentTools(dist: string): Promise<void>
