/** Electron's main-process API, as far as the editors use it, inside a Web Worker. */
import EventEmitter from 'events'
import { Menu } from './electron-menu'
import { clipboard, createNativeImage } from './image'
import { USER_DATA } from './kept-names'
import { readFileSync } from './node/fs'
import type { Question, SavedFile, SavedFiles, ToPage } from './protocol'
import { unavailable } from './unavailable'

const scope = self as unknown as { postMessage(message: ToPage, transfer?: Transferable[]): void }
export const post = (message: ToPage, transfer: Transferable[] = []): void =>
  scope.postMessage(message, transfer)

let nextAsk = 0
const asks = new Map<number, (value: unknown) => void>()
const untilAnswered = <T>(send: (id: number) => void): Promise<T> =>
  new Promise((resolve) => {
    const id = ++nextAsk
    asks.set(id, resolve as (value: unknown) => void)
    send(id)
  })
export const ask = <T>(what: Question, options: unknown, raw = false): Promise<T> =>
  untilAnswered((id) =>
    post({
      type: 'ask',
      id,
      what,
      options: raw ? options : JSON.parse(JSON.stringify(options ?? {})),
    }),
  )
export async function moveToPageAndStore(saved: SavedFile | SavedFiles): Promise<void> {
  const files = 'files' in saved ? saved.files : [saved]
  const { error } = await untilAnswered<{ error?: string }>((id) =>
    post(
      { type: 'saved', id, ...saved },
      files.map(({ bytes }) => bytes.buffer),
    ),
  )
  if (error !== undefined) throw Object.assign(new Error(error), { name: '' })
}
export function answered(id: number, value: unknown): void {
  asks.get(id)?.(value)
  asks.delete(id)
}

export type Handler = (event: unknown, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()
class IpcMain extends EventEmitter {
  handle(channel: string, handler: Handler): void {
    handlers.set(channel, handler)
  }
  removeHandler(channel: string): void {
    handlers.delete(channel)
  }
}
export const ipcMain = new IpcMain()
export const hasHandler = (channel: string): boolean => handlers.has(channel)
export function wrapHandler(channel: string, wrap: (handler: Handler) => Handler): void {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`No handler registered for '${channel}'`)
  handlers.set(channel, wrap(handler))
}
export function wrapHandlers(
  isMeant: (channel: string) => boolean,
  wrap: (channel: string, handler: Handler) => Handler,
): void {
  for (const channel of [...handlers.keys()].filter(isMeant))
    wrapHandler(channel, (handler) => wrap(channel, handler))
}
const callsInProgress = new Map<Promise<unknown>, string>()
export async function invoke(
  sender: WebContents,
  channel: string,
  args: unknown[],
): Promise<unknown> {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`No handler registered for '${channel}'`)
  const call = (async () => handler(eventFrom(sender), ...args))()
  callsInProgress.set(call, channel)
  try {
    return await call
  } finally {
    callsInProgress.delete(call)
  }
}
export const untilCallsInProgressEnd = (isMeant: (channel: string) => boolean = () => true) =>
  Promise.allSettled(
    [...callsInProgress].filter(([, channel]) => isMeant(channel)).map(([call]) => call),
  )
export const eventFrom = (sender: WebContents) => ({
  sender,
  senderFrame: sender.mainFrame,
  frameId: 1,
  processId: 1,
  returnValue: undefined,
  preventDefault() {},
  reply: sender.send.bind(sender),
})

interface PostTarget {
  postMessage(message: ToPage, transfer?: Transferable[]): void
}

