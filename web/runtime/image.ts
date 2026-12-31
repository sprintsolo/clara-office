/** Electron's `nativeImage` and `clipboard`. The clipboard belongs to the tab. */
import { imageSizeFromBytes } from '../../packages/pptx-render/src/image-dpi'
import {
  decodeImage,
  encodeJpeg,
  encodePng,
  isImageCodecLoaded,
  resizeRgba,
  type DecodedRgba,
  type ResizeQuality,
} from './image-codec'
import { unavailable } from './unavailable'

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

const isPngBytes = (bytes: Uint8Array): boolean =>
  bytes.length >= PNG_MAGIC.length && PNG_MAGIC.every((b, i) => bytes[i] === b)

interface CacheEntry {
  bytes: Uint8Array
  decoded: DecodedRgba | null
}
const MAX_CACHE_ENTRIES = 4
const MAX_CACHE_BYTES = 64 * 1024 * 1024
const decodeCache: CacheEntry[] = []
let cacheBytes = 0

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true
  if (a.byteLength !== b.byteLength) return false
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false
  return true
}

function decodeCached(bytes: Uint8Array): DecodedRgba | null {
  for (let i = decodeCache.length - 1; i >= 0; i--) {
    const entry = decodeCache[i]!
    if (sameBytes(entry.bytes, bytes)) {
      decodeCache.splice(i, 1)
      decodeCache.push(entry)
      return entry.decoded
    }
  }
  const decoded = decodeImage(bytes)
  const cost = decoded ? decoded.rgba.byteLength + bytes.byteLength : bytes.byteLength
  if (cost <= MAX_CACHE_BYTES) {
    while (
      decodeCache.length >= MAX_CACHE_ENTRIES ||
      (decodeCache.length > 0 && cacheBytes + cost > MAX_CACHE_BYTES)
    ) {
      const evicted = decodeCache.shift()!
      cacheBytes -=
        (evicted.decoded ? evicted.decoded.rgba.byteLength : 0) + evicted.bytes.byteLength
    }
    decodeCache.push({ bytes: bytes.slice(), decoded })
    cacheBytes += cost
  }
  return decoded
}

export interface ResizeOptions {
  width?: number
  height?: number
  quality?: ResizeQuality
}

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

/** A picture backed by decoded RGBA pixels when the WASM codec is loaded, or headers alone before it. */
export class NativeImage {
  private readonly decoded: DecodedRgba | null
  private readonly encoded: Uint8Array | null
  private readonly headerSize: { width: number; height: number } | null

  constructor(bytes: Uint8Array, predecoded?: DecodedRgba | null) {
    if (predecoded !== undefined) {
      this.decoded = predecoded
      this.encoded = null
      this.headerSize = predecoded ? { width: predecoded.width, height: predecoded.height } : null
    } else if (bytes.byteLength === 0) {
      this.decoded = null
      this.encoded = null
      this.headerSize = null
    } else if (isImageCodecLoaded()) {
      const decoded = decodeCached(bytes)
      this.decoded = decoded
      this.encoded = decoded ? bytes : null
      this.headerSize = decoded ? { width: decoded.width, height: decoded.height } : null
    } else {
      const size = imageSizeFromBytes(bytes)
      this.decoded = null
      this.encoded = size ? bytes : null
      this.headerSize = size ? { width: size.w, height: size.h } : null
    }
  }

  static fromRgba(width: number, height: number, rgba: Uint8Array): NativeImage {
    if (width <= 0 || height <= 0 || rgba.byteLength !== width * height * 4)
      return new NativeImage(new Uint8Array(0), null)
    return new NativeImage(new Uint8Array(0), { width, height, rgba })
  }

  isEmpty(): boolean {
    return !this.headerSize
  }

  getSize(): { width: number; height: number } {
    return this.headerSize ? { ...this.headerSize } : { width: 0, height: 0 }
  }

  toPNG(): Buffer {
    if (!this.headerSize) return Buffer.alloc(0)
    if (this.encoded && isPngBytes(this.encoded)) return Buffer.from(this.encoded)
    if (!this.decoded) return unavailable('nativeImage.toPNG')()
    const out = encodePng(this.decoded.rgba, this.decoded.width, this.decoded.height)
    if (!out) throw new Error('image codec failed to encode PNG')
    return Buffer.from(out)
  }

  toJPEG(quality = 100): Buffer {
    if (!this.headerSize) return Buffer.alloc(0)
    if (!this.decoded) return unavailable('nativeImage.toJPEG')()
    const out = encodeJpeg(this.decoded.rgba, this.decoded.width, this.decoded.height, quality)
    if (!out) throw new Error('image codec failed to encode JPEG')
    return Buffer.from(out)
  }

  /** BGRA with the colors multiplied by the opacity, as Electron gives it. */
  toBitmap(): Buffer {
    if (!this.headerSize) return Buffer.alloc(0)
    if (!this.decoded) return unavailable('nativeImage.toBitmap')()
    const { rgba } = this.decoded
    const bgra = Buffer.allocUnsafe(rgba.byteLength)
    for (let i = 0; i < rgba.byteLength; i += 4) {
      const alpha = rgba[i + 3]!
      bgra[i] = Math.round((rgba[i + 2]! * alpha) / 255)
      bgra[i + 1] = Math.round((rgba[i + 1]! * alpha) / 255)
      bgra[i + 2] = Math.round((rgba[i]! * alpha) / 255)
      bgra[i + 3] = alpha
    }
    return bgra
  }

