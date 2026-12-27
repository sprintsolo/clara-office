import { inflateSync, zipSync, type Zippable } from 'fflate'
import JSZip from 'jszip-real'

type ZipLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

interface CompressedData {
  compressedContent?: unknown
  uncompressedSize?: unknown
  compression?: { magic?: unknown }
}

interface InternalZipObject {
  name: string
  dir: boolean
  date?: Date
  comment?: string | null
  unixPermissions?: number | string | null
  dosPermissions?: number | null
  _data?: CompressedData | unknown
  options?: {
    compression?: string | null
    compressionOptions?: { level?: number } | null
  }
  async(type: string, onUpdate?: unknown): Promise<unknown>
}

interface FileOptions {
  base64?: boolean
  binary?: boolean
  dir?: boolean
  optimizedBinaryString?: boolean
}

interface LoadOptions {
  checkCRC32?: boolean
}

interface GenerateOptions {
  type?: string
  compression?: string
  compressionOptions?: { level?: number } | null
  streamFiles?: boolean
  comment?: string
  encodeFileName?: unknown
  mimeType?: string
  platform?: string
}

interface InternalJSZip {
  root: string
  files: Record<string, InternalZipObject>
  file(name: unknown, ...rest: unknown[]): unknown
  loadAsync(data: unknown, options?: LoadOptions): Promise<InternalJSZip>
  generateAsync(options?: GenerateOptions, onUpdate?: unknown): Promise<unknown>
}

const COMPRESSION_STORE = '\x00\x00'
const COMPRESSION_DEFLATE = '\x08\x00'
const DOS_MIN_YEAR = 1980
const DOS_MAX_YEAR = 2099

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
const entryBytes = new WeakMap<object, Uint8Array>()
const verifyCrcEntries = new WeakSet<object>()