const contents = new Map<number, WebContents>()
let nextId = 0
export class WebContents extends EventEmitter {
  readonly id = ++nextId
  readonly mainFrame = { url: 'app://editor', frameTreeNodeId: 1 }
  readonly session = session.defaultSession
  private target: PostTarget | null
  private destroyed = false
  constructor(target: PostTarget | null = scope) {
    super()
    this.target = target
    contents.set(this.id, this)
  }
  attachPort(port: MessagePort): void {
    if (!this.destroyed) this.target = port
  }
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.target = null
    contents.delete(this.id)
    this.emit('destroyed')
  }
  send(channel: string, ...args: unknown[]): void {
    if (this.destroyed || !this.target) return
    this.target.postMessage({ type: 'event', channel, args })
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  isCrashed(): boolean {
    return false
  }
  isLoading(): boolean {
    return false
  }
  isFocused(): boolean {
    return !this.destroyed
  }
  setWindowOpenHandler(): void {}
  async loadURL(): Promise<void> {}
  getURL(): string {
    return 'app://editor'
  }
  getOSProcessId(): number {
    return 0
  }
  async getPrintersAsync(): Promise<unknown[]> {
    return []
  }
  executeJavaScript = unavailable('webContents.executeJavaScript')
  paste(): void {
    this.send('web-contents:paste', false)
  }
  pasteAndMatchStyle(): void {
    this.send('web-contents:paste', true)
  }
  setZoomFactor(): void {}
  setIgnoreMenuShortcuts(): void {}
  replaceMisspelling(_word: string): void {}
  focus(): void {
    if (!this.destroyed && this.target === scope) post({ type: 'focus-window' })
  }
  static fromId = (id: number): WebContents | undefined => contents.get(id)
  static getAllWebContents = (): WebContents[] => [...contents.values()]
  static getFocusedWebContents = (): WebContents | null => [...contents.values()][0] ?? null
}
export const webContents = WebContents

export class WebContentsView {
  readonly webContents = new WebContents()
  setBackgroundColor(): void {}
  setBounds(): void {}
  setVisible(): void {}
}

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}
interface BrowserWindowOptions {
  x?: number
  y?: number
  width?: number
  height?: number
  webPreferences?: { javascript?: boolean; [key: string]: unknown }
}

const windows = new Map<number, BrowserWindow>()
let nextWindowId = 0

export class BrowserWindow extends EventEmitter {
  readonly id = ++nextWindowId
  readonly webContents: WebContents
  private destroyed = false
  private fullScreen = false
  private simpleFullScreen = false
  private bounds: WindowBounds
  private port: MessagePort | null = null
  private opening: Promise<boolean> | null = null
  private resolveOpening: ((ok: boolean) => void) | null = null

