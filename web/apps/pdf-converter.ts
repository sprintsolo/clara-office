import { workerName } from '../runtime/language'
import {
  ConversionError,
  LONGEST_WAIT_MS,
  type Converted,
  type ConverterJob,
  type FromConverter,
} from './pdf-conversion'

const startWorker = () =>
  new Worker(new URL('./pdf-converter.worker.ts', import.meta.url), {
    type: 'module',
    name: workerName,
  })

/** A worker of its own can be stopped at any point, and the open PDF goes on in the other one. */
export async function convertInWorker(
  job: ConverterJob,
  onProgress: (done: number) => void,
  worker = startWorker(),
): Promise<Converted> {
  let limit: ReturnType<typeof setTimeout> | undefined
  try {
    return await new Promise((resolve, reject) => {
      let isReady = false
      const waitForNext = () => {
        clearTimeout(limit)
        limit = setTimeout(
          () => reject(new ConversionError({ reason: 'too-long', message: 'no progress' })),
          LONGEST_WAIT_MS,
        )
      }
      worker.onerror = ({ message }) =>
        reject(new ConversionError({ reason: isReady ? 'other' : 'not-loaded', message }))
      worker.onmessage = ({ data }: MessageEvent<FromConverter>) => {
        waitForNext()
        if (data.type === 'ready') {
          isReady = true
          worker.postMessage(job)
        } else if (data.type === 'progress') onProgress(data.done)
        else if (data.type === 'converted') resolve(data.result)
        else reject(new ConversionError(data.failure))
      }
      waitForNext()
    })
  } finally {
    clearTimeout(limit)
    worker.terminate()
  }
}
