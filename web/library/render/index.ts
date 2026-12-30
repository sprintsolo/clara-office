import './node-version'
import { fork, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { realpathSync } from 'node:fs'
import { mkdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { LARGEST_FILE_TO_RENDER_MB, LIMITS_OF_RENDER } from '../files/limits'
import { recognise } from '../files/recognise'
import { leastMemoryMb } from '../files/size'
import type { RenderAnswer, RenderOptions, RenderRequest } from './contract'
import type { FromChild } from './child'
import { failed } from './printed'
import { Family } from './processes'
import { assertOptions, assertRequest } from './request'

export type * from './contract'

const MEMORY_CHECK_MS = 250
const KEPT_ERROR_TEXT = 1 << 16
/** Playwright does not load on Linux when it is refused a look at whether these exist. */
const READ_BY_PLAYWRIGHT = ['/proc/sys/fs/binfmt_misc/WSLInterop', '/run/WSL']
const PASSED_ON = ['PATH', 'HOME', 'TZ', 'XDG_DATA_HOME', 'FONTCONFIG_FILE', 'FONTCONFIG_PATH']

const tooLarge = (limit: 'time' | 'memory', most: string, needed = 'needed'): RenderAnswer => ({
  status: 'tooLarge',
  limit,
  reason: `The process and its browser ${needed} more than ${most}.`,
})

const environment = (temporary: string) => ({
  ...Object.fromEntries(
    PASSED_ON.filter((name) => process.env[name] !== undefined).map((name) => [
      name,
      process.env[name],
    ]),
  ),
  TMPDIR: temporary,
  XDG_CONFIG_HOME: temporary,
  XDG_CACHE_HOME: temporary,
})

async function started<Program extends ChildProcess>(program: Program): Promise<Program> {
  if (program.pid) return program
  const [error] = await once(program, 'error')
  throw error
}

/** Ctrl-C in a terminal is then for the caller alone. */
const OF_ITS_OWN_SESSION = { detached: true }

const startGuard = (temporary: string) =>
  started(
    spawn(process.execPath, [join(__dirname, 'guard.cjs'), temporary], {
      ...OF_ITS_OWN_SESSION,
      env: environment(temporary),
      stdio: ['pipe', 'ignore', 'ignore'],
    }),
  )

function startLocked(chromium: string, memoryMb: number, temporary: string) {
  const folder = realpathSync(__dirname)
  const child = fork(join(folder, 'child.cjs'), {
    ...OF_ITS_OWN_SESSION,
    cwd: folder,
    env: environment(temporary),
    execArgv: [
      '--permission',
      '--allow-child-process',
      ...[join(folder, '*'), join(temporary, '*'), chromium, ...READ_BY_PLAYWRIGHT].map(
        (path) => `--allow-fs-read=${path}`,
      ),
      `--allow-fs-write=${join(temporary, '*')}`,
      // SQLite opens its files past the permission model.
      '--no-experimental-sqlite',
      `--max-old-space-size=${Math.ceil(memoryMb)}`,
    ],
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  })
  return started(child)
}

async function renderIn(
  temporary: string,
  { source, as }: RenderRequest,
  family: Family,
  { chromium, timeMs, memoryMb }: Required<RenderOptions>,
): Promise<RenderAnswer> {
  const child = await startLocked(chromium, memoryMb, temporary)
  let message: FromChild | undefined
  let reached: 'time' | 'memory' | undefined
  let errors = ''
  const settled = Promise.withResolvers<string>()
  child.once('close', (code, signal) => settled.resolve(signal ?? `code ${code}`))
  child.on('error', (error) => {
    errors += error.message
  })
  child.stderr!.setEncoding('utf8').on('data', (text: string) => {
    errors = (errors + text).slice(-KEPT_ERROR_TEXT)
  })
  child.once('message', (received) => {
    message = received as FromChild
    settled.resolve('an answer')
  })
  const reach = (limit: 'time' | 'memory') => {
    reached ??= limit
    settled.resolve(`the limit on ${limit}`)
  }
  const timer = setTimeout(reach, timeMs, 'time')
  let isWatching = true
  const watchMemory = async () => {
    while (isWatching) {
      if ((await family.residentMb()) > memoryMb) return reach('memory')
      await Promise.race([settled.promise, sleep(MEMORY_CHECK_MS, undefined, { ref: false })])
    }
  }
  const watching = watchMemory().catch(settled.reject)

  try {
    child.send({ source, as, chromium }, (error) => {
      if (error) errors += error.message
    })
    const ending = await settled.promise
    if (message && 'answer' in message) return message.answer
    if (message) throw new Error(`Chromium at "${chromium}" did not start. ${message.notStarted}`)
    if (!reached && /out of memory/i.test(errors)) reached = 'memory'
    if (reached === 'time') return tooLarge('time', `${timeMs} ms`)
    if (reached === 'memory') return tooLarge('memory', `${memoryMb} MB`)
    const reason = `The process ended with ${ending}. ${errors}`.trim()
    return failed('crash', reason)
  } finally {
    clearTimeout(timer)
    isWatching = false
    settled.resolve('')
    await watching
  }
}

/**
 * Makes a PDF of the file, or pictures of its pages, with the Chromium at `options.chromium`. The
 * work is done in a process of its own. It and the browser have ended, and their temporary folder
 * is gone, when the answer arrives.
 */
export async function render(
  request: RenderRequest,
  options: RenderOptions,
): Promise<RenderAnswer> {
  assertRequest(request)
  const {
    chromium,
    timeMs = LIMITS_OF_RENDER.timeMs,
    memoryMb = LIMITS_OF_RENDER.memoryMb,
  } = options ?? {}
  assertOptions({ chromium, timeMs, memoryMb })
  const isTooLong = request.source.length > LARGEST_FILE_TO_RENDER_MB * 2 ** 20
  if (isTooLong && 'format' in recognise(request.source))
    return {
      status: 'tooLarge',
      limit: 'size',
      reason: `The file has more than ${LARGEST_FILE_TO_RENDER_MB} MB, which the browser does not take.`,
    }
  if (leastMemoryMb([request.source], 'render') > memoryMb)
    return tooLarge('memory', `${memoryMb} MB for the text in the file`, 'would need')
  const program = resolve(chromium)
  const name = `clara-${randomBytes(4).toString('base64url')}`
  const temporary = join(await realpath(tmpdir()), name)
  const family = new Family(temporary)
  let guard: ChildProcess | undefined
  try {
    guard = await startGuard(temporary)
    await mkdir(temporary, { mode: 0o700 })
    return await renderIn(temporary, request, family, { chromium: program, timeMs, memoryMb })
  } finally {
    await family.end({ except: guard?.pid })
    await rm(temporary, { recursive: true, force: true, maxRetries: 5 })
    await family.end()
  }
}
