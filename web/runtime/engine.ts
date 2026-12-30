/** Runs the Excel engine (../engine) on the in-memory disk, one request line at a time. */
import {
  ConsoleStdout,
  File,
  OpenFile,
  PreopenDirectory,
  WASI,
  type Fd,
} from '@bjorn3/browser_wasi_shim'
import type { EngineExports } from '../engine/requests'
import { root } from './fs-tree'

let module: WebAssembly.Module | null = null

export const useEngine = (compiled: WebAssembly.Module): void => void (module = compiled)
export async function loadEngine(url: string): Promise<void> {
  useEngine(await WebAssembly.compileStreaming(fetch(url)))
}

/**
 * One engine instance: what a sidecar process is on the desktop. A Rust panic
 * traps and ends the instance; the caller reports an exit and starts another.
 */
export function startEngine(log: (line: string) => void): EngineExports {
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
  return instance.exports as unknown as EngineExports
}
