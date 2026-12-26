export interface SpellDictionaryUrls {
  aff: string
  dic: string
}

export interface SpellSources {
  wasm: string
  en: SpellDictionaryUrls
}

export interface SpellImage {
  wasm: ArrayBuffer
  memory: ArrayBuffer
  en: number
}

export type SpellWorkerReply = { ok: true; image: SpellImage } | { ok: false; error: string }
