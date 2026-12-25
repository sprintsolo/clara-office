/** Calls the workbook engine (./src/lib.rs) one request line at a time. */
export interface EngineExports {
  memory: WebAssembly.Memory
  engine_alloc(length: number): number
  engine_handle(pointer: number, length: number): number
  engine_response(): number
}
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function call(engine: EngineExports, line: string): string {
  const request = encoder.encode(line)
  const pointer = engine.engine_alloc(request.byteLength)
  new Uint8Array(engine.memory.buffer, pointer, request.byteLength).set(request)
  const length = engine.engine_handle(pointer, request.byteLength)
  return decoder.decode(new Uint8Array(engine.memory.buffer, engine.engine_response(), length))
}

/**
 * The desktop engine survives a panic in a workbook recalculation through
 * catch_unwind, which WebAssembly lacks: a panic traps and ends the instance.
 * Requests that name a file instead of a session run on an instance of their
 * own, so a panic costs that request only. That instance keeps recalculation
 * models, which the engine drops when a session closes.
 */
export class EngineRequests {
  private readonly sessionEngine: EngineExports
  private fileEngine: EngineExports | null = null
  constructor(private readonly start: () => EngineExports) {
    this.sessionEngine = start()
  }
  /** Throws when the instance that holds the open workbooks is gone. */
  handle(line: string): string {
    const request = JSON.parse(line) as { command: string; requestId: string; sessionId?: string }
    if (request.command === 'close') this.fileEngine = null
    if (request.command === 'cancel') call(this.files(), line)
    if (
      request.sessionId !== undefined ||
      request.command === 'open' ||
      request.command === 'cancel'
    )
      return call(this.sessionEngine, line)
    try {
      return call(this.files(), line)
    } catch (error) {
      this.fileEngine = null
      const failure = {
        code: 'engine_panicked',
        message: `The workbook engine stopped: ${String(error)}`,
      }
      return JSON.stringify({ version: 1, requestId: request.requestId, ok: false, error: failure })
    }
  }
  private files(): EngineExports {
    return (this.fileEngine ??= this.start())
  }
}
