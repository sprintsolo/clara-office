/** Electron's preload-side API over the worker connection. */
import EventEmitter from 'events'
import type { OpenFailure, Question, SavedFile, SavedFiles, ToPage, ToWorker } from './protocol'

interface MessageEndpoint {
  postMessage(message: ToWorker, transfer?: Transferable[]): void
  addEventListener(type: 'message', listener: (event: MessageEvent<ToPage>) => void): void
}

let endpoint: MessageEndpoint
const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
const mediaPending = new Map<number, (media: { body: Uint8Array | null; mime: string }) => void>()
let nextId = 0
const send = (message: ToWorker, transfer: Transferable[] = []): void =>
  endpoint.postMessage(message, transfer)

type PageAnswer = (...args: never[]) => Promise<unknown> | undefined

class IpcRenderer extends EventEmitter {
  private readonly pageAnswers = new Map<string, PageAnswer>()
  answerInPage(channel: string, answer: PageAnswer): void {
    this.pageAnswers.set(channel, answer)
  }
  private readonly preparations = new Map<string, () => Promise<unknown>>()
  prepareBeforeSending(channel: string, ready: () => Promise<unknown>): void {
    this.preparations.set(channel, ready)
  }
  invoke(channel: string, ...args: unknown[]): Promise<unknown> | undefined {
    const answer = this.pageAnswers.get(channel)
    if (answer) return answer(...(args as never[]))
    const ready = this.preparations.get(channel)
    return ready ? ready().then(() => this.askWorker(channel, args)) : this.askWorker(channel, args)
  }
  askWorker(channel: string, args: unknown[]): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, {
        resolve,
        reject: (e) => reject(new Error(`Error invoking remote method '${channel}': ${e.message}`)),
      })
      send({ type: 'invoke', id, channel, args: args.map(blobUrlsToMediaAddresses) })
    })
  }
  private question: { replyChannel: string; reply?: unknown } | null = null
  askSync(channel: string, replyChannel: string): unknown {
    const question: typeof this.question = { replyChannel }
    this.question = question
    this.emit(channel, {})
    this.question = null
    return question.reply
  }
  send(channel: string, ...args: unknown[]): void {
    if (this.question?.replyChannel === channel) this.question.reply = args[0]
    else send({ type: 'send', channel, args })
  }
  /** A page cannot block on a worker; the callers treat no answer as "not claimed". */
  sendSync(channel: string, ...args: unknown[]): undefined {
    this.emit('sync-send', channel, ...args)
    this.send(channel, ...args)
  }
}
export const ipcRenderer = new IpcRenderer()
ipcRenderer.setMaxListeners(0)

export const contextBridge = {
  exposeInMainWorld: (name: string, api: unknown): void =>
    void Object.assign(window, { [name]: api }),
}
export interface SpellBackend {
  isWordMisspelled(word: string): boolean
  getWordSuggestions(word: string): string[]
  onWordChange?(word: string, known: boolean, persist: boolean): void
}

let spellBackend: SpellBackend = {
  isWordMisspelled: () => false,
  getWordSuggestions: () => [],
}

export function setSpellBackend(backend: SpellBackend): void {
  spellBackend = backend
}

export const webFrame = {
  isWordMisspelled: (word: string) => spellBackend.isWordMisspelled(word),
  getWordSuggestions: (word: string) => spellBackend.getWordSuggestions(word),
  setZoomFactor() {},
  getZoomFactor: () => 1,
}

const paths = new WeakMap<File, string>()
let nextFile = 0
/**
 * Puts a file on the worker's disk under `folder` and returns its path at once. The worker reads
 * messages in order, so the bytes are there before any later call that names the path.
 */
export function sendFile(file: File, folder: string): string {
  const known = paths.get(file)
  if (known) return known
  const path = `${folder}/${++nextFile}/${file.name}`
  paths.set(file, path)
  send({ type: 'file', path, file })
  return path
}
export const webUtils = { getPathForFile: (file: File): string => sendFile(file, '/work') }
// Named by helpers the preload shares with the main process; never called on this side.
export const app = null,
  BrowserWindow = null,
  dialog = null,
  ipcMain = null,
  Menu = null,
  net = null,
  protocol = null,
  session = null
