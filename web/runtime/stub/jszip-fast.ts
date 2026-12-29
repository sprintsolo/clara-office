import { deflateSync, inflateSync, zipSync, type Zippable } from 'fflate'
import JSZip from 'jszip-real'
import { enableVerifiedZipHandoff, takeVerifiedZip } from '../verified-zip-handoff'

enableVerifiedZipHandoff()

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
const NATIVE_DEFLATE_MIN_BYTES = 64 * 1024
const ZIP_MAX_UINT32 = 0xffffffff
const ZIP_MAX_UINT16 = 0xffff

const CRC_T0 = new Uint32Array(256)
const CRC_T1 = new Uint32Array(256)
const CRC_T2 = new Uint32Array(256)
const CRC_T3 = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_T0[i] = c >>> 0
}
for (let i = 0; i < 256; i++) {
  CRC_T1[i] = (CRC_T0[i]! >>> 8) ^ CRC_T0[CRC_T0[i]! & 0xff]!
  CRC_T2[i] = (CRC_T1[i]! >>> 8) ^ CRC_T0[CRC_T1[i]! & 0xff]!
  CRC_T3[i] = (CRC_T2[i]! >>> 8) ^ CRC_T0[CRC_T2[i]! & 0xff]!
}

function crc32Fast(bytes: Uint8Array): number {
  let crc = 0xffffffff
  let i = 0
  const end4 = bytes.length - 3
  for (; i < end4; i += 4) {
    crc ^= bytes[i]! | (bytes[i + 1]! << 8) | (bytes[i + 2]! << 16) | (bytes[i + 3]! << 24)
    crc =
      CRC_T3[crc & 0xff]! ^
      CRC_T2[(crc >>> 8) & 0xff]! ^
      CRC_T1[(crc >>> 16) & 0xff]! ^
      CRC_T0[crc >>> 24]!
  }
  for (; i < bytes.length; i++) crc = CRC_T0[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function toDosDateTime(date: unknown): { dosTime: number; dosDate: number } | null {
  const value = date == null ? new Date() : date
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null
  const year = value.getUTCFullYear()
  if (year < DOS_MIN_YEAR || year > DOS_MAX_YEAR) return null
  const dosTime =
    ((value.getUTCHours() & 0x1f) << 11) |
    ((value.getUTCMinutes() & 0x3f) << 5) |
    ((value.getUTCSeconds() >> 1) & 0x1f)
  const dosDate =
    (((year - DOS_MIN_YEAR) & 0x7f) << 9) |
    (((value.getUTCMonth() + 1) & 0x0f) << 5) |
    (value.getUTCDate() & 0x1f)
  return { dosTime, dosDate }
}

async function deflateRawNative(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate-raw')
  const writer = stream.writable.getWriter()
  const writeDone = writer.write(bytes as BufferSource).then(() => writer.close())
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
  }
  await writeDone
  if (chunks.length === 1) return chunks[0]!
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

interface PreparedZipEntry {
  nameBytes: Uint8Array
  flags: number
  method: 0 | 8
  dosTime: number
  dosDate: number
  usize: number
  bytes: Uint8Array
  level: ZipLevel
}

async function assembleZipNative(entries: PreparedZipEntry[]): Promise<Uint8Array | null> {
  if (entries.length >= ZIP_MAX_UINT16) return null
  const pendingIndices: number[] = []
  const pendingStreams: Promise<Uint8Array>[] = []
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    if (
      entry.method === 8 &&
      entry.level === 6 &&
      entry.bytes.byteLength >= NATIVE_DEFLATE_MIN_BYTES
    ) {
      pendingIndices.push(i)
      pendingStreams.push(deflateRawNative(entry.bytes))
    }
  }
  const allNative = Promise.all(pendingStreams)
  const crcs = new Uint32Array(entries.length)
  const compressed: Uint8Array[] = new Array(entries.length)
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    crcs[i] = crc32Fast(entry.bytes)
    if (entry.method === 0) {
      compressed[i] = entry.bytes
    } else if (!(entry.level === 6 && entry.bytes.byteLength >= NATIVE_DEFLATE_MIN_BYTES)) {
      compressed[i] = deflateSync(entry.bytes, { level: entry.level })
    }
  }
  const nativeResults = await allNative
  for (let i = 0; i < pendingIndices.length; i++) {
    compressed[pendingIndices[i]!] = nativeResults[i]!
  }

  let localTotal = 0
  let cdTotal = 0
  const offsets = new Uint32Array(entries.length)
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    const csize = compressed[i]!.byteLength
    if (
      entry.nameBytes.byteLength >= ZIP_MAX_UINT16 ||
      entry.usize >= ZIP_MAX_UINT32 ||
      csize >= ZIP_MAX_UINT32 ||
      localTotal >= ZIP_MAX_UINT32
    ) {
      return null
    }
    offsets[i] = localTotal
    localTotal += 30 + entry.nameBytes.byteLength + csize
    cdTotal += 46 + entry.nameBytes.byteLength
  }
  if (localTotal >= ZIP_MAX_UINT32 || cdTotal >= ZIP_MAX_UINT32) return null

  const out = new Uint8Array(localTotal + cdTotal + 22)
  const view = new DataView(out.buffer)
  let pos = 0
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    const data = compressed[i]!
    const nameLen = entry.nameBytes.byteLength
    view.setUint32(pos, 0x04034b50, true)
    view.setUint16(pos + 4, 20, true)
    view.setUint16(pos + 6, entry.flags, true)
    view.setUint16(pos + 8, entry.method, true)
    view.setUint16(pos + 10, entry.dosTime, true)
    view.setUint16(pos + 12, entry.dosDate, true)
    view.setUint32(pos + 14, crcs[i]!, true)
    view.setUint32(pos + 18, data.byteLength, true)
    view.setUint32(pos + 22, entry.usize, true)
    view.setUint16(pos + 26, nameLen, true)
    view.setUint16(pos + 28, 0, true)
    pos += 30
    out.set(entry.nameBytes, pos)
    pos += nameLen
    out.set(data, pos)
    pos += data.byteLength
  }
  const cdOffset = pos
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    const data = compressed[i]!
    const nameLen = entry.nameBytes.byteLength
    view.setUint32(pos, 0x02014b50, true)
    view.setUint16(pos + 4, 20, true)
    view.setUint16(pos + 6, 20, true)
    view.setUint16(pos + 8, entry.flags, true)
    view.setUint16(pos + 10, entry.method, true)
    view.setUint16(pos + 12, entry.dosTime, true)
    view.setUint16(pos + 14, entry.dosDate, true)
    view.setUint32(pos + 16, crcs[i]!, true)
    view.setUint32(pos + 20, data.byteLength, true)
    view.setUint32(pos + 24, entry.usize, true)
    view.setUint16(pos + 28, nameLen, true)
    view.setUint16(pos + 30, 0, true)
    view.setUint16(pos + 32, 0, true)
    view.setUint16(pos + 34, 0, true)
    view.setUint16(pos + 36, 0, true)
    view.setUint32(pos + 38, 0, true)
    view.setUint32(pos + 42, offsets[i]!, true)
    pos += 46
    out.set(entry.nameBytes, pos)
    pos += nameLen
  }
  view.setUint32(pos, 0x06054b50, true)
  view.setUint16(pos + 4, 0, true)
  view.setUint16(pos + 6, 0, true)
  view.setUint16(pos + 8, entries.length, true)
  view.setUint16(pos + 10, entries.length, true)
  view.setUint32(pos + 12, cdTotal, true)
  view.setUint32(pos + 16, cdOffset, true)
  view.setUint16(pos + 20, 0, true)
  return out
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
const entryBytes = new WeakMap<object, Uint8Array>()
const entryStrings = new WeakMap<object, string>()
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
    return options?.base64 ? decodeBase64(data) : null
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
  const cachedString = entryStrings.get(entry)
  if (cachedString !== undefined) {
    const encoded = encoder.encode(cachedString)
    entryBytes.set(entry, encoded)
    return encoded
  }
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
  const verified = takeVerifiedZip(data)
  return originalLoadAsync.call(this, data, options).then((loaded) => {
    if (options?.checkCRC32) {
      for (const entry of Object.values(loaded.files)) verifyCrcEntries.add(entry)
    } else if (verified) {
      for (const [name, entry] of Object.entries(loaded.files)) {
        if (entry.dir) continue
        const preInflated = verified.get(name)
        const data = entry._data as CompressedData | undefined
        if (
          preInflated &&
          (typeof data?.uncompressedSize !== 'number' ||
            preInflated.byteLength === data.uncompressedSize)
        ) {
          entryBytes.set(entry, preInflated)
        }
      }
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
      const data = rest[0]
      const options = rest[1] as FileOptions | undefined
      if (
        typeof data === 'string' &&
        !options?.dir &&
        !options?.base64 &&
        !options?.binary &&
        !options?.optimizedBinaryString
      ) {
        entryStrings.set(entry, data)
        entryBytes.delete(entry)
      } else {
        entryStrings.delete(entry)
        const bytes = toBytes(data, options)
        if (bytes) entryBytes.set(entry, bytes)
        else entryBytes.delete(entry)
      }
    }
  }
  return result
}

