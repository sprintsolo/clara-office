import createModule, { type HunspellWasmModule } from 'hunspell-wasm/wasm/hunspell.js'
import { LANGUAGES_CHECKED, SPELL_DICTIONARY } from './kept-names'
import {
  endsInConsonant,
  SPELL_LANGUAGES,
  type SpellBatchRequest,
  type SpellImage,
  type SpellLanguage,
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
const OS_PAGE_BYTES = 16384
const COPY_SLICE_BYTES = 256 * 1024
const COPY_SLICE_MS = 4
const FRAME_FALLBACK_MS = 100
const LARGE_SNAPSHOT_BYTES = 8 * 1024 * 1024

const normalizeWord = (word: string): string => word.normalize('NFC').replaceAll('’', "'")

const checkedLanguageOf = (word: string): SpellLanguage | undefined =>
  SPELL_LANGUAGES.find((language) => LETTERS[language].test(word))

function releaseBuffer(buffer: ArrayBuffer): void {
  if (typeof buffer.transfer !== 'function' || buffer.detached) return
  try {
    buffer.transfer(0)
  } catch {}
}

function hasNonZero(bytes: Uint8Array, start: number, end: number): boolean {
  const alignedEnd = start + ((end - start) & ~3)
  if (((bytes.byteOffset + start) & 3) === 0 && alignedEnd > start) {
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset + start, (alignedEnd - start) >> 2)
    for (let i = 0; i < words.length; i++) if (words[i] !== 0) return true
    for (let i = alignedEnd; i < end; i++) if (bytes[i] !== 0) return true
    return false
  }
  for (let i = start; i < end; i++) if (bytes[i] !== 0) return true
  return false
}

const yieldToMain = (): Promise<void> =>
  typeof MessageChannel === 'function'
    ? new Promise((resolve) => {
        const channel = new MessageChannel()
        channel.port1.onmessage = () => {
          channel.port1.close()
          channel.port2.close()
          resolve()
        }
        channel.port2.postMessage(null)
      })
    : new Promise((resolve) => setTimeout(resolve, 0))

const yieldToFrame = (): Promise<void> =>
  typeof requestAnimationFrame === 'function' &&
  !(typeof document !== 'undefined' && document.hidden)
    ? new Promise((resolve) => {
        let done = false
        const finish = () => {
          if (done) return
          done = true
          clearTimeout(timer)
          cancelAnimationFrame(frame)
          resolve()
        }
        const frame = requestAnimationFrame(finish)
        const timer = setTimeout(finish, FRAME_FALLBACK_MS)
      })
    : yieldToMain()

async function copyNonZeroPages(target: Uint8Array, source: Uint8Array): Promise<void> {
  const yieldSlice = source.byteLength > LARGE_SNAPSHOT_BYTES ? yieldToFrame : yieldToMain
  let processed = 0
  let sliceStart = performance.now()
  for (let offset = 0; offset < source.byteLength; offset += OS_PAGE_BYTES) {
    const end = Math.min(offset + OS_PAGE_BYTES, source.byteLength)
    if (hasNonZero(source, offset, end) || hasNonZero(target, offset, end)) {
      target.set(source.subarray(offset, end), offset)
    }
    processed += end - offset
    if (
      processed >= COPY_SLICE_BYTES &&
      end < source.byteLength &&
      performance.now() - sliceStart >= COPY_SLICE_MS
    ) {
      processed = 0
      await yieldSlice()
      sliceStart = performance.now()
    }
  }
  const tailStart = source.byteLength
  const firstTailEnd = Math.min(
    Math.ceil(tailStart / OS_PAGE_BYTES) * OS_PAGE_BYTES,
    target.byteLength,
  )
  if (tailStart < firstTailEnd && hasNonZero(target, tailStart, firstTailEnd)) {
    target.fill(0, tailStart, firstTailEnd)
  }
  for (let offset = firstTailEnd; offset < target.byteLength; offset += OS_PAGE_BYTES) {
    const end = Math.min(offset + OS_PAGE_BYTES, target.byteLength)
    if (hasNonZero(target, offset, end)) target.fill(0, offset, end)
  }
}

