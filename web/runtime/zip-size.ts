const EOCD_SIGNATURE = 0x06054b50
const CD_SIGNATURE = 0x02014b50
const EOCD_MIN_BYTES = 22
const CD_HEADER_BYTES = 46
const MAX_COMMENT_BYTES = 0xffff
const ZIP64_COUNT = 0xffff
const ZIP64_SIZE = 0xffffffff

export function zipUncompressedBytes(bytes: Uint8Array, limit = Infinity): number | null {
  if (bytes.byteLength < EOCD_MIN_BYTES || bytes.byteLength > limit) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const earliest = Math.max(0, bytes.byteLength - EOCD_MIN_BYTES - MAX_COMMENT_BYTES)
  let eocd = -1
  for (let pos = bytes.byteLength - EOCD_MIN_BYTES; pos >= earliest; pos--) {
    if (view.getUint32(pos, true) !== EOCD_SIGNATURE) continue
    if (pos + EOCD_MIN_BYTES + view.getUint16(pos + 20, true) === bytes.byteLength) {
      eocd = pos
      break
    }
  }
  if (eocd < 0) return null
  const disk = view.getUint16(eocd + 4, true)
  const cdDisk = view.getUint16(eocd + 6, true)
  const entries = view.getUint16(eocd + 10, true)
  const cdSize = view.getUint32(eocd + 12, true)
  const cdOffset = view.getUint32(eocd + 16, true)
  if (
    disk !== 0 ||
    cdDisk !== 0 ||
    entries === ZIP64_COUNT ||
    cdSize === ZIP64_SIZE ||
    cdOffset === ZIP64_SIZE ||
    cdOffset + cdSize > eocd
  ) {
    return null
  }
  const cdEnd = cdOffset + cdSize
  let cursor = cdOffset
  let total = 0
  for (let i = 0; i < entries; i++) {
    if (cursor + CD_HEADER_BYTES > cdEnd || view.getUint32(cursor, true) !== CD_SIGNATURE) {
      return null
    }
    const uncompressed = view.getUint32(cursor + 24, true)
    if (uncompressed === ZIP64_SIZE) return null
    total += uncompressed
    if (total > limit) return total
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    cursor += CD_HEADER_BYTES + nameLen + extraLen + commentLen
  }
  return cursor === cdEnd ? total : null
}