  constructor(options: BrowserWindowOptions = {}) {
    super()
    if (options.webPreferences?.javascript === false) {
      throw new Error('a second window is not available in the browser')
    }
    this.bounds = {
      x: options.x ?? 0,
      y: options.y ?? 0,
      width: options.width ?? 1280,
      height: options.height ?? 720,
    }
    this.webContents = new WebContents(null)
    windows.set(this.id, this)
  }
  async loadURL(url: string): Promise<void> {
    if (this.destroyed) return
    this.opening = new Promise<boolean>((resolve) => {
      this.resolveOpening = resolve
    })
    post({
      type: 'open-window',
      id: this.id,
      url,
      width: this.bounds.width,
      height: this.bounds.height,
    })
  }
  waitForOpen(): Promise<boolean> {
    return this.opening ?? Promise.resolve(!this.destroyed && this.port !== null)
  }
  receiveOpenResult(ok: boolean, port?: MessagePort): WebContents | null {
    if (this.destroyed || !ok || !port) {
      port?.close()
      this.finishClose()
      return null
    }
    this.port = port
    this.webContents.attachPort(port)
    this.resolveOpening?.(true)
    this.resolveOpening = null
    this.emit('ready-to-show')
    return this.webContents
  }
  finishClose(): void {
    if (this.destroyed) return
    this.destroyed = true
    windows.delete(this.id)
    this.resolveOpening?.(false)
    this.resolveOpening = null
    this.port?.close()
    this.port = null
    this.webContents.destroy()
    this.emit('closed')
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  getBounds(): WindowBounds {
    return { ...this.bounds }
  }
  setBounds(bounds: WindowBounds): void {
    this.bounds = { ...bounds }
  }
  show(): void {}
  showInactive(): void {}
  focus(): void {}
  isFullScreen(): boolean {
    return this.fullScreen
  }
  setFullScreen(flag: boolean): void {
    const was = this.fullScreen
    this.fullScreen = flag
    if (was && !flag) this.emit('leave-full-screen')
  }
  isSimpleFullScreen(): boolean {
    return this.simpleFullScreen
  }
  setSimpleFullScreen(flag: boolean): void {
    this.simpleFullScreen = flag
  }
  setFullScreenable(_flag: boolean): void {}
  close(): void {
    if (this.destroyed) return
    post({ type: 'close-window', id: this.id })
    this.finishClose()
  }
  destroy(): void {
    this.close()
  }
  static fromWebContents = (wc: WebContents): BrowserWindow | null =>
    [...windows.values()].find((window) => window.webContents === wc) ?? null
  static getAllWindows = (): BrowserWindow[] => [...windows.values()]
  static getFocusedWindow = (): BrowserWindow | null => null
  static fromId = (id: number): BrowserWindow | null => windows.get(id) ?? null
}

export function handleWindowOpenResult(
  id: number,
  ok: boolean,
  port?: MessagePort,
): WebContents | null {
  const window = windows.get(id)
  if (!window) {
    port?.close()
    return null
  }
  return window.receiveOpenResult(ok, port)
}

export function handleWindowClosed(id: number): void {
  windows.get(id)?.finishClose()
}

declare const __CLARA_OFFICE_VERSION__: string | undefined

class App extends EventEmitter {
  name = 'Clara Office'
  readonly isPackaged = true
  readonly commandLine = { appendSwitch() {}, hasSwitch: () => false, getSwitchValue: () => '' }
  language = 'en'
  systemLocale = 'en'
  getName = () => this.name
  getVersion = () =>
    typeof __CLARA_OFFICE_VERSION__ === 'string' ? __CLARA_OFFICE_VERSION__ : '0.0.0'
  getLocale = () => this.language
  getSystemLocale = () => this.systemLocale
  getPreferredSystemLanguages = () => [this.language]
  getAppPath = () => '/app'
  getPath = (name: string) =>
    ({ temp: '/tmp', home: '/home', documents: '/home/Documents', downloads: '/home/Downloads' })[
      name
    ] ?? USER_DATA
  setPath() {}
  whenReady = async () => {}
  isReady = () => true
  requestSingleInstanceLock = () => true
  getAppMetrics = () => []
  getGPUFeatureStatus = () => ({})
  quit() {}
  exit() {}
  isEmojiPanelSupported = () => false
}
export const app = new App()

type DialogArgs = [unknown, unknown] | [unknown]
const optionsOf = (args: DialogArgs) => (args.length === 2 ? args[1] : args[0])
export const dialog = {
  showMessageBox: (...args: DialogArgs) =>
    ask<{ response: number; checkboxChecked: boolean }>('message', optionsOf(args)),
  showOpenDialog: (...args: DialogArgs) =>
    ask<{ canceled: boolean; filePaths: string[] }>('open', optionsOf(args)),
  showSaveDialog: (...args: DialogArgs) =>
    ask<{ canceled: boolean; filePath: string }>('save', optionsOf(args)),
  showErrorBox: (title: string, content: string) =>
    void ask('message', { message: title, detail: content }),
}
export const shell = {
  openExternal: (url: string) => ask<void>('external', { url }),
  openPath: async () => 'not available in the browser',
  showItemInFolder: unavailable('shell.showItemInFolder'),
  beep() {},
}
export { Menu }
export { clipboard }
const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/mp4',
  webm: 'video/webm',
  ogg: 'video/ogg',
  ogv: 'video/ogg',
  avi: 'video/x-msvideo',
}

async function videoThumbnailFromPath(path: string, maxSize: { width: number; height: number }) {
  let bytes: Uint8Array
  try {
    bytes = readFileSync(path) as Uint8Array
  } catch {
    return nativeImage.createEmpty()
  }
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  const mime = VIDEO_MIME[ext] ?? 'video/mp4'
  const png = await ask<Uint8Array | null>(
    'video-poster',
    {
      bytes,
      mime,
      maxWidth: maxSize.width,
      maxHeight: maxSize.height,
    },
    true,
  )
  return png && png.byteLength > 0 ? nativeImage.createFromBuffer(png) : nativeImage.createEmpty()
}

