import { expect, test } from 'vitest'
import type { ToPage, ToWorker } from '../runtime/protocol'

const posted: Array<{ message: ToPage; transfer: Transferable[] }> = []
const listeners: Array<(event: MessageEvent<ToWorker>) => void> = []
Object.assign(globalThis, {
  self: {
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
const { placeFile, promises, readFileSync, unlinkSync } = await import('../runtime/node/fs')
const { serve, WORK } = await import('../runtime/host')

const sender = new WebContents()
serve({ open: async () => sender })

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
  expect(saved.name).toBe('note.docx')
  expect(Buffer.from(saved.bytes).toString('utf8')).toBe('updated-bytes')
  expect(entry!.transfer).toEqual([saved.bytes.buffer])
  expect(saved.bytes.byteOffset).toBe(0)
  expect(saved.bytes.byteLength).toBe(saved.bytes.buffer.byteLength)

  expect(saved.bytes.buffer).toBeInstanceOf(ArrayBuffer)
  const cloned = structuredClone(saved, { transfer: [saved.bytes.buffer] })
  expect((saved.bytes.buffer as ArrayBuffer).detached).toBe(true)
  expect(Buffer.from(cloned.bytes).toString('utf8')).toBe('updated-bytes')
  const onDisk = () => (readFileSync(`${WORK}/note.docx`) as Buffer).toString('utf8')
  expect(onDisk()).toBe('')
  await send({ type: 'answer', id: saved.id, value: {} })
  await written
  expect(onDisk()).toBe('updated-bytes')
})
