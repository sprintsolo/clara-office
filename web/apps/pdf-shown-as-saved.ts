import type { CSSProperties } from 'react'
import { textEraseProbe, type LocalTextEdit } from '../../apps/pdf/src/renderer/text-edit-preview'
import type { TextEditInput } from '../../apps/pdf/src/shared/ipc'
import type { EditBesideOthers, TextAsSaved } from './pdf-new-text'

const notWritten = new WeakSet<TextEditInput>()

/** When a person edits a text, GenOffice keeps its look for the preview. An agent names only words. */
export const isShownAsSaved = (edit: LocalTextEdit): boolean => {
  const { input, baseFont, baseInk, paper, moveBy, boxWidth } = edit
  return ![baseFont, baseInk, paper, moveBy, boxWidth].some(Boolean) && !notWritten.has(input)
}

export function textOnPage(edit: LocalTextEdit): { probe: TextEditInput; input: TextEditInput } {
  const { input } = edit
  const asSaved: TextAsSaved = { ...input, isAsSaved: true }
  const { pageIndex, rect, oldText, fontSize } = input
  return {
    probe: isShownAsSaved(edit) ? asSaved : textEraseProbe(pageIndex, rect, oldText, fontSize),
    input,
  }
}

export const showPreviewInstead = ({ input }: { input?: TextEditInput }): void => {
  if (input) notWritten.add(input)
}

export const besideOthers = (
  input: TextEditInput,
  all: LocalTextEdit[],
  replaced: LocalTextEdit[],
): EditBesideOthers => ({
  ...input,
  others: all
    .filter((edit) => edit.input.pageIndex === input.pageIndex && !replaced.includes(edit))
    .map((edit) => edit.input),
})

export function showWhileDragged(edit: LocalTextEdit, style: CSSProperties): void {
  const color = edit.input.newColor
  if (isShownAsSaved(edit)) style.color = color && `rgb(${color})`
}
