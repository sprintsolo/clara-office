let isChanged = false
const listeners = new Set<() => void>()

/** GenOffice tells its ribbon only that something is not saved. */
export const isProtectionChanged = (): boolean => isChanged
export function noteProtectionChange(next: boolean): void {
  isChanged = next
  listeners.forEach((listener) => listener())
}
export function onProtectionChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