async function restoreModule(image: SpellImage): Promise<HunspellWasmModule> {
  const { wasm, memory: saved, memoryBytes } = image
  try {
    let memory: WebAssembly.Memory | null = null
    let failInstantiate!: (error: unknown) => void
    const failed = new Promise<never>((_, reject) => {
      failInstantiate = reject
    })
    const targetBytes = Math.max(memoryBytes ?? saved.byteLength, saved.byteLength)
    const modulePromise = createModule({
      instantiateWasm(imports, receiveInstance) {
        const instantiate =
          wasm instanceof WebAssembly.Module
            ? WebAssembly.instantiate(wasm, imports)
            : WebAssembly.instantiate(wasm, imports).then(({ instance }) => instance)
        void instantiate
          .then((instance) => {
            const exported = Object.values(instance.exports).find(
              (value): value is WebAssembly.Memory => value instanceof WebAssembly.Memory,
            )
            if (!exported) {
              throw new Error('spelling module exports no WebAssembly memory')
            }
            memory = exported
            const missing = targetBytes - memory.buffer.byteLength
            if (missing > 0) memory.grow(Math.ceil(missing / WASM_PAGE_BYTES))
            receiveInstance(instance)
          })
          .catch(failInstantiate)
        return {}
      },
    })
    const m = await Promise.race([modulePromise, failed])
    if (!memory) throw new Error('spelling module did not initialize memory')
    await copyNonZeroPages(
      new Uint8Array((memory as WebAssembly.Memory).buffer),
      new Uint8Array(saved),
    )
    return m
  } finally {
    releaseBuffer(saved)
  }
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

  const toDictionaryForm = (word: string): string =>
    language === 'ko' ? word.normalize('NFD') : word

  const isKnown = (word: string): boolean =>
    withWord(toDictionaryForm(word), (ptr) => m._Hunspell_spell(handle, ptr) !== 0)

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
    withWord(toDictionaryForm(word), (ptr) => {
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
      withWord(toDictionaryForm(plain), (ptr) => {
        m._Hunspell_add(handle, ptr)
      })
    },
  }
}

const WORKER_TEARDOWN_DELAY_MS = 80

function loadSpellCheckers(request: SpellBatchRequest): Map<SpellLanguage, Promise<SpellChecker>> {
  const languages = Object.keys(request.dictionaries) as SpellLanguage[]
  const promises = new Map<SpellLanguage, Promise<SpellChecker>>()
  if (languages.length === 0) return promises
  const worker = new Worker(new URL('./spell.worker.ts', import.meta.url), {
    type: 'module',
    name: 'spell',
  })
  const pending = new Map<
    SpellLanguage,
    { resolve(checker: SpellChecker): void; reject(error: Error): void }
  >()
  for (const language of languages) {
    promises.set(
      language,
      new Promise<SpellChecker>((resolve, reject) => {
        pending.set(language, { resolve, reject })
      }),
    )
  }
  const toError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)))
  const finishIfDone = (): boolean => {
    if (pending.size > 0) return false
    worker.terminate()
    return true
  }
  const failAll = (error: unknown) => {
    const err = toError(error)
    for (const waiter of pending.values()) waiter.reject(err)
    pending.clear()
    worker.terminate()
  }
  worker.onerror = (event) => failAll(event.message || 'spelling worker failed')
  worker.onmessageerror = () => failAll('spelling worker sent an unreadable reply')
  worker.onmessage = ({ data }: MessageEvent<SpellWorkerReply>) => {
    const waiter = pending.get(data.language)
    if (!waiter) return
    pending.delete(data.language)
    const terminated = finishIfDone()
    if (!data.ok) return waiter.reject(toError(data.error))
    const restore = () => {
      void createSpellCheckerFromImage(data.image).then(waiter.resolve, (error) =>
        waiter.reject(toError(error)),
      )
    }
    if (terminated && data.image.memory.byteLength > LARGE_SNAPSHOT_BYTES) {
      setTimeout(restore, WORKER_TEARDOWN_DELAY_MS)
      return
    }
    restore()
  }
  worker.postMessage(request)
  return promises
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
let storageKey = SPELL_DICTIONARY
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
    if (event.key !== null && event.key !== storageKey && event.key !== LANGUAGES_CHECKED) {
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
    const stored = spellLanguagesIn(JSON.parse(localStorage.getItem(LANGUAGES_CHECKED) ?? '[]'))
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
    store(LANGUAGES_CHECKED, next)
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
  storageKey = options.storageKey ?? SPELL_DICTIONARY
  watchStorage()
  reloadFromStorage()
  sessionIgnored.clear()
  checkers.clear()
  if (options.onDictionaryChange) subscribeSpellDictionary(options.onDictionaryChange)
  setState({ status: 'loading' })
  const batch = loadSpellCheckers({
    wasm: sources.wasm,
    dictionaries: sources.dictionaries,
  })
  const loads = SPELL_LANGUAGES.map(async (language) => {
    const checker = await batch.get(language)!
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
