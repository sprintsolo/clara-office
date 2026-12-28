import type { FileActionContext } from '../../apps/docs/src/renderer/file-actions'
import { isDocDirty, type DocDirtyState } from '../../apps/docs/src/renderer/doc-dirty'

type Settings = ReadonlyMap<string, unknown>
type DocumentState = DocDirtyState & Partial<Pick<FileActionContext, 'doc'>>

const CHANGE_BY_THEMSELVES = ['doc', 'pageCount']
const isSetting = (name: string, value: unknown): boolean =>
  !CHANGE_BY_THEMSELVES.includes(name) && !name.endsWith('Ref') && typeof value !== 'function'
export const settingsOf = (state: DocumentState): Settings =>
  new Map(Object.entries(state).filter(([name, value]) => isSetting(name, value)))
export const settingsDiffer = (one: Settings, other: Settings): boolean =>
  [...one].some(([name, value]) => value !== other.get(name))

const settingsAreEdited = (state: DocumentState): boolean =>
  isDocDirty({ ...state, dirtyRef: { current: false } })

type SettingsInFile = Settings | 'unknown'
/** The settings keep their marks of an edit while the next save still starts from the file that was opened. */
const settingsInFile = new WeakMap<object, SettingsInFile>()

export function fileIsBeingWritten(state: FileActionContext) {
  const { parsed } = state.doc!
  const settings = settingsAreEdited(state) ? settingsOf(state) : undefined
  const before = settingsInFile.get(parsed)
  const hold = (inFile: SettingsInFile | undefined) =>
    void (inFile ? settingsInFile.set(parsed, inFile) : settingsInFile.delete(parsed))
  const isSame =
    before && before !== 'unknown'
      ? !settingsDiffer(before, settingsOf(state))
      : before === settings
  if (!isSame) hold('unknown')
  return { succeeded: () => hold(settings), failed: () => hold(before) }
}

export function hasUnsavedChanges(state: DocumentState): boolean {
  const inFile = state.doc && settingsInFile.get(state.doc.parsed)
  if (!inFile) return isDocDirty(state)
  return state.dirtyRef.current || inFile === 'unknown' || settingsDiffer(inFile, settingsOf(state))
}
