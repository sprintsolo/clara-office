import './node-version'
import type {
  Capabilities,
  EditAnswer,
  EditRequest,
  Failed,
  Limits,
  ReadAnswer,
  ReadRequest,
  TooLarge,
} from './contract'
import { LIMITS_OF_EDIT } from './limits'
import { inOwnProcess } from './own-process'
import { assertRead, filesToAppend, ownCopyOf } from './request'
import { leastMemoryMb, tooMuchText } from './size'

export type * from './contract'

const LONGEST_TIMER_MS = 2 ** 31 - 1
const MOST_MEMORY_MB = 2 ** 20

function assertLimits({ timeMs, memoryMb }: Required<Limits>): void {
  if (!(timeMs > 0 && timeMs <= LONGEST_TIMER_MS))
    throw new RangeError(`"timeMs" must be a number from 1 to ${LONGEST_TIMER_MS}`)
  if (!(memoryMb > 0 && memoryMb <= MOST_MEMORY_MB))
    throw new RangeError(`"memoryMb" must be a number from 1 to ${MOST_MEMORY_MB}`)
}

type Calls = {
  edit: [EditRequest, EditAnswer]
  read: [ReadRequest, ReadAnswer]
  capabilities: [undefined, Capabilities]
}

async function answerTo<C extends keyof Calls>(
  call: C,
  request: Calls[C][0],
  { timeMs = LIMITS_OF_EDIT.timeMs, memoryMb = LIMITS_OF_EDIT.memoryMb }: Limits,
  leastMb = 0,
): Promise<Calls[C][1] | Failed | TooLarge> {
  assertLimits({ timeMs, memoryMb })
  if (leastMb > memoryMb) return tooMuchText(memoryMb)
  return inOwnProcess<Calls[C][1]>('child.cjs', { call, request, memoryMb }, { timeMs, memoryMb })
}

/** Applies every edit to the file, or none. An edit's places mean the file as it is passed in. */
export async function edit(request: EditRequest, limits: Limits = {}): Promise<EditAnswer> {
  const own = ownCopyOf(request)
  const files = [own.source, ...filesToAppend(own.edits)]
  return answerTo('edit', own, limits, leastMemoryMb(files, 'edit'))
}

/** Reads the file, and gives each thing in it with the place that an edit takes. */
export async function read(request: ReadRequest, limits: Limits = {}): Promise<ReadAnswer> {
  const { source, password, find } = request
  assertRead({ source, password, find })
  const own = { source, password, find: find && [...find] }
  return answerTo('read', own, limits, leastMemoryMb([source], 'read'))
}

/** Every edit that GenOffice has, by format: supported with its fields, or not with the reason. */
export async function capabilities(limits: Limits = {}): Promise<Capabilities> {
  const answer = await answerTo('capabilities', undefined, limits)
  if ('reason' in answer) throw new Error(answer.reason)
  return answer
}
