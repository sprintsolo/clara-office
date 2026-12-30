import { isUint8Array } from 'node:util/types'
import type { EditRequest, ReadRequest } from './contract'

export function assertSource({ source }: ReadRequest): void {
  if (!isUint8Array(source)) throw new TypeError('"source" must be a Uint8Array')
}

export const viewForThisCall = ({ buffer, byteOffset, byteLength }: Uint8Array) =>
  new Uint8Array(buffer, byteOffset, byteLength)

export function ownCopyOf({ source, edits, allowStaleFormulas }: EditRequest): EditRequest {
  assertSource({ source })
  if (!Array.isArray(edits)) throw new TypeError('"edits" must be an array')
  if (allowStaleFormulas !== undefined && typeof allowStaleFormulas !== 'boolean')
    throw new TypeError('"allowStaleFormulas" must be true or false')
  const own = structuredClone(edits)
  JSON.stringify(own, (_, value) => (isUint8Array(value) ? null : value))
  return { source, edits: own, allowStaleFormulas }
}