const probe = new JSZip()
probe.file('a', '')
const zipObjectProto = Object.getPrototypeOf(probe.file('a')!) as InternalZipObject
const originalAsync = zipObjectProto.async
zipObjectProto.async = function (this: InternalZipObject, type: string, onUpdate?: unknown) {
  if (!onUpdate && !this.dir && !verifyCrcEntries.has(this)) {
    if (type === 'string') {
      const cachedString = entryStrings.get(this)
      if (cachedString !== undefined) return Promise.resolve(cachedString)
      const bytes = readEntryBytes(this)
      if (bytes !== null) {
        const text = decoder.decode(bytes)
        entryStrings.set(this, text)
        return Promise.resolve(text)
      }
    } else if (type === 'uint8array') {
      const bytes = readEntryBytes(this)
      if (bytes !== null) return Promise.resolve(bytes.slice())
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

  const useNativeDeflate = typeof CompressionStream === 'function'
  let hasLargeLevel6 = false
  const collected: Array<{
    entry: InternalZipObject
    bytes: Uint8Array
    level: ZipLevel
  }> = []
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
    if (useNativeDeflate && level === 6 && bytes.byteLength >= NATIVE_DEFLATE_MIN_BYTES) {
      hasLargeLevel6 = true
    }
    collected.push({ entry, bytes, level })
  }

  if (hasLargeLevel6) {
    const prepared: PreparedZipEntry[] = []
    for (const { entry, bytes, level } of collected) {
      const dos = toDosDateTime(entry.date)
      if (!dos) return fallback()
      const nameBytes = encoder.encode(entry.name)
      let flags = 0
      for (let i = 0; i < nameBytes.length; i++) {
        if (nameBytes[i]! >= 0x80) {
          flags = 0x0800
          break
        }
      }
      const method: 0 | 8 = level === 0 ? 0 : 8
      prepared.push({
        nameBytes,
        flags,
        method,
        dosTime: dos.dosTime,
        dosDate: dos.dosDate,
        usize: bytes.byteLength,
        bytes,
        level,
      })
    }
    return assembleZipNative(prepared).then(
      (zipped) => {
        if (!zipped) return fallback()
        return type === 'arraybuffer'
          ? zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength)
          : zipped
      },
      () => fallback(),
    )
  }

  const entries = Object.create(null) as Zippable
  for (const { entry, bytes, level } of collected) {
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
