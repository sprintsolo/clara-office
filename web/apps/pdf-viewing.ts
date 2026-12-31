import { useSyncExternalStore } from 'react'
import { isViewing } from '../runtime/viewing'
import './pdf-viewing.css'

function onViewingChange(tell: () => void): () => void {
  const changes = new MutationObserver(tell)
  changes.observe(document.documentElement, { attributeFilter: ['data-viewing'] })
  return () => changes.disconnect()
}

export const useReadOnly = (): boolean => useSyncExternalStore(onViewingChange, isViewing)
