import { unzipSync } from 'fflate'
import { expect, test, vi } from 'vitest'
import { DOCUMENT_REPLACED, RENAME, SET, type ToPage, type ToWorker } from '../runtime/protocol'

vi.mock('node:fs', () => import('../runtime/node/fs'))

const posted: Array<{ message: ToPage; transfer: Transferable[] }> = []
const listeners: Array<(event: MessageEvent<ToWorker>) => void> = []
Object.assign(globalThis, {
  self: {
    name: 'other en',
    postMessage: (message: ToPage, transfer: Transferable[] = []) => {
      posted.push({ message, transfer })
    },
    addEventListener: (_type: string, fn: (event: MessageEvent<ToWorker>) => void) =>
      void listeners.push(fn),
  },
})

const { app, BrowserWindow, invoke, ipcMain, screen, WebContents } =
  await import('../runtime/electron-main')
const { makeDirs } = await import('../runtime/fs-tree')
const { existsSync, placeFile, promises, readFileSync, unlinkSync } =
  await import('../runtime/node/fs')
const { betweenCommandsOfAgents, handOverTogether, replaceDocument, serve, WORK } =
  await import('../runtime/host')

const ran: string[] = []
let untilReleased = Promise.resolve()
function holdCommands(): () => void {
  let release = () => {}
  untilReleased = new Promise((resolve) => (release = resolve))
  return release
}

const sender = new WebContents()
ipcMain.handle('office:save-as', async (_event, name) =>
  promises.writeFile(`${WORK}/${name}`, Buffer.from('bytes')),
)
serve({
  open: async () => sender,
  drawMenu() {},
  rename: (_id, _from, to) => to(`${WORK}/a.docx`),
  async runAgentCommand(_id, command, _input, path) {
    ran.push(`${command} on ${path}`)
    await untilReleased
    return command
  },
  commandsThatRead: ['read_document'],
})

const send = async (data: ToWorker) => {
  for (const listener of listeners) listener({ data } as MessageEvent<ToWorker>)
  await new Promise((resolve) => setTimeout(resolve, 0))
}

test('app:get-auto-save-default reads userData/app-settings.json and defaults to off', async () => {
  const path = `${app.getPath('userData')}/app-settings.json`
  makeDirs(app.getPath('userData'))
  try {
    unlinkSync(path)
  } catch {
    /* absent */
  }
  expect(await invoke(sender, 'app:get-auto-save-default', [])).toEqual({ on: false, updatedAt: 0 })

  placeFile(path, JSON.stringify({ autoSaveDefault: true, autoSaveDefaultUpdatedAt: 12345 }))
  expect(await invoke(sender, 'app:get-auto-save-default', [])).toEqual({
    on: true,
    updatedAt: 12345,
  })

  placeFile(path, 'not json')
  expect(await invoke(sender, 'app:get-auto-save-default', [])).toEqual({ on: false, updatedAt: 0 })
})

test('open sets app.getSystemLocale independently from the UI language', async () => {
  await send({ type: 'open', name: '', bytes: null, language: 'en', systemLocale: 'pt-BR' })
  expect(app.getLocale()).toBe('en')
  expect(app.getSystemLocale()).toBe('pt-BR')

  await send({ type: 'open', name: '', bytes: null, language: 'ko' })
  expect(app.getLocale()).toBe('ko')
  expect(app.getSystemLocale()).toBe('ko')
})

