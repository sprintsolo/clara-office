import createModule from 'hunspell-wasm/wasm/hunspell.js'
import { readDictionary, type SpellRequest, type SpellWorkerReply } from './spell-image'

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<SpellRequest>) => void) | null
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

worker.onmessage = async ({ data }) => {
  const { language } = data
  try {
    const [wasm, aff, dic] = await Promise.all([
      fetchBytes(data.wasm),
      readText(data.affUrl),
      readText(data.dicUrl),
    ])
    const m = await createModule({ wasmBinary: new Uint8Array(wasm.slice(0)) })
    const handle = readDictionary(m, language, { aff, dic })
    const memory = m.HEAPU8.slice().buffer as ArrayBuffer
    worker.postMessage({ ok: true, image: { language, wasm, memory, handle } }, [wasm, memory])
  } catch (error) {
    worker.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  } finally {
    worker.close()
  }
}
