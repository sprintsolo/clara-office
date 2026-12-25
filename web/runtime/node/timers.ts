/** `node:timers`: a browser delays nested timers by 4 ms, so `setImmediate` is a message. */
const { port1, port2 } = new MessageChannel()
const waiting = new Map<number, () => void>()
let last = 0
port1.onmessage = ({ data: id }: MessageEvent<number>) => {
  const run = waiting.get(id)
  waiting.delete(id)
  run?.()
}

export const setImmediate = <A extends unknown[]>(fn: (...args: A) => void, ...args: A): number => {
  waiting.set(++last, () => fn(...args))
  port2.postMessage(last)
  return last
}
export const clearImmediate = (id: number): void => void waiting.delete(id)
export default { setImmediate, clearImmediate }
