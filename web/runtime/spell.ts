import createModule from 'hunspell-wasm/wasm/hunspell.js'
import type { SpellImage, SpellSources, SpellWorkerReply } from './spell-image'

export type SpellStatus = 'idle' | 'loading' | 'ready' | 'failed'

export interface SpellState {
  status: SpellStatus
  error?: string
}

export interface SpellChecker {
  isMisspelled(word: string): boolean
  suggest(word: string): string[]
  addWord(word: string): void
}

const LATIN = /^[\p{Script=Latin}\p{M}'’]+$/u
const MAX_SUGGESTIONS = 5
const SCRATCH_BYTES = 256
const WASM_PAGE_BYTES = 65536
const DEFAULT_STORAGE_KEY = 'clara-office:spell-dictionary'

const normalizeWord = (word: string): string => word.normalize('NFC').replaceAll('’', "'")

export async function createSpellCheckerFromImage(image: SpellImage): Promise<SpellChecker> {
  let memory: WebAssembly.Memory | null = null
  let failInstantiate!: (error: unknown) => void
  const failed = new Promise<never>((_, reject) => {
    failInstantiate = reject
  })
  const modulePromise = createModule({
    instantiateWasm(imports, receiveInstance) {
      void WebAssembly.instantiate(image.wasm, imports).then(({ instance }) => {
        const exported = Object.values(instance.exports).find(
          (value): value is WebAssembly.Memory => value instanceof WebAssembly.Memory,
        )
        if (!exported) {
          failInstantiate(new Error('spelling module exports no WebAssembly memory'))
          return
        }
        memory = exported
        const missing = image.memory.byteLength - memory.buffer.byteLength
        if (missing > 0) memory.grow(Math.ceil(missing / WASM_PAGE_BYTES))
        receiveInstance(instance)
      }, failInstantiate)
      return {}
    },
  })
  const m = await Promise.race([modulePromise, failed])
  if (!memory) throw new Error('spelling module did not initialize memory')
  new Uint8Array((memory as WebAssembly.Memory).buffer).set(new Uint8Array(image.memory))

  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const scratch = m._malloc(SCRATCH_BYTES)
  const listSlot = m._malloc(4)

  const withWord = <T>(word: string, run: (ptr: number) => T): T => {
    const bytes = encoder.encode(`${word}\0`)
    if (bytes.length <= SCRATCH_BYTES) {
      m.HEAPU8.set(bytes, scratch)
      return run(scratch)
    }
    const ptr = m._malloc(bytes.length)
    m.HEAPU8.set(bytes, ptr)
    try {
      return run(ptr)
    } finally {
      m._free(ptr)
    }
  }

  const readCString = (ptr: number): string => {
    let end = ptr
    while (m.HEAPU8[end]) end++
    return decoder.decode(m.HEAPU8.subarray(ptr, end)).normalize('NFC')
  }

  return {
    isMisspelled(word: string): boolean {
      if (!word || !LATIN.test(word)) return false
      const plain = normalizeWord(word)
      return withWord(plain, (ptr) => m._Hunspell_spell(image.en, ptr) === 0)
    },
    suggest(word: string): string[] {
      if (!word || !LATIN.test(word)) return []
      const plain = normalizeWord(word)
      return withWord(plain, (ptr) => {
        const count = m._Hunspell_suggest(image.en, listSlot, ptr)
        const base = m.HEAPU32[listSlot >> 2] ?? 0
        const words: string[] = []
        if (count > 0 && base !== 0) {
          const limit = Math.min(count, MAX_SUGGESTIONS)
          for (let i = 0; i < limit; i++) {
            const entry = m.HEAPU32[(base >> 2) + i]
            if (entry) words.push(readCString(entry))
          }
          m._Hunspell_free_list(image.en, listSlot, count)
        }
        return words
      })
    },
    addWord(word: string): void {
      const plain = normalizeWord(word.trim())
      if (!plain) return
      withWord(plain, (ptr) => {
        m._Hunspell_add(image.en, ptr)
      })
    },
  }
}

export function loadSpellChecker(sources: SpellSources): Promise<SpellChecker> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./spell.worker.ts', import.meta.url), {
      type: 'module',
      name: 'spell',
    })
    const fail = (error: unknown) => {
      worker.terminate()
      reject(error instanceof Error ? error : new Error(String(error)))
    }
    worker.onerror = (event) => fail(event.message || 'spelling worker failed')
    worker.onmessageerror = () => fail('spelling worker sent an unreadable reply')
    worker.onmessage = ({ data }: MessageEvent<SpellWorkerReply>) => {
      if (!data.ok) return fail(data.error)
      void createSpellCheckerFromImage(data.image).then(resolve, fail)
    }
    worker.postMessage(sources)
  })
}

function readStoredWords(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    return new Set(
      parsed
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => normalizeWord(item.trim())),
    )
  } catch {
    return new Set()
  }
}

function writeStoredWords(key: string, words: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...words]))
  } catch {
    // Storage may be unavailable or full; the in-memory dictionary still holds the word.
  }
}

let state: SpellState = { status: 'idle' }
let checker: SpellChecker | null = null
let storageKey = DEFAULT_STORAGE_KEY
let learned = new Set<string>()
const sessionIgnored = new Set<string>()
const listeners = new Set<() => void>()
let settled: Promise<SpellState> = Promise.resolve(state)

const setState = (next: SpellState) => {
  state = next
  for (const listener of listeners) listener()
}

export const getSpellState = (): SpellState => state

export function subscribeSpellState(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const whenSpellSettled = (): Promise<SpellState> => settled

export function isWordMisspelled(word: string): boolean {
  if (!checker || !word) return false
  const plain = normalizeWord(word)
  if (learned.has(plain) || sessionIgnored.has(plain)) return false
  return checker.isMisspelled(word)
}

export function getWordSuggestions(word: string): string[] {
  if (!checker || !word) return []
  return checker.suggest(word)
}

export function updateSpellWord(word: string, known: boolean, persist: boolean): void {
  const plain = normalizeWord(word.trim())
  if (!plain) return
  if (known) {
    if (persist) {
      sessionIgnored.delete(plain)
      if (!learned.has(plain)) {
        learned.add(plain)
        writeStoredWords(storageKey, learned)
      }
      checker?.addWord(plain)
    } else {
      sessionIgnored.add(plain)
    }
  } else {
    sessionIgnored.delete(plain)
  }
}

export interface StartSpellingOptions {
  storageKey?: string
  onReady?: () => void
  onFailed?: (error: string) => void
}

export function startSpelling(sources: SpellSources, options: StartSpellingOptions = {}): void {
  storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY
  learned = readStoredWords(storageKey)
  sessionIgnored.clear()
  checker = null
  setState({ status: 'loading' })
  settled = loadSpellChecker(sources).then(
    (loaded) => {
      for (const word of learned) loaded.addWord(word)
      checker = loaded
      setState({ status: 'ready' })
      options.onReady?.()
      return state
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      setState({ status: 'failed', error: message })
      options.onFailed?.(message)
      return state
    },
  )
}
