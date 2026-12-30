import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { ConsoleStdout, OpenFile, PreopenDirectory, WASI } from '@bjorn3/browser_wasi_shim'
import { EngineRequests, type EngineExports } from '../engine/requests'
import { Directory, File } from '../runtime/fs-tree'
import { Disk } from './disk'
import { toEngine, toWindows } from './windows-paths'

process.once('uncaughtException', (error) => {
  process.stderr.write(`${String(error)}\n`, () => process.exit(1))
})

const ON_WINDOWS = process.platform === 'win32'
let workbook = ''
const toHost = ON_WINDOWS ? (path: string) => toWindows(path, workbook) : (path: string) => path
const IN_MEMORY_TMPDIR = '/clara-office-engine-memory'
let module: WebAssembly.Module | null = null
function start(): EngineExports {
  module ??= new WebAssembly.Module(readFileSync(join(__dirname, 'xlsx-engine.wasm')))
  // The protocol owns standard output; the engine's libraries print notes to theirs.
  const notes = () => ConsoleStdout.lineBuffered((line) => process.stderr.write(`${line}\n`))
  const temporary = new PreopenDirectory(IN_MEMORY_TMPDIR, new Directory(new Map()).contents)
  const fds = [new OpenFile(new File([])), notes(), notes(), new Disk(toHost), temporary]
  const wasi = new WASI(['xlsx-engine'], [`TMPDIR=${IN_MEMORY_TMPDIR}`], fds, { debug: false })
  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi.wasiImport })
  wasi.initialize(instance as Parameters<WASI['initialize']>[0])
  return instance.exports as unknown as EngineExports
}

function startRequests(): Pick<EngineRequests, 'handle'> {
  try {
    return new EngineRequests(start)
  } catch (error) {
    const failure = {
      code: 'engine_not_started',
      message: `The workbook engine did not start: ${String(error)}`,
    }
    return {
      handle: (line) => {
        const { requestId } = JSON.parse(line) as { requestId: string }
        return JSON.stringify({ version: 1, requestId, ok: false, error: failure })
      },
    }
  }
}
const requests = startRequests()

function handleOnWindows(line: string): string {
  const request = JSON.parse(line) as { command: string; path?: string; targetPath?: string }
  if (request.path !== undefined) {
    workbook = request.path
    request.path = toEngine(request.path)
  }
  if (request.targetPath !== undefined) request.targetPath = toEngine(request.targetPath)
  const answer = requests.handle(JSON.stringify(request))
  if (request.command !== 'read_external_links') return answer
  return JSON.stringify(JSON.parse(answer), (key, value: unknown) =>
    key === 'source' && typeof value === 'string' ? toHost(value) : value,
  )
}

const handle = ON_WINDOWS ? handleOnWindows : (line: string) => requests.handle(line)
createInterface({ input: process.stdin }).on('line', (line) => {
  process.stdout.write(`${handle(line)}\n`)
})
