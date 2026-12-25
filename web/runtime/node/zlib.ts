/** fflate names raw deflate `deflate`; Node names the zlib container that. */
import { Buffer } from 'buffer'
import * as flate from 'fflate'
import { unavailable } from '../unavailable'

type Level = { level?: number }
const levelOf = (o?: Level) => ({ level: Math.min(9, Math.max(0, o?.level ?? 6)) as 6 })
export const deflateSync = (data: Uint8Array, options?: Level) =>
  Buffer.from(flate.zlibSync(data, levelOf(options)))
export const deflateRawSync = (data: Uint8Array, options?: Level) =>
  Buffer.from(flate.deflateSync(data, levelOf(options)))
export const gzipSync = (data: Uint8Array, options?: Level) =>
  Buffer.from(flate.gzipSync(data, levelOf(options)))
export const inflateSync = (data: Uint8Array) => Buffer.from(flate.unzlibSync(data))
export const inflateRawSync = (data: Uint8Array) => Buffer.from(flate.inflateSync(data))
export const gunzipSync = (data: Uint8Array) => Buffer.from(flate.gunzipSync(data))
export const brotliDecompressSync = unavailable('zlib.brotliDecompressSync')
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
export function crc32(data: Uint8Array | string, seed = 0): number {
  let c = ~seed
  for (const byte of typeof data === 'string' ? Buffer.from(data) : data)
    c = TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8)
  return ~c >>> 0
}
/** Base class pngjs extends at import time; its own sync path calls inflateSync. */
export class Inflate {}
export const kMaxLength = 0x7fffffff
export const constants = { Z_BEST_COMPRESSION: 9, Z_DEFAULT_COMPRESSION: -1, Z_BEST_SPEED: 1 }
export default {
  deflateSync,
  deflateRawSync,
  gzipSync,
  inflateSync,
  inflateRawSync,
  gunzipSync,
  crc32,
  Inflate,
  kMaxLength,
  constants,
}
