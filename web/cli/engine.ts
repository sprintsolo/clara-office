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
const toHost = ON_WINDOWS ? toWindows : (path: string) => path
const IN_MEMORY_TMPDIR = '/clara-office-engine-memory'
const module = new WebAssembly.Module(readFileSync(join(__dirname, 'xlsx-engine.wasm')))
const requests = new EngineRequests(() => {
  // The protocol owns standard output; the engine's libraries print notes to theirs.
  const notes = () => ConsoleStdout.lineBuffered((line) => process.stderr.write(`${line}\n`))
  const temporary = new PreopenDirectory(IN_MEMORY_TMPDIR, new Directory(new Map()).contents)
  const fds = [new OpenFile(new File([])), notes(), notes(), new Disk(toHost), temporary]
  const wasi = new WASI(['xlsx-engine'], [`TMPDIR=${IN_MEMORY_TMPDIR}`], fds, { debug: false })
  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi.wasiImport })
  wasi.initialize(instance as Parameters<WASI['initialize']>[0])
  return instance.exports as unknown as EngineExports
})

const PATHS = ['path', 'targetPath']
function handleOnWindows(line: string): string {
  const request = JSON.parse(line) as Record<string, unknown>
  for (const name of PATHS)
    if (typeof request[name] === 'string') request[name] = toEngine(request[name])
  const answer = requests.handle(JSON.stringify(request))
  if (request.command !== 'read_external_links') return answer
  return JSON.stringify(JSON.parse(answer), (key, value: unknown) =>
    key === 'source' && typeof value === 'string' ? toWindows(value) : value,
  )
}

const handle = ON_WINDOWS ? handleOnWindows : (line: string) => requests.handle(line)
createInterface({ input: process.stdin }).on('line', (line) => {
  process.stdout.write(`${handle(line)}\n`)
})