export const shell = null,
  webContents = null,
  WebContentsView = null,
  screen = null,
  desktopCapturer = null,
  systemPreferences = null
export const clipboard = null,
  nativeImage = null

const mediaUrls = new Map<string, Promise<string>>()
export const loadedMedia = new Map<string, string>()
const addressByBlobUrl = new Map<string, string>()
const blobUrlsToMediaAddresses = (arg: unknown): unknown =>
  typeof arg === 'string'
    ? arg.replace(/blob:[^\s"'&)]+/g, (blob) => addressByBlobUrl.get(blob) ?? blob)
    : arg
const readMedia = (url: string) =>
  new Promise<{ body: Uint8Array | null; mime: string }>((resolve) => {
    const id = ++nextId
    mediaPending.set(id, resolve)
    send({ type: 'media', id, url })
  })
export const blobUrl = (url: string): Promise<string> => {
  let found = mediaUrls.get(url)
  if (!found) {
    found = readMedia(url).then(({ body, mime }) => {
      if (!body) return 'data:,'
      const blob = URL.createObjectURL(new Blob([body as BlobPart], { type: mime }))
      loadedMedia.set(url, blob)
      addressByBlobUrl.set(blob, url)
      return blob
    })
    mediaUrls.set(url, found)
  }
  return found
}
/** Serves `<img>`, CSS and `fetch` of an address scheme, which only Electron can register. */
function installMediaScheme(scheme: string): void {
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!
  const { getAttribute, setAttribute } = Element.prototype
  const requestedAddress = new WeakMap<Element, string>()
  const load = (img: HTMLImageElement, url: string) => {
    // A document without a window loads nothing. The clipboard's HTML is written in one.
    if (!img.ownerDocument.defaultView) return setAttribute.call(img, 'src', url)
    requestedAddress.set(img, url)
    const loaded = loadedMedia.get(url)
    if (loaded) return src.set!.call(img, loaded)
    void blobUrl(url).then((blob) => {
      if (requestedAddress.get(img) === url) src.set!.call(img, blob)
    })
  }
  const addressOf = (element: Element, value: string | null) =>
    requestedAddress.get(element) ?? addressByBlobUrl.get(value ?? '') ?? value
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...src,
    get(this: HTMLImageElement) {
      return addressOf(this, src.get!.call(this))
    },
    set(this: HTMLImageElement, url: string) {
      if (typeof url === 'string' && url.startsWith(scheme)) return load(this, url)
      requestedAddress.delete(this)
      src.set!.call(this, url)
    },
  })
  const currentSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'currentSrc')!
  Object.defineProperty(HTMLImageElement.prototype, 'currentSrc', {
    ...currentSrc,
    get(this: HTMLImageElement) {
      return addressOf(this, currentSrc.get!.call(this))
    },
  })
  Element.prototype.setAttribute = function (name: string, value: string) {
    if (name === 'src' && this instanceof HTMLImageElement) {
      if (String(value).startsWith(scheme)) return load(this, value)
      requestedAddress.delete(this)
    }
    setAttribute.call(this, name, name === 'style' ? withMediaVariables(value) : value)
  }
  Element.prototype.getAttribute = function (name: string) {
    const value = getAttribute.call(this, name)
    return name === 'src' ? addressOf(this, value) : value
  }
  const variables = new Map<string, string>()
  const variableOf = (url: string): string => {
    let name = variables.get(url)
    if (!name) {
      name = `--media-${variables.size}`
      variables.set(url, name)
      void blobUrl(url).then((blob) =>
        document.documentElement.style.setProperty(name!, `url("${blob}")`),
      )
    }
    return `var(${name}, none)`
  }
  const inCss = new RegExp(`url\\("(${scheme}[^"]*)"\\)`, 'g')
  const withMediaVariables = (css: string): string =>
    String(css).replace(inCss, (_, url: string) => variableOf(url))
  const cssText = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'cssText')!
  Object.defineProperty(CSSStyleDeclaration.prototype, 'cssText', {
    ...cssText,
    set(this: CSSStyleDeclaration, css: string) {
      cssText.set!.call(this, withMediaVariables(css))
    },
  })
  const original = window.fetch
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.startsWith(scheme)) return original(input, init)
    const { body, mime } = await readMedia(url)
    if (!body) return new Response(null, { status: 404 })
    return new Response(body as BodyInit, {
      headers: { 'Content-Type': mime, 'Content-Length': String(body.byteLength) },
    })
  }
}

