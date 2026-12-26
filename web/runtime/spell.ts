import createModule, { type HunspellWasmModule } from 'hunspell-wasm/wasm/hunspell.js'
import {
  endsInConsonant,
  SPELL_LANGUAGES,
  type SpellImage,
  type SpellLanguage,
  type SpellRequest,
  type SpellSources,
  type SpellWorkerReply,
} from './spell-image'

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

const LETTERS: Record<SpellLanguage, RegExp> = {
  'en-US': /^[\p{Script=Latin}\p{M}'’]+$/u,
  ko: /^\p{Script=Hangul}+$/u,
}
const LONGEST_COMPOUND = 30
const SHORTEST_NOUN = 2
/** In syllables. Searching the dictionary takes longest for the long words, which it rarely has. */
const LONGEST_SIMPLE_WORD = 5
/** U+318D joins Korean words as a slash does, though it counts as a letter of Hangul. */
const KOREAN_WORD_JOINER = '\u318d'
const MAX_SUGGESTIONS = 5
const SCRATCH_BYTES = 256
const WASM_PAGE_BYTES = 65536
export const DEFAULT_STORAGE_KEY = 'clara-office:spell-dictionary'
const LANGUAGES_STORAGE_KEY = 'clara-office:spell-languages'

const normalizeWord = (word: string): string => word.normalize('NFC').replaceAll('’', "'")

const checkedLanguageOf = (word: string): SpellLanguage | undefined =>
  SPELL_LANGUAGES.find((language) => LETTERS[language].test(word))

/** Apart from the checker, whose functions would keep the image's copy of the memory alive. */
async function restoreModule(image: SpellImage): Promise<HunspellWasmModule> {
  let memory: WebAssembly.Memory | null = null
  let failInstantiate!: (error: unknown) => void
  const failed = new Promise<never>((_, reject) => {
    failInstantiate = reject
  })
  const { wasm, memory: saved } = image
  const savedBytes = saved.byteLength
  const modulePromise = createModule({
    instantiateWasm(imports, receiveInstance) {
      void WebAssembly.instantiate(wasm, imports).then(({ instance }) => {
        const exported = Object.values(instance.exports).find(
          (value): value is WebAssembly.Memory => value instanceof WebAssembly.Memory,
        )
        if (!exported) {
          failInstantiate(new Error('spelling module exports no WebAssembly memory'))
          return
        }
        memory = exported
        const missing = savedBytes - memory.buffer.byteLength
        if (missing > 0) memory.grow(Math.ceil(missing / WASM_PAGE_BYTES))
        receiveInstance(instance)
      }, failInstantiate)
      return {}
    },
  })
  const m = await Promise.race([modulePromise, failed])
  if (!memory) throw new Error('spelling module did not initialize memory')
  new Uint8Array((memory as WebAssembly.Memory).buffer).set(new Uint8Array(saved))
  return m
}

export async function createSpellCheckerFromImage(image: SpellImage): Promise<SpellChecker> {
  const m = await restoreModule(image)
  const { language, handle } = image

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

  const isKnown = (word: string): boolean =>
    withWord(word, (ptr) => m._Hunspell_spell(handle, ptr) !== 0)

  const takesObjectParticle = (word: string): boolean =>
    isKnown(word) && isKnown(word + (endsInConsonant(word) ? '을' : '를'))

  const startsWithNoun = (word: string): boolean => {
    for (let end = SHORTEST_NOUN; end <= word.length; end++)
      if (takesObjectParticle(word.slice(0, end))) return true
    return false
  }

  const isKoreanCompound = (word: string): boolean => {
    if (word.length > LONGEST_COMPOUND) return false
    const failed = new Set<number>()
    const passesFrom = (start: number): boolean => {
      if (failed.has(start)) return false
      for (let end = start + SHORTEST_NOUN; end <= word.length - SHORTEST_NOUN; end++) {
        if (!takesObjectParticle(word.slice(start, end))) continue
        const rest = word.slice(end)
        if ((isKnown(rest) && startsWithNoun(rest)) || passesFrom(end)) return true
      }
      failed.add(start)
      return false
    }
    return passesFrom(0)
  }

  const isWrong = (word: string): boolean =>
    !isKnown(word) && !(language === 'ko' && isKoreanCompound(word))

  const dictionarySuggestions = (word: string): string[] =>
    withWord(word, (ptr) => {
      const count = m._Hunspell_suggest(handle, listSlot, ptr)
      const base = m.HEAPU32[listSlot >> 2] ?? 0
      const words: string[] = []
      if (count > 0 && base !== 0) {
        const limit = Math.min(count, MAX_SUGGESTIONS)
        for (let i = 0; i < limit; i++) {
          const entry = m.HEAPU32[(base >> 2) + i]
          if (entry) words.push(readCString(entry))
        }
        m._Hunspell_free_list(handle, listSlot, count)
      }
      return words
    })

  const isNounOrCompound = (word: string): boolean =>
    takesObjectParticle(word) || (!isKnown(word) && isKoreanCompound(word))

  /** The dictionary has no compounds to suggest, so the longest right part keeps its place. */
  const compoundSuggestions = (word: string): string[] => {
    const found: string[] = []
    for (let end = word.length - SHORTEST_NOUN; end >= SHORTEST_NOUN; end--) {
      const head = word.slice(0, end)
      if (!isNounOrCompound(head)) continue
      for (const tail of dictionarySuggestions(word.slice(end))) found.push(head + tail)
      break
    }
    for (let start = SHORTEST_NOUN; start <= word.length - SHORTEST_NOUN; start++) {
      const tail = word.slice(start)
      if (isWrong(tail) || !startsWithNoun(tail)) continue
      for (const head of dictionarySuggestions(word.slice(0, start))) found.push(head + tail)
      break
    }
    return found.filter((suggestion) => !isWrong(suggestion))
  }

  const suggestKorean = (word: string): string[] => {
    const compounds = compoundSuggestions(word)
    if (compounds.length && word.length > LONGEST_SIMPLE_WORD) return compounds
    const whole = dictionarySuggestions(word)
    return [...new Set([...whole.slice(0, 3), ...compounds, ...whole.slice(3)])]
  }

  return {
    isMisspelled(word: string): boolean {
      const plain = normalizeWord(word)
      if (checkedLanguageOf(plain) !== language) return false
      return plain.split(KOREAN_WORD_JOINER).some((part) => part !== '' && isWrong(part))
    },
    suggest(word: string): string[] {
      const plain = normalizeWord(word)
      if (checkedLanguageOf(plain) !== language) return []
      if (language !== 'ko') return dictionarySuggestions(plain)
      const parts = plain.split(KOREAN_WORD_JOINER)
      const wrong = parts.findIndex((part) => part !== '' && isWrong(part))
      if (wrong < 0) return []
      return suggestKorean(parts[wrong]!)
        .slice(0, MAX_SUGGESTIONS)
        .map((right) => parts.with(wrong, right).join(KOREAN_WORD_JOINER))
    },
    addWord(word: string): void {
      const plain = normalizeWord(word.trim())
      if (checkedLanguageOf(plain) !== language) return
      const entry = language === 'ko' ? plain.normalize('NFD') : plain
      withWord(entry, (ptr) => {
        m._Hunspell_add(handle, ptr)
      })
    },
  }
}

export function loadSpellChecker(request: SpellRequest): Promise<SpellChecker> {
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
    worker.postMessage(request)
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

function store(key: string, value: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage may be unavailable or full; the page still holds the value.
  }
}

let state: SpellState = { status: 'idle' }
const checkers = new Map<SpellLanguage, SpellChecker>()
let storageKey = DEFAULT_STORAGE_KEY
let learned = new Set<string>()
let learnedLower = new Set<string>()
let activeLanguages: readonly SpellLanguage[] = SPELL_LANGUAGES
const sessionIgnored = new Set<string>()
const listeners = new Set<() => void>()
const dictionaryListeners = new Set<() => void>()
let settled: Promise<SpellState> = Promise.resolve(state)
let storageWatched = false

const setState = (next: SpellState) => {
  state = next
  for (const listener of listeners) listener()
}

const notifyDictionaryChange = () => {
  for (const listener of dictionaryListeners) listener()
}

function setLearned(words: Set<string>): void {
  const added = [...words].filter((word) => !learned.has(word))
  learned = words
  learnedLower = new Set([...words].map((word) => word.toLowerCase()))
  if (added.length === 0) return
  for (const checker of checkers.values()) {
    for (const word of added) checker.addWord(word)
  }
}

function reloadFromStorage(): void {
  setLearned(readStoredWords(storageKey))
  activeLanguages = readStoredLanguages()
}

function watchStorage(): void {
  if (storageWatched || typeof window === 'undefined' || !window.addEventListener) return
  storageWatched = true
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== storageKey && event.key !== LANGUAGES_STORAGE_KEY) {
      return
    }
    reloadFromStorage()
    notifyDictionaryChange()
  })
}

