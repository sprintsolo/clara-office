import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { XlsxSidecarClient } from '../../../../apps/sheets/src/main/xlsx-sidecar-client'
import { makeDirs } from '../../../runtime/fs-tree'
import { useEngine } from '../../../runtime/engine'
import { ENGINE_PATH } from '../../../runtime/node/child_process'
import { placeFile, readFileSync as readFromMemory, rmSync } from '../../../runtime/node/fs'

let off = false
export const isEngineOff = () => off

/** GenOffice calculates after every save. A list of edits is calculated once, when all are in. */
export async function withoutCalculating<T>(work: () => Promise<T>): Promise<T> {
  off = true
  try {
    return await work()
  } finally {
    off = false
  }
}

let folders = 0
let ready = false
function loadOnce(): void {
  if (ready) return
  useEngine(new WebAssembly.Module(readFileSync(join(__dirname, 'xlsx-engine.wasm'))))
  makeDirs('/tmp')
  ready = true
}

export class Workspace {
  private readonly folder = `/work-${++folders}`
  private readonly known = new Map<string, Buffer>()
  private files = 0
  constructor() {
    loadOnce()
    makeDirs(this.folder)
  }
  newPath = (extension: string) => `${this.folder}/${++this.files}.${extension}`
  add(bytes: Uint8Array, extension = 'xlsx'): string {
    const path = this.newPath(extension)
    placeFile(path, bytes)
    return path
  }
  read(path: string): Buffer {
    const bytes = this.known.get(path) ?? (readFromMemory(path) as Buffer)
    this.known.set(path, bytes)
    return bytes
  }
  remove = () => rmSync(this.folder, { recursive: true, force: true })
}

export async function withEngine<T>(work: (engine: XlsxSidecarClient) => Promise<T>): Promise<T> {
  const engine = new XlsxSidecarClient(ENGINE_PATH)
  try {
    return await work(engine)
  } finally {
    engine.stop()
  }
}
