import { parseDocx } from '@genoffice/docx-engine'
import { inPlainWords } from '../../apps/docs-refusals'
import * as original from '../../../apps/docs/src/renderer/parse-off-thread'
import { isParseWorkerHeld, registerParseWorkerIdle } from '../parse-worker-hold'
import { zipUncompressedBytes } from '../zip-size'

export * from '../../../apps/docs/src/renderer/parse-off-thread'

const IDLE_TERMINATE_MS = 300
const INLINE_PARSE_MAX_BYTES = 64 * 1024

function createIdleWorkerProxy(
  OrigWorker: typeof Worker,
  url: string | URL,
  options?: WorkerOptions,
): Worker {
  let real: Worker | null = null
  let inFlight = 0
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  let onMessage: Worker['onmessage'] = null
  let onError: Worker['onerror'] = null
  let onMessageError: Worker['onmessageerror'] = null

  const clearIdle = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer)
      idleTimer = null
    }
  }

  const dropReal = () => {
    clearIdle()
    if (!real) return
    const target = real
    real = null
    target.onmessage = null
    target.onerror = null
    target.onmessageerror = null
    target.terminate()
  }

  const scheduleIdle = () => {
    if (inFlight > 0 || isParseWorkerHeld() || !real) return
    clearIdle()
    idleTimer = setTimeout(() => {
      idleTimer = null
      if (inFlight === 0 && !isParseWorkerHeld()) dropReal()
    }, IDLE_TERMINATE_MS)
  }
  const unregisterIdle = registerParseWorkerIdle(scheduleIdle)

  const ensureWorker = (): Worker => {
    clearIdle()
    if (real) return real
    const created = new OrigWorker(url, options)
    created.onmessage = (event) => {
      if (real !== created) return
      inFlight = Math.max(0, inFlight - 1)
      scheduleIdle()
      onMessage?.call(proxy, event)
    }
    created.onerror = (event) => {
      if (real !== created) return
      inFlight = 0
      dropReal()
      onError?.call(proxy, event)
    }
    created.onmessageerror = (event) => {
      if (real !== created) return
      inFlight = 0
      dropReal()
      if (onMessageError) onMessageError.call(proxy, event)
      else onError?.call(proxy, new ErrorEvent('error', { message: 'parse worker unreadable' }))
    }
    real = created
    return created
  }

  const proxy = {
    get onmessage() {
      return onMessage
    },
    set onmessage(fn: Worker['onmessage']) {
      onMessage = fn
    },
    get onerror() {
      return onError
    },
    set onerror(fn: Worker['onerror']) {
      onError = fn
    },
    get onmessageerror() {
      return onMessageError
    },
    set onmessageerror(fn: Worker['onmessageerror']) {
      onMessageError = fn
    },
    postMessage(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions) {
      const target = ensureWorker()
      inFlight++
      try {
        if (Array.isArray(transfer)) target.postMessage(message, transfer)
        else target.postMessage(message, transfer)
      } catch (error) {
        inFlight = Math.max(0, inFlight - 1)
        scheduleIdle()
        throw error
      }
    },
    terminate() {
      inFlight = 0
      unregisterIdle()
      dropReal()
    },
  } as unknown as Worker

  return proxy
}

export const parseDocxOffThread: typeof original.parseDocxOffThread = async (bytes, options) => {
  const isOpeningFile = options?.owned === true
  const uncompressed = zipUncompressedBytes(bytes, INLINE_PARSE_MAX_BYTES)
  if (uncompressed !== null && uncompressed <= INLINE_PARSE_MAX_BYTES) {
    try {
      original.parseStats.inline++
      const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      const input = options?.owned && whole ? bytes : bytes.slice()
      return await parseDocx(input)
    } catch (error) {
      throw isOpeningFile ? inPlainWords(error) : error
    }
  }
  const OrigWorker = globalThis.Worker
  let parsePromise: ReturnType<typeof original.parseDocxOffThread>
  if (typeof OrigWorker === 'function') {
    globalThis.Worker = function (url: string | URL, workerOptions?: WorkerOptions) {
      return createIdleWorkerProxy(OrigWorker, url, workerOptions)
    } as unknown as typeof Worker
    try {
      parsePromise = original.parseDocxOffThread(bytes, options)
    } finally {
      globalThis.Worker = OrigWorker
    }
  } else {
    parsePromise = original.parseDocxOffThread(bytes, options)
  }
  try {
    return await parsePromise
  } catch (error) {
    throw isOpeningFile ? inPlainWords(error) : error
  }
}