/** What the page answers when the main process asks for something only a window can do. */
export type PageHost = Record<Question, (options: unknown) => Promise<unknown>> & {
  store(saved: SavedFile | SavedFiles): Promise<void>
  documentRead(): void
  unsaved(unsaved: boolean): void
  openFailed(failure: OpenFailure): void
  openWindow?(options: { id: number; url: string; width?: number; height?: number }): void
  closeWindow?(id: number): void
  focusWindow?(): void
}
type AgentResult = Extract<ToPage, { type: 'agent-result' }>
const agentCalls = new Map<number, (result: AgentResult) => void>()
let nextAgentCall = 0
export async function runAgentCommand(command: string, input: unknown): Promise<unknown> {
  const { value, error } = await new Promise<AgentResult>((resolve) => {
    const id = ++nextAgentCall
    agentCalls.set(id, resolve)
    send({ type: 'agent', id, command, input })
  })
  if (error !== undefined) throw new Error(error)
  return value
}

function handleSharedMessage(message: ToPage): boolean {
  switch (message.type) {
    case 'result': {
      const waiter = pending.get(message.id)
      pending.delete(message.id)
      if (message.error === undefined) waiter?.resolve(message.value)
      else waiter?.reject(new Error(message.error))
      return true
    }
    case 'agent-result':
      agentCalls.get(message.id)?.(message)
      agentCalls.delete(message.id)
      return true
    case 'event':
      ipcRenderer.emit(message.channel, {}, ...message.args)
      return true
    case 'media':
      mediaPending.get(message.id)?.(message)
      mediaPending.delete(message.id)
      return true
    default:
      return false
  }
}

export function connectPort(port: MessagePort, mediaScheme?: string): void {
  endpoint = port
  if (mediaScheme) installMediaScheme(mediaScheme)
  port.addEventListener('message', (event: MessageEvent<ToPage>) => {
    handleSharedMessage(event.data)
  })
  port.start()
}

/** An event of a worker that fires before somebody listens is lost, and `ready` comes once. */
export const untilReady = (worker: Worker): Promise<void> =>
  new Promise((resolve, reject) => {
    worker.addEventListener('error', ({ message }) =>
      reject(new Error(message || 'worker failed to start')),
    )
    worker.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
      if (data.type === 'ready') resolve()
    })
  })

export function connect(
  target: Worker,
  ready: Promise<void>,
  host: PageHost,
  file: Omit<Extract<ToWorker, { type: 'open' }>, 'type'>,
  mediaScheme?: string,
): Promise<void> {
  endpoint = target
  if (mediaScheme) installMediaScheme(mediaScheme)
  return new Promise((resolve, reject) => {
    ready.then(() => send({ type: 'open', ...file }, file.bytes ? [file.bytes] : []), reject)
    target.addEventListener('error', ({ message }) => reject(new Error(message)))
    target.addEventListener('message', (event: MessageEvent<ToPage>) => {
      const message = event.data
      if (handleSharedMessage(message)) return
      switch (message.type) {
        case 'opened':
          return resolve()
        case 'failed':
          return reject(new Error(message.message))
        case 'ask':
          return void host[message.what](message.options).then((value) =>
            send({ type: 'answer', id: message.id, value }),
          )
        case 'saved': {
          const { type: _, id, ...saved } = message
          return void host
            .store(saved)
            .then(
              () => ({}),
              (error: Error) => ({ error: error.message }),
            )
            .then((value) => send({ type: 'answer', id, value }))
        }
        case 'given-document-read':
          return host.documentRead()
        case 'open-failed':
          return host.openFailed(message)
        case 'unsaved':
          return host.unsaved(message.unsaved)
        case 'spell-word':
          return spellBackend.onWordChange?.(message.word, message.known, Boolean(message.persist))
        case 'open-window':
          return host.openWindow?.(message)
        case 'close-window':
          return host.closeWindow?.(message.id)
        case 'focus-window':
          return host.focusWindow?.()
      }
    })
  })
}
