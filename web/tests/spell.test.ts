import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test } from 'vitest'
import createModule from 'hunspell-wasm/wasm/hunspell.js'
import { createHunspellFromStrings } from 'hunspell-wasm'
import {
  createSpellCheckerFromImage,
  getWordSuggestions,
  isWordMisspelled,
  updateSpellWord,
  type SpellChecker,
} from '../runtime/spell'
import type { SpellImage } from '../runtime/spell-image'

const here = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))
const wasmBytes = readFileSync(here('../node_modules/hunspell-wasm/wasm/hunspell.wasm'))
const affText = readFileSync(here('../node_modules/dictionary-en/index.aff'), 'utf8')
const dicText = readFileSync(here('../node_modules/dictionary-en/index.dic'), 'utf8')

async function buildEnglishImage(): Promise<SpellImage> {
  const m = await createModule({ wasmBinary: new Uint8Array(wasmBytes) })
  const encoder = new TextEncoder()
  const writeCString = (value: string) => {
    const encoded = encoder.encode(`${value}\0`)
    const ptr = m._malloc(encoded.length)
    m.HEAPU8.set(encoded, ptr)
    return ptr
  }
  m.FS.writeFile('en.aff', affText)
  m.FS.writeFile('en.dic', dicText)
  const affPtr = writeCString('en.aff')
  const dicPtr = writeCString('en.dic')
  const en = m._Hunspell_create(affPtr, dicPtr)
  m._free(affPtr)
  m._free(dicPtr)
  m.FS.unlink('en.aff')
  m.FS.unlink('en.dic')
  const wasm = wasmBytes.buffer.slice(
    wasmBytes.byteOffset,
    wasmBytes.byteOffset + wasmBytes.byteLength,
  )
  const memory = m.HEAPU8.slice().buffer as ArrayBuffer
  return { wasm, memory, en }
}

describe('English spell checker image', () => {
  test('restored WASM image matches a fresh Hunspell instance and skips non-Latin words', async () => {
    const [image, reference] = await Promise.all([
      buildEnglishImage(),
      createHunspellFromStrings(affText, dicText),
    ])
    const checker: SpellChecker = await createSpellCheckerFromImage(image)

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
    expect(checker.isMisspelled('한글')).toBe(false)
    expect(checker.isMisspelled('API를')).toBe(false)
    expect(checker.isMisspelled('12345')).toBe(false)
    expect(checker.suggest('한글')).toEqual([])

    expect(checker.isMisspelled('claraoffice')).toBe(true)
    checker.addWord('claraoffice')
    expect(checker.isMisspelled('claraoffice')).toBe(false)

    reference.dispose()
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

  afterEach(() => {
    updateSpellWord('sessiononly', false, false)
  })
})
