import type { CSSProperties } from 'react'
import { textEraseProbe, type LocalTextEdit } from '../../apps/pdf/src/renderer/text-edit-preview'
import type { TextEditInput } from '../../apps/pdf/src/shared/ipc'
import { isFromAgent, type AgentTextEdit, type EditToCheck } from './pdf-agent-text'

export const fromAgent = <T extends { input: TextEditInput }>(
  edit: T,
): T & { input: AgentTextEdit } => ({ ...edit, input: { ...edit.input, isFromAgent: true } })

export function withOthers(
  input: TextEditInput,
  all: LocalTextEdit[],
  replaced: LocalTextEdit[],
): EditToCheck {
  const savedWith = all
    .filter((edit) => edit.input.pageIndex === input.pageIndex && !replaced.includes(edit))
    .map((edit) => edit.input)
  return { ...input, savedWith }
}

export function probeOf({ input }: LocalTextEdit): TextEditInput {
  const { pageIndex, rect, oldText, fontSize } = input
  return isFromAgent(input) ? input : textEraseProbe(pageIndex, rect, oldText, fontSize)
}

export function showWhileDragged({ input }: LocalTextEdit, style: CSSProperties): void {
  if (isFromAgent(input)) style.color = input.newColor && `rgb(${input.newColor})`
}
