import createModule from 'hunspell-wasm/wasm/hunspell.js'
import type { SpellSources, SpellWorkerReply } from './spell-image'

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

worker.onmessage = async ({ data }) => {
  try {
    const [wasm, aff, dic] = await Promise.all([
      fetchBytes(data.wasm),
      readText(data.en.aff),
      readText(data.en.dic),
    ])
    const m = await createModule({ wasmBinary: new Uint8Array(wasm.slice(0)) })
    const encoder = new TextEncoder()
    const writeString = (value: string): number => {
      const encoded = encoder.encode(`${value}\0`)
      const ptr = m._malloc(encoded.length)
      m.HEAPU8.set(encoded, ptr)
      return ptr
    }
    m.FS.writeFile('en.aff', aff)
    m.FS.writeFile('en.dic', dic)
    const affPtr = writeString('en.aff')
    const dicPtr = writeString('en.dic')
    const en = m._Hunspell_create(affPtr, dicPtr)
    m._free(affPtr)
    m._free(dicPtr)
    m.FS.unlink('en.aff')
    m.FS.unlink('en.dic')
    if (!en) throw new Error('failed to initialize English spelling dictionary')
    const memory = m.HEAPU8.slice().buffer as ArrayBuffer
    worker.postMessage({ ok: true, image: { wasm, memory, en } }, [wasm, memory])
  } catch (error) {
    worker.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  } finally {
    worker.close()
  }
}
