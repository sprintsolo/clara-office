/** The editor's side of the contract in ../embed/embed.ts: the page of another site gives the document and keeps the files. */
import {
  CONTRACT_VERSION,
  type Connect,
  type EmbedErrorCode,
  type Greeting,
  type SavedFile,
  type ToApplication,
  type ToEditor,
} from '../embed/embed'
import { showNotice } from './dialog'
import './embedded.css'
import { language } from './language'

/** The person who runs the editor lists here the sites that may embed it. */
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
const sentences = SENTENCES[language.startsWith('ko') ? 'ko' : 'en']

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
}

function documentIn(given: unknown): GivenDocument | null {
  if (given === 'new') return given
  const { name, bytes } = (given ?? {}) as { name?: unknown; bytes?: unknown }
  return typeof name === 'string' && bytes instanceof ArrayBuffer ? { name, bytes } : null
}

/** Only the page around this one is heard, and only when its site is on the list. */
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
        showNotice(sentences.title, message)
      }
      if (!(await allowed).includes(origin)) return refuse('site-not-allowed')
      const document = documentIn(data.document)
      const port = ports[0]
      if (data.version !== CONTRACT_VERSION || !document || !port)
        return refuse('version-not-supported')
      resolve({ port, document })
    }
    window.addEventListener('message', onMessage)
    const hello: Greeting = { type: 'clara-office:hello', version: CONTRACT_VERSION }
    window.parent.postMessage(hello, '*')
  })
}

export interface Application {
  document: GivenDocument
  opened(): void
  openFailed(code: EmbedErrorCode, message: string): void
  store(file: SavedFile): Promise<void>
}

export async function untilApplicationConnects(): Promise<Application> {
  if (window.parent === window) {
    showNotice(sentences.title, sentences.alone)
    return new Promise(() => {})
  }
  const { port, document } = await connect()
  const post = (message: ToApplication) => port.postMessage(message)
  const waiting = new Map<number, (answer: ToEditor) => void>()
  let nextId = 0
  port.onmessage = ({ data }: MessageEvent<ToEditor>) => {
    waiting.get(data?.id)?.(data)
    waiting.delete(data?.id)
  }
  return {
    document,
    opened: () => post({ type: 'opened' }),
    openFailed: (code, message) => post({ type: 'open-failed', code, message }),
    async store(file) {
      const id = ++nextId
      const answer = await new Promise<ToEditor>((resolve) => {
        waiting.set(id, resolve)
        post({ type: 'save', id, ...file })
      })
      if (answer.type !== 'stored') throw new Error(answer.message || sentences.notStored)
    },
  }
}
