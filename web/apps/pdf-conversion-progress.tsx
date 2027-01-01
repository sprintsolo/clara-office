import { useSyncExternalStore } from 'react'
import type { Host } from '../../apps/pdf/src/renderer/ribbon/host'
import { ipcRenderer } from '../runtime/electron-renderer'
import { CONVERSION_PROGRESS } from '../runtime/pdf-channels'
import type { ConversionState } from './pdf-conversion'
import './pdf-conversion-progress.css'

let state: ConversionState = 'idle'
const listeners = new Set<() => void>()
ipcRenderer.on(CONVERSION_PROGRESS, (_event: unknown, next: ConversionState) => {
  state = next
  for (const tell of listeners) tell()
})
const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}

function shareDone(state: Exclude<ConversionState, 'idle'>): number | undefined {
  if (state === 'working') return undefined
  return 'scans' in state ? state.read / state.scans : state.done
}

export function ConversionProgress({ t }: Pick<Host, 't'>) {
  const present = useSyncExternalStore(subscribe, () => state)
  if (present === 'idle') return null
  const text =
    typeof present === 'object' && 'scans' in present
      ? t('ocrRunning', { done: present.read, total: present.scans })
      : t('exporting')
  return (
    <div className="pdf-toast co-conversion" role="status">
      <span>{text}</span>
      <progress aria-label={text} value={shareDone(present)} />
    </div>
  )
}
