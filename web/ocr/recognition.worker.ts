import '../runtime/network'
import * as ort from 'onnxruntime-web/wasm'
import runtimeUrl from 'recognition:runtime'
import { createEngine, type Pixels } from './engine'
import letters from './models/letters.txt?raw'
import findTextUrl from './models/find-text.onnx.gz?url'
import readKoreanUrl from './models/read-korean.onnx.gz?url'
import type { FromRecognition, PictureOfPage } from './recognition'

const tell = (message: FromRecognition) => postMessage(message)

/** A server may send a `.gz` file with `Content-Encoding: gzip`, and the browser then unpacks it. */
const isGzip = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b

async function unpacked(url: string): Promise<Uint8Array> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!isGzip(bytes)) return bytes
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function loadEngine() {
  const [runtime, findText, readKorean] = await Promise.all(
    [runtimeUrl, findTextUrl, readKoreanUrl].map(unpacked),
  )
  ort.env.wasm.wasmBinary = runtime
  ort.env.wasm.numThreads = 1
  return createEngine(ort, {
    findText: findText!,
    readKorean: readKorean!,
    letters: letters.trimEnd().split('\n'),
  })
}

async function pixelsOf(png: Blob): Promise<Pixels> {
  const picture = await createImageBitmap(png)
  const { width, height } = picture
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(picture, 0, 0)
  picture.close()
  return context.getImageData(0, 0, width, height)
}

const failureOf = (error: unknown): FromRecognition => ({
  type: 'failed',
  reason: error instanceof Error ? error.message : String(error),
})

const loading = loadEngine()
loading.then(
  () => tell({ type: 'ready' }),
  (error: unknown) => tell(failureOf(error)),
)
addEventListener('message', async ({ data }: MessageEvent<PictureOfPage>) => {
  try {
    const engine = await loading
    const page = await engine.recognize(await pixelsOf(data.png), data.placement)
    tell({ type: 'read', page })
  } catch (error) {
    tell(failureOf(error))
  }
})
