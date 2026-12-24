/** `spawn` starts the one program that exists here: the Excel engine. */
import EventEmitter from 'events'
import { Engine } from '../engine'

export const ENGINE_PATH = '/app/xlsx-engine'

class EngineProcess extends EventEmitter {
  readonly pid = 1
  killed = false
  readonly stdout = new EventEmitter()
  readonly stderr = Object.assign(new EventEmitter(), { setEncoding() {} })
  private readonly queue: string[] = []
  private scheduled = false
  private readonly log = (line: string): void => void this.stderr.emit('data', `${line}\n`)
  private readonly sessionEngine = new Engine(this.log)
  private fileEngine: Engine | null = null
  readonly stdin = Object.assign(new EventEmitter(), {
    write: (chunk: string, done?: (error?: Error) => void): boolean => {
      const line = chunk.trimEnd()
      // The desktop engine reads cancels on a second thread, ahead of the queue.
      if (line.includes('"command":"cancel"')) this.queue.unshift(line)
      else this.queue.push(line)
      this.schedule()
      done?.()
      return true
    },
    end() {},
  })
  kill(): boolean {
    this.killed = true
    this.queue.length = 0
    return true
  }
  private files(): Engine {
    return (this.fileEngine ??= new Engine(this.log))
  }
  /**
   * The desktop engine survives a panic in a workbook recalculation through
   * catch_unwind, which WebAssembly lacks. Requests that name a file instead of
   * a session run on an instance of their own, so a panic costs that request only.
   * That instance keeps recalculation models, which the engine drops when a session closes.
   */
  private handle(line: string): string {
    const request = JSON.parse(line) as { command: string; requestId: string; sessionId?: string }
    if (request.command === 'close') this.fileEngine = null
    if (request.command === 'cancel') this.files().handleLine(line)
    if (
      request.sessionId !== undefined ||
      request.command === 'open' ||
      request.command === 'cancel'
    )
      return this.sessionEngine.handleLine(line)
    try {
      return this.files().handleLine(line)
    } catch (error) {
      this.fileEngine = null
      const failure = {
        code: 'engine_panicked',
        message: `The workbook engine stopped: ${String(error)}`,
      }
      return JSON.stringify({ version: 1, requestId: request.requestId, ok: false, error: failure })
    }
  }
  /** One request per task, so messages from the page are read in between. */
  private schedule(): void {
    if (this.scheduled) return
    this.scheduled = true
    setTimeout(() => {
      this.scheduled = false
      const line = this.queue.shift()
      if (line === undefined || this.killed) return
      try {
        this.stdout.emit('line', this.handle(line))
      } catch (error) {
        this.killed = true
        this.stderr.emit('data', String(error))
        this.emit('exit', 1, null)
        return
      }
      if (this.queue.length) this.schedule()
    }, 0)
  }
}
const absent = (command: string) =>
  Object.assign(new Error(`spawn ${command} ENOENT`), {
    code: 'ENOENT',
    syscall: 'spawn',
    path: command,
  })
export function spawn(command: string): EngineProcess {
  if (command === ENGINE_PATH) return new EngineProcess()
  throw absent(command)
}
export const execFileSync = (command: string): never => {
  throw absent(command)
}
export const execFile = (command: string, ...rest: unknown[]): void => {
  const callback = rest.at(-1)
  if (typeof callback === 'function')
    queueMicrotask(() => (callback as (e: Error) => void)(absent(command)))
}
export default { spawn, execFile, execFileSync }