function decodeBase64(value: string): Uint8Array | null {
  try {
    const cleaned = value.replace(/[\t\n\f\r ]+/g, '')
    const binary = atob(cleaned)
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

function toBytes(data: unknown, options?: FileOptions): Uint8Array | null {
  if (data == null || options?.dir || options?.binary || options?.optimizedBinaryString) {
    return null
  }
  if (typeof data === 'string') {
    return options?.base64 ? decodeBase64(data) : encoder.encode(data)
  }
  if (data instanceof Uint8Array) return data.slice()
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
  }
  if (data instanceof ArrayBuffer) return new Uint8Array(data).slice()
  return null
}

function readEntryBytes(entry: InternalZipObject): Uint8Array | null {
  if (entry.dir || verifyCrcEntries.has(entry)) return null
  const cached = entryBytes.get(entry)
  if (cached) return cached
  const data = entry._data as CompressedData | undefined
  if (!data || typeof data !== 'object' || !(data.compressedContent instanceof Uint8Array)) {
    return null
  }
  const magic = data.compression?.magic
  if (magic === COMPRESSION_STORE) {
    if (
      typeof data.uncompressedSize === 'number' &&
      data.compressedContent.byteLength !== data.uncompressedSize
    ) {
      return null
    }
    return data.compressedContent
  }
  if (magic === COMPRESSION_DEFLATE) {
    try {
      const inflated = inflateSync(data.compressedContent)
      if (
        typeof data.uncompressedSize === 'number' &&
        inflated.byteLength !== data.uncompressedSize
      ) {
        return null
      }
      entryBytes.set(entry, inflated)
      return inflated
    } catch {
      return null
    }
  }
  return null
}

function toZipMtime(date: unknown): Date | null | undefined {
  if (date == null) return undefined
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null
  const year = date.getUTCFullYear()
  if (year < DOS_MIN_YEAR || year > DOS_MAX_YEAR) return null
  const month = date.getUTCMonth()
  const day = date.getUTCDate()
  const hours = date.getUTCHours()
  const minutes = date.getUTCMinutes()
  const seconds = date.getUTCSeconds()
  const local = new Date(year, month, day, hours, minutes, seconds)
  if (
    local.getFullYear() !== year ||
    local.getMonth() !== month ||
    local.getDate() !== day ||
    local.getHours() !== hours ||
    local.getMinutes() !== minutes ||
    local.getSeconds() !== seconds
  ) {
    return null
  }
  return local
}

function clampLevel(level: number): ZipLevel {
  return Math.max(0, Math.min(9, Math.round(level))) as ZipLevel
}

const zipProto = JSZip.prototype as unknown as InternalJSZip
const originalLoadAsync = zipProto.loadAsync
zipProto.loadAsync = function (this: InternalJSZip, data: unknown, options?: LoadOptions) {
  return originalLoadAsync.call(this, data, options).then((loaded) => {
    if (options?.checkCRC32) {
      for (const entry of Object.values(loaded.files)) verifyCrcEntries.add(entry)
    }
    return loaded
  })
}

const originalFile = zipProto.file
zipProto.file = function (this: InternalJSZip, name: unknown, ...rest: unknown[]) {
  const result = originalFile.apply(this, [name, ...rest])
  if (rest.length > 0 && typeof name === 'string') {
    const fullName = `${this.root || ''}${name}`
    const entry = this.files[fullName]
    if (entry && !entry.dir) {
      const bytes = toBytes(rest[0], rest[1] as FileOptions | undefined)
      if (bytes) entryBytes.set(entry, bytes)
      else entryBytes.delete(entry)
    }
  }
  return result
}

const probe = new JSZip()
probe.file('a', '')
const zipObjectProto = Object.getPrototypeOf(probe.file('a')!) as InternalZipObject
const originalAsync = zipObjectProto.async
zipObjectProto.async = function (this: InternalZipObject, type: string, onUpdate?: unknown) {
  if (!onUpdate && !this.dir && (type === 'uint8array' || type === 'string')) {
    const bytes = readEntryBytes(this)
    if (bytes !== null) {
      return Promise.resolve(type === 'string' ? decoder.decode(bytes) : bytes.slice())
    }
  }
  return originalAsync.call(this, type, onUpdate)
}

const originalGenerateAsync = zipProto.generateAsync
zipProto.generateAsync = function (
  this: InternalJSZip,
  options: GenerateOptions = {},
  onUpdate?: unknown,
) {
  const fallback = () => originalGenerateAsync.call(this, options, onUpdate)
  const type = options.type
  const defaultCompression = options.compression ?? 'STORE'
  const canAccelerate =
    !onUpdate &&
    !this.root &&
    (type === 'uint8array' || type === 'arraybuffer') &&
    !options.streamFiles &&
    !options.comment &&
    !options.encodeFileName &&
    !options.mimeType &&
    (!options.platform || options.platform === 'DOS') &&
    (defaultCompression === 'STORE' || defaultCompression === 'DEFLATE')
  if (!canAccelerate) return fallback()

  const entries = Object.create(null) as Zippable
  for (const entry of Object.values(this.files)) {
    if (
      entry.dir ||
      entry.comment ||
      entry.unixPermissions != null ||
      entry.dosPermissions != null
    ) {
      return fallback()
    }
    const bytes = readEntryBytes(entry)
    if (bytes === null) return fallback()
    const compression = entry.options?.compression ?? defaultCompression
    if (compression !== 'STORE' && compression !== 'DEFLATE') return fallback()
    const level =
      compression === 'DEFLATE'
        ? clampLevel(
            entry.options?.compressionOptions?.level ?? options.compressionOptions?.level ?? 6,
          )
        : 0
    const mtime = toZipMtime(entry.date)
    if (mtime === null) return fallback()
    Object.defineProperty(entries, entry.name, {
      value: [bytes, mtime ? { level, mtime } : { level }],
      enumerable: true,
      configurable: true,
      writable: true,
    })
  }
  try {
    const zipped = zipSync(entries)
    return Promise.resolve(
      type === 'arraybuffer'
        ? zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength)
        : zipped,
    )
  } catch {
    return fallback()
  }
}

export default JSZip
