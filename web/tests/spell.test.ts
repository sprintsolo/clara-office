import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import createModule from 'hunspell-wasm/wasm/hunspell.js'
import { createHunspellFromStrings } from 'hunspell-wasm'
import {
  createSpellCheckerFromImage,
  getSpellLanguages,
  getWordSuggestions,
  isWordMisspelled,
  setSpellLanguages,
  updateSpellWord,
  type SpellChecker,
} from '../runtime/spell'
import {
  readDictionary,
  snapshotMemory,
  SPELL_LANGUAGES,
  type SpellDictionaryText,
  type SpellImage,
  type SpellLanguage,
} from '../runtime/spell-image'
import { KOREAN_MISTAKES } from './korean-mistakes'

const here = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))
const wasmBytes = readFileSync(here('../node_modules/hunspell-wasm/wasm/hunspell.wasm'))
const dictionary = (name: string): SpellDictionaryText => ({
  aff: readFileSync(here(`../node_modules/dictionary-${name}/index.aff`), 'utf8'),
  dic: readFileSync(here(`../node_modules/dictionary-${name}/index.dic`), 'utf8'),
})
const english = dictionary('en')

async function buildImage(language: SpellLanguage): Promise<SpellImage> {
  const m = await createModule({ wasmBinary: new Uint8Array(wasmBytes) })
  const handle = readDictionary(m, language, language === 'ko' ? dictionary('ko') : english)
  const wasm = await WebAssembly.compile(wasmBytes)
  const { memory, memoryBytes } = snapshotMemory(m.HEAPU8)
  return { language, wasm, memory, memoryBytes, handle }
}

let checker: SpellChecker
beforeAll(async () => {
  const each = await Promise.all(
    SPELL_LANGUAGES.map(async (language) =>
      createSpellCheckerFromImage(await buildImage(language)),
    ),
  )
  checker = {
    isMisspelled: (word) => each.some((one) => one.isMisspelled(word)),
    suggest: (word) => each.flatMap((one) => one.suggest(word)),
    addWord: (word) => each.forEach((one) => one.addWord(word)),
  }
})
const marked = (words: string) => words.split(' ').filter((word) => checker.isMisspelled(word))

describe('English spell checker image', () => {
  test('restored WASM image matches a fresh Hunspell instance', async () => {
    const reference = await createHunspellFromStrings(english.aff, english.dic)

    const words = [
      'clean',
      'receive',
      "don't",
      'don’t',
      'mispeled',
      'recieve',
      'wrnog',
      'hedder',
      'plmokn',
      'goverment',
      'freind',
    ]
    for (const word of words) {
      const plain = word.replaceAll('’', "'")
      expect(checker.isMisspelled(word), word).toBe(!reference.testSpelling(plain))
      if (checker.isMisspelled(word)) {
        expect(checker.suggest(word), word).toEqual(
          reference.getSpellingSuggestions(plain).slice(0, 5),
        )
      }
    }

    expect(checker.suggest('recieve')).toContain('receive')
    expect(checker.suggest('goverment')).toEqual(['government'])
    expect(checker.isMisspelled('claraoffice')).toBe(true)
    checker.addWord('claraoffice')
    expect(checker.isMisspelled('claraoffice')).toBe(false)

    reference.dispose()
  })

  test('trimmed snapshot detaches its transfer buffer after restoring the WASM module', async () => {
    const image = await buildImage('en-US')
    expect(image.memory.byteLength).toBeLessThan(image.memoryBytes!)
    const restored = await createSpellCheckerFromImage(image)
    expect(image.memory.byteLength).toBe(0)
    expect(restored.isMisspelled('recieve')).toBe(true)
    expect(restored.isMisspelled('receive')).toBe(false)
  })

  test('failed WASM restoration still detaches the transferred snapshot buffer', async () => {
    const memory = new ArrayBuffer(1024)
    await expect(
      createSpellCheckerFromImage({
        language: 'en-US',
        wasm: new ArrayBuffer(8),
        memory,
        memoryBytes: 65536,
        handle: 1,
      }),
    ).rejects.toThrow()
    expect(memory.byteLength).toBe(0)
  })

  test('small snapshots restore without waiting for animation frames while large snapshots yield per frame', async () => {
    let rafCalls = 0
    const prevRaf = globalThis.requestAnimationFrame
    const prevCancel = globalThis.cancelAnimationFrame
    const prevNow = performance.now.bind(performance)
    let fakeNow = 0
    performance.now = () => {
      fakeNow += 5
      return fakeNow
    }
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafCalls++
      queueMicrotask(() => cb(fakeNow))
      return rafCalls
    }) as typeof requestAnimationFrame
    globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame
    try {
      const small = await buildImage('en-US')
      await createSpellCheckerFromImage(small)
      expect(rafCalls).toBe(0)

      const large = await buildImage('ko')
      await createSpellCheckerFromImage(large)
      expect(rafCalls).toBeGreaterThan(0)
    } finally {
      performance.now = prevNow
      globalThis.requestAnimationFrame = prevRaf
      globalThis.cancelAnimationFrame = prevCancel
    }
  })

  test('updateSpellWord distinguishes permanent additions from session ignores', () => {
    const store = new Map<string, string>()
    const prevStorage = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    })
    try {
      updateSpellWord('sessiononly', true, false)
      expect(store.get('clara-office:spell-dictionary')).toBeUndefined()
      updateSpellWord('learnedword', true, true)
      expect(JSON.parse(store.get('clara-office:spell-dictionary') ?? '[]')).toContain(
        'learnedword',
      )
      updateSpellWord('sessiononly', false, false)
      expect(JSON.parse(store.get('clara-office:spell-dictionary') ?? '[]')).toContain(
        'learnedword',
      )
      expect(isWordMisspelled('learnedword')).toBe(false)
      expect(getWordSuggestions('learnedword')).toEqual([])
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      })
    }
  })

  test('a language is switched off by itself, and the last one stays on', () => {
    expect(getSpellLanguages()).toEqual({ active: ['en-US', 'ko'], available: ['en-US', 'ko'] })
    expect(setSpellLanguages(['ko']).active).toEqual(['ko'])
    expect(setSpellLanguages([]).active).toEqual(['ko'])
    expect(setSpellLanguages(['fr', 'en-US']).active).toEqual(['en-US'])
    setSpellLanguages(['en-US', 'ko'])
  })

  afterEach(() => {
    updateSpellWord('sessiononly', false, false)
  })
})