test('a second BrowserWindow routes IPC and events through its MessagePort and cleans up on close', async () => {
  expect(screen.getAllDisplays().length).toBeGreaterThanOrEqual(2)
  expect(() => new BrowserWindow({ webPreferences: { javascript: false } })).toThrow()

  posted.length = 0
  const win = new BrowserWindow({ width: 1280, height: 720 })
  let readyFired = false
  let closedFired = false
  win.once('ready-to-show', () => {
    readyFired = true
  })
  win.once('closed', () => {
    closedFired = true
  })
  await win.loadURL('genoffice-app://slides/index.html?mode=audience')
  expect(posted.at(-1)?.message).toEqual({
    type: 'open-window',
    id: win.id,
    url: 'genoffice-app://slides/index.html?mode=audience',
    width: 1280,
    height: 720,
  })

  const { port1, port2 } = new MessageChannel()
  const received: ToPage[] = []
  port2.addEventListener('message', (event) => received.push(event.data as ToPage))
  port2.start()

  const opening = win.waitForOpen()
  await send({ type: 'window-open-result', id: win.id, ok: true, port: port1 })
  expect(await opening).toBe(true)
  expect(readyFired).toBe(true)
  expect(BrowserWindow.fromWebContents(win.webContents)).toBe(win)

  ipcMain.handle(
    'test:who',
    (event) => (event as { sender: InstanceType<typeof WebContents> }).sender.id,
  )
  port2.postMessage({ type: 'invoke', id: 7, channel: 'test:who', args: [] } satisfies ToWorker)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(received).toContainEqual({ type: 'result', id: 7, value: win.webContents.id })

  win.webContents.send('test:ping', 'hello')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(received).toContainEqual({ type: 'event', channel: 'test:ping', args: ['hello'] })

  await send({ type: 'window-closed', id: win.id })
  expect(closedFired).toBe(true)
  expect(win.isDestroyed()).toBe(true)
  expect(win.webContents.isDestroyed()).toBe(true)
  expect(BrowserWindow.fromId(win.id)).toBeNull()
  port2.close()
})

test('a blocked second BrowserWindow closes cleanly and resolves waitForOpen to false', async () => {
  const win = new BrowserWindow({ width: 800, height: 600 })
  let closed = false
  win.once('closed', () => {
    closed = true
  })
  await win.loadURL('genoffice-app://slides/index.html?mode=audience')
  const opening = win.waitForOpen()
  await send({ type: 'window-open-result', id: win.id, ok: false })
  expect(await opening).toBe(false)
  expect(closed).toBe(true)
  expect(win.isDestroyed()).toBe(true)
})

test('a file saved in /work is handed over in a buffer of its own, and lands once the page kept it', async () => {
  makeDirs(WORK)
  await send({ type: 'open', name: 'note.docx', bytes: new ArrayBuffer(0), language: 'en' })
  posted.length = 0

  const written = promises.writeFile(`${WORK}/note.docx`, Buffer.from('updated-bytes'))
  await expect.poll(() => posted.length).toBe(1)

  const entry = posted.find(({ message }) => message.type === 'saved')
  expect(entry).toBeDefined()
  const saved = entry!.message as Extract<ToPage, { type: 'saved' }>
  if ('files' in saved) throw new Error('one file was written')
  const { id, name, bytes } = saved
  expect(name).toBe('note.docx')
  expect(Buffer.from(bytes).toString('utf8')).toBe('updated-bytes')
  expect(entry!.transfer).toEqual([bytes.buffer])
  expect(bytes.byteOffset).toBe(0)
  expect(bytes.byteLength).toBe(bytes.buffer.byteLength)

  expect(bytes.buffer).toBeInstanceOf(ArrayBuffer)
  const cloned = structuredClone(bytes, { transfer: [bytes.buffer] })
  expect((bytes.buffer as ArrayBuffer).detached).toBe(true)
  expect(Buffer.from(cloned).toString('utf8')).toBe('updated-bytes')
  const onDisk = () => (readFileSync(`${WORK}/note.docx`) as Buffer).toString('utf8')
  expect(onDisk()).toBe('')
  await send({ type: 'answer', id, value: {} })
  await written
  expect(onDisk()).toBe('updated-bytes')
})

const nextSaved = async () => {
  await expect.poll(() => posted.some(({ message }) => message.type === 'saved')).toBe(true)
  const { message, transfer } = posted.find(({ message }) => message.type === 'saved')!
  const saved = message as Extract<ToPage, { type: 'saved' }>
  return { id: saved.id, saved, transfer }
}
async function writeSet(...names: string[]) {
  makeDirs(`${WORK}/a_files`)
  posted.length = 0
  return handOverTogether(
    async () => {
      for (const name of names) await promises.writeFile(`${WORK}/${name}`, Buffer.from(name))
      return { ok: true, path: `${WORK}/${names.at(-1)}` }
    },
    () => 'a',
  )
}
const textOf = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8')

