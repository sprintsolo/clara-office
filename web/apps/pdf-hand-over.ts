import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { ipcRenderer } from '../runtime/electron-renderer'
import {
  FINISH_SAVE,
  SAVE_TO_APPLICATION,
  IS_AHEAD_OF_APPLICATION,
  SHOW_ANOTHER_PDF,
} from '../runtime/pdf-channels'
import type { HandedOver } from './pdf-kept-writes'

interface Saving {
  isAheadOfApplication: boolean
  state: 'idle' | 'saving' | 'saved' | 'error'
  error: string
}
let saving: Saving = { isAheadOfApplication: false, state: 'idle', error: '' }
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
ipcRenderer.on(IS_AHEAD_OF_APPLICATION, (_event: unknown, isAheadOfApplication: boolean) =>
  change({ isAheadOfApplication }),
)
ipcRenderer.on(SHOW_ANOTHER_PDF, () => change({ isAheadOfApplication: false, state: 'idle' }))

let savingAs = false
ipcRenderer.on(PDF_CHANNELS.saveAsFlow, (_event: unknown, inFlight: boolean) => {
  savingAs = inFlight
})
export const isSavingAs = (): boolean => savingAs

const SHOWN_AS_SAVED_MS = 2_000
let handingOver: Promise<void> | null = null
async function handOver(): Promise<void> {
  const hasWaited = handingOver !== null
  while (handingOver) await handingOver
  const isRefused = hasWaited && saving.state === 'error'
  if (!saving.isAheadOfApplication || isRefused) return
  handingOver = store().finally(() => {
    handingOver = null
  })
  await handingOver
}
async function store(): Promise<void> {
  change({ state: 'saving' })
  const result = (await ipcRenderer.invoke(SAVE_TO_APPLICATION)) as HandedOver
  if (!result.ok) return change({ state: 'error', error: result.error })
  change({ state: 'saved' })
  setTimeout(() => {
    if (saving.state === 'saved') change({ state: 'idle' })
  }, SHOWN_AS_SAVED_MS)
}
ipcRenderer.on(FINISH_SAVE, handOver)

type WritePending = (autosave?: boolean) => Promise<boolean>
let writePending: WritePending = async () => true
let isEditorWriting = false
export const isWriting = (): boolean => isEditorWriting
export function writePendingWith(write: WritePending, isWritingNow: boolean): void {
  writePending = write
  isEditorWriting = isWritingNow
}

export async function savePdf(autosave = false): Promise<boolean> {
  if (saving.state === 'error') change({ state: 'idle' })
  if (!(await writePending(autosave))) return false
  await handOver()
  return presentSaving().state !== 'error'
}