describe('Korean spelling', () => {
  test('at least 110 of the 123 collected mistakes are caught', () => {
    expect(KOREAN_MISTAKES).toHaveLength(123)
    const caught = KOREAN_MISTAKES.filter(([wrong]) => checker.isMisspelled(wrong))
    expect(caught.length).toBeGreaterThanOrEqual(110)
  })

  test.each([
    ['손헤배상', '손해배상'],
    ['게약서', '계약서'],
    ['계약를', '계약을'],
    ['역활', '역할'],
    ['안녕하새요', '안녕하세요'],
    ['손헤배상책임을', '손해배상책임을'],
    ['비밀유지으무를', '비밀유지의무를'],
    ['주식ㆍ채귄을', '주식ㆍ채권을'],
  ])('%s is offered %s', (wrong, right) => {
    expect(checker.suggest(wrong)).toContain(right)
  })

  test('the terms of a contract are not marked, with any particle', () => {
    expect(marked('갑은 갑이 갑의 을은 을이 을의 을에게 을과 을로 을에 을을 을도')).toEqual([])
    expect(marked('시ㆍ도지사는 성명ㆍ주소 주식ㆍ채권을')).toEqual([])
    expect(marked('가 나 다 라 마 바 사 아 자 차 카 타 파 하')).toEqual([])
    expect(marked('각호의 전항의 선급금을 위약벌은 수탁자에게 하수급인이 기명날인을')).toEqual([])
  })

  test('nouns written together pass only when each part is one', () => {
    expect(marked('근로계약서에 비밀유지의무를 손해배상책임을 개인정보처리자는')).toEqual([])
    expect(marked('어의없다 손헤배상책임을 근로게약서에')).toEqual([
      '어의없다',
      '손헤배상책임을',
      '근로게약서에',
    ])
  })

  test('decomposed letters are read as the same word', () => {
    expect(checker.isMisspelled('계약을'.normalize('NFD'))).toBe(false)
    expect(checker.isMisspelled('계약를'.normalize('NFD'))).toBe(true)
  })

  test('mixed words and other scripts are never marked and get no suggestions', () => {
    const others = 'API를 api를 PDF로 漢字를 漢字 かな договор 12345'
    expect(marked(others)).toEqual([])
    expect(others.split(' ').flatMap((word) => checker.suggest(word))).toEqual([])
  })

  test('an added Korean word is known and offered', () => {
    expect(checker.isMisspelled('워터마크')).toBe(true)
    checker.addWord('워터마크')
    expect(checker.isMisspelled('워터마크')).toBe(false)
    expect(checker.suggest('워터마쿠')).toContain('워터마크')
  })

  test('a long run of nouns is answered at once', () => {
    const start = performance.now()
    expect(checker.isMisspelled(`${'학교'.repeat(14)}꾜꾜`)).toBe(true)
    expect(performance.now() - start).toBeLessThan(200)
  })
})