test('several files of one command are one set for an application, and stay off the disk', async () => {
  await send({
    type: 'open',
    name: 'a.docx',
    bytes: new ArrayBuffer(0),
    language: 'en',
    embedded: true,
  })
  const written = writeSet('a_files/image1.png', 'a.md')
  const { id, saved, transfer } = await nextSaved()
  if (!('files' in saved)) throw new Error('two files were written')
  expect(saved.name).toBe('a')
  expect(saved.files.map(({ name, bytes }) => [name, textOf(bytes)])).toEqual([
    ['a_files/image1.png', 'a_files/image1.png'],
    ['a.md', 'a.md'],
  ])
  expect(transfer).toEqual(saved.files.map(({ bytes }) => bytes.buffer))
  await send({ type: 'answer', id, value: {} })
  expect(await written).toEqual({ ok: true, path: `${WORK}/a.md` })
  expect(existsSync(`${WORK}/a.md`)).toBe(false)
  expect(existsSync(`${WORK}/a.docx`)).toBe(true)
})

test('of what a save writes, a PDF is an export of Word, Excel and PowerPoint', async () => {
  const kinds: string[] = []
  for (const name of ['copy.docx', 'copy.pdf']) {
    posted.length = 0
    const written = invoke(sender, 'office:save-as', [name])
    const { id, saved } = await nextSaved()
    if ('files' in saved) throw new Error('one file is no set')
    kinds.push(`${saved.kind} ${saved.name}`)
    await send({ type: 'answer', id, value: {} })
    await written
  }
  expect(kinds).toEqual(['document copy.docx', 'export copy.pdf'])
})

test('a set that the application refuses fails the command, and the next one is handed over', async () => {
  const refused = writeSet('1.docx', '2.docx')
  await send({ type: 'answer', id: (await nextSaved()).id, value: { error: 'full' } })
  expect(await refused).toEqual({ ok: false, error: 'full' })
  const alone = writeSet('1.docx')
  const { id, saved } = await nextSaved()
  expect(saved).toMatchObject({ kind: 'export', name: '1.docx' })
  await send({ type: 'answer', id, value: {} })
  expect(await alone).toMatchObject({ ok: true })
})

test('a set waits for its answer without holding up the next command, and leaves a file that was there', async () => {
  placeFile(`${WORK}/a.docx`, Buffer.from('the open document'))
  const first = writeSet('a.docx', '2.docx')
  const { id } = await nextSaved()
  expect(String(readFileSync(`${WORK}/a.docx`))).toBe('the open document')
  expect(existsSync(`${WORK}/2.docx`)).toBe(false)
  const second = writeSet('3.docx')
  const next = await nextSaved()
  await send({ type: 'answer', id: next.id, value: {} })
  expect(await second).toMatchObject({ ok: true })
  await send({ type: 'answer', id, value: {} })
  expect(await first).toMatchObject({ ok: true })
})

test('nothing of a command that failed half-way is handed over', async () => {
  posted.length = 0
  const outcome = handOverTogether(
    async () => {
      await promises.writeFile(`${WORK}/1.docx`, Buffer.from('1'))
      return { ok: false, error: 'the second one failed' }
    },
    () => 'a',
  )
  expect(await outcome).toEqual({ ok: false, error: 'the second one failed' })
  expect(posted.filter(({ message }) => message.type === 'saved')).toEqual([])
  expect(existsSync(`${WORK}/1.docx`)).toBe(false)
})

test('several files of one command are one file for the stand-alone page', async () => {
  await send({ type: 'open', name: 'a.docx', bytes: new ArrayBuffer(0), language: 'en' })
  const written = writeSet('a_files/image1.png', 'a.md')
  const { id, saved } = await nextSaved()
  if ('files' in saved) throw new Error('a download is one file')
  expect(saved).toMatchObject({ kind: 'export', name: 'a.zip' })
  expect(Object.keys(unzipSync(saved.bytes))).toEqual(['a_files/image1.png', 'a.md'])
  await send({ type: 'answer', id, value: {} })
  expect(await written).toEqual({ ok: true, path: `${WORK}/a.zip` })
})

