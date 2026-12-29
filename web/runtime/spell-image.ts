import type { HunspellWasmModule } from 'hunspell-wasm/wasm/hunspell.js'

export const SPELL_LANGUAGES = ['en-US', 'ko'] as const
export type SpellLanguage = (typeof SPELL_LANGUAGES)[number]

export interface SpellDictionaryUrls {
  affUrl: string
  dicUrl: string
}

export interface SpellDictionaryText {
  aff: string
  dic: string
}

export interface SpellSources {
  wasm: string
  dictionaries: Record<SpellLanguage, SpellDictionaryUrls>
}

export interface SpellBatchRequest {
  wasm: string
  dictionaries: Partial<Record<SpellLanguage, SpellDictionaryUrls>>
}

export interface SpellImage {
  language: SpellLanguage
  wasm: ArrayBuffer | WebAssembly.Module
  memory: ArrayBuffer
  memoryBytes?: number
  handle: number
}

export type SpellWorkerReply =
  | { ok: true; language: SpellLanguage; image: SpellImage }
  | { ok: false; language: SpellLanguage; error: string }

export function snapshotMemory(heap: Uint8Array): { memory: ArrayBuffer; memoryBytes: number } {
  let used = heap.byteLength
  while (used > 0 && heap[used - 1] === 0) used--
  return {
    memory: heap.slice(0, used).buffer as ArrayBuffer,
    memoryBytes: heap.byteLength,
  }
}

const CONTRACT_NOUNS_MISSING_IN_KOREAN = `
  을 카 본계약 전항 각호 전대차 가등기 상계 검수 간인 기명날인 경과실 선관주의 위약벌 경업 대항력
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
 * endings after a consonant and 25 after a vowel.
 */
const nounEntry = (noun: string): string =>
  `${noun.normalize('NFD')}/${endsInConsonant(noun) ? 10 : 25}\n`

const withContractNouns = (dic: string): string =>
  dic.replace(/\n*$/, '\n') + CONTRACT_NOUNS_MISSING_IN_KOREAN.map(nounEntry).join('')

const withoutHangulIconv = (aff: string): string =>
  aff
    .split('\n')
    .filter((line) => !line.startsWith('ICONV ') && !line.startsWith('OCONV '))
    .join('\n')

export function readDictionary(
  m: HunspellWasmModule,
  language: SpellLanguage,
  { aff, dic }: SpellDictionaryText,
): number {
  const encoder = new TextEncoder()
  const cString = (value: string): number => {
    const encoded = encoder.encode(`${value}\0`)
    const ptr = m._malloc(encoded.length)
    m.HEAPU8.set(encoded, ptr)
    return ptr
  }
  m.FS.writeFile('aff', language === 'ko' ? withoutHangulIconv(aff) : aff)
  m.FS.writeFile('dic', language === 'ko' ? withContractNouns(dic) : dic)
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
