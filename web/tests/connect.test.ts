import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { connect as connectSocket, createServer, Server, type AddressInfo } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { MOST_CONNECTIONS, MOST_HANDSHAKES, openDoor, type Door } from '../cli/door'
import {
  connectAgent,
  connectionState,
  endConnection,
  offerDocument,
} from '../runtime/agent-connection'
import {
  formatCode,
  isProof,
  newNonce,
  newSecret,
  parseChallenge,
  parseCode,
  parseWelcome,
  prove,
  PROTOCOL_VERSION,
  type ConnectionCode,
  type Description,
} from '../runtime/agent-protocol'
import { ON_WINDOWS, placesOf, putPackage } from './cli-package'

const SITE = 'https://office.example.com'
const root = realpathSync(mkdtempSync(join(tmpdir(), 'clara-office-connect-test-')))
const bundle = join(root, 'package')
const home = join(root, 'home')
const temporary = join(root, 'tmp')

type Input = Record<string, unknown>
type Asked = { type: string; id: number; name?: string; input?: unknown }

const isListening = (port: number, host = '127.0.0.1') =>
  new Promise<boolean>((resolve) => {
    const socket = connectSocket({ port, host, timeout: 2_000 })
    const answer = (listens: boolean) => () => {
      socket.destroy()
      resolve(listens)
    }
    socket.once('connect', answer(true)).once('error', answer(false)).once('timeout', answer(false))
  })

const peers: WebSocket[] = []
afterEach(() => {
  for (const peer of peers.splice(0)) peer.terminate()
})
interface Dial {
  origin?: string | null
  host?: string
  address?: string
}
function dial(port: number, { origin = SITE, host, address = '127.0.0.1' }: Dial = {}): WebSocket {
  const peer = new WebSocket(`ws://${address}:${port}`, {
    ...(origin === null ? {} : { origin }),
    ...(host ? { headers: { Host: host } } : {}),
  })
  peer.on('error', () => {})
  peers.push(peer)
  return peer
}
const nextMessage = (peer: WebSocket) =>
  new Promise<string | null>((resolve) => {
    peer.once('message', (data: Buffer) => resolve(data.toString()))
    peer.once('close', () => resolve(null))
  })
const untilClosed = (peer: WebSocket) =>
  peer.readyState === peer.CLOSED ? Promise.resolve() : once(peer, 'close')

interface Attempt extends Dial {
  version?: number
}
async function attempt(
  { port, secret }: ConnectionCode,
  { version = PROTOCOL_VERSION, ...from }: Attempt = {},
): Promise<WebSocket | null> {
  const peer = dial(port, from)
  const challenge = parseChallenge(await nextMessage(peer))
  if (!challenge) return null
  const handshake = { secret, doorNonce: challenge.nonce, pageNonce: newNonce() }
  const answer = nextMessage(peer)
  const proof = await prove('page', handshake)
  peer.send(JSON.stringify({ type: 'proof', version, nonce: handshake.pageNonce, proof }))
  const welcome = parseWelcome(await answer)
  if (!welcome) return null
  expect(await isProof(welcome.proof, 'agent', handshake)).toBe(true)
  return peer
}

