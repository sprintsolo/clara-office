export const MAX_VERIFIED_ZIP_HANDOFF_BYTES = 4 * 1024 * 1024

interface VerifiedZipHandoff {
  bytes: Uint8Array
  parts: Map<string, Uint8Array>
}

let enabled = false
let pending: VerifiedZipHandoff | null = null

export function enableVerifiedZipHandoff(): void {
  enabled = true
}

export function isVerifiedZipHandoffEnabled(): boolean {
  return enabled
}

export function storeVerifiedZip(bytes: Uint8Array, parts: Map<string, Uint8Array>): void {
  if (!enabled) return
  pending = { bytes, parts }
  setTimeout(() => {
    if (pending?.bytes === bytes) pending = null
  }, 0)
}

export function takeVerifiedZip(bytes: unknown): Map<string, Uint8Array> | null {
  if (!pending) return null
  const current = pending
  pending = null
  return current.bytes === bytes ? current.parts : null
}
