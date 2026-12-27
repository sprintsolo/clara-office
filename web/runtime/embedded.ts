import {
  CONTRACT_VERSION,
  type Connect,
  type EditorRequest,
  type EditorSettings,
  type EmbedErrorCode,
  type Greeting,
  type SavedFile,
  type SavedFiles,
  type ToApplication,
  type ToEditor,
} from '../embed/embed'
import { coverPageForGood } from './dialog'
import './embedded.css'
import { inChosenLanguage } from './language'
import { oneAtATime } from './one-at-a-time'

const LIST_OF_SITES = 'embed-sites.json'

export const isEmbedded =
  typeof document !== 'undefined' && new URLSearchParams(location.search).has('embed')
if (isEmbedded) document.documentElement.dataset.embedded = ''

const SENTENCES = {
  en: {
    title: 'The editor cannot be shown here',
    alone: 'This address shows an editor only inside the page of an application.',
    'site-not-allowed': 'The editor was not told that this site may embed it.',
    'version-not-supported': 'The application speaks another version than the editor.',
    notStored: 'The application did not store the file.',
  },
  ko: {
    title: '여기에서는 편집기를 표시할 수 없습니다',
    alone: '이 주소는 다른 앱의 페이지 안에서만 편집기를 표시합니다.',
    'site-not-allowed': '이 사이트에 편집기를 넣는 것이 허용되어 있지 않습니다.',
    'version-not-supported': '앱과 편집기의 규약 버전이 다릅니다.',
    notStored: '앱이 파일을 저장하지 못했습니다.',
  },
}
const sentences = inChosenLanguage(SENTENCES)

function originsIn(list: unknown): string[] {
  const { sites } = (list ?? {}) as { sites?: unknown }
  if (!Array.isArray(sites)) throw new Error(`${LIST_OF_SITES} has no list of "sites"`)
  return sites.map((site) => {
    if (typeof site !== 'string' || !URL.canParse(site) || new URL(site).origin !== site)
      throw new Error(`${LIST_OF_SITES}: ${JSON.stringify(site)} is not like https://example.com`)
    return site
  })
}
async function sitesThatMayEmbed(): Promise<string[]> {
  try {
    const response = await fetch(LIST_OF_SITES, { cache: 'no-cache' })
    if (!response.ok) throw new Error(`${LIST_OF_SITES}: HTTP ${response.status}`)
    return [location.origin, ...originsIn(await response.json())]
  } catch (error) {
    console.error(error)
    return [location.origin]
  }
}

type GivenDocument = Connect['document']
interface Connection {
  port: MessagePort
  document: GivenDocument
  settings: unknown
}
type Settings = Partial<EditorSettings>

const isOneOf =
  (...values: unknown[]) =>
  (value: unknown) =>
    values.includes(value)
const ALLOWED: Record<keyof EditorSettings, (value: unknown) => boolean> = {
  mode: isOneOf('editing', 'viewing'),
  author: (value) => typeof value === 'string' && value.trim() !== '',
  language: (value) => typeof value === 'string' && /^[a-z]{2,3}([-_][a-z0-9]+)*$/i.test(value),
  theme: isOneOf('light', 'dark', 'system'),
  measurementUnit: isOneOf('in', 'cm', 'mm', 'pt', 'pi'),
  autoSave: isOneOf(true, false),
}
function settingsIn(given: unknown): Settings {
  if (typeof given !== 'object' || given === null) throw new Error('settings is not an object')
  const settings = Object.entries(given).filter(([, value]) => value !== undefined)
  for (const [name, value] of settings) {
    if (!Object.hasOwn(ALLOWED, name)) throw new Error(`this editor has no setting "${name}"`)
    if (!ALLOWED[name as keyof EditorSettings](value))
      throw new Error(`${JSON.stringify(value)} is not a value of the setting "${name}"`)
  }
  return Object.fromEntries(settings)
}

