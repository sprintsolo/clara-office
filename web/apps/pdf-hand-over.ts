import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { ipcRenderer } from '../runtime/electron-renderer'
import {
  FINISH_SAVE,
  HAND_OVER,
  IS_AHEAD_OF_APPLICATION,
  SHOW_ANOTHER_PDF,
} from '../runtime/pdf-channels'
import type { HandedOver } from './pdf-kept-writes'

interface Saving {
  /** Whether the editor wrote something that the application, or the person, does not have yet. */
  isAhead: boolean
  state: 'idle' | 'saving' | 'saved' | 'error'
  error: string
}
let saving: Saving = { isAhead: false, state: 'idle', error: '' }
const listeners = new Set<() => void>()
export const presentSaving = (): Saving => saving
export function onSavingChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function change(part: Partial<Saving>): void {
  saving = { ...saving, ...part }
  listeners.forEach((listener) => listener())
}
ipcRenderer.on(IS_AHEAD_OF_APPLICATION, (_event: unknown, isAhead: boolean) => change({ isAhead }))
ipcRenderer.on(SHOW_ANOTHER_PDF, () => change({ isAhead: false, state: 'idle' }))

let savingAs = false
ipcRenderer.on(PDF_CHANNELS.saveAsFlow, (_event: unknown, inFlight: boolean) => {
  savingAs = inFlight
})
export const isSavingAs = (): boolean => savingAs

const SHOWN_AS_SAVED_MS = 2_000
async function handOver(): Promise<void> {
  if (!saving.isAhead) return
  change({ state: 'saving' })
  const result = (await ipcRenderer.invoke(HAND_OVER)) as HandedOver
  if (!result.ok) return change({ state: 'error', error: result.error })
  change({ state: 'saved' })
  setTimeout(() => {
    if (saving.state === 'saved') change({ state: 'idle' })
  }, SHOWN_AS_SAVED_MS)
}
ipcRenderer.on(FINISH_SAVE, handOver)

type WritePending = (autosave?: boolean) => Promise<boolean>
let writePending: WritePending = async () => true
/** What GenOffice calls a save. It writes the edits that are not in its file yet. */
export const writePendingWith = (write: WritePending): void => void (writePending = write)

export async function savePdf(autosave = false): Promise<void> {
  if (saving.state === 'error') change({ state: 'idle' })
  if (await writePending(autosave)) await handOver()
}
