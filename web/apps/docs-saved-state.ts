import type { FileActionContext } from '../../apps/docs/src/renderer/file-actions'
import { isDocDirty, type DocDirtyState } from '../../apps/docs/src/renderer/doc-dirty'

const CHANGE_BY_THEMSELVES = ['doc', 'pageCount']
export const settingsDiffer = <T extends object>(one: T, other: T): boolean =>
  (Object.keys(one) as (keyof T & string)[]).some(
    (name) =>
      !CHANGE_BY_THEMSELVES.includes(name) &&
      typeof one[name] !== 'function' &&
      one[name] !== other[name],
  )

type DocumentState = DocDirtyState & Partial<Pick<FileActionContext, 'doc'>>

let savedInPlace: DocumentState | null = null

/** The settings keep their marks of an edit, because the next save still starts from the file that was opened. */
export function documentIsSavedInPlace(state: FileActionContext): void {
  state.dirtyRef.current = false
  state.saveIncompleteRef.current = false
  savedInPlace = state
}

export function documentIsWritten(state: FileActionContext): void {
  if (savedInPlace && settingsDiffer<DocumentState>(savedInPlace, state)) savedInPlace = null
}

export function hasUnsavedChanges(state: DocumentState): boolean {
  if (savedInPlace?.doc?.parsed !== state.doc?.parsed) savedInPlace = null
  if (!isDocDirty(state)) return false
  return state.dirtyRef.current || !savedInPlace || settingsDiffer(savedInPlace, state)
}
