import { pbkdf2 as derive } from '@noble/hashes/pbkdf2.js'
import { sha224 } from '@noble/hashes/sha2.js'
import { Buffer } from 'buffer'
import base, {
  asNodeHash,
  createHash as createBaseHash,
  getHashes as getBaseHashes,
} from '../node/crypto'
import { hashNamed, verify, X509Certificate } from './x509'

export * from '../node/crypto'
export { verify, X509Certificate }

export const getHashes = (): string[] => [...getBaseHashes(), 'sha224']
export const createHash = (name: string) =>
  /^sha-?224$/i.test(name) ? asNodeHash(sha224.create()) : createBaseHash(name)

export const pbkdf2Sync = (
  password: Uint8Array | string,
  salt: Uint8Array | string,
  iterations: number,
  keyLength: number,
  digest: string,
): Buffer =>
  Buffer.from(derive(hashNamed(digest).hash, password, salt, { c: iterations, dkLen: keyLength }))
export function pbkdf2(
  password: Uint8Array | string,
  salt: Uint8Array | string,
  iterations: number,
  keyLength: number,
  digest: string,
  callback: (error: Error | null, key: Buffer) => void,
): void {
  const key = pbkdf2Sync(password, salt, iterations, keyLength, digest)
  queueMicrotask(() => callback(null, key))
}

export default {
  ...base,
  getHashes,
  createHash,
  pbkdf2,
  pbkdf2Sync,
  verify,
  X509Certificate,
}