export const getSpellState = (): SpellState => state

export function subscribeSpellState(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function subscribeSpellDictionary(listener: () => void): () => void {
  dictionaryListeners.add(listener)
  return () => dictionaryListeners.delete(listener)
}

export const whenSpellSettled = (): Promise<SpellState> => settled

export function getLearnedWords(): string[] {
  const stored = readStoredWords(storageKey)
  if (stored.size !== learned.size || [...stored].some((word) => !learned.has(word))) {
    setLearned(stored)
  }
  return [...learned]
}

export function isWordMisspelled(word: string): boolean {
  if (!word) return false
  const plain = normalizeWord(word)
  if (learned.has(plain) || learnedLower.has(plain.toLowerCase()) || sessionIgnored.has(plain)) {
    return false
  }
  const language = checkedLanguageOf(plain)
  if (!language || !activeLanguages.includes(language)) return false
  return checkers.get(language)?.isMisspelled(word) ?? false
}

export function getWordSuggestions(word: string): string[] {
  const language = checkedLanguageOf(normalizeWord(word))
  return (language && checkers.get(language)?.suggest(word)) ?? []
}

export function updateSpellWord(word: string, known: boolean, persist: boolean): void {
  const plain = normalizeWord(word.trim())
  if (!plain) return
  if (known) {
    if (persist) {
      sessionIgnored.delete(plain)
      const merged = readStoredWords(storageKey)
      for (const existing of learned) merged.add(existing)
      const added = !merged.has(plain)
      merged.add(plain)
      setLearned(merged)
      if (added) store(storageKey, [...learned])
      notifyDictionaryChange()
    } else {
      sessionIgnored.add(plain)
      notifyDictionaryChange()
    }
  } else {
    sessionIgnored.delete(plain)
    notifyDictionaryChange()
  }
}

const spellLanguagesIn = (value: unknown): SpellLanguage[] =>
  Array.isArray(value) ? SPELL_LANGUAGES.filter((language) => value.includes(language)) : []

function readStoredLanguages(): readonly SpellLanguage[] {
  try {
    const stored = spellLanguagesIn(JSON.parse(localStorage.getItem(LANGUAGES_STORAGE_KEY) ?? '[]'))
    return stored.length ? stored : SPELL_LANGUAGES
  } catch {
    return SPELL_LANGUAGES
  }
}

export const getSpellLanguages = () => ({
  active: [...activeLanguages],
  available: [...SPELL_LANGUAGES],
})

export function setSpellLanguages(languages: unknown): ReturnType<typeof getSpellLanguages> {
  const next = spellLanguagesIn(languages)
  if (next.length) {
    activeLanguages = next
    store(LANGUAGES_STORAGE_KEY, next)
    notifyDictionaryChange()
  }
  return getSpellLanguages()
}

export interface StartSpellingOptions {
  storageKey?: string
  onLanguageReady?: () => void
  onDictionaryChange?: () => void
  onFailed?: (error: string) => void
}

export function startSpelling(sources: SpellSources, options: StartSpellingOptions = {}): void {
  storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY
  watchStorage()
  reloadFromStorage()
  sessionIgnored.clear()
  checkers.clear()
  if (options.onDictionaryChange) subscribeSpellDictionary(options.onDictionaryChange)
  setState({ status: 'loading' })
  const loads = SPELL_LANGUAGES.map(async (language) => {
    const checker = await loadSpellChecker({
      wasm: sources.wasm,
      language,
      ...sources.dictionaries[language],
    })
    for (const word of learned) checker.addWord(word)
    checkers.set(language, checker)
    options.onLanguageReady?.()
  })
  settled = Promise.allSettled(loads).then((results) => {
    const failure = results.find((result) => result.status === 'rejected')
    if (!failure) {
      setState({ status: 'ready' })
      return state
    }
    const { reason } = failure
    const message = reason instanceof Error ? reason.message : String(reason)
    setState({ status: 'failed', error: message })
    options.onFailed?.(message)
    return state
  })
}
