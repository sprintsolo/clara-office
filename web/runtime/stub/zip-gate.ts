import { Inflate } from 'fflate'
import { DEFAULT_ZIP_LIMITS, type ZipLimits } from '../../../packages/zip-gate/src/index'
import {
  isVerifiedZipHandoffEnabled,
  MAX_VERIFIED_ZIP_HANDOFF_BYTES,
  storeVerifiedZip,
} from '../verified-zip-handoff'

export * from '../../../packages/zip-gate/src/index'

interface ScannedPart {
  name: string
  method: number
  csize: number
  usize: number
  dataStart: number
}

const EOCD_SIG = 0x06054b50
const CENTRAL_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50
const ZIP64_LOCATOR_SIG = 0x07064b50
const FLAG_ENCRYPTED = 0x1

function decodeLatin1(bytes: Uint8Array): string {
  let out = ''
  for (const byte of bytes) out += String.fromCharCode(byte)
  return out
}

function underDeclared(part: ScannedPart): Error {
  return new Error(
    `zip rejected: part ${part.name} declares ${part.usize} uncompressed bytes ` +
      'but inflates past that',
  )
}

function scanParts(bytes: Uint8Array): ScannedPart[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const at = (i: number, width: number): number =>
    width === 4 ? view.getUint32(i, true) : view.getUint16(i, true)
  const end = bytes.byteLength - 22
  if (end < 0) throw new Error('zip: end of central directory not found')
  let eocd = -1
  for (let i = end; i >= Math.max(0, end - 0xffff); i--) {
    if (at(i, 4) === EOCD_SIG) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('zip: end of central directory not found')
  if (eocd >= 20 && at(eocd - 20, 4) === ZIP64_LOCATOR_SIG) {
    throw new Error('zip: zip64 archives are not supported')
  }
  const count = at(eocd + 10, 2)
  const cdSize = at(eocd + 12, 4)
  const cdOffset = at(eocd + 16, 4)
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('zip: zip64 archives are not supported')
  }
  if (cdOffset > bytes.byteLength || cdSize > bytes.byteLength - cdOffset) {
    throw new Error('zip: corrupt central directory')
  }
  if (count === 0) throw new Error('zip: archive has no entries')
  const parts: ScannedPart[] = []
  let pos = cdOffset
  for (let i = 0; i < count; i++) {
    if (pos + 46 > cdOffset + cdSize || at(pos, 4) !== CENTRAL_SIG) {
      throw new Error('zip: corrupt central directory')
    }
    const flags = at(pos + 8, 2)
    if (flags & FLAG_ENCRYPTED) throw new Error('zip: encrypted entries are not supported')
    const nameLen = at(pos + 28, 2)
    const extraLen = at(pos + 30, 2)
    const commentLen = at(pos + 32, 2)
    const nameStart = pos + 46
    if (nameStart + nameLen > cdOffset + cdSize) {
      throw new Error('zip: corrupt central directory')
    }
    const localOffset = at(pos + 42, 4)
    const rawName = bytes.subarray(nameStart, nameStart + nameLen)
    parts.push({
      name: decodeLatin1(rawName),
      method: at(pos + 10, 2),
      csize: at(pos + 20, 4),
      usize: at(pos + 24, 4),
      dataStart: localOffset,
    })
    pos = nameStart + nameLen + extraLen + commentLen
  }
  for (const part of parts) {
    if (part.dataStart + 30 > bytes.byteLength || at(part.dataStart, 4) !== LOCAL_SIG) {
      throw new Error(`zip: corrupt local header for ${part.name}`)
    }
    const start = part.dataStart + 30 + at(part.dataStart + 26, 2) + at(part.dataStart + 28, 2)
    if (start > bytes.byteLength || part.csize > bytes.byteLength - start) {
      throw new Error(
        `zip: entry ${part.name} declares ${part.csize} bytes at ${start}, ` +
          `outside the ${bytes.byteLength}-byte archive`,
      )
    }
    part.dataStart = start
  }
  return parts.filter((part) => !part.name.endsWith('/'))
}

function inflateRawBoundedSync(
  raw: Uint8Array,
  part: ScannedPart,
  collect: boolean,
): { size: number; bytes: Uint8Array | null } {
  if (raw.length === 0) {
    throw new Error(`zip rejected: part ${part.name} cannot be inflated: empty deflate stream`)
  }
  let seen = 0
  const chunks: Uint8Array[] | null = collect ? [] : null
  try {
    const inflater = new Inflate((chunk) => {
      seen += chunk.byteLength
      if (seen > part.usize) throw underDeclared(part)
      if (chunks && chunk.byteLength > 0) chunks.push(chunk)
    })
    const step = Math.min(8192, Math.max(256, Math.min(raw.length, Math.ceil(part.usize / 4))))
    for (let offset = 0; offset < raw.length; offset += step) {
      const end = Math.min(offset + step, raw.length)
      inflater.push(raw.subarray(offset, end), end >= raw.length)
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('zip rejected:')) throw err
    const message = err instanceof Error ? err.message || err.name : String(err)
    throw new Error(`zip rejected: part ${part.name} cannot be inflated: ${message}`, {
      cause: err,
    })
  }
  if (!chunks) return { size: seen, bytes: null }
  if (chunks.length === 0) return { size: 0, bytes: new Uint8Array(0) }
  if (chunks.length === 1) return { size: seen, bytes: chunks[0]! }
  const out = new Uint8Array(seen)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return { size: seen, bytes: out }
}

function verifiedPart(
  bytes: Uint8Array,
  part: ScannedPart,
  collect: boolean,
): { size: number; bytes: Uint8Array | null } {
  const raw = bytes.subarray(part.dataStart, part.dataStart + part.csize)
  if (part.method === 0) {
    if (raw.length > part.usize) throw underDeclared(part)
    return { size: raw.length, bytes: null }
  }
  if (part.method !== 8) {
    throw new Error(`zip: unsupported compression method ${part.method} for ${part.name}`)
  }
  return inflateRawBoundedSync(raw, part, collect)
}

export async function assertZipInflatesWithinLimits(
  bytes: Uint8Array,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<void> {
  const parts = scanParts(bytes)
  if (parts.length > limits.maxParts) {
    throw new Error(`zip rejected: ${parts.length} parts exceeds the ${limits.maxParts} limit`)
  }
  let total = 0
  let handoff: Map<string, Uint8Array> | null = isVerifiedZipHandoffEnabled() ? new Map() : null
  for (const part of parts) {
    if (part.usize > limits.maxPartBytes) {
      throw new Error(
        `zip rejected: part ${part.name} declares ${part.usize} uncompressed bytes ` +
          `(limit ${limits.maxPartBytes})`,
      )
    }
    const canCollect = handoff !== null && total + part.usize <= MAX_VERIFIED_ZIP_HANDOFF_BYTES
    if (!canCollect && handoff !== null) handoff = null
    const verified = verifiedPart(bytes, part, canCollect)
    total += verified.size
    if (total > limits.maxTotalBytes) {
      throw new Error(
        `zip rejected: total uncompressed size ${total} exceeds the ` +
          `${limits.maxTotalBytes} limit`,
      )
    }
    if (handoff !== null) {
      if (verified.bytes !== null) handoff.set(part.name, verified.bytes)
      else handoff.delete(part.name)
    }
  }
  if (handoff && handoff.size > 0) storeVerifiedZip(bytes, handoff)
}
