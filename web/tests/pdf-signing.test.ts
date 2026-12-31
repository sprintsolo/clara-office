import { beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import type { ToPage, ToWorker } from '../runtime/protocol'
import { certificateFile, issue, PASSWORD, PERSON, type Identity } from './certificates'
import { contract } from './signed-pdfs'

const NAME = 'contract.pdf'
type Asked = Extract<ToPage, { type: 'ask' }>
type Saved = Extract<ToPage, { type: 'saved' }>

let alice: Identity
let pdf: Uint8Array
beforeAll(async () => {
  alice = issue('Alice Example', null, PERSON)
  pdf = await contract()
})

let listeners: Array<(event: MessageEvent<ToWorker>) => void>
let answers: { open: () => string[]; save: () => string; store: () => Promise<unknown> }
let told: string[]
let stored: Array<{ name: string; kind: string }>
let results: Map<number, Extract<ToPage, { type: 'result' }>>
let picked: number

const send = (data: ToWorker) => {
  for (const listener of listeners) listener({ data } as MessageEvent<ToWorker>)
}
const ask = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
  const id = Math.random()
  send({ type: 'invoke', id, channel, args })
  await vi.waitFor(() => expect(results.has(id)).toBe(true), { timeout: 20_000 })
  const { value, error } = results.get(id)!
  if (error !== undefined) throw new Error(error)
  return value as T
}
function answer({ id, what, options }: Asked): void {
  const { message = '', detail = '' } = options as { message?: string; detail?: string }
  if (what === 'message') told.push(`${message}. ${detail}`)
  const filePaths = what === 'open' ? answers.open() : []
  const value =
    what === 'open'
      ? { canceled: filePaths.length === 0, filePaths }
      : what === 'save'
        ? { canceled: false, filePath: `/work/${answers.save()}` }
        : { response: 0, checkboxChecked: false }
  send({ type: 'answer', id, value })
}
async function store(saved: Saved): Promise<void> {
  if ('kind' in saved) stored.push({ name: saved.name, kind: saved.kind })
  send({ type: 'answer', id: saved.id, value: await answers.store() })
}
const chosen = (name: string, bytes: Uint8Array): string[] => {
  const path = `/work/${++picked}/${name}`
  send({ type: 'file', path, file: bytes as unknown as File })
  return [path]
}

async function openPdf(bytes: Uint8Array): Promise<void> {
  const isOpen = new Promise<void>((resolve, reject) => {
    Object.assign(globalThis, {
      FileReaderSync: class {
        readAsArrayBuffer = (file: unknown) => new Uint8Array(file as Uint8Array).buffer
      },
      self: {
        name: 'pdf en',
        addEventListener: (_type: string, listener: (typeof listeners)[number]) =>
          void listeners.push(listener),
        postMessage: (message: ToPage) => {
          if (message.type === 'opened') resolve()
          if (message.type === 'failed') reject(new Error(message.message))
          if (message.type === 'ask') queueMicrotask(() => answer(message))
          if (message.type === 'saved') void store(message)
          if (message.type === 'result') results.set(message.id, message)
        },
      },
    })
  })
  await import('../apps/pdf.worker')
  send({
    type: 'open',
    name: NAME,
    bytes: new Uint8Array(bytes).buffer as ArrayBuffer,
    language: 'en',
    embedded: true,
  })
  await isOpen
}
async function filesInWork(): Promise<string[]> {
  const { readdirSync, statSync } = await import('../runtime/node/fs')
  const under = (folder: string): string[] =>
    (readdirSync(folder) as string[]).flatMap((name) => {
      const path = `${folder}/${name}`
      return statSync(path)!.isDirectory() ? under(path) : [path]
    })
  return under('/work')
}

const pick = () => ask<{ certId: string } | null>(PDF_CHANNELS.pickCertificate)
const closeDialog = (certId: string) =>
  send({ type: 'send', channel: PDF_CHANNELS.releaseCertificate, args: [certId] })
const sign = (certId: string) =>
  ask(PDF_CHANNELS.signWithCertificate, { path: `/work/${NAME}`, certId, password: PASSWORD })

beforeEach(() => {
  vi.resetModules()
  vi.doMock('node:fs', () => import('../runtime/pdf-node/fs'))
  vi.doMock('node:fs/promises', async () => (await import('../runtime/node/fs')).promises)
  vi.doMock('electron', () => import('../runtime/electron-main'))
  ;[listeners, told, stored, results, picked] = [[], [], [], new Map(), 0]
  answers = {
    open: () => chosen('alice.p12', certificateFile(alice)),
    save: () => 'signed.pdf',
    store: async () => ({}),
  }
})

test('a certificate file is gone when its dialog closes', async () => {
  await openPdf(pdf)
  const { certId } = (await pick())!
  expect(await filesInWork()).toEqual(['/work/contract.pdf', '/work/1/alice.p12'])
  closeDialog(certId)
  expect(await filesInWork()).toEqual(['/work/contract.pdf'])
})

test('a certificate file is gone when another one is chosen', async () => {
  await openPdf(pdf)
  await pick()
  const second = (await pick())!
  expect(await filesInWork()).toEqual(['/work/contract.pdf', '/work/2/alice.p12'])
  answers.open = () => []
  expect(await pick()).toBeNull()
  expect(await sign(second.certId)).toMatchObject({ ok: true })
})

test('after signing, the certificate goes and the signed copy stays, whatever their names are', async () => {
  answers.open = () => chosen('signed.pdf', certificateFile(alice))
  await openPdf(pdf)
  const { certId } = (await pick())!
  expect(await sign(certId)).toEqual({ ok: true, path: '/work/signed.pdf' })
  closeDialog(certId)
  expect(await filesInWork()).toEqual(['/work/contract.pdf', '/work/signed.pdf'])
  expect(stored).toEqual([{ name: 'signed.pdf', kind: 'document' }])
})

test('a file that is exported while the copy is being signed is no document', async () => {
  await openPdf(pdf)
  const { certId } = (await pick())!
  let finish = () => {}
  answers.store = () => new Promise((resolve) => (finish = () => resolve({})))
  const signing = sign(certId)
  await vi.waitFor(() => expect(stored).toHaveLength(1), { timeout: 20_000 })
  answers = { ...answers, save: () => 'notes.txt', store: async () => ({}) }
  await ask(PDF_CHANNELS.exportAttachment, `/work/${NAME}`, 'notes.txt', 'bm90ZXM=')
  finish()
  expect(await signing).toMatchObject({ ok: true })
  expect(stored).toEqual([
    { name: 'signed.pdf', kind: 'document' },
    { name: 'notes.txt', kind: 'export' },
  ])
})

test('a PDF that begins behind other bytes is refused before a certificate is chosen', async () => {
  await openPdf(Buffer.concat([Buffer.from('\r\n'), pdf]))
  expect(await pick()).toBeNull()
  expect(told).toEqual([expect.stringContaining('other data before the beginning of the PDF')])
  expect(await filesInWork()).toEqual(['/work/contract.pdf'])
})