function documentIn(given: unknown): GivenDocument | null {
  if (given === 'new') return given
  const { name, bytes } = (given ?? {}) as { name?: unknown; bytes?: unknown }
  return typeof name === 'string' && bytes instanceof ArrayBuffer ? { name, bytes } : null
}

function connect(): Promise<Connection> {
  const allowed = sitesThatMayEmbed()
  return new Promise((resolve) => {
    async function onMessage({ source, origin, data, ports }: MessageEvent): Promise<void> {
      if (source !== window.parent || data?.type !== 'clara-office:connect') return
      window.removeEventListener('message', onMessage)
      const refuse = (code: 'site-not-allowed' | 'version-not-supported') => {
        const message = sentences[code]
        const greeting: Greeting = { type: 'clara-office:refused', code, message }
        window.parent.postMessage(greeting, '*')
        coverPageForGood(sentences.title, message)
      }
      if (!(await allowed).includes(origin)) return refuse('site-not-allowed')
      const document = documentIn(data.document)
      const port = ports[0]
      if (data.version !== CONTRACT_VERSION || !document || !port)
        return refuse('version-not-supported')
      resolve({ port, document, settings: data.settings ?? {} })
    }
    window.addEventListener('message', onMessage)
    const hello: Greeting = { type: 'clara-office:hello', version: CONTRACT_VERSION }
    window.parent.postMessage(hello, '*')
  })
}

type Answer = Exclude<ToEditor, EditorRequest>

export interface Controls {
  set(settings: Settings): Promise<void>
  rename(name: string): Promise<string>
}
export interface Application {
  document: GivenDocument
  settings(): Settings
  opened(controls: Controls): void
  unsaved(unsaved: boolean): void
  openFailed(code: EmbedErrorCode, message: string): void
  store(saved: SavedFile | SavedFiles): Promise<void>
}

export async function untilApplicationConnects(): Promise<Application> {
  if (window.parent === window) {
    coverPageForGood(sentences.title, sentences.alone)
    return new Promise(() => {})
  }
  const { port, document, settings } = await connect()
  const post = (message: ToApplication) => port.postMessage(message)
  const waiting = new Map<number, (answer: Answer) => void>()
  let nextId = 0
  let controls: Controls | undefined
  async function carryOut(request: EditorRequest): Promise<string | undefined> {
    if (!controls) throw new Error('the document is not open yet')
    if (request.type === 'set') return void (await controls.set(settingsIn(request.settings)))
    if (request.type === 'rename') {
      if (waiting.size > 0)
        throw new Error('a file is being stored: rename the document after that')
      return controls.rename(String(request.name))
    }
    throw new Error(`this editor has no request "${(request as { type: unknown }).type}"`)
  }
  const answer = async (request: EditorRequest) => {
    const { id } = request
    try {
      post({ type: 'done', id, name: await carryOut(request) })
    } catch (error) {
      post({
        type: 'not-done',
        id,
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }
  const setInTurn = oneAtATime(answer)
  /** A rename waits for a save, and a save for the application, which may set something before it answers. */
  const renameInTurn = oneAtATime(answer)
  port.onmessage = ({ data }: MessageEvent<ToEditor | null>) => {
    if (data?.type === 'stored' || data?.type === 'not-stored') {
      waiting.get(data.id)?.(data)
      waiting.delete(data.id)
    } else if (typeof data?.id === 'number')
      void (data.type === 'rename' ? renameInTurn(data) : setInTurn(data))
  }
  return {
    document,
    settings: () => settingsIn(settings),
    opened(given) {
      controls = given
      post({ type: 'opened' })
    },
    unsaved: (unsaved) => post({ type: 'unsaved', unsaved }),
    openFailed: (code, message) => post({ type: 'open-failed', code, message }),
    async store(saved) {
      const id = ++nextId
      const answer = await new Promise<Answer>((resolve) => {
        waiting.set(id, resolve)
        post({ type: 'save', id, ...saved })
      })
      if (answer.type !== 'stored') throw new Error(answer.message || sentences.notStored)
    },
  }
}
