/** Loads and invokes the synchronous WebAssembly image codec (../engine/image-codec). */
import { ConsoleStdout, File, OpenFile, WASI, type Fd } from '@bjorn3/browser_wasi_shim'

interface CodecExports {
  memory: WebAssembly.Memory
  codec_alloc(len: number): number
  codec_result_ptr(): number
  codec_result_len(): number
  codec_result_clear(): void
  codec_decode(ptr: number, len: number): bigint
  codec_resize(
    ptr: number,
    w: number,
    h: number,
    newW: number,
    newH: number,
    quality: number,
  ): number
  codec_encode_png(ptr: number, w: number, h: number): number
  codec_encode_jpeg(ptr: number, w: number, h: number, quality: number): number
}

export interface DecodedRgba {
  width: number
  height: number
  rgba: Uint8Array
}

export type ResizeQuality = 'good' | 'better' | 'best'

const QUALITY_CODE: Record<ResizeQuality, number> = {
  good: 0,
  better: 1,
  best: 2,
}

let compiled: WebAssembly.Module | null = null
let instance: CodecExports | null = null
let loading: Promise<void> | null = null

function startInstance(module: WebAssembly.Module): CodecExports {
  const fds: Fd[] = [
    new OpenFile(new File(new ArrayBuffer(0))),
    ConsoleStdout.lineBuffered(() => {}),
    ConsoleStdout.lineBuffered(() => {}),
  ]
  const wasi = new WASI(['image-codec'], [], fds, { debug: false })
  const raw = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi.wasiImport })
  wasi.initialize(raw as Parameters<WASI['initialize']>[0])
  return raw.exports as unknown as CodecExports
}

export function loadImageCodec(url: string): Promise<void> {
  if (instance) return Promise.resolve()
  if (loading) return loading
  loading = WebAssembly.compileStreaming(fetch(url))
    .then((mod) => {
      compiled = mod
      instance = startInstance(mod)
    })
    .catch((error) => {
      loading = null
      throw error
    })
  return loading
}

export function loadImageCodecFromBytes(bytes: BufferSource): void {
  compiled = new WebAssembly.Module(bytes)
  instance = startInstance(compiled)
  loading = null
}

export function isImageCodecLoaded(): boolean {
  return instance !== null
}

function withCodec<T>(run: (exports: CodecExports) => T, fallback: T): T {
  if (!instance) return fallback
  try {
    return run(instance)
  } catch {
    if (compiled) {
      try {
        instance = startInstance(compiled)
      } catch {
        instance = null
      }
    }
    return fallback
  }
}

function writeInput(exports: CodecExports, data: Uint8Array): number {
  const ptr = exports.codec_alloc(data.byteLength)
  if (ptr === 0 && data.byteLength > 0) throw new Error('codec allocation failed')
  new Uint8Array(exports.memory.buffer, ptr, data.byteLength).set(data)
  return ptr
}

function takeResult(exports: CodecExports): Uint8Array {
  const len = exports.codec_result_len()
  if (len === 0) return new Uint8Array(0)
  const ptr = exports.codec_result_ptr()
  const out = new Uint8Array(exports.memory.buffer, ptr, len).slice()
  exports.codec_result_clear()
  return out
}

export function decodeImage(bytes: Uint8Array): DecodedRgba | null {
  if (bytes.byteLength === 0) return null
  return withCodec((exports) => {
    const ptr = writeInput(exports, bytes)
    const packed = exports.codec_decode(ptr, bytes.byteLength)
    if (packed === 0n) return null
    const width = Number(packed >> 32n)
    const height = Number(packed & 0xffffffffn)
    const rgba = takeResult(exports)
    if (rgba.byteLength !== width * height * 4) return null
    return { width, height, rgba }
  }, null)
}

export function resizeRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  newWidth: number,
  newHeight: number,
  quality: ResizeQuality = 'best',
): Uint8Array | null {
  if (rgba.byteLength !== width * height * 4) return null
  return withCodec((exports) => {
    const ptr = writeInput(exports, rgba)
    const ok = exports.codec_resize(ptr, width, height, newWidth, newHeight, QUALITY_CODE[quality])
    if (!ok) return null
    const out = takeResult(exports)
    return out.byteLength === newWidth * newHeight * 4 ? out : null
  }, null)
}

export function encodePng(rgba: Uint8Array, width: number, height: number): Uint8Array | null {
  if (rgba.byteLength !== width * height * 4) return null
  return withCodec((exports) => {
    const ptr = writeInput(exports, rgba)
    const ok = exports.codec_encode_png(ptr, width, height)
    if (!ok) return null
    const out = takeResult(exports)
    return out.byteLength > 0 ? out : null
  }, null)
}

export function encodeJpeg(
  rgba: Uint8Array,
  width: number,
  height: number,
  quality = 100,
): Uint8Array | null {
  if (rgba.byteLength !== width * height * 4) return null
  return withCodec((exports) => {
    const ptr = writeInput(exports, rgba)
    const ok = exports.codec_encode_jpeg(ptr, width, height, Math.round(quality))
    if (!ok) return null
    const out = takeResult(exports)
    return out.byteLength > 0 ? out : null
  }, null)
}
