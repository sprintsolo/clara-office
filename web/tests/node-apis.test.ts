import * as nodeCrypto from 'node:crypto'
import * as nodeZlib from 'node:zlib'
import { expect, test } from 'vitest'
import * as webCrypto from '../runtime/node/crypto'
import * as webZlib from '../runtime/node/zlib'

const data = Buffer.from('clara-office 한글 '.repeat(500))

test('digests match Node, fed in pieces', () => {
  for (const name of ['md5', 'sha1', 'sha256', 'sha384', 'sha512']) {
    const web = webCrypto.createHash(name).update(data.subarray(0, 100)).update(data.subarray(100))
    expect(web.digest('hex'), name).toBe(nodeCrypto.createHash(name).update(data).digest('hex'))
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
