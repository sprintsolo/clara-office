#!/usr/bin/env node
/**
 * Measures the two packages for Node.js on files that it makes itself: the time of a call, and the
 * most memory of all the processes that the call starts, counted as the packages count it for
 * "memoryMb". Needs Node.js 26, and `npm run build:library` first.
 *
 *   node scripts/measure-library.mjs [--runs 5] [--only <part of a name>]... [--chromium <path>]
 *     [--files <folder>]... [--render <folder>]... [--memory <MB>] [--time <ms>] [--json <file>]
 *
 * Without "--chromium", only what needs none is rendered: a PDF.
 *
 * With two folders, of a package before a change and after it, the runs of the two take turns.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { freemem, loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { MEASURED } from './library-samples.mjs'

const LOOK_EVERY_MS = 50
const ours = (path) => fileURLToPath(new URL(path, import.meta.url))
const run = promisify(execFile)

const { values: options } = parseArgs({
  options: {
    runs: { type: 'string', default: '5' },
    only: { type: 'string', multiple: true, default: [''] },
    chromium: { type: 'string' },
    files: { type: 'string', multiple: true, default: [ours('../library/files/dist')] },
    render: { type: 'string', multiple: true, default: [ours('../library/render/dist')] },
    memory: { type: 'string' },
    time: { type: 'string' },
    json: { type: 'string' },
  },
})
const packageAt = (folder) => createRequire(import.meta.url)(join(resolve(folder), 'index.cjs'))
const limits = {
  ...(options.memory && { memoryMb: Number(options.memory) }),
  ...(options.time && { timeMs: Number(options.time) }),
}

const secondsIn = (time) => time.split(/[:-]/).reduce((sum, part) => sum * 60 + Number(part), 0)

/** The processes below this one: their memory together, and the processor time of each so far. */
async function look(processorTime) {
  const looking = run('ps', ['-A', '-o', 'pid=,ppid=,rss=,time='])
  const { stdout } = await looking
  const below = new Set([process.pid])
  const all = stdout
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .map(([pid, parent, kilobytes, time]) => ({ pid: +pid, parent: +parent, kilobytes, time }))
    .filter(({ pid }) => pid !== looking.child.pid)
  for (let before = 0; before !== below.size;) {
    before = below.size
    for (const { pid, parent } of all) if (below.has(parent)) below.add(pid)
  }
  below.delete(process.pid)
  const members = all.filter(({ pid }) => below.has(pid))
  for (const { pid, time } of members)
    processorTime.set(pid, Math.max(processorTime.get(pid) ?? 0, secondsIn(time)))
  return members.reduce((sum, { kilobytes }) => sum + Number(kilobytes), 0) / 1024
}

async function measured(call) {
  const processorTime = new Map()
  let [mostMb, isRunning] = [0, true]
  const watching = (async () => {
    while (isRunning) {
      mostMb = Math.max(mostMb, await look(processorTime))
      await sleep(LOOK_EVERY_MS)
    }
  })()
  const start = performance.now()
  const answer = await call()
  const seconds = (performance.now() - start) / 1000
  isRunning = false
  await watching
  return {
    answer,
    seconds,
    mostMb,
    processor: [...processorTime.values()].reduce((a, b) => a + b, 0),
  }
}

const resultOf = ({ status, limit, reason, bytes, files, content }) =>
  status !== 'done'
    ? { status: limit ? `${status}: ${limit}` : status, reason }
    : {
        status,
        sha256: createHash('sha256')
          .update(
            bytes ??
              (content ? serialize(content) : Buffer.concat(files.map((file) => file.bytes))),
          )
          .digest('hex')
          .slice(0, 16),
      }
const middleOf = (numbers) => numbers.toSorted((a, b) => a - b)[numbers.length >> 1]
const range = (numbers, digits) => {
  const [least, middle, most] = [Math.min(...numbers), middleOf(numbers), Math.max(...numbers)]
  return `${middle.toFixed(digits)} (${least.toFixed(digits)}-${most.toFixed(digits)})`
}

const chosen = MEASURED.filter(
  ({ name, as }) =>
    options.only.some((part) => name.includes(part)) &&
    (!as || name.startsWith('PDF') || options.chromium !== undefined),
)
/** Not kept in this process, which would leave less memory for what is measured. */
const folder = mkdtempSync(join(tmpdir(), 'measure-library-'))
process.on('exit', () => rmSync(folder, { recursive: true }))
const cases = chosen.flatMap(({ name, make, edits, as }, at) => {
  const path = join(folder, String(at))
  const source = make()
  writeFileSync(path, serialize({ source, edits: edits?.() }))
  return options[as ? 'render' : 'files'].map((from) => ({
    name,
    as,
    from,
    path,
    size: source.length,
    runs: [],
  }))
})
for (let round = 0; round < Number(options.runs); round++)
  for (const { name, as, from, path, size, runs } of cases) {
    const { source, edits } = deserialize(readFileSync(path))
    const before = { load: loadavg()[0], freeMb: freemem() / 2 ** 20 }
    const { edit, read, render } = packageAt(from)
    const call = as
      ? () => render({ source, as }, { ...limits, chromium: options.chromium })
      : () => (edits ? edit({ source, edits }, limits) : read({ source }, limits))
    const { answer, ...numbers } = await measured(call)
    const found = { name, from, bytes: size, ...before, ...numbers, ...resultOf(answer) }
    runs.push(found)
    if (options.json) appendFileSync(options.json, `${JSON.stringify(found)}\n`)
  }

console.log('| File | Size | Seconds | Processor, seconds | Most memory, MB | Answer |')
console.log('| --- | --- | --- | --- | --- | --- |')
for (const { name, from, size: bytes, runs } of cases) {
  const all = (key) => runs.map((each) => each[key])
  const answers = [...new Set(all('status'))].join(', ')
  const size = `${(bytes / 1e6).toFixed(2)} MB`
  const what = cases.some((each) => each.name === name && each.from !== from)
    ? `${name} (${from})`
    : name
  console.log(
    `| ${what} | ${size} | ${range(all('seconds'), 1)} | ${range(all('processor'), 1)} | ${range(all('mostMb'), 0)} | ${answers} |`,
  )
}
