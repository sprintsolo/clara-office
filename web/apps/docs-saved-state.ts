import type { FileActionContext } from '../../apps/docs/src/renderer/file-actions'
import { isDocDirty, type DocDirtyState } from '../../apps/docs/src/renderer/doc-dirty'
import { documentKeysXml } from '../../apps/docs/src/renderer/key-layer'

type Settings = ReadonlyMap<string, unknown>
type DocumentState = DocDirtyState & Partial<Pick<FileActionContext, 'doc'>>

const CHANGE_BY_THEMSELVES = ['doc', 'pageCount']
export const settingsOf = (state: DocumentState): Settings =>
  new Map(
    Object.entries({ ...state, keyboardShortcuts: documentKeysXml() }).filter(
      ([name, value]) => !CHANGE_BY_THEMSELVES.includes(name) && typeof value !== 'function',
    ),
  )
export const settingsDiffer = (one: Settings, other: Settings): boolean =>
  [...one].some(([name, value]) => value !== other.get(name))

const settingsAreEdited = (state: DocumentState): boolean =>
  isDocDirty({ ...state, dirtyRef: { current: false } })

type SettingsInFile = Settings | 'unknown'
/** The settings keep their marks of an edit while the next save still starts from the file that was opened. */
const settingsInFile = new WeakMap<object, SettingsInFile>()

export function fileIsBeingWritten({ doc }: FileActionContext, settings: Settings): void {
  const { parsed } = doc!
  const inFile = settingsInFile.get(parsed)
  if (inFile && inFile !== 'unknown' && settingsDiffer(inFile, settings))
    settingsInFile.set(parsed, 'unknown')
}

export function fileWasWritten(state: FileActionContext, settings: Settings): void {
  const { parsed } = state.doc!
  if (settingsAreEdited(state)) settingsInFile.set(parsed, settings)
  else settingsInFile.delete(parsed)
}

export function hasUnsavedChanges(state: DocumentState): boolean {
  const inFile = state.doc && settingsInFile.get(state.doc.parsed)
  if (!inFile) return isDocDirty(state)
  return state.dirtyRef.current || inFile === 'unknown' || settingsDiffer(inFile, settingsOf(state))
}
