import './node-version'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type {
  Capabilities,
  Edit,
  EditAnswer,
  EditRequest,
  Failed,
  Limits,
  ReadAnswer,
  ReadRequest,
  TooLarge,
} from './contract'
import { LIMITS_OF_EDIT } from './limits'
import { residentMb } from './memory'
import { assertSource, ownCopyOf } from './request'
import { leastMemoryMb } from './size'

export type * from './contract'

const LONGEST_TIMER_MS = 2 ** 31 - 1
const MOST_MEMORY_MB = 2 ** 20
const MEMORY_CHECK_MS = 100
const KEPT_ERROR_TEXT = 1 << 16
/** V8 keeps three of these, and takes 32 MB for each when it may. */
const YOUNG_SPACE_MB = 8

const crash = (reason: string): Failed => ({
  status: 'failed',
  edit: null,
  step: 'crash',
  earlierEdit: null,
  reason,
  places: [],
})

const tooLarge = (limit: 'time' | 'memory', most: string, needed = 'needed'): TooLarge => ({
  status: 'tooLarge',
  limit,
  reason: `The process ${needed} more than ${most}.`,
})

function assertLimits({ timeMs, memoryMb }: Required<Limits>): void {
  if (!(timeMs > 0 && timeMs <= LONGEST_TIMER_MS))
    throw new RangeError(`"timeMs" must be a number from 1 to ${LONGEST_TIMER_MS}`)
  if (!(memoryMb > 0 && memoryMb <= MOST_MEMORY_MB))
    throw new RangeError(`"memoryMb" must be a number from 1 to ${MOST_MEMORY_MB}`)
}

async function startLocked(memoryMb: number) {
  const folder = realpathSync(__dirname)
  const child = fork(join(folder, 'child.cjs'), {
    cwd: folder,
    env: {},
    execArgv: [
      '--permission',
      `--allow-fs-read=${join(folder, '*')}`,
      // SQLite opens its files past the permission model.
      '--no-experimental-sqlite',
      `--max-old-space-size=${Math.ceil(memoryMb)}`,
      `--max-semi-space-size=${YOUNG_SPACE_MB}`,
    ],
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  })
  if (child.pid) return { child, pid: child.pid }
  const [error] = await once(child, 'error')
  throw error
}

type Calls = {
  edit: [EditRequest, EditAnswer]
  read: [ReadRequest, ReadAnswer]
  capabilities: [undefined, Capabilities]
}

async function inOwnProcess<C extends keyof Calls>(
  call: C,
  request: Calls[C][0],
  limits: Limits,
  leastMb = 0,
): Promise<Calls[C][1] | Failed | TooLarge> {
  const { timeMs = LIMITS_OF_EDIT.timeMs, memoryMb = LIMITS_OF_EDIT.memoryMb } = limits
  assertLimits({ timeMs, memoryMb })
  if (leastMb > memoryMb)
    return tooLarge('memory', `${memoryMb} MB for the text in the file`, 'would need')

  const { child, pid } = await startLocked(memoryMb)
  let answer: Calls[C][1] | undefined
  let reached: 'time' | 'memory' | undefined
  let errors = ''
  let running = true
  const end = () => child.kill('SIGKILL')
  const closed = new Promise<string>((resolve) => {
    child.once('close', (code, signal) => {
      running = false
      resolve(signal ?? `code ${code}`)
    })
  })
  child.on('error', (error) => {
    errors += error.message
  })
  child.stderr!.setEncoding('utf8').on('data', (text: string) => {
    errors = (errors + text).slice(-KEPT_ERROR_TEXT)
  })
  child.once('message', (message) => {
    answer = message as Calls[C][1]
    end()
  })
  const timer = setTimeout(() => {
    reached ??= 'time'
    end()
  }, timeMs)
  const watchMemory = async () => {
    while (running) {
      if ((await residentMb(pid)) > memoryMb) {
        reached ??= 'memory'
        end()
      }
      await Promise.race([closed, sleep(MEMORY_CHECK_MS, undefined, { ref: false })])
    }
  }

  try {
    child.send({ call, request }, (error) => {
      if (error) errors += error.message
    })
    const [ending] = await Promise.all([closed, watchMemory()])
    if (answer) return answer
    if (!reached && /out of memory/i.test(errors)) reached = 'memory'
    if (reached === 'time') return tooLarge('time', `${timeMs} ms`)
    if (reached === 'memory') return tooLarge('memory', `${memoryMb} MB`)
    return crash(`The process ended with ${ending}. ${errors}`.trim())
  } finally {
    clearTimeout(timer)
    end()
    await closed
  }
}

/** Applies every edit to the file, or none. An edit's places mean the file as it is passed in. */
export async function edit(request: EditRequest, limits: Limits = {}): Promise<EditAnswer> {
  const own = ownCopyOf(request)
  const second = own.edits.flatMap((edit: Partial<Edit> | null | undefined) =>
    edit?.op === 'append_document' && edit.bytes instanceof Uint8Array ? edit.bytes : [],
  )
  return inOwnProcess('edit', own, limits, leastMemoryMb([own.source, ...second], 'edit'))
}

/** Reads the file, and gives each thing in it with the place that an edit takes. */
export async function read(request: ReadRequest, limits: Limits = {}): Promise<ReadAnswer> {
  assertSource(request)
  const { source } = request
  return inOwnProcess('read', { source }, limits, leastMemoryMb([source], 'read'))
}

/** Every edit that GenOffice has, by format: supported with its fields, or not with the reason. */
export async function capabilities(limits: Limits = {}): Promise<Capabilities> {
  const answer = await inOwnProcess('capabilities', undefined, limits)
  if ('reason' in answer) throw new Error(answer.reason)
  return answer
}