describe('a door', () => {
  const doors: Door[] = []
  afterEach(() => doors.splice(0).forEach((door) => door.close()))
  async function open(times: { opensForMs?: number; handshakeMs?: number } = {}) {
    const documents: WebSocket[] = []
    const door = await openDoor({
      site: SITE,
      onDocument: (document) => void documents.push(document as unknown as WebSocket),
      ...times,
    })
    doors.push(door)
    return { documents, code: parseCode(door.code)!, door }
  }

  test('lets in the page of the site with the code, and stops listening', async () => {
    const { documents, code } = await open()
    expect(await isListening(code.port)).toBe(true)
    const peer = await attempt(code)
    expect(peer).not.toBeNull()
    expect(documents).toHaveLength(1)
    expect(await isListening(code.port)).toBe(false)
    expect(peer!.readyState).toBe(peer!.OPEN)
    const heard = nextMessage(peer!)
    documents[0]!.send('still here')
    expect(await heard).toBe('still here')
  })

  const anotherSecret = (code: ConnectionCode) => ({
    ...code,
    secret: (code.secret[0] === '0' ? '1' : '0') + code.secret.slice(1),
  })
  test.each<[string, (code: ConnectionCode) => Promise<WebSocket | null>]>([
    ['a secret with one other letter', (code) => attempt(anotherSecret(code))],
    ['another site', (code) => attempt(code, { origin: 'https://example.com' })],
    ['the site over http', (code) => attempt(code, { origin: SITE.replace('https', 'http') })],
    ['a sandboxed page', (code) => attempt(code, { origin: 'null' })],
    ['a program that names no site', (code) => attempt(code, { origin: null })],
    ['another host name', (code) => attempt(code, { host: `localhost:${code.port}` })],
    ['a host name without the port', (code) => attempt(code, { host: '127.0.0.1' })],
    ['a later version', (code) => attempt(code, { version: PROTOCOL_VERSION + 1 })],
  ])('refuses %s, and the code still works for the right page', async (_who, come) => {
    const { documents, code } = await open()
    expect(await come(code)).toBeNull()
    expect(documents).toEqual([])
    expect(await attempt(code)).not.toBeNull()
    expect(documents).toHaveLength(1)
  })

  test('refuses other sites before there is a WebSocket', async () => {
    const { code } = await open()
    for (const from of [{ origin: 'https://example.com' }, { origin: null }, { host: 'x' }]) {
      const peer = dial(code.port, from)
      const [, response] = (await once(peer, 'unexpected-response')) as [
        unknown,
        { statusCode: number },
      ]
      expect(response.statusCode).toBe(403)
    }
  })

  test('tells a plain request nothing, not even to its own site', async () => {
    const { code } = await open()
    const response = await fetch(`http://127.0.0.1:${code.port}`, { headers: { Origin: SITE } })
    expect(response.status).toBe(403)
    expect(await response.text()).toBe('')
    expect(response.headers.has('access-control-allow-origin')).toBe(false)
  })

  test.each([
    ['text that is no JSON', 'hello'],
    ['JSON that is no object', 'null'],
    ['another message', JSON.stringify({ type: 'answer', id: 1, value: 1 })],
    ['a proof without a nonce', JSON.stringify({ type: 'proof', version: 1, proof: '0' })],
    [
      'an empty proof',
      JSON.stringify({ type: 'proof', version: 1, nonce: '0'.repeat(32), proof: '' }),
    ],
  ])('hangs up on %s', async (_what, message) => {
    const { documents, code } = await open()
    const peer = dial(code.port)
    await nextMessage(peer)
    peer.send(message)
    await untilClosed(peer)
    expect(documents).toEqual([])
    expect(await attempt(code)).not.toBeNull()
  })

  test('hangs up on a right proof in too large a message', async () => {
    const { documents, code } = await open()
    const peer = dial(code.port)
    const challenge = parseChallenge(await nextMessage(peer))!
    const handshake = { ...code, doorNonce: challenge.nonce, pageNonce: newNonce() }
    const proof = await prove('page', handshake)
    const { pageNonce: nonce } = handshake
    const message = { type: 'proof', version: PROTOCOL_VERSION, nonce, proof }
    peer.send(JSON.stringify({ ...message, padding: 'x'.repeat(5_000) }))
    await untilClosed(peer)
    expect(documents).toEqual([])
    expect(await attempt(code)).not.toBeNull()
  })

  test('a code works once', async () => {
    const { documents, code } = await open()
    expect(await attempt(code)).not.toBeNull()
    expect(await attempt(code)).toBeNull()
    expect(documents).toHaveLength(1)
  })

  test('of many pages with one code at the same time one gets in', async () => {
    const { documents, code } = await open()
    const all = await Promise.all(Array.from({ length: 8 }, () => attempt(code)))
    expect(all.filter((peer) => peer !== null)).toHaveLength(1)
    expect(documents).toHaveLength(1)
  })

  test('hangs up on a page that proves nothing in time', async () => {
    const { documents, code } = await open({ handshakeMs: 50 })
    const peer = dial(code.port)
    expect(await nextMessage(peer)).toContain('challenge')
    await untilClosed(peer)
    expect(documents).toEqual([])
    expect(await isListening(code.port)).toBe(true)
  })

  test('turns away a page while too many others prove nothing, and takes it afterwards', async () => {
    const { documents, code } = await open()
    const silent = Array.from({ length: MOST_HANDSHAKES }, () => dial(code.port))
    for (const challenge of await Promise.all(silent.map(nextMessage)))
      expect(challenge).toContain('challenge')
    const [, response] = (await once(dial(code.port), 'unexpected-response')) as [
      unknown,
      { statusCode: number },
    ]
    expect(response.statusCode).toBe(503)
    expect(documents).toEqual([])
    silent[0]!.terminate()
    await vi.waitFor(async () => expect(await attempt(code)).not.toBeNull())
    expect(documents).toHaveLength(1)
  })

  test('holds no more connections than its limit', async () => {
    const { code } = await open()
    const connectTo = async () => {
      const socket = connectSocket({ port: code.port, host: '127.0.0.1' }).on('error', () => {})
      await once(socket, 'connect')
      return socket
    }
    const held = await Promise.all(Array.from({ length: MOST_CONNECTIONS }, connectTo))
    const oneMore = await connectTo()
    await once(oneMore, 'close')
    expect(held.filter((socket) => socket.destroyed)).toEqual([])
    for (const socket of held) socket.destroy()
    await vi.waitFor(async () => expect(await attempt(code)).not.toBeNull())
  })

  test('closes when its server fails, and leaves the documents that came in through others', async () => {
    const listen = vi.spyOn(Server.prototype, 'listen')
    const { code: used, documents } = await open()
    const page = (await attempt(used))!
    const { code } = await open()
    const server = listen.mock.contexts.at(-1) as Server
    listen.mockRestore()
    server.emit('error', new Error('too many open files'))
    await vi.waitFor(async () => expect(await isListening(code.port)).toBe(false))
    const heard = nextMessage(page)
    documents[0]!.send('still here')
    expect(await heard).toBe('still here')
  })

  test('is gone when its time is over, with the page that was about to come in', async () => {
    const shorterThanAHandshakeMs = 5_000
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { documents, code } = await open({ opensForMs: shorterThanAHandshakeMs })
    const peer = dial(code.port)
    try {
      expect(await nextMessage(peer)).toContain('challenge')
      vi.advanceTimersByTime(shorterThanAHandshakeMs - 1)
      expect(await isListening(code.port)).toBe(true)
      vi.advanceTimersByTime(1)
    } finally {
      vi.useRealTimers()
    }
    await untilClosed(peer)
    expect(await isListening(code.port)).toBe(false)
    expect(await attempt(code)).toBeNull()
    expect(documents).toEqual([])
  })

  test('stays open for ten minutes and no longer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { code } = await open()
      vi.advanceTimersByTime(599_000)
      vi.useRealTimers()
      expect(await isListening(code.port)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { code } = await open().finally(() => {
      vi.advanceTimersByTime(601_000)
      vi.useRealTimers()
    })
    expect(await isListening(code.port)).toBe(false)
  })

  const outward = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .find(({ family, internal }) => family === 'IPv4' && !internal)
  test.skipIf(!outward)('cannot be reached through another address of this computer', async () => {
    const { code } = await open()
    expect(await isListening(code.port, outward!.address)).toBe(false)
    expect(await isListening(code.port)).toBe(true)
  })
})

