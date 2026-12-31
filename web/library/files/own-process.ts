import { fork } from 'node:child_process'
import { once } from 'node:events'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Failed, Limits, TooLarge } from './contract'
import { residentMb } from './memory'

const MEMORY_CHECK_MS = 100
const KEPT_ERROR_TEXT = 1 << 16
/** V8 keeps three of these, and takes 32 MB for each when it may. */
const YOUNG_SPACE_MB = 8

/** What V8 says when its heap is full, and when it gets no room for bytes outside it. */
export const OUT_OF_MEMORY = /out of memory|allocation failed/i

const crash = (reason: string): Failed => ({
  status: 'failed',
  edit: null,
  step: 'crash',
  earlierEdit: null,
  reason,
  places: [],
})

const tooLarge = (limit: 'time' | 'memory', most: string): TooLarge => ({
  status: 'tooLarge',
  limit,
  reason: `The process needed more than ${most}.`,
})

async function startLocked(program: string, memoryMb: number) {
  const folder = realpathSync(__dirname)
  const child = fork(join(folder, program), {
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

/**
 * Starts the program beside this file and passes on its answer to the message. The process can
 * write no files, use no network and start no programs, and has ended when the answer is here.
 */
export async function inOwnProcess<Answer>(
  program: string,
  message: object,
  { timeMs, memoryMb }: Required<Limits>,
): Promise<Answer | Failed | TooLarge> {
  const { child, pid } = await startLocked(program, memoryMb)
  let answer: Answer | undefined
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
  child.once('message', (received) => {
    answer = received as Answer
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
    child.send(message, (error) => {
      if (error) errors += error.message
    })
    const [ending] = await Promise.all([closed, watchMemory()])
    if (answer) return answer
    if (!reached && OUT_OF_MEMORY.test(errors)) reached = 'memory'
    if (reached === 'time') return tooLarge('time', `${timeMs} ms`)
    if (reached === 'memory') return tooLarge('memory', `${memoryMb} MB`)
    return crash(`The process ended with ${ending}. ${errors}`.trim())
  } finally {
    clearTimeout(timer)
    end()
    await closed
  }
}
