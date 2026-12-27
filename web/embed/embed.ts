/**
 * Puts a Clara Office editor on a page of another site. docs/embedding.md describes the contract.
 *
 * Clara Office is a browser port of GenOffice (https://github.com/genspark-ai/genoffice). Apache-2.0.
 */

/** Grows only when an application written for the version before would no longer work. */
export const CONTRACT_VERSION = 1

export type EditorName = 'word' | 'excel' | 'powerpoint'

export interface OfficeFile {
  /** With its extension, which decides how the file is read. */
  name: string
  bytes: ArrayBuffer | Uint8Array
}

export interface SavedFile {
  /**
   * `document` is the open document. `export` is something made from it, such as a picture, a page
   * in HTML or a template, and must not take the document's place.
   */
  kind: 'document' | 'export'
  name: string
  bytes: Uint8Array
}

export type EmbedErrorCode =
  /** The editor does not open files with this extension. */
  | 'unsupported-type'
  /** The file is damaged, or not what its extension says. */
  | 'damaged'
  | 'too-large'
  /** The file has a password, and the editor cannot ask for the password of this kind of file. */
  | 'password-protected'
  /** The person closed a question that came before the document, such as the one for its password. */
  | 'canceled'
  /** The editor could not start. */
  | 'failed'
  /** The editor was not told about the site of this page. */
  | 'site-not-allowed'
  /** The editor speaks another version of the contract. */
  | 'version-not-supported'
  /** There is no editor at the address. */
  | 'no-editor'

export class EmbedError extends Error {
  readonly name = 'EmbedError'
  constructor(
    readonly code: EmbedErrorCode,
    message: string,
  ) {
    super(message)
  }
}

export interface EmbedOptions {
  editor: EditorName
  /** The folder that holds `docs.html`, `sheets.html` and `slides.html`. */
  from: string | URL
  /** The document to open, or `new` for an empty one. */
  document: OfficeFile | 'new'
  /**
   * Stores a file. Return, or let the promise resolve, once it is stored. Throw, or let it reject,
   * when it is not: the editor then says so with the message of the error and keeps the edits as
   * unsaved. The editor waits for the answer, however long it takes.
   */
  onSave(file: SavedFile): void | Promise<void>
}

export interface EmbeddedEditor {
  readonly frame: HTMLIFrameElement
  /** Resolves when the document is on the screen. Rejects with an `EmbedError` when it cannot be opened. */
  readonly opened: Promise<void>
  /** Takes the editor off the page, with everything that was not saved. */
  remove(): void
}

/** What the editor posts to the page around it before there is a port. */
export type Greeting =
  | { type: 'clara-office:hello'; version: number }
  | {
      type: 'clara-office:refused'
      code: 'site-not-allowed' | 'version-not-supported'
      message: string
    }
/** The answer to `hello`, with a `MessagePort` for everything that follows. */
export type Connect = {
  type: 'clara-office:connect'
  version: number
  document: { name: string; bytes: ArrayBuffer } | 'new'
}
export type SaveRequest = { type: 'save'; id: number } & SavedFile
export type ToApplication =
  { type: 'opened' } | { type: 'open-failed'; code: EmbedErrorCode; message: string } | SaveRequest
export type ToEditor =
  { type: 'stored'; id: number } | { type: 'not-stored'; id: number; message: string }

const PAGES: Record<EditorName, string> = {
  word: 'docs.html',
  excel: 'sheets.html',
  powerpoint: 'slides.html',
}
const FEATURES =
  'autoplay; clipboard-read; clipboard-write; display-capture; fullscreen; local-fonts; microphone; window-management'
const WAIT_FOR_HELLO_MS = 10_000

const copyOf = (bytes: OfficeFile['bytes']): ArrayBuffer => new Uint8Array(bytes).slice().buffer

export function embedEditor(container: Element, options: EmbedOptions): EmbeddedEditor {
  const { editor, from, document: given, onSave } = options
  const folder = new URL(from, window.location.href)
  if (!folder.pathname.endsWith('/')) folder.pathname += '/'
  const address = new URL(PAGES[editor], folder)
  address.searchParams.set('embed', String(CONTRACT_VERSION))
  const toOpen = given === 'new' ? given : { name: given.name, bytes: copyOf(given.bytes) }

  const frame = document.createElement('iframe')
  frame.allow = FEATURES
  frame.src = address.href
  Object.assign(frame.style, { width: '100%', height: '100%', border: '0' })

  let port: MessagePort | null = null
  let giveUp: ReturnType<typeof setTimeout> | undefined
  let settle!: { resolve(): void; reject(error: EmbedError): void }
  const opened = new Promise<void>((resolve, reject) => (settle = { resolve, reject }))
  function fail(code: EmbedErrorCode, message: string): void {
    window.removeEventListener('message', onGreeting)
    settle.reject(new EmbedError(code, message))
  }

  async function store(to: MessagePort, { id, kind, name, bytes }: SaveRequest) {
    let answer: ToEditor = { type: 'stored', id }
    try {
      await onSave({ kind, name, bytes })
    } catch (error) {
      answer = {
        type: 'not-stored',
        id,
        message: error instanceof Error ? error.message : String(error ?? ''),
      }
    }
    to.postMessage(answer)
  }
  function connect(): void {
    const { port1, port2 } = new MessageChannel()
    port = port1
    port1.onmessage = ({ data }: MessageEvent<ToApplication>) => {
      if (data.type === 'opened') settle.resolve()
      else if (data.type === 'open-failed') fail(data.code, data.message)
      else if (data.type === 'save') void store(port1, data)
    }
    const message: Connect = {
      type: 'clara-office:connect',
      version: CONTRACT_VERSION,
      document: toOpen,
    }
    const transfer = toOpen === 'new' ? [port2] : [port2, toOpen.bytes]
    frame.contentWindow!.postMessage(message, address.origin, transfer)
  }
  function onGreeting({ source, origin, data }: MessageEvent<Greeting | null>): void {
    if (source !== frame.contentWindow || origin !== address.origin) return
    if (data?.type === 'clara-office:hello' && !port) {
      clearTimeout(giveUp)
      connect()
    } else if (data?.type === 'clara-office:refused') fail(data.code, data.message)
  }
  function onLoad(): void {
    if (port) return
    giveUp = setTimeout(
      () => fail('no-editor', `No editor answers at ${address.href}`),
      WAIT_FOR_HELLO_MS,
    )
  }
  window.addEventListener('message', onGreeting)
  frame.addEventListener('load', onLoad, { once: true })
  container.append(frame)

  return {
    frame,
    opened,
    remove() {
      window.removeEventListener('message', onGreeting)
      clearTimeout(giveUp)
      port?.close()
      frame.remove()
    },
  }
}