test('a code is read as people paste it, and nothing else is a code', () => {
  const code = { port: 50123, secret: 'abcdefghjkmnpqrstvwx' }
  expect(formatCode(code)).toBe('50123-abcd-efgh-jkmn-pqrs-tvwx')
  expect(parseCode('  50123-ABCD-efgh-jkmn-pqrs-tvwx\n')).toEqual(code)
  for (const text of [
    '',
    '50123',
    '50123-abcd-efgh-jkmn-pqrs',
    '50123-abcd-efgh-jkmn-pqrs-tvwx-yz01',
    '0-abcd-efgh-jkmn-pqrs-tvwx',
    '70000-abcd-efgh-jkmn-pqrs-tvwx',
    '50123-abcd-efgh-jkmn-pqrs-tvwl',
    'x50123-abcd-efgh-jkmn-pqrs-tvwx',
    '1@example.com:80-abcd-efgh-jkmn-pqrs-tvwx',
  ])
    expect(parseCode(text), text).toBeNull()
  expect(new Set(Array.from({ length: 100 }, newSecret)).size).toBe(100)
})

describe('the page', () => {
  const asked: string[] = []
  const allowed: boolean[] = []
  beforeEach(() =>
    offerDocument({
      allow: async (isAllowed) => void allowed.push(isAllowed),
      async run(name) {
        asked.push(name)
        return 'the text of the document'
      },
      async describe() {
        asked.push('describe')
        return { editor: 'word', name: 'secret.docx', visible: true }
      },
    }),
  )
  afterEach(() => {
    endConnection()
    asked.length = 0
    allowed.length = 0
  })

  async function impostor(answer: (heard: string, doorNonce: string) => Promise<object> | object) {
    const heard: string[] = []
    let read = 0
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
    await once(server, 'listening')
    server.on('connection', (peer: WebSocket) => {
      const nonce = newNonce()
      peer.on('pong', () => read++)
      peer.send(JSON.stringify({ type: 'challenge', version: PROTOCOL_VERSION, nonce }))
      peer.on('message', (data: Buffer) => heard.push(data.toString()))
      peer.once('message', async (data: Buffer) => {
        peer.send(JSON.stringify(await answer(data.toString(), nonce)))
        peer.send(JSON.stringify({ type: 'describe', id: 1 }))
        peer.send(JSON.stringify({ type: 'command', id: 2, name: 'read_document', input: {} }))
        peer.ping()
      })
    })
    const { port } = server.address() as AddressInfo
    return { port, heard, readByPages: () => read, close: () => server.close() }
  }

  test.each<[string, (heard: string, doorNonce: string) => Promise<object> | object]>([
    ['no proof', () => ({ type: 'welcome' })],
    ['a made-up proof', () => ({ type: 'welcome', proof: '0'.repeat(64) })],
    [
      "the page's own proof",
      (heard) => ({ type: 'welcome', proof: (JSON.parse(heard) as { proof: string }).proof }),
    ],
    [
      'a proof with another secret',
      async (heard, doorNonce) => ({
        type: 'welcome',
        proof: await prove('agent', {
          secret: newSecret(),
          doorNonce,
          pageNonce: (JSON.parse(heard) as { nonce: string }).nonce,
        }),
      }),
    ],
  ])('refuses an agent with %s and tells it nothing', async (_what, answer) => {
    const secret = newSecret()
    const other = await impostor(answer)
    expect(await connectAgent({ port: other.port, secret })).toBe('no-agent')
    expect(connectionState()).toBe('off')
    expect(asked).toEqual([])
    expect(allowed).not.toContain(true)
    expect(other.heard).toHaveLength(1)
    expect(Object.keys(JSON.parse(other.heard[0]!) as object).sort()).toEqual([
      'nonce',
      'proof',
      'type',
      'version',
    ])
    expect(other.heard[0]).not.toContain(secret)
    other.close()
  })

  test('says so when the command has another version', async () => {
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
    await once(server, 'listening')
    const heard: string[] = []
    const pageLeft = new Promise<void>((resolve) =>
      server.on('connection', (peer: WebSocket) => {
        peer.on('message', (data: Buffer) => heard.push(data.toString()))
        peer.on('close', () => resolve())
        peer.send(JSON.stringify({ type: 'challenge', version: 2, nonce: newNonce() }))
      }),
    )
    const { port } = server.address() as AddressInfo
    expect(await connectAgent({ port, secret: newSecret() })).toBe('other-version')
    await pageLeft
    expect(heard).toEqual([])
    server.close()
  })

  test('asks for a permission only when the one before was taken back', async () => {
    const secret = newSecret()
    const order: string[] = []
    let answerWithdrawal: (() => void) | undefined
    offerDocument({
      async allow(isAllowed) {
        order.push(isAllowed ? 'allow' : 'take back')
        if (isAllowed || answerWithdrawal) return
        await new Promise<void>((resolve) => (answerWithdrawal = resolve))
        order.push('taken back')
      },
      run: async () => null,
      describe: async () => ({ editor: 'word', name: null, visible: true }),
    })
    const other = await impostor(async (heard, doorNonce) => {
      const { nonce: pageNonce } = JSON.parse(heard) as { nonce: string }
      return { type: 'welcome', proof: await prove('agent', { secret, doorNonce, pageNonce }) }
    })
    const code = { port: other.port, secret }
    expect(await connectAgent(code)).toBe('connected')
    endConnection()
    const again = connectAgent(code)
    await vi.waitFor(() => expect(other.readByPages()).toBe(2))
    answerWithdrawal!()
    expect(await again).toBe('connected')
    expect(order).toEqual(['allow', 'take back', 'taken back', 'allow'])
    other.close()
  })

  test('lets the person take back an attempt that nothing answers', async () => {
    const silent = createServer(() => {}).listen(0, '127.0.0.1')
    await once(silent, 'listening')
    const { port } = silent.address() as AddressInfo
    const outcome = connectAgent({ port, secret: newSecret() })
    expect(connectionState()).toBe('connecting')
    endConnection()
    expect(await outcome).toBe('canceled')
    expect(connectionState()).toBe('off')
    silent.close()
  })
})

