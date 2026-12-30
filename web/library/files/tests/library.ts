import { execFileSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deserialize, serialize } from 'node:v8'
import { strFromU8, unzipSync } from 'fflate'
import { inject } from 'vitest'
import type { EditAnswer, EditRequest, Limits } from '../contract'
import { install } from './node-26'

const { node, tarball, folder } = inject('library')
const ownFolder = mkdtempSync(join(folder, 'test-'))
const project = join(ownFolder, 'project')
mkdirSync(project)
install(node, tarball, project)
export const installed = join(project, 'node_modules/clara-office-files')

export const inRepo = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)))
export const sample = (name: string) => inRepo(`web/tests/samples/${name}`)

const programOfADeveloper = (entry: string, call: string) => `
import { readFileSync } from 'node:fs'
import { deserialize, serialize } from 'node:v8'
import * as library from '${entry}'
const { request, limits } = deserialize(readFileSync(0))
const outcome = await ${call}.then((answer) => ({ answer }), (error) => ({ error: String(error) }))
process.stdout.write(serialize(outcome))
`

export type Run = {
  request: EditRequest
  limits?: Limits
  entry?: string
  call?: string
  folder?: string
  flags?: string[]
  runtime?: string
  env?: Record<string, string>
}
export type Outcome = { answer?: EditAnswer; error?: string; stderr: string }

export function run({
  request,
  limits,
  entry = 'clara-office-files',
  call = 'library.edit(request, limits)',
  folder = project,
  flags = [],
  runtime = node,
  env = {},
}: Run): Promise<Outcome> {
  const args = [...flags, '--input-type=module', '--eval', programOfADeveloper(entry, call)]
  const child = spawn(runtime, args, { cwd: folder, env: { PATH: process.env.PATH, ...env } })
  const [out, err]: [Buffer[], Buffer[]] = [[], []]
  child.stdout.on('data', (data: Buffer) => out.push(data))
  child.stderr.on('data', (data: Buffer) => err.push(data))
  child.stdin.on('error', () => {})
  child.stdin.end(serialize({ request, limits }))
  return new Promise((resolve) =>
    child.on('close', () => {
      const stderr = Buffer.concat(err).toString()
      resolve({ ...(out.length ? deserialize(Buffer.concat(out)) : {}), stderr })
    }),
  )
}

export async function answerTo(options: Run): Promise<EditAnswer> {
  const { answer, error, stderr } = await run(options)
  if (!answer) throw new Error(error ?? stderr)
  return answer
}

export const edits = (source: Uint8Array, ...list: EditRequest['edits']) =>
  answerTo({ request: { source, edits: list } })

export function bytesOf(answer: EditAnswer): Uint8Array {
  if (answer.status !== 'done') throw new Error(JSON.stringify(answer))
  return answer.bytes
}

export const xmlOf = (deck: Uint8Array, part: string) => strFromU8(unzipSync(deck)[part]!)

/** GenOffice's presentation writer adds entries for folders; they hold nothing. */
export function changedParts(before: Uint8Array, after: Uint8Array): string[] {
  const [a, b] = [unzipSync(before), unzipSync(after)]
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((name) => !name.endsWith('/'))
    .filter((name) => !a[name] || !b[name] || !Buffer.from(a[name]).equals(b[name]))
    .sort()
}

export function copyOfPackageWith(files: Record<string, string>): string {
  const folder = mkdtempSync(join(ownFolder, 'variant-'))
  mkdirSync(join(folder, 'node_modules'))
  const copy = join(folder, 'node_modules/clara-office-files')
  cpSync(installed, copy, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(copy, name), text)
  return folder
}

export const editingProcesses = (): string[] =>
  execFileSync('ps', ['-A', '-ww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n')
    .filter((command) => command.includes('child.cjs') && command.includes(ownFolder))

export { node, ownFolder, project }
