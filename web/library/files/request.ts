import { isUint8Array } from 'node:util/types'
import type { Edit, EditRequest, ReadRequest } from './contract'

export function assertFile({ source, password }: ReadRequest): void {
  if (!isUint8Array(source)) throw new TypeError('"source" must be a Uint8Array')
  if (password !== undefined && typeof password !== 'string')
    throw new TypeError('"password" must be a string')
}

export function assertRead({ find, ...file }: ReadRequest): void {
  assertFile(file)
  const isText = (each: unknown) => typeof each === 'string' && Boolean(each.trim())
  if (find !== undefined && !(Array.isArray(find) && find.every(isText)))
    throw new TypeError('"find" must be a list of texts, and none of them empty')
}

export const viewForThisCall = ({ buffer, byteOffset, byteLength }: Uint8Array) =>
  new Uint8Array(buffer, byteOffset, byteLength)

export function ownCopyOf({
  source,
  password,
  edits,
  allowStaleFormulas,
}: EditRequest): EditRequest {
  assertFile({ source, password })
  if (!Array.isArray(edits)) throw new TypeError('"edits" must be an array')
  if (allowStaleFormulas !== undefined && typeof allowStaleFormulas !== 'boolean')
    throw new TypeError('"allowStaleFormulas" must be true or false')
  const own = structuredClone(edits)
  JSON.stringify(own, (_, value) => (isUint8Array(value) ? null : value))
  return { source, password, edits: own, allowStaleFormulas }
}

export const filesToAppend = (edits: EditRequest['edits']): Uint8Array[] =>
  edits.flatMap((edit: Partial<Edit> | null | undefined) =>
    edit?.op === 'append_document' && edit.bytes instanceof Uint8Array ? edit.bytes : [],
  )