  toDataURL(): string {
    if (!this.headerSize) return 'data:image/png;base64,'
    const png = this.toPNG()
    return png.length ? `data:image/png;base64,${png.toString('base64')}` : 'data:image/png;base64,'
  }

  crop(rect?: CropRect): NativeImage {
    if (!this.headerSize) return new NativeImage(new Uint8Array(0), null)
    if (!this.decoded) return unavailable('nativeImage.crop')()
    if (!rect) return this
    const { width: srcW, height: srcH, rgba } = this.decoded
    const x = Math.max(0, Math.min(srcW, Math.round(rect.x)))
    const y = Math.max(0, Math.min(srcH, Math.round(rect.y)))
    const w = Math.max(0, Math.min(srcW - x, Math.round(rect.width)))
    const h = Math.max(0, Math.min(srcH - y, Math.round(rect.height)))
    if (w <= 0 || h <= 0) return new NativeImage(new Uint8Array(0), null)
    const out = new Uint8Array(w * h * 4)
    const srcStride = srcW * 4
    const dstStride = w * 4
    for (let row = 0; row < h; row++) {
      const from = (y + row) * srcStride + x * 4
      out.set(rgba.subarray(from, from + dstStride), row * dstStride)
    }
    return NativeImage.fromRgba(w, h, out)
  }

  resize(options?: ResizeOptions): NativeImage {
    if (!this.headerSize) return new NativeImage(new Uint8Array(0), null)
    if (!this.decoded) return unavailable('nativeImage.resize')()
    const { width: srcW, height: srcH, rgba } = this.decoded
    const hasW = typeof options?.width === 'number' && options.width > 0
    const hasH = typeof options?.height === 'number' && options.height > 0
    if (!hasW && !hasH) return this
    const targetW = hasW
      ? Math.max(1, Math.round(options!.width!))
      : Math.max(1, Math.round(srcW * (options!.height! / srcH)))
    const targetH = hasH
      ? Math.max(1, Math.round(options!.height!))
      : Math.max(1, Math.round(srcH * (options!.width! / srcW)))
    const out = resizeRgba(rgba, srcW, srcH, targetW, targetH, options?.quality ?? 'best')
    if (!out) throw new Error('image codec failed to resize picture')
    return NativeImage.fromRgba(targetW, targetH, out)
  }
}

export type ThumbnailProvider = (
  path: string,
  maxSize: { width: number; height: number },
) => Promise<NativeImage>

/**
 * Electron reads the colors as multiplied by the opacity. GenOffice's PDF editor passes PDFium's, which are not,
 * so a half transparent picture gets lighter on the desktop.
 */
function bgraToRgba(bgra: Uint8Array): Uint8Array {
  const rgba = new Uint8Array(bgra.byteLength)
  for (let i = 0; i < bgra.byteLength; i += 4) {
    rgba[i] = bgra[i + 2]!
    rgba[i + 1] = bgra[i + 1]!
    rgba[i + 2] = bgra[i]!
    rgba[i + 3] = bgra[i + 3]!
  }
  return rgba
}

export const createNativeImage = (
  read: (path: string) => Uint8Array,
  thumbnail?: ThumbnailProvider,
) => ({
  createEmpty: () => new NativeImage(new Uint8Array(0)),
  createFromBuffer: (bytes: Uint8Array) => new NativeImage(bytes),
  createFromPath: (path: string) => {
    try {
      return new NativeImage(read(path))
    } catch {
      return new NativeImage(new Uint8Array(0))
    }
  },
  createFromDataURL: (dataUrl: string) => {
    const match = /^data:[^;,]*;base64,(.*)$/s.exec(dataUrl)
    if (!match) return new NativeImage(new Uint8Array(0))
    return new NativeImage(Buffer.from(match[1]!, 'base64'))
  },
  createFromBitmap: (buffer: Uint8Array, options: { width: number; height: number }) =>
    NativeImage.fromRgba(options.width, options.height, bgraToRgba(buffer)),
  createThumbnailFromPath: thumbnail ?? unavailable('nativeImage.createThumbnailFromPath'),
})

interface ClipboardData {
  text?: string
  html?: string
  image?: NativeImage
}
let data: ClipboardData = {}
let buffers = new Map<string, Buffer>()
/** Each write replaces everything, as it does on the system clipboard. */
const replace = (next: ClipboardData, custom: [string, Buffer][] = []): void => {
  data = next
  buffers = new Map(custom)
}
export const clipboard = {
  availableFormats: (): string[] => [
    ...(data.text === undefined ? [] : ['text/plain']),
    ...(data.html === undefined ? [] : ['text/html']),
    ...(data.image ? ['image/png'] : []),
  ],
  readBuffer: (format: string) => buffers.get(format) ?? Buffer.alloc(0),
  readImage: () => data.image ?? new NativeImage(new Uint8Array(0)),
  readText: () => data.text ?? '',
  readHTML: () => data.html ?? '',
  write: (next: ClipboardData) => replace(next),
  writeText: (text: string) => replace({ text }),
  writeBuffer: (format: string, bytes: Buffer) => replace({}, [[format, Buffer.from(bytes)]]),
  clear: () => replace({}),
}