export const nativeImage = createNativeImage(
  (path) => readFileSync(path) as Uint8Array,
  videoThumbnailFromPath,
)
type SchemeHandler = (request: Request | { url: string }) => Response | Promise<Response>
const schemes = new Map<string, SchemeHandler>()
export const protocol = {
  registerSchemesAsPrivileged() {},
  handle: (scheme: string, handler: SchemeHandler) => void schemes.set(scheme, handler),
  unhandle: (scheme: string) => void schemes.delete(scheme),
  isProtocolHandled: (scheme: string) => schemes.has(scheme),
}
const schemeHandler = (url: string) => schemes.get(url.slice(0, url.indexOf(':')))
export async function readScheme(url: string): Promise<{ body: Uint8Array; mime: string } | null> {
  const response = await schemeHandler(url)?.({ url })
  if (!response?.ok) return null
  return {
    body: new Uint8Array(await response.arrayBuffer()),
    mime: response.headers.get('Content-Type') ?? '',
  }
}
export const session = {
  defaultSession: Object.assign(new EventEmitter(), {
    protocol,
    setDisplayMediaRequestHandler() {},
    setPermissionRequestHandler() {},
    setPermissionCheckHandler() {},
    resolveProxy: async () => 'DIRECT',
    webRequest: { onHeadersReceived() {}, onBeforeRequest() {} },
    availableSpellCheckerLanguages: [] as string[],
    getSpellCheckerLanguages: (): string[] => ['en-US'],
    setSpellCheckerLanguages(_languages: string[]): void {},
    listWordsInSpellCheckerDictionary: async (): Promise<string[]> => [],
    addWordToSpellCheckerDictionary(word: string): boolean {
      post({ type: 'spell-word', word, known: true })
      return true
    },
    removeWordFromSpellCheckerDictionary(word: string): boolean {
      post({ type: 'spell-word', word, known: false })
      return true
    },
  }),
}
export const net = {
  fetch: async (url: string): Promise<Response> => {
    const handler = schemeHandler(url)
    if (!handler) throw new Error('network access is off')
    return handler({ url })
  },
}
const PRIMARY_DISPLAY = {
  id: 1,
  bounds: { x: 0, y: 0, width: 1440, height: 900 },
  workArea: { x: 0, y: 0, width: 1440, height: 900 },
  scaleFactor: 1,
}
const SECOND_DISPLAY = {
  id: 2,
  bounds: { x: 1440, y: 0, width: 1280, height: 720 },
  workArea: { x: 1440, y: 0, width: 1280, height: 720 },
  scaleFactor: 1,
}
export const screen = Object.assign(new EventEmitter(), {
  getAllDisplays: () => [PRIMARY_DISPLAY, SECOND_DISPLAY],
  getPrimaryDisplay: () => PRIMARY_DISPLAY,
  getDisplayMatching: (rect?: { x?: number }) =>
    rect && typeof rect.x === 'number' && rect.x >= SECOND_DISPLAY.bounds.x
      ? SECOND_DISPLAY
      : PRIMARY_DISPLAY,
})
export const systemPreferences = {
  /** The browser asks for the microphone itself, at the first use. */
  getMediaAccessStatus: () => 'granted',
}
export const desktopCapturer = { getSources: async () => [] }
export const nativeTheme = Object.assign(new EventEmitter(), {
  shouldUseDarkColors: false,
  themeSource: 'system',
})
export const powerMonitor = new EventEmitter()
// Imported by helpers shared with the preload; never called on this side.
export const ipcRenderer = null
export const webUtils = null
export const contextBridge = null
export default {
  app,
  ipcMain,
  dialog,
  shell,
  Menu,
  session,
  BrowserWindow,
  WebContentsView,
  webContents,
  protocol,
  net,
}
