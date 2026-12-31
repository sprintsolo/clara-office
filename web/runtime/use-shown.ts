import { useSyncExternalStore } from 'react'
import { isShown, onShownChange } from './shown'

export const useShown = (name: Parameters<typeof isShown>[0]): boolean =>
  useSyncExternalStore(onShownChange, () => isShown(name))
