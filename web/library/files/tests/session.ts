import { fork } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll } from 'vitest'
import type {
  Capabilities,
  DeckContent,
  DocumentContent,
  Edit,
  EditAnswer,
  EditRequest,
  ReadAnswer,
  WorkbookContent,
} from '../contract'
import { copyOfPackageWith, installed, node } from './library'

const MAKES = { saved: /await editing\.save\(\)/g, joined: /await zipped\w*\(\w+\)/g }
const PROGRAM = `
const library = require('clara-office-files/in-process')
globalThis.made = async (what, bytes) => {
  const reply = new Promise((resolve) => process.once('message', resolve))
  process.send({ what, bytes })
  return (await reply).bytes
}
process.on('message', async ({ call, request }) => {
  if (call) process.send({ answer: await library[call](request) })
})
`

type Spoil = (bytes: Uint8Array) => Uint8Array
type Spoils = Partial<Record<'saved' | 'joined', Spoil>>

const notRead = (answer: ReadAnswer) =>
  new Error('reason' in answer ? answer.reason : `It is a ${answer.format} file.`)
export function deckIn(answer: ReadAnswer): DeckContent {
  if (answer.status === 'done' && answer.format === 'pptx') return answer.content
  throw notRead(answer)
}
export function documentIn(answer: ReadAnswer): DocumentContent {
  if (answer.status === 'done' && answer.format === 'docx') return answer.content
  throw notRead(answer)
}

export function workbookIn(answer: ReadAnswer): WorkbookContent {
  if (answer.status === 'done' && answer.format === 'xlsx') return answer.content
  throw notRead(answer)
}

export function openSession() {
  const bundle = readFileSync(join(installed, 'in-process.cjs'), 'utf8')
  const seen = Object.entries(MAKES).reduce((program, [what, act]) => {
    if (program.match(act)?.length !== 1)
      throw new Error(`The place where a file is ${what} was not found.`)
    return program.replace(act, (found) => `await globalThis.made('${what}', ${found})`)
  }, bundle)
  const folder = copyOfPackageWith({ 'in-process.cjs': seen })
  const program = join(folder, 'session.cjs')
  writeFileSync(program, PROGRAM)
  const child = fork(program, {
    execPath: node,
    execArgv: ['--max-old-space-size=1024'],
    serialization: 'advanced',
  })
  afterAll(async () => {
    child.kill()
    await once(child, 'close')
  })

  const ask = async <T>(call: string, request?: object, spoils: Spoils = {}) => {
    child.send({ call, request })
    for (;;) {
      type Message = { what?: keyof Spoils; bytes?: Uint8Array; answer?: T }
      const [{ what, bytes, answer }] = (await once(child, 'message')) as [Message]
      if (!what) return answer as T
      child.send({ bytes: spoils[what] ? spoils[what](bytes!) : bytes })
    }
  }
  return {
    edit: (
      source: Uint8Array,
      edits: readonly Edit[],
      spoils: Spoil | Spoils = {},
      more?: Pick<EditRequest, 'allowStaleFormulas'>,
    ) =>
      ask<EditAnswer>(
        'edit',
        { source, edits, ...more },
        typeof spoils === 'function' ? { saved: spoils } : spoils,
      ),
    read: (source: Uint8Array) => ask<ReadAnswer>('read', { source }),
    capabilities: () => ask<Capabilities>('capabilities'),
  }
}
