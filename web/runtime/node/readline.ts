import EventEmitter from 'events'

/** The engine process already emits whole lines (./child_process.ts). */
export function createInterface({ input }: { input: EventEmitter }) {
  const lines = new EventEmitter()
  const forward = (line: string) => lines.emit('line', line)
  input.on('line', forward)
  return Object.assign(lines, { close: () => void input.off('line', forward) })
}
export default { createInterface }
