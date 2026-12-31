export interface Timer {
  id: number
  delay: number
}
type Callback = (...args: unknown[]) => void
const FRAME_MS = 16

/**
 * A tab behind another one gets a timer once in a second, after some minutes once in a minute, and no animation frame.
 * A worker gets its timers on time. `window` has to be new, before a script of its own took a timer.
 */
export function keepTimersSteady(window: Window): () => void {
  const clock = new Worker(new URL('./pdf-timers.worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, () => void>()
  /** Out of the reach of the numbers that the browser gives. */
  let lastId = 2 ** 30
  clock.onmessage = ({ data: id }: MessageEvent<number>) => waiting.get(id)?.()
  const start = (id: number, delay: number, run: () => void) => {
    waiting.set(id, run)
    clock.postMessage({ id, delay } satisfies Timer)
    return id
  }
  const once = (delay: number, run: () => void) => {
    const id = ++lastId
    return start(id, delay, () => {
      waiting.delete(id)
      run()
    })
  }
  const repeat = (delay: number, run: () => void) => {
    const id = ++lastId
    const next = () => {
      start(id, delay, next)
      run()
    }
    return start(id, delay, next)
  }
  const stop = (id: number | undefined) => void waiting.delete(id!)
  Object.assign(window, {
    setTimeout: (run: Callback, delay = 0, ...args: unknown[]) => once(delay, () => run(...args)),
    setInterval: (run: Callback, delay = 0, ...args: unknown[]) =>
      repeat(delay, () => run(...args)),
    requestAnimationFrame: (run: FrameRequestCallback) =>
      once(FRAME_MS, () => run(window.performance.now())),
    clearTimeout: stop,
    clearInterval: stop,
    cancelAnimationFrame: stop,
  })
  return () => clock.terminate()
}
