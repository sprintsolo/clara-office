import * as nodeCrypto from 'node:crypto'
import * as nodeZlib from 'node:zlib'
import { Buffer as WebBuffer } from 'buffer'
import { expect, test } from 'vitest'
import * as webCrypto from '../runtime/node/crypto'
import '../runtime/node/buffer'
import * as webZlib from '../runtime/node/zlib'

const data = Buffer.from('clara-office 한글 '.repeat(500))

test('digests match Node, fed in pieces', () => {
  for (const name of ['md5', 'RIPEMD-160', 'sha1', 'sha256', 'sha384', 'sha512']) {
    const web = webCrypto.createHash(name).update(data.subarray(0, 100)).update(data.subarray(100))
    expect(web.digest('hex'), name).toBe(nodeCrypto.createHash(name).update(data).digest('hex'))
  }
})

test('keyed digests match Node, with a key shorter and longer than a block', () => {
  expect(webCrypto.getHashes()).toContain('sha512')
  for (const name of ['sha1', 'SHA512'])
    for (const size of [20, 200]) {
      const key = nodeCrypto.randomBytes(size)
      const web = webCrypto.createHmac(name, key).update(data).digest('hex')
      expect(web, `${name} ${size}`).toBe(
        nodeCrypto.createHmac(name, key).update(data).digest('hex'),
      )
    }
})

const CIPHERS = [
  ['aes-128-ecb', 16, null],
  ['aes-128-cbc', 16, nodeCrypto.randomBytes(16)],
  ['aes-192-cbc', 24, nodeCrypto.randomBytes(16)],
  ['aes-256-cbc', 32, nodeCrypto.randomBytes(16)],
] as const
type Aes = {
  setAutoPadding(padding: boolean): unknown
  update(data: Uint8Array): Uint8Array
  final(): Uint8Array
}
const runInPieces = (aes: Aes, input: Uint8Array, padding: boolean) => {
  aes.setAutoPadding(padding)
  const pieces = [aes.update(input.subarray(0, 100)), aes.update(input.subarray(100)), aes.final()]
  return Buffer.concat(pieces)
}

test('AES gives the bytes that Node gives, in both directions', () => {
  for (const [name, size, iv] of CIPHERS)
    for (const padding of [true, false]) {
      const key = nodeCrypto.randomBytes(size)
      const plain = padding ? data : data.subarray(0, 4096)
      const locked = runInPieces(nodeCrypto.createCipheriv(name, key, iv), plain, padding)
      const place = `${name}, padding ${padding}`
      expect(runInPieces(webCrypto.createCipheriv(name, key, iv), plain, padding), place).toEqual(
        locked,
      )
      expect(
        runInPieces(webCrypto.createDecipheriv(name, key, iv), locked, padding),
        place,
      ).toEqual(plain)
    }
})

test('AES refuses what Node refuses', () => {
  const key = nodeCrypto.randomBytes(16)
  for (const { createCipheriv, createDecipheriv } of [webCrypto, nodeCrypto]) {
    expect(() => createCipheriv('aes-256-ecb', key, null)).toThrow(RangeError)
    expect(() => createCipheriv('aes-128-made-up', key, null)).toThrow()
    const unaligned = createDecipheriv('aes-128-ecb', key, null)
    unaligned.setAutoPadding(false)
    expect(() => [unaligned.update(data.subarray(0, 15)), unaligned.final()]).toThrow()
  }
})

test('each side inflates what the other deflates', () => {
  const pairs = [
    ['deflateSync', 'inflateSync'],
    ['deflateRawSync', 'inflateRawSync'],
    ['gzipSync', 'gunzipSync'],
  ] as const
  for (const [pack, unpack] of pairs) {
    expect(Buffer.from(nodeZlib[unpack](webZlib[pack](data))).equals(data), pack).toBe(true)
    expect(Buffer.from(webZlib[unpack](nodeZlib[pack](data))).equals(data), unpack).toBe(true)
  }
  expect(webZlib.crc32(data)).toBe(nodeZlib.crc32(data))
})

test('text is read from bytes as Node reads it', () => {
  const samples = [
    '',
    'clara-office 한글 😀',
    '\uFEFF<?xml version="1.0"?>',
    [0x61, 0xed, 0x95, 0x62, 0xff, 0xf0, 0x9f, 0x98, 0xc0, 0xaf],
  ]
  for (const sample of samples) {
    const node = Buffer.from(sample as string)
    const web = WebBuffer.from(sample as string)
    expect(web).not.toBeInstanceOf(node.constructor)
    expect([...web], String(sample)).toEqual([...node])
    for (const encoding of [undefined, 'utf8', 'utf-8', 'hex', 'base64', 'latin1'] as const)
      expect(web.toString(encoding), `${sample} as ${encoding}`).toBe(node.toString(encoding))
    for (const [start, end] of [[1], [-3, 5], [2, 1], [3, 99], [99]])
      expect(web.toString('utf8', start, end), `${sample} ${start}-${end}`).toBe(
        node.toString('utf8', start, end),
      )
  }
})

test('text is written into bytes as Node writes it', () => {
  const places = [
    [],
    ['utf8'],
    [undefined, 2],
    [3],
    [3, 'utf8'],
    [3, 4],
    [3, 5, 'utf8'],
    [12],
    [0, 0],
  ]
  for (const text of ['', 'abc', '한글😀', 'a\uD83D', '\uDE00b', '\uD83D\uD83D'])
    for (const place of places) {
      expect([...WebBuffer.from(text)], text).toEqual([...Buffer.from(text)])
      const node = Buffer.alloc(12)
      const web = WebBuffer.alloc(12)
      const written = (web.write as (...all: unknown[]) => number)(text, ...place)
      expect(written, `${text} ${place}`).toBe(
        (node.write as (...all: unknown[]) => number)(text, ...place),
      )
      expect([...web], `${text} ${place}`).toEqual([...node])
    }
  const bytes = WebBuffer.alloc(4)
  expect(bytes.write('616263', 1, 'hex')).toBe(3)
  expect([...bytes]).toEqual([0, 0x61, 0x62, 0x63])
  expect(() => WebBuffer.alloc(2).write('abc', 3)).toThrow(RangeError)
  const writeAt = (...place: unknown[]) =>
    (bytes.write as (...all: unknown[]) => number)('abc', ...place)
  for (const wrong of [['utf8', 2], [Number.NaN], [0, Infinity]])
    expect(() => writeAt(...wrong), String(wrong)).toThrow()
})