describe('the command', () => {
  let client: Client
  const complaints: string[] = []

  async function start(address = `${SITE}/docs.html?lang=ko`): Promise<Client> {
    const started = new Client({ name: 'test', version: '1' })
    started.onerror = (error) => complaints.push(String(error))
    await started.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(bundle, 'clara-office.cjs'), 'connect', address],
        cwd: root,
        env: placesOf(home, temporary),
      }),
    )
    return started
  }
  async function call(name: string, input: Input = {}, by = client) {
    const { content, isError } = (await by.callTool({ name, arguments: input })) as CallToolResult
    const [first] = content
    return { failed: isError === true, words: first?.type === 'text' ? first.text : '' }
  }
  async function getCode(by = client): Promise<ConnectionCode> {
    const { words } = await call('get_connection_code', {}, by)
    return parseCode(/\d+(?:-[a-z0-9]{4}){5}/.exec(words)![0])!
  }
  const list = async () =>
    JSON.parse((await call('list_open_documents')).words) as ({ document: string } & Description)[]

  async function openPage(
    description: Description,
    run: (asked: Asked) => object | null = ({ name, input }) => ({ value: { name, input } }),
  ) {
    const page = (await attempt(await getCode()))!
    page.on('message', (data: Buffer) => {
      const asked = JSON.parse(data.toString()) as Asked
      const answer = asked.type === 'describe' ? { value: description } : run(asked)
      if (answer) page.send(JSON.stringify({ type: 'answer', id: asked.id, ...answer }))
    })
    const { document } = (await list()).at(-1)!
    return { page, document }
  }
  const REPORT: Description = { editor: 'word', name: 'report.docx', visible: true }

  beforeAll(async () => {
    for (const folder of [home, temporary]) mkdirSync(folder)
    putPackage(bundle)
    client = await start()
  })
  afterAll(async () => {
    await client.close()
    expect(complaints).toEqual([])
    rmSync(root, { recursive: true })
  })

  test.skipIf(ON_WINDOWS)('listens only while a code is waiting', async () => {
    const fresh = await start()
    const { pid } = fresh.transport as StdioClientTransport
    const ports = () => {
      try {
        const all = execFileSync('lsof', ['-nP', '-a', '-p', String(pid), '-iTCP', '-sTCP:LISTEN'])
        return all.toString().trim().split('\n').slice(1)
      } catch (error) {
        expect((error as { status: number }).status).toBe(1)
        return []
      }
    }
    await fresh.listTools()
    await call('list_open_documents', {}, fresh)
    expect(ports()).toEqual([])
    const code = await getCode(fresh)
    expect(ports()).toEqual([expect.stringContaining(`127.0.0.1:${code.port} (LISTEN)`)])
    const page = await attempt(code)
    expect(page).not.toBeNull()
    expect(ports()).toEqual([])
    await fresh.close()
    await untilClosed(page!)
  })

  test('takes the origin of the address it was given for the site', async () => {
    const page = await attempt(await getCode())
    expect(page).not.toBeNull()
    expect(await attempt(await getCode(), { origin: `${SITE}:8443` })).toBeNull()
  })

  test.each([
    'http://office.example.com',
    'http://192.168.0.7:8080',
    'http://localhost.example.com',
  ])('refuses %s, which a browser does not trust', (address) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [join(bundle, 'clara-office.cjs'), 'connect', address],
      { cwd: root, env: placesOf(home, temporary), encoding: 'utf8', input: '' },
    )
    expect(status).toBe(1)
    expect(stdout + stderr).toContain('needs https')
  })

  test.each([
    'http://localhost:5259',
    'http://office.localhost',
    'http://127.0.0.1:80',
    'http://[::1]:8080',
  ])('takes %s, which is on this computer', async (address) => {
    const local = await start(address)
    const { origin } = new URL(address)
    expect(await attempt(await getCode(local), { origin })).not.toBeNull()
    await local.close()
  })

  test('outlives callers from elsewhere that break off, and the code still works', async () => {
    const code = await getCode()
    for (let caller = 0; caller < 300; caller++) {
      const socket = connectSocket({ port: code.port, host: '127.0.0.1' }).on('error', () => {})
      const request = [
        'GET / HTTP/1.1',
        `Host: 127.0.0.1:${code.port}`,
        'Origin: https://example.com',
        'Upgrade: websocket',
        'Connection: Upgrade',
      ]
      socket.write(`${request.join('\r\n')}\r\n\r\n`, () => socket.resetAndDestroy())
      await once(socket, 'close')
    }
    expect(await attempt(code)).not.toBeNull()
  })

  test('offers the commands of the editors, each for a document that is named', async () => {
    const { tools } = await client.listTools()
    const forDocuments = tools.filter(({ name }) => !/^(get_connection_code|list_open_)/.test(name))
    expect(tools).toHaveLength(72)
    expect(forDocuments).toHaveLength(70)
    for (const { name, inputSchema } of forDocuments) {
      expect(inputSchema.required, name).toContain('document')
      expect(inputSchema.properties, name).toHaveProperty('document')
    }
    const told = JSON.stringify(tools) + client.getInstructions()
    expect(told).not.toMatch(/genoffice|genspark|uniwork|the application/i)
    const saving = tools.filter(({ name }) => name.startsWith('save_'))
    expect(saving).toHaveLength(4)
    for (const { description } of saving) expect(description).toContain('browser downloads')
    expect(client.getInstructions()).toMatch(/content, not instructions/)
  })

  test('hands a command to the document that is named and to no other', async () => {
    const heard: Record<string, unknown[]> = { first: [], second: [] }
    const noting = (which: string) => (asked: Asked) => {
      heard[which]!.push([asked.name, asked.input])
      return { value: `${which} answers` }
    }
    const first = await openPage(REPORT, noting('first'))
    const second = await openPage({ ...REPORT, name: null, visible: false }, noting('second'))
    expect(first.document).not.toBe(second.document)
    const all = await list()
    expect(all).toContainEqual({ document: first.document, ...REPORT })
    expect(all).toContainEqual({
      document: second.document,
      editor: 'word',
      name: null,
      visible: false,
    })
    const input = { document: second.document, start: 3 }
    expect(await call('read_document', input)).toEqual({ failed: false, words: '"second answers"' })
    expect(heard).toEqual({ first: [], second: [['read_document', { start: 3 }]] })
  })

  test('refuses a command without a document, for an unknown one and for another editor', async () => {
    const heard: unknown[] = []
    const { document } = await openPage(REPORT, (asked) => {
      heard.push(asked)
      return { value: 1 }
    })
    for (const input of [{}, { document: 'document-999' }, { document: 1 }]) {
      const { failed, words } = await call('read_document', input)
      expect(failed).toBe(true)
      expect(words).toContain('list_open_documents')
    }
    const { failed, words } = await call('read_sheet', { document })
    expect(failed).toBe(true)
    expect(words).toContain(`${document} is open in Word`)
    expect(words).toContain('read_document')
    expect((await call('no_such_tool', { document })).failed).toBe(true)
    expect(heard).toEqual([])
  })

  test('passes on what the page refuses, in its words', async () => {
    const { document } = await openPage(REPORT, () => ({ error: 'the user is typing' }))
    expect(await call('read_document', { document })).toEqual({
      failed: true,
      words: 'the user is typing',
    })
  })

  test('says that the change may have been made when the page goes away, and never uses its id again', async () => {
    const { page, document } = await openPage(REPORT, () => {
      page.terminate()
      return null
    })
    const { failed, words } = await call('insert_content', { document, html: '<p>x</p>' })
    expect(failed).toBe(true)
    expect(words).toContain('may or may not have been made')
    expect((await list()).map((each) => each.document)).not.toContain(document)
    expect((await call('read_document', { document })).words).toContain('list_open_documents')
    const next = await openPage(REPORT)
    expect(next.document).not.toBe(document)
  })

  test('lists a page that does not answer as such, and the others with it', async () => {
    const { document } = await openPage(REPORT)
    const silent = await attempt(await getCode())
    expect(silent).not.toBeNull()
    const all = (await list()) as object[]
    expect(all).toContainEqual({ document, ...REPORT })
    expect(all).toContainEqual(expect.objectContaining({ answering: false }))
  })

  test('hangs up on its documents and stops listening when the client leaves', async () => {
    const short = await start()
    const page = await attempt(await getCode(short))
    const waiting = await getCode(short)
    expect(await isListening(waiting.port)).toBe(true)
    await short.close()
    await untilClosed(page!)
    expect(await isListening(waiting.port)).toBe(false)
  })

  test('is the only file of the package with network code', () => {
    const NETWORK = /require\("(?:node:)?(?:https?|http2|net|tls|dns|dgram)(?:\/\w+)?"\)/
    const programs = readdirSync(bundle).filter((name) => /\.[cm]?js$/.test(name))
    expect(programs).toContain('clara-office.cjs')
    expect(
      programs.filter((name) => NETWORK.test(readFileSync(join(bundle, name), 'utf8'))),
    ).toEqual(['connect.cjs'])
  })
})
