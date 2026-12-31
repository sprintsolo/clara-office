import { oneAtATime } from '../runtime/one-at-a-time'
import type { Placement } from './layout'
import type { FromRecognition, PictureOfPage, RecognizedPage } from './recognition'

const LONGEST_WAIT_MS = 300_000
const KEPT_WHILE_IDLE_MS = 30_000

const startWorker = () =>
  new Worker(new URL('./recognition.worker.ts', import.meta.url), { type: 'module' })

let worker: Worker | undefined
let idle: ReturnType<typeof setTimeout> | undefined

function stop(): void {
  worker?.terminate()
  worker = undefined
}

function answerOf(asked: Worker): Promise<RecognizedPage | undefined> {
  let limit: ReturnType<typeof setTimeout> | undefined
  return new Promise<RecognizedPage | undefined>((resolve, reject) => {
    limit = setTimeout(() => reject(new Error('no answer')), LONGEST_WAIT_MS)
    asked.onerror = ({ message }) => reject(new Error(message))
    asked.onmessage = ({ data }: MessageEvent<FromRecognition>) =>
      'failure' in data ? reject(new Error(data.failure)) : resolve(data.page)
  }).finally(() => clearTimeout(limit))
}

/** An engine that failed is not trusted with the next page, which starts a new one. */
const ask = oneAtATime(async (page?: PictureOfPage) => {
  clearTimeout(idle)
  try {
    if (!worker) {
      worker = startWorker()
      await answerOf(worker)
    }
    if (!page) return undefined
    worker.postMessage(page)
    return await answerOf(worker)
  } catch (error) {
    stop()
    throw error
  } finally {
    idle = setTimeout(stop, KEPT_WHILE_IDLE_MS)
  }
})

export const startRecognizer = async (): Promise<void> => void (await ask())
export const recognize = async (png: Blob, placement: Placement): Promise<RecognizedPage> =>
  (await ask({ png, placement }))!