test('AutoSave set by the application counts for more than what the person chose before', async () => {
  await invoke(sender, SET, [{ autoSave: true }])
  const value = await invoke(sender, 'app:get-auto-save-default', [])
  expect(value).toEqual({ on: true, updatedAt: expect.any(Number) })
  expect((value as { updatedAt: number }).updatedAt).toBeGreaterThan(0)
  expect(posted.at(-1)!.message).toEqual({
    type: 'event',
    channel: 'app:auto-save-default-changed',
    args: [value],
  })
  await invoke(sender, SET, [{ autoSave: false }])
  expect(await invoke(sender, 'app:get-auto-save-default', [])).toMatchObject({ on: false })
})

test('settings reach the editor the way the shell of GenOffice sends them', async () => {
  const from = posted.length
  await invoke(sender, SET, [
    { theme: 'dark', author: '  Kim  Haneul ', measurementUnit: 'mm', language: 'ja' },
  ])
  const events = posted
    .slice(from)
    .flatMap(({ message }) =>
      message.type === 'event' ? [[message.channel, ...message.args]] : [],
    )
  expect(events).toContainEqual(['app:theme-changed', 'dark'])
  expect(events).toContainEqual(['app:author-name-changed', 'Kim Haneul'])
  expect(events).toContainEqual(['app:measurement-unit-changed', { unit: 'mm', explicit: true }])
  expect(events).toContainEqual(['app:language-changed', 'ja'])
  expect(await invoke(sender, 'app:get-theme', [])).toBe('dark')
  expect(await invoke(sender, 'app:get-author-name', [])).toBe('Kim Haneul')
  expect(await invoke(sender, 'app:get-measurement-unit', [])).toEqual({
    unit: 'mm',
    explicit: true,
  })
  expect(app.getLocale()).toBe('ja')
})

test('another name keeps the folder and the extension, and is a name', async () => {
  expect(await invoke(sender, RENAME, ['Plan v2.1'])).toBe('Plan v2.1.docx')
  expect(await invoke(sender, RENAME, ['a/b.DOCX'])).toBe('a-b.docx')
  for (const name of ['', ' .docx', '.hidden'])
    await expect(invoke(sender, RENAME, [name])).rejects.toThrow('needs a name')
})

const command = async (command: string) => {
  await send({ type: 'agent', id: 1, command })
  return posted.at(-1)!.message
}

const openAgain = (embedded: boolean) =>
  send({ type: 'open', name: 'a.docx', bytes: new ArrayBuffer(0), language: 'en', embedded })

test('an agent that the person connected may not use the document that takes the place', async () => {
  await openAgain(false)
  expect(await command('read_document')).toMatchObject({
    error: expect.stringMatching(/has not connected/),
  })
  await invoke(sender, SET, [{ agents: true }])
  expect(await command('read_document')).toMatchObject({ value: 'read_document' })
  replaceDocument(`${WORK}/b.docx`)
  expect(posted.at(-1)!.message).toMatchObject({ type: 'event', channel: DOCUMENT_REPLACED })
  expect(await command('read_document')).toMatchObject({
    error: expect.stringMatching(/has not connected/),
  })
})

test('what the application allows holds for every document in its editor', async () => {
  await openAgain(true)
  await invoke(sender, SET, [{ agents: true }])
  replaceDocument(`${WORK}/b.docx`)
  expect(await command('read_document')).toMatchObject({ value: 'read_document' })
  await invoke(sender, SET, [{ agents: false }])
})

test('an agent does nothing until the application allows agents', async () => {
  await openAgain(true)
  for (const name of ['read_document', 'apply_ops'])
    expect(await command(name)).toMatchObject({ error: expect.stringMatching(/does not allow/) })
  await invoke(sender, SET, [{ agents: true }])
  expect(await command('read_document')).toMatchObject({ value: 'read_document' })
  await invoke(sender, SET, [{ agents: false }])
  expect(await command('read_document')).toMatchObject({ error: expect.any(String) })
})

