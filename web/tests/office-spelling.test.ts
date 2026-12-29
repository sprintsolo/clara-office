import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import createModule from 'hunspell-wasm/wasm/hunspell.js'
import { findSpellWords, wordAtOffset } from '../runtime/dom-spell'
import { SPELL_DICTIONARY } from '../runtime/kept-names'
import {
  createSpellCheckerFromImage,
  getLearnedWords,
  isWordMisspelled,
  updateSpellWord,
  type SpellChecker,
} from '../runtime/spell'
import {
  readDictionary,
  SPELL_LANGUAGES,
  type SpellDictionaryText,
  type SpellImage,
  type SpellLanguage,
} from '../runtime/spell-image'
import { runSheetSpellCheck, tokenizeCellText } from '../runtime/stub/sheets-spell-check'
import { loadLearnedWords, saveLearnedWords } from '../runtime/stub/sheets-spellcheck-pref'

vi.hoisted(() => Object.assign(globalThis, { self: { name: 'other en' } }))

const here = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))
const wasmBytes = readFileSync(here('../node_modules/hunspell-wasm/wasm/hunspell.wasm'))
const dictionary = (name: string): SpellDictionaryText => ({
  aff: readFileSync(here(`../node_modules/dictionary-${name}/index.${part('aff')}`), 'utf8'),
  dic: readFileSync(here(`../node_modules/dictionary-${name}/index.${part('dic')}`), 'utf8'),
})
const part = (ext: 'aff' | 'dic') => ext

async function buildImage(language: SpellLanguage): Promise<SpellImage> {
  const m = await createModule({ wasmBinary: new Uint8Array(wasmBytes) })
  const handle = readDictionary(m, language, dictionary(language === 'ko' ? 'ko' : 'en'))
  const wasm = wasmBytes.buffer.slice(
    wasmBytes.byteOffset,
    wasmBytes.byteOffset + wasmBytes.byteLength,
  )
  return { language, wasm, memory: m.HEAPU8.slice().buffer as ArrayBuffer, handle }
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

describe('DOM spell tokenization matches Word Korean and English rules', () => {
  test('skips digit-prefixed Hangul and non-Korean unspaced scripts, keeps Korean words', () => {
    const text =
      '계약은 3개월간 유효하고, 갑은 5백만원을 30일이내에 시ㆍ도지사에게 낸다. API를 漢字 손헤배상 recieve'
    const words = findSpellWords(text).map((token) => token.word)
    expect(words).not.toContain('개월간')
    expect(words).not.toContain('백만원을')
    expect(words).not.toContain('일이내에')
    expect(words).not.toContain('漢字')
    expect(words).toContain('시ㆍ도지사에게')
    expect(words).toContain('손헤배상')
    expect(words).toContain('recieve')

    const flagged = words.filter((word) => checker.isMisspelled(word))
    expect(flagged).toEqual(['손헤배상', 'recieve'])
  })

  test('wordAtOffset locates words cleanly at boundaries and interior offsets', () => {
    const text = 'We recieve 손헤배상 today.'
    expect(wordAtOffset(text, 3)?.word).toBe('recieve')
    expect(wordAtOffset(text, 10)?.word).toBe('recieve')
    expect(wordAtOffset(text, 12)?.word).toBe('손헤배상')
    expect(wordAtOffset(text, 22)).toBeNull()
  })
})

describe('Sheets spell check follows Word Korean rules', () => {
  test('skips digit-prefixed Hangul and flags only real English and Korean mistakes', () => {
    const cellText =
      '갑은 을에게 3개월간 5백만원을 30일이내에 API를 통해 漢字 시ㆍ도지사에게 지급하고 손헤배상 역활에 recieve'
    const tokens = tokenizeCellText(cellText)
    expect(tokens).not.toContain('개월간')
    expect(tokens).not.toContain('백만원을')
    expect(tokens).not.toContain('일이내에')

    const findings = runSheetSpellCheck(
      [{ sheetId: 's1', sheetName: 'Sheet1', address: 'A1', row: 0, column: 0, text: cellText }],
      {
        isWordMisspelled: (word) => checker.isMisspelled(word),
        getWordSuggestions: (word) => checker.suggest(word),
      },
      new Set(),
      new Set(),
    )
    expect(findings.map((finding) => finding.word)).toEqual(['손헤배상', '역활에', 'recieve'])
    expect(findings[0]?.suggestions).toContain('손해배상')
    expect(findings[1]?.suggestions).toContain('역할에')
    expect(findings[2]?.suggestions).toContain('receive')
  })
})

describe('Shared custom dictionary across editors', () => {
  test('Sheets learned words read and write the shared storage key and match case-insensitively', () => {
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
      updateSpellWord('ClaraTerm', true, true)
      expect(loadLearnedWords()).toContain('ClaraTerm')

      saveLearnedWords(['claraterm', 'sheetsuniq', '클라라사전어'])
      const persisted = JSON.parse(store.get(SPELL_DICTIONARY) ?? '[]') as string[]
      expect(persisted).toContain('ClaraTerm')
      expect(persisted).toContain('sheetsuniq')
      expect(persisted).toContain('클라라사전어')
      expect(persisted.filter((w) => w.toLowerCase() === 'claraterm')).toHaveLength(1)

      expect(getLearnedWords()).toContain('sheetsuniq')
      expect(isWordMisspelled('SheetsUniq')).toBe(false)
      expect(isWordMisspelled('클라라사전어')).toBe(false)
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      })
    }
  })
})
