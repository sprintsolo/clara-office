import createModule from 'hunspell-wasm/wasm/hunspell.js'
import {
  readDictionaries,
  type SpellDictionaryText,
  type SpellDictionaryUrls,
  type SpellSources,
  type SpellWorkerReply,
} from './spell-image'

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<SpellSources>) => void) | null
  postMessage(message: SpellWorkerReply, transfer?: Transferable[]): void
  close(): void
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
  return response.arrayBuffer()
}

async function readText(url: string): Promise<string> {
  const raw = await fetchBytes(url)
  const bytes = new Uint8Array(raw)
  const isGzip = bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
  if (!isGzip) return new TextDecoder().decode(bytes)
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}

const readDictionary = async (urls: SpellDictionaryUrls): Promise<SpellDictionaryText> => {
  const [aff, dic] = await Promise.all([readText(urls.affUrl), readText(urls.dicUrl)])
  return { aff, dic }
}

worker.onmessage = async ({ data }) => {
  try {
    const [wasm, english, korean] = await Promise.all([
      fetchBytes(data.wasm),
      readDictionary(data.dictionaries['en-US']),
      readDictionary(data.dictionaries.ko),
    ])
    const m = await createModule({ wasmBinary: new Uint8Array(wasm.slice(0)) })
    const handles = readDictionaries(m, { 'en-US': english, ko: korean })
    const memory = m.HEAPU8.slice().buffer as ArrayBuffer
    worker.postMessage({ ok: true, image: { wasm, memory, handles } }, [wasm, memory])
  } catch (error) {
    worker.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  } finally {
    worker.close()
  }
}
