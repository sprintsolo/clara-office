import type { TextEditInput } from '../../apps/pdf/src/shared/ipc'

export type AgentTextEdit = TextEditInput & { isFromAgent: true }
export const isFromAgent = (edit: TextEditInput): edit is AgentTextEdit => 'isFromAgent' in edit

export type EditToCheck = TextEditInput & { savedWith?: TextEditInput[] }
