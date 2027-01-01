import { isUint8Array } from 'node:util/types'
import type { Edit, EditRequest, FileRequest, Limits, ReadRequest } from './contract'

const LONGEST_TIMER_MS = 2 ** 31 - 1
const MOST_MEMORY_MB = 2 ** 20
const LONGEST_TEXT = 1_000

export function assertFile({ source, password }: FileRequest): void {
  if (!isUint8Array(source)) throw new TypeError('"source" must be a Uint8Array')
  if (password !== undefined && typeof password !== 'string')
    throw new TypeError('"password" must be a string')
}

export function assertRead({ find, ...file }: ReadRequest): void {
  assertFile(file)
  const isText = (each: unknown) =>
    typeof each === 'string' && Boolean(each.trim()) && each.length <= LONGEST_TEXT
  if (find !== undefined && !(Array.isArray(find) && [...find].every(isText)))
    throw new TypeError(`"find" must be a list of texts from 1 to ${LONGEST_TEXT} letters`)
}

export function assertLimits({ timeMs, memoryMb }: Required<Limits>): void {
  if (!(timeMs > 0 && timeMs <= LONGEST_TIMER_MS))
    throw new RangeError(`"timeMs" must be a number from 1 to ${LONGEST_TIMER_MS}`)
  if (!(memoryMb > 0 && memoryMb <= MOST_MEMORY_MB))
    throw new RangeError(`"memoryMb" must be a number from 1 to ${MOST_MEMORY_MB}`)
}

export const viewForThisCall = ({ buffer, byteOffset, byteLength }: Uint8Array) =>
  new Uint8Array(buffer, byteOffset, byteLength)

export function ownCopyOf({
  source,
  password,
  edits,
  allowStaleFormulas,
  allowChangeAfterSigning,
}: EditRequest): EditRequest {
  assertFile({ source, password })
  if (!Array.isArray(edits)) throw new TypeError('"edits" must be an array')
  for (const [name, value] of Object.entries({ allowStaleFormulas, allowChangeAfterSigning }))
    if (value !== undefined && typeof value !== 'boolean')
      throw new TypeError(`"${name}" must be true or false`)
  const own = structuredClone(edits)
  JSON.stringify(own, (_, value) => (isUint8Array(value) ? null : value))
  return { source, password, edits: own, allowStaleFormulas, allowChangeAfterSigning }
}

export const filesToAppend = (edits: EditRequest['edits']): Uint8Array[] =>
  edits.flatMap((edit: Partial<Edit> | null | undefined) =>
    edit?.op === 'append_document' && edit.bytes instanceof Uint8Array ? edit.bytes : [],
  )
