import { expect, test, vi } from 'vitest'
import type { ToPage, ToWorker } from '../runtime/protocol'

vi.stubGlobal('document', { documentElement: { dataset: {} } })
vi.stubGlobal('location', { search: '' })
vi.stubGlobal('window', globalThis)
const { connect, untilReady } = await import('../runtime/electron-renderer')

test('a worker that was ready before the page knew its document still gets it', async () => {
  const posted: ToWorker[] = []
  const worker = Object.assign(new EventTarget(), {
    postMessage: (message: ToWorker) => void posted.push(message),
  }) as unknown as Worker
  const say = (data: ToPage) => worker.dispatchEvent(new MessageEvent('message', { data }))

  const ready = untilReady(worker)
  say({ type: 'ready' })
  const host = {} as Parameters<typeof connect>[2]
  const opened = connect(worker, ready, host, { name: 'a.docx', bytes: null, language: 'en' })
  await expect.poll(() => posted).toMatchObject([{ type: 'open', name: 'a.docx' }])
  say({ type: 'opened' })
  await opened
})
