/** Runs the Excel engine (../engine) on the in-memory disk, one request line at a time. */
import {
  ConsoleStdout,
  File,
  OpenFile,
  PreopenDirectory,
  WASI,
  type Fd,
} from '@bjorn3/browser_wasi_shim'
import { root } from './fs-tree'

interface Exports {
  memory: WebAssembly.Memory
  _initialize(): void
  engine_alloc(length: number): number
  engine_handle(pointer: number, length: number): number
  engine_response(): number
}
const encoder = new TextEncoder()
const decoder = new TextDecoder()
let module: WebAssembly.Module | null = null

export async function loadEngine(url: string): Promise<void> {
  module = await WebAssembly.compileStreaming(fetch(url))
}

/**
 * One engine instance: what a sidecar process is on the desktop. A Rust panic
 * traps and ends the instance; the caller reports an exit and starts another.
 */
export class Engine {
  private readonly exports: Exports
  constructor(log: (line: string) => void) {
    if (!module) throw new Error('the workbook engine is not loaded')
    const fds: Fd[] = [
      new OpenFile(new File(new ArrayBuffer(0))),
      ConsoleStdout.lineBuffered(log),
      ConsoleStdout.lineBuffered(log),
      new PreopenDirectory('/', root.contents),
    ]
    const wasi = new WASI(['xlsx-engine'], ['TMPDIR=/tmp'], fds, { debug: false })
    const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi.wasiImport })
    wasi.initialize(instance as Parameters<WASI['initialize']>[0])
    this.exports = instance.exports as unknown as Exports
  }
  handleLine(line: string): string {
    const { memory, engine_alloc, engine_handle, engine_response } = this.exports
    const request = encoder.encode(line)
    const pointer = engine_alloc(request.byteLength)
    new Uint8Array(memory.buffer, pointer, request.byteLength).set(request)
    const length = engine_handle(pointer, request.byteLength)
    return decoder.decode(new Uint8Array(memory.buffer, engine_response(), length))
  }
  get memoryBytes(): number {
    return this.exports.memory.buffer.byteLength
  }
}
