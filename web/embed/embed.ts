/**
 * Puts a Clara Office editor on a page of another site. docs/embedding.md describes the contract.
 *
 * Clara Office is a browser port of GenOffice (https://github.com/genspark-ai/genoffice). Apache-2.0.
 */

/** Grows only when an application written for the version before would no longer work. */
export const CONTRACT_VERSION = 1

export type EditorName = 'word' | 'excel' | 'powerpoint' | 'pdf'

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

/** An export of several files that belong together, such as a picture of every slide. */
export interface SavedFiles {
  kind: 'export'
  /** A name for all of them, without an extension. */
  name: string
  /**
   * A name can begin with a folder, as in `report_files/image1.png`. A file refers to another one by this name as it is
   * written in an address, percent-encoded.
   */
  files: { name: string; bytes: Uint8Array }[]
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

export interface EditorSettings {
  /**
   * While `viewing`, nothing changes the document, and the person cannot end that state. Edits made
   * before are kept and can be saved. The PDF editor does not know this state yet and stays editable.
   */
  mode: 'editing' | 'viewing'
  /** The name on the comments and tracked changes that are made from now on. */
  author: string
  /** The language of the interface as a tag, such as `ko` or `pt-BR`. */
  language: string
  theme: 'light' | 'dark' | 'system'
  /** Inches, centimeters, millimeters, points or picas. Without it the language decides. The PDF editor does not use it. */
  measurementUnit: 'in' | 'cm' | 'mm' | 'pt' | 'pi'
  /** Whether the editor saves by itself. The person can switch it in the editor until the next change from here. The PDF editor ignores this, and saves by itself once the person has saved. */
  autoSave: boolean
  /** Whether `runAgentCommand` does anything. Until this is `true` every command is refused. The PDF editor has no commands. */
  agents: boolean
  /** Whether the person has the AutoSave switch. While this is `false`, AutoSave is off, whatever `autoSave` says. The PDF editor has no switch and ignores this. */
  showAutoSave: boolean
  /**
   * Whether the person can hide a part of the document from AI. While this is `false`, the menu entry is gone. What a
   * file marks as hidden stays marked. PDF has no such entry.
   */
  showHideFromAi: boolean
}

/** Text or bytes. Text may be given back as its bytes in UTF-8. */
export type PersonalValue = string | ArrayBuffer | Uint8Array

/** What a person set up in the editors: options, keyboard, dictionary, templates and themes. */
export interface PersonalSettings {
  /** Everything that `onChange` handed over for this person, by its name. */
  items: Record<string, PersonalValue>
  /**
   * Stores one item under its name, or deletes it when the value is `null`. Calls for the same name
   * come one after the other. A template or a theme counts as saved when the promise resolves.
   */
  onChange(name: string, value: string | Uint8Array | null): void | Promise<void>
}

export interface RecentFiles<File extends { name: string } = { name: string }> {
  /** The latest first. The menu shows the first ten. */
  files: readonly File[]
  /** The person chose one of `files`. The editor goes on showing its document. */
  onOpen(file: File): void
}

export interface EmbedOptions<File extends { name: string } = { name: string }> {
  editor: EditorName
  /** The folder that holds `docs.html`, `sheets.html`, `slides.html` and `pdf.html`. */
  from: string | URL
  /** The document to open, or `new` for an empty one. */
  document: OfficeFile | 'new'
  /** How the editor starts. What is left out is as in the stand-alone page. */
  settings?: Partial<EditorSettings>
  /**
   * Keeps what the person sets up, in the place of the browser. Give the same object to all editors
   * on the page, and they tell each other of changes.
   */
  personal?: PersonalSettings
  /** The list under Open Recent in Word and PowerPoint. Without it that menu is not there. */
  recent?: RecentFiles<File>
  /**
   * Called with `true` when the document has edits that are not stored, and with `false` when it
   * has none any more. The first call is with `true`.
   */
  onUnsavedChange?(unsaved: boolean): void
  /**
   * Stores a file, or several that belong together. Return, or let the promise resolve, once it is stored. Throw, or let it reject,
   * when it is not: the editor then says so with the message of the error and keeps the edits as
   * unsaved. The editor waits for the answer, however long it takes.
   */
  onSave(saved: SavedFile | SavedFiles): void | Promise<void>
}

export interface EmbeddedEditor {
  readonly frame: HTMLIFrameElement
  /** Resolves when the document is on the screen. Rejects with an `EmbedError` when it cannot be opened. */
  readonly opened: Promise<void>
  /**
   * Changes settings while the editor is open, and leaves the others as they are. Resolves when the
   * change is in effect. A call before the document is open waits for it.
   */
  set(settings: Partial<EditorSettings>): Promise<void>
  /**
   * Gives the open document another name, and resolves with it. The extension stays as it is and can
   * be left out. The next save uses the name. Rejects while `onSave` is at work.
   */
  rename(name: string): Promise<string>
  /**
   * Lets an agent work on the open document. `agent-tools.js` describes the commands and their input. Commands run
   * one after the other. Rejects with a reason that is meant for the agent. Nothing has changed then, unless it says so.
   */
  runAgentCommand(name: string, input?: object): Promise<unknown>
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
  settings?: Partial<EditorSettings>
  personal?: Record<string, PersonalValue>
  recent?: string[]
}
export type SaveRequest = { type: 'save'; id: number } & (SavedFile | SavedFiles)
export type KeepRequest = {
  type: 'keep'
  id: number
  name: string
  value: string | Uint8Array | null
}
export type ToApplication =
  | { type: 'opened' }
  | { type: 'open-failed'; code: EmbedErrorCode; message: string }
  | { type: 'unsaved'; unsaved: boolean }
  | { type: 'done'; id: number; value?: unknown }
  | { type: 'not-done'; id: number; message: string }
  | { type: 'open-recent'; index: number }
  | SaveRequest
  | KeepRequest
export type EditorRequest =
  | { type: 'set'; id: number; settings: Partial<EditorSettings> }
  | { type: 'rename'; id: number; name: string }
  | { type: 'agent'; id: number; name: string; input?: object }
export type ToEditor =
  | { type: 'stored'; id: number }
  | { type: 'not-stored'; id: number; message: string }
  | { type: 'kept'; name: string; value: PersonalValue | null }
  | EditorRequest

const PAGES: Record<EditorName, string> = {
  word: 'docs.html',
  excel: 'sheets.html',
  powerpoint: 'slides.html',
  pdf: 'pdf.html',
}
const FEATURES =
  'autoplay; clipboard-read; clipboard-write; display-capture; fullscreen; local-fonts; microphone; window-management'
const WAIT_FOR_HELLO_MS = 10_000

const copyOf = (bytes: OfficeFile['bytes']): ArrayBuffer => new Uint8Array(bytes).slice().buffer

interface Sharing {
  editors: Set<MessagePort>
  lastCalls: Map<string, Promise<unknown>>
}
const sharing = new WeakMap<PersonalSettings, Sharing>()
function sharingOf(personal: PersonalSettings): Sharing {
  const known = sharing.get(personal) ?? { editors: new Set(), lastCalls: new Map() }
  sharing.set(personal, known)
  return known
}
async function keep(
  personal: PersonalSettings,
  from: MessagePort,
  { name, value }: KeepRequest,
): Promise<void> {
  const { editors, lastCalls } = sharingOf(personal)
  const before = lastCalls.get(name)
  const call = (async () => {
    await before?.catch(() => {})
    await personal.onChange(name, value)
  })()
  lastCalls.set(name, call)
  const tellTheOthers = () => {
    const change: ToEditor = { type: 'kept', name, value }
    for (const editor of editors) if (editor !== from) editor.postMessage(change)
  }
  if (typeof value === 'string') tellTheOthers()
  await call
  if (value instanceof Uint8Array || lastCalls.get(name) === call) tellTheOthers()
}

export function embedEditor<File extends { name: string }>(
  container: Element,
  options: EmbedOptions<File>,
): EmbeddedEditor {
  const { editor, from, document: given, settings, personal, recent } = options
  const { onSave, onUnsavedChange } = options
  const recentFiles = recent && [...recent.files]
  const folder = new URL(from, window.location.href)
  if (!folder.pathname.endsWith('/')) folder.pathname += '/'
  const address = new URL(PAGES[editor], folder)
  address.searchParams.set('embed', String(CONTRACT_VERSION))
  if (settings?.language) address.searchParams.set('lang', settings.language)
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

  async function answerAfter(store: () => unknown, to: MessagePort, id: number): Promise<void> {
    let answer: ToEditor = { type: 'stored', id }
    try {
      await store()
    } catch (error) {
      answer = {
        type: 'not-stored',
        id,
        message: error instanceof Error ? error.message : String(error ?? ''),
      }
    }
    to.postMessage(answer)
  }
  const waiting = new Map<number, (answer: ToApplication) => void>()
  let nextId = 0
  let endWaiting = () => {}
  const removed = new Promise<void>((resolve) => (endWaiting = resolve))
  type Request<T = EditorRequest> = T extends EditorRequest ? Omit<T, 'id'> : never
  async function ask(request: Request): Promise<unknown> {
    const id = ++nextId
    const answered = opened.then(
      () =>
        new Promise<ToApplication>((resolve) => {
          waiting.set(id, resolve)
          port!.postMessage({ ...request, id })
        }),
    )
    const answer = await Promise.race([answered, removed])
    if (!answer) throw new Error('the editor was removed')
    if (answer.type === 'not-done') throw new Error(answer.message)
    return answer.type === 'done' ? answer.value : undefined
  }
  function connect(): void {
    const { port1, port2 } = new MessageChannel()
    port = port1
    port1.onmessage = ({ data }: MessageEvent<ToApplication>) => {
      if (data.type === 'opened') settle.resolve()
      else if (data.type === 'open-failed') fail(data.code, data.message)
      else if (data.type === 'save') {
        const { type: _, id, ...saved } = data
        void answerAfter(() => onSave(saved), port1, id)
      } else if (data.type === 'keep')
        void answerAfter(() => personal && keep(personal, port1, data), port1, data.id)
      else if (data.type === 'open-recent') recent?.onOpen(recentFiles![data.index]!)
      else if (data.type === 'unsaved') onUnsavedChange?.(data.unsaved)
      else if (data.type === 'done' || data.type === 'not-done') {
        waiting.get(data.id)?.(data)
        waiting.delete(data.id)
      }
    }
    const message: Connect = {
      type: 'clara-office:connect',
      version: CONTRACT_VERSION,
      document: toOpen,
      ...(settings && { settings }),
      ...(personal && { personal: { ...personal.items } }),
      ...(recentFiles && { recent: recentFiles.map(({ name }) => name) }),
    }
    if (personal) sharingOf(personal).editors.add(port1)
    const transfer = toOpen === 'new' ? [port2] : [port2, toOpen.bytes]
    try {
      frame.contentWindow!.postMessage(message, address.origin, transfer)
    } catch (error) {
      fail('failed', String(error))
    }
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
    set: async (changes) => void (await ask({ type: 'set', settings: changes })),
    rename: async (name) => (await ask({ type: 'rename', name })) as string,
    runAgentCommand: (name, input) => ask({ type: 'agent', name, ...(input && { input }) }),
    remove() {
      endWaiting()
      window.removeEventListener('message', onGreeting)
      clearTimeout(giveUp)
      if (personal && port) sharingOf(personal).editors.delete(port)
      port?.close()
      frame.remove()
    },
  }
}
