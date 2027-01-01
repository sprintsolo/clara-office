type Change = 'locks' | 'unlocks' | null

let change: Change = null
const listeners = new Set<() => void>()

/** GenOffice tells its ribbon only that something is not saved. */
export const protectionChange = (): Change => change
export function noteProtectionChange(next: Change): void {
  change = next
  listeners.forEach((listener) => listener())
}
export function onProtectionChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
