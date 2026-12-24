import { md5, sha1 } from '@noble/hashes/legacy.js'
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js'
import { Buffer } from 'buffer'
import { unavailable } from '../unavailable'

const ALGORITHMS = { md5, sha1, sha256, sha384, sha512 }

export function createHash(name: string) {
  const algorithm = ALGORITHMS[name.toLowerCase().replace('-', '') as keyof typeof ALGORITHMS]
  if (!algorithm) throw new Error(`Digest method not supported: ${name}`)
  const state = algorithm.create()
  const hash = {
    update(data: string | Uint8Array, encoding: BufferEncoding = 'utf8') {
      state.update(typeof data === 'string' ? Buffer.from(data, encoding) : data)
      return hash
    },
    digest(encoding?: BufferEncoding) {
      const out = Buffer.from(state.digest())
      return encoding ? out.toString(encoding) : out
    },
  }
  return hash
}
export const randomUUID = (): string => crypto.randomUUID()
export const randomBytes = (size: number): Buffer =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(size)))
export const getRandomValues = crypto.getRandomValues.bind(crypto)
export const webcrypto = crypto
export const createHmac = unavailable('crypto.createHmac')
export const createCipheriv = unavailable('crypto.createCipheriv')
export const createDecipheriv = unavailable('crypto.createDecipheriv')
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array): boolean => Buffer.compare(a, b) === 0
export default {
  createHash,
  randomUUID,
  randomBytes,
  getRandomValues,
  webcrypto,
  createHmac,
  createCipheriv,
  createDecipheriv,
  timingSafeEqual,
}
