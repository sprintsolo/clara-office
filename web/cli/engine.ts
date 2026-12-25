/** The workbook engine as a process of its own: what the xlsx-sidecar program is on the desktop. */
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { WASI } from 'node:wasi'
import { EngineRequests, type EngineExports } from '../engine/requests'

// An error thrown while a line is handled ends the process; GenOffice's client reports what it wrote here.
process.once('uncaughtException', (error) => {
  process.stderr.write(`${String(error)}\n`, () => process.exit(1))
})

const module = new WebAssembly.Module(readFileSync(join(__dirname, 'xlsx-engine.wasm')))
const requests = new EngineRequests(() => {
  const wasi = new WASI({
    version: 'preview1',
    env: { TMPDIR: tmpdir() },
    preopens: { '/': '/' },
    // The protocol owns standard output; the engine's libraries print notes to theirs.
    stdout: process.stderr.fd,
  })
  const instance = new WebAssembly.Instance(module, wasi.getImportObject() as WebAssembly.Imports)
  wasi.initialize(instance)
  return instance.exports as unknown as EngineExports
})
createInterface({ input: process.stdin }).on('line', (line) => {
  process.stdout.write(`${requests.handle(line)}\n`)
})
