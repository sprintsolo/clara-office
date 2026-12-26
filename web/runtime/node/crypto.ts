import { cbc, ecb } from '@noble/ciphers/aes.js'
import { hmac } from '@noble/hashes/hmac.js'
import { md5, sha1 } from '@noble/hashes/legacy.js'
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js'
import { Buffer } from 'buffer'

const ALGORITHMS = { md5, sha1, sha256, sha384, sha512 }

interface NobleHash {
  update(data: Uint8Array): unknown
  digest(): Uint8Array
}

function algorithmNamed(name: string) {
  const algorithm = ALGORITHMS[name.toLowerCase().replace('-', '') as keyof typeof ALGORITHMS]
  if (!algorithm) throw new Error(`Digest method not supported: ${name}`)
  return algorithm
}
function asNodeHash(state: NobleHash) {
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
export const getHashes = (): string[] => Object.keys(ALGORITHMS)
export const createHash = (name: string) => asNodeHash(algorithmNamed(name).create())
export const createHmac = (name: string, key: Uint8Array) =>
  asNodeHash(hmac.create(algorithmNamed(name), key))

type Direction = 'encrypt' | 'decrypt'
/** Node gives bytes as they are ready. Here `final` gives them all, which is the same once they are joined. */
const cipherFor =
  (direction: Direction) => (name: string, key: Uint8Array, iv: Uint8Array | string | null) => {
    const [, bits, mode] = /^aes-(128|192|256)-(cbc|ecb)$/i.exec(name) ?? []
    if (!mode) throw new Error(`Unknown cipher: ${name}`)
    if (key.length * 8 !== Number(bits)) throw new RangeError('Invalid key length')
    const chunks: Uint8Array[] = []
    let disablePadding = false
    const cipher = {
      setAutoPadding(padding = true) {
        disablePadding = !padding
        return cipher
      },
      update(data: Uint8Array) {
        chunks.push(data)
        return Buffer.alloc(0)
      },
      final() {
        const aes =
          mode.toLowerCase() === 'cbc'
            ? cbc(key, iv as Uint8Array, { disablePadding })
            : ecb(key, { disablePadding })
        return Buffer.from(aes[direction](Buffer.concat(chunks)))
      },
    }
    return cipher
  }
export const createCipheriv = cipherFor('encrypt')
export const createDecipheriv = cipherFor('decrypt')
export const randomUUID = (): string => crypto.randomUUID()
export const randomBytes = (size: number): Buffer =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(size)))
export const getRandomValues = crypto.getRandomValues.bind(crypto)
export const webcrypto = crypto
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array): boolean => Buffer.compare(a, b) === 0
export default {
  getHashes,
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
