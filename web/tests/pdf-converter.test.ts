import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { LONGEST_WAIT_MS, type FromConverter } from '../apps/pdf-conversion'

vi.stubGlobal('self', { name: 'other en' })
const { convertInWorker } = await import('../apps/pdf-converter')

function converter() {
  const worker = {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onmessage: null as ((event: { data: FromConverter }) => void) | null,
    onerror: null as ((event: { message: string }) => void) | null,
  }
  const progress: number[] = []
  const job = { pdf: new Uint8Array(), format: 'docx' } as const
  const outcome = convertInWorker(job, (done) => progress.push(done), worker as unknown as Worker)
  const settled = vi.fn()
  outcome.then(settled, settled)
  const say = (data: FromConverter) => worker.onmessage!({ data })
  return { worker, job, progress, outcome, settled, say }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

test('a long PDF is converted as long as its pages come', async () => {
  const { worker, job, progress, outcome, say } = converter()
  expect(worker.postMessage).not.toHaveBeenCalled()
  say({ type: 'ready' })
  expect(worker.postMessage).toHaveBeenCalledWith(job)
  for (const done of [0.25, 0.5, 0.75, 1]) {
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS - 1)
    say({ type: 'progress', done })
  }
  const result = { file: new Uint8Array([1]), pageResults: [], scannedDocument: false }
  say({ type: 'converted', result })
  expect(await outcome).toBe(result)
  expect(progress).toEqual([0.25, 0.5, 0.75, 1])
  expect(worker.terminate).toHaveBeenCalledOnce()
})

test('a converter that stands still is stopped', async () => {
  const { worker, outcome, settled, say } = converter()
  say({ type: 'ready' })
  await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS - 1)
  expect(settled).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await expect(outcome).rejects.toMatchObject({ reason: 'too-long' })
  expect(worker.terminate).toHaveBeenCalledOnce()
})

test('a converter that did not arrive is told from one that broke', async () => {
  const absent = converter()
  absent.worker.onerror!({ message: '' })
  await expect(absent.outcome).rejects.toMatchObject({ reason: 'not-loaded' })

  const broken = converter()
  broken.say({ type: 'ready' })
  broken.worker.onerror!({ message: 'out of memory' })
  await expect(broken.outcome).rejects.toMatchObject({ reason: 'other', message: 'out of memory' })

  const refusing = converter()
  refusing.say({ type: 'failed', failure: { reason: 'damaged', message: 'no pages' } })
  await expect(refusing.outcome).rejects.toMatchObject({ reason: 'damaged' })
})
