import createModule from 'hunspell-wasm/wasm/hunspell.js'
import {
  readDictionary,
  snapshotMemory,
  type SpellBatchRequest,
  type SpellDictionaryUrls,
  type SpellLanguage,
  type SpellWorkerReply,
} from './spell-image'

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<SpellBatchRequest>) => void) | null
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

async function compileWasm(url: string): Promise<WebAssembly.Module> {
  const raw = await fetchBytes(url)
  try {
    return await WebAssembly.compile(raw)
  } finally {
    if (typeof raw.transfer === 'function' && !raw.detached) raw.transfer(0)
  }
}

async function instantiateWasm(wasmModule: WebAssembly.Module) {
  let fail!: (error: unknown) => void
  const failed = new Promise<never>((_, reject) => {
    fail = reject
  })
  return Promise.race([
    createModule({
      instantiateWasm(imports, receiveInstance) {
        void WebAssembly.instantiate(wasmModule, imports)
          .then((instance) => receiveInstance(instance))
          .catch(fail)
        return {}
      },
    }),
    failed,
  ])
}

worker.onmessage = async ({ data }) => {
  const entries = Object.entries(data.dictionaries) as [SpellLanguage, SpellDictionaryUrls][]
  if (entries.length === 0) {
    worker.close()
    return
  }
  const wasmPromise = compileWasm(data.wasm)
  let queue: Promise<unknown> = Promise.resolve()
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work)
    queue = next.catch(() => {})
    return next
  }

  await Promise.allSettled(
    entries.map(async ([language, urls]) => {
      try {
        const [wasmModule, aff, dic] = await Promise.all([
          wasmPromise,
          readText(urls.affUrl),
          readText(urls.dicUrl),
        ])
        const image = await enqueue(async () => {
          const m = await instantiateWasm(wasmModule)
          const handle = readDictionary(m, language, { aff, dic })
          const { memory, memoryBytes } = snapshotMemory(m.HEAPU8)
          return { language, wasm: wasmModule, memory, memoryBytes, handle }
        })
        worker.postMessage({ ok: true, language, image }, [image.memory])
      } catch (error) {
        worker.postMessage({
          ok: false,
          language,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }),
  )
  worker.close()
}