const allow = (agents: boolean) => invoke(sender, SET, [{ agents }])
let lastId = 100
function ask(command: string) {
  const id = ++lastId
  void send({ type: 'agent', id, command })
  return () => posted.map(({ message }) => message).find((each) => 'id' in each && each.id === id)
}
async function holdOneThatRuns() {
  ran.length = 0
  const release = holdCommands()
  const running = ask('running')
  await vi.waitFor(() => expect(ran).toHaveLength(1))
  return { running, release }
}
const refused = { error: expect.stringMatching(/has not connected|does not allow/) }

for (const [who, isEmbedded] of [
  ['person', false],
  ['application', true],
] as const) {
  test(`what waited when the ${who} took the permission back does not run with the next one`, async () => {
    await openAgain(isEmbedded)
    await allow(true)
    const { running, release } = await holdOneThatRuns()
    const waiting = ask('waiting')
    await allow(false)
    await allow(true)
    const later = ask('later')
    release()
    await vi.waitFor(() => expect(later()).toMatchObject({ value: 'later' }))
    expect(running()).toMatchObject({ value: 'running' })
    expect(waiting()).toMatchObject(refused)
    expect(ran).toEqual([`running on ${WORK}/a.docx`, `later on ${WORK}/a.docx`])
    await allow(false)
  })

  test(`what waits still runs when the ${who} permits what is permitted`, async () => {
    await openAgain(isEmbedded)
    await allow(true)
    const { release } = await holdOneThatRuns()
    const waiting = ask('waiting')
    await allow(true)
    release()
    await vi.waitFor(() => expect(waiting()).toMatchObject({ value: 'waiting' }))
    await allow(false)
  })

  test(`a document takes the place of another between two commands, permitted by the ${who}`, async () => {
    await openAgain(isEmbedded)
    await allow(true)
    const { running, release } = await holdOneThatRuns()
    const replaced = betweenCommandsOfAgents(async () => {
      ran.push('replaced')
      replaceDocument(`${WORK}/b.docx`)
    })
    const waiting = ask('waiting')
    await send({ type: 'send', channel: 'something else', args: [] })
    expect(ran).toEqual([`running on ${WORK}/a.docx`])
    release()
    await replaced
    await vi.waitFor(() => expect(waiting()).toBeDefined())
    expect(running()).toMatchObject({ value: 'running' })
    expect(ran).toEqual([
      `running on ${WORK}/a.docx`,
      'replaced',
      ...(isEmbedded ? [`waiting on ${WORK}/b.docx`] : []),
    ])
    expect(waiting()).toMatchObject(isEmbedded ? { value: 'waiting' } : refused)
    await allow(false)
  })
}

test('while viewing, an agent reads and does not write', async () => {
  await invoke(sender, SET, [{ mode: 'viewing', agents: true }])
  expect(await command('read_document')).toMatchObject({ value: 'read_document' })
  expect(await command('apply_ops')).toMatchObject({ error: expect.stringMatching(/viewing/) })
  await invoke(sender, SET, [{ mode: 'editing' }])
  expect(await command('apply_ops')).toMatchObject({ value: 'apply_ops' })
})

test('while viewing, commandsThatRead can be resolved asynchronously', async () => {
  listeners.length = 0
  let lookups = 0
  serve({
    open: async () => sender,
    drawMenu() {},
    rename: (_id, _from, to) => to(`${WORK}/a.docx`),
    runAgentCommand: async (_id, name) => name,
    commandsThatRead: async () => {
      lookups++
      return ['read_document']
    },
  })
  await send({ type: 'open', name: 'a.docx', bytes: new ArrayBuffer(0), language: 'en' })
  await invoke(sender, SET, [{ mode: 'viewing', agents: true }])
  expect(await command('read_document')).toMatchObject({ value: 'read_document' })
  expect(await command('apply_ops')).toMatchObject({ error: expect.stringMatching(/viewing/) })
  expect(lookups).toBe(2)
  await invoke(sender, SET, [{ mode: 'editing' }])
  expect(await command('apply_ops')).toMatchObject({ value: 'apply_ops' })
})
