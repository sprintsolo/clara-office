import { useSyncExternalStore } from 'react'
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

/** The desktop shows this on the icon of the program. */
export function ConversionProgress({ text }: { text: string }) {
  const present = useSyncExternalStore(subscribe, () => state)
  if (present === 'idle') return null
  return (
    <div className="pdf-toast co-conversion" role="status">
      <span>{text}</span>
      <progress aria-label={text} {...(typeof present === 'number' && { value: present })} />
    </div>
  )
}
