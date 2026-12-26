import type { HunspellWasmModule } from 'hunspell-wasm/wasm/hunspell.js'

export const SPELL_LANGUAGES = ['en-US', 'ko'] as const
export type SpellLanguage = (typeof SPELL_LANGUAGES)[number]

export interface SpellDictionary {
  aff: string
  dic: string
}

export interface SpellSources {
  wasm: string
  /** addresses of the files */
  dictionaries: Record<SpellLanguage, SpellDictionary>
}

export interface SpellImage {
  wasm: ArrayBuffer
  memory: ArrayBuffer
  handles: Record<SpellLanguage, number>
}

export type SpellWorkerReply = { ok: true; image: SpellImage } | { ok: false; error: string }

/** Nouns of ordinary contracts that the Korean dictionary lacks or holds without their particles. */
const KOREAN_NOUNS = `
  을 본계약 전항 각호 전대차 가등기 상계 검수 간인 기명날인 경과실 선관주의 위약벌 경업 대항력
  양도인 양수인 도급인 수급인 하수급인 위임인 수임인 위탁자 수탁자 처리자 발주처 수주자
  재위탁 재하도급 선급금 정산금 투자금 시설비 필요비 유익비 보통주 우선주
  해지권 해제권 질권 유치권 담보권 점유권 변제권 실시권 인격권 인수권 디자인권 실용신안권
  체결일 발생일 기산일 영업일 납품물 발주서 부속서 지시서 공급망 스타트업 클라우드
`
  .trim()
  .split(/\s+/)

export const endsInConsonant = (word: string): boolean =>
  (word.charCodeAt(word.length - 1) - 0xac00) % 28 > 0

/**
 * The dictionary is written in decomposed letters. A noun gets its particles from its entry 10 of
 * endings after a consonant and 25 after a vowel. A word added through Hunspell's API gets none.
 */
const nounEntry = (noun: string): string =>
  `${noun.normalize('NFD')}/${endsInConsonant(noun) ? 10 : 25}\n`

const withOurNouns = (dic: string): string =>
  dic.replace(/\n*$/, '\n') + KOREAN_NOUNS.map(nounEntry).join('')

/** Reads the dictionaries into the module's memory, which can then be handed to another module. */
export function readDictionaries(
  m: HunspellWasmModule,
  texts: Record<SpellLanguage, SpellDictionary>,
): Record<SpellLanguage, number> {
  const encoder = new TextEncoder()
  const cString = (value: string): number => {
    const encoded = encoder.encode(`${value}\0`)
    const ptr = m._malloc(encoded.length)
    m.HEAPU8.set(encoded, ptr)
    return ptr
  }
  const read = (language: SpellLanguage): number => {
    const { aff, dic } = texts[language]
    m.FS.writeFile('aff', aff)
    m.FS.writeFile('dic', language === 'ko' ? withOurNouns(dic) : dic)
    const affPtr = cString('aff')
    const dicPtr = cString('dic')
    const handle = m._Hunspell_create(affPtr, dicPtr)
    m._free(affPtr)
    m._free(dicPtr)
    m.FS.unlink('aff')
    m.FS.unlink('dic')
    if (!handle) throw new Error(`failed to read the spelling dictionary for ${language}`)
    return handle
  }
  return { 'en-US': read('en-US'), ko: read('ko') }
}
