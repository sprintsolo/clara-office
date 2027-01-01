import type { Timer } from './pdf-steady-timers'

addEventListener('message', ({ data: { id, delay } }: MessageEvent<Timer>) => {
  setTimeout(() => postMessage(id), delay)
})
