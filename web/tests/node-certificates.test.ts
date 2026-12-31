import * as nodeCrypto from 'node:crypto'
import { createRequire } from 'node:module'
import * as nodeTls from 'node:tls'
import { fileURLToPath } from 'node:url'
import { Buffer as WebBuffer } from 'buffer'
import { build } from 'esbuild'
import forge from 'node-forge'
import { expect, test } from 'vitest'
import '../runtime/node/buffer'
import * as webCrypto from '../runtime/node/crypto-with-certificates'

type Bytes = Uint8Array | readonly number[] | string

function der(tag: number, ...contents: Bytes[]): Buffer {
  const body = Buffer.concat(contents.map((part) => Buffer.from(part as Uint8Array)))
  const size = body.length.toString(16)
  const length = Buffer.from(size.padStart(size.length + (size.length % 2), '0'), 'hex')
  const head = body.length < 0x80 ? [tag, body.length] : [tag, 0x80 | length.length, ...length]
  return Buffer.concat([Buffer.from(head), body])
}
const sequence = (...parts: Bytes[]) => der(0x30, ...parts)
const integer = (...bytes: number[]) => der(0x02, bytes)
const bits = (...parts: Bytes[]) => der(0x03, [0], ...parts)
const utf8 = (text: string) => der(0x0c, text)
const NULL = der(0x05)
const magnitude = (value: bigint) => {
  const digits = value.toString(16)
  return der(
    0x02,
    [0],
    Buffer.from(digits.padStart(digits.length + (digits.length % 2), '0'), 'hex'),
  )
}
function oid(dotted: string): Buffer {
  const [root, second, ...rest] = dotted.split('.').map(BigInt)
  const bytes = [root! * 40n + second!, ...rest].flatMap((arc) => {
    const groups = [Number(arc & 127n)]
    for (let left = arc >> 7n; left; left >>= 7n) groups.unshift(Number(left & 127n) | 128)
    return groups
  })
  return der(0x06, bytes)
}
const attribute = (type: string, value: Bytes) => sequence(oid(type), value)
const name = (...attributes: Bytes[]) => sequence(...attributes.map((one) => der(0x31, one)))
const commonName = (value: Bytes) => name(attribute('2.5.4.3', value))
const utcTime = (text: string) => der(0x17, text)
const generalizedTime = (text: string) => der(0x18, text)

const HASHES = ['sha1', 'sha224', 'sha256', 'sha384', 'sha512']
const CURVES = {
  'P-256': 'prime256v1',
  'P-384': 'secp384r1',
  'P-521': 'secp521r1',
  secp256k1: 'secp256k1',
  brainpoolP256r1: 'brainpoolP256r1',
  brainpoolP384r1: 'brainpoolP384r1',
  brainpoolP512r1: 'brainpoolP512r1',
}
const RSA_SIGNATURES = [5, 14, 11, 12, 13].map((last) =>
  sequence(oid(`1.2.840.113549.1.1.${last}`), NULL),
)
const EC_SIGNATURES = ['1', '3.1', '3.2', '3.3', '3.4'].map((last) =>
  sequence(oid(`1.2.840.10045.4.${last}`)),
)
const spkiOf = (key: nodeCrypto.KeyObject) =>
  Buffer.from(key.export({ type: 'spki', format: 'der' }))

const rsa = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 1024 })
const ec = nodeCrypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
const RSA_SHA256 = RSA_SIGNATURES[2]!
const EC_SHA256 = EC_SIGNATURES[2]!

interface Parts {
  version: Bytes
  serial: Bytes
  algorithm: Bytes
  issuer: Bytes
  from: Bytes
  to: Bytes
  subject: Bytes
  key: Bytes
  rest: Bytes[]
  outerAlgorithm: Bytes
  sign: (data: Buffer) => Bytes
  signature: (signature: Bytes) => Bytes
}
function certificate(parts: Partial<Parts> = {}): Buffer {
  const algorithm = parts.algorithm ?? EC_SHA256
  const data = sequence(
    der(0xa0, parts.version ?? integer(2)),
    parts.serial ?? integer(1),
    algorithm,
    parts.issuer ?? commonName(utf8('Issuer')),
    sequence(parts.from ?? utcTime('240101000000Z'), parts.to ?? utcTime('340101000000Z')),
    parts.subject ?? commonName(utf8('Subject')),
    parts.key ?? spkiOf(ec.publicKey),
    ...(parts.rest ?? []),
  )
  const signature = (parts.sign ?? ((bytes) => nodeCrypto.sign('sha256', bytes, ec.privateKey)))(
    data,
  )
  return sequence(data, parts.outerAlgorithm ?? algorithm, (parts.signature ?? bits)(signature))
}
const rsaCertificate = (parts: Partial<Parts> = {}) =>
  certificate({
    algorithm: RSA_SHA256,
    key: spkiOf(rsa.publicKey),
    sign: (data) => nodeCrypto.sign('sha256', data, rsa.privateKey),
    ...parts,
  })

const web = (bytes: Uint8Array | string) => new webCrypto.X509Certificate(bytes)
const node = (bytes: Uint8Array | string) => new nodeCrypto.X509Certificate(bytes)
const seen = (one: ReturnType<typeof web> | nodeCrypto.X509Certificate) => ({
  raw: Buffer.from(one.raw).toString('hex'),
  subject: one.subject,
  issuer: one.issuer,
  serialNumber: one.serialNumber,
  validFrom: one.validFrom,
  validTo: one.validTo,
  fingerprint256: one.fingerprint256,
  keyType: one.publicKey.asymmetricKeyType,
  keyDetails: { ...one.publicKey.asymmetricKeyDetails },
})
const webKeyOf = (key: nodeCrypto.KeyObject) => web(certificate({ key: spkiOf(key) })).publicKey

const DATA = Buffer.from('clara-office 한글')
const CHANGED = Buffer.from('clara-office 한국')

function expectSameChecks(
  keys: nodeCrypto.KeyPairKeyObjectResult,
  algorithms: Buffer[],
  place: string,
) {
  const key = spkiOf(keys.publicKey)
  const stranger = webKeyOf(
    keys.publicKey.asymmetricKeyType === 'rsa' ? ec.publicKey : rsa.publicKey,
  )
  HASHES.forEach((hash, index) => {
    const at = `${place} ${hash}`
    const sign = (data: Buffer) => nodeCrypto.sign(hash, data, keys.privateKey)
    const bytes = certificate({ algorithm: algorithms[index]!, key, sign })
    const ours = web(bytes)
    const theirs = node(bytes)
    expect(seen(ours), at).toEqual(seen(theirs))
    expect([ours.verify(ours.publicKey), theirs.verify(theirs.publicKey)], at).toEqual([true, true])
    expect(ours.verify(stranger), at).toBe(false)

    const signature = sign(DATA)
    expect(webCrypto.verify(hash, DATA, ours.publicKey, signature), at).toBe(true)
    expect(webCrypto.verify(hash, CHANGED, ours.publicKey, signature), at).toBe(false)
    const other = hash === 'sha256' ? 'sha384' : 'sha256'
    expect(webCrypto.verify(other, DATA, ours.publicKey, signature), at).toBe(false)
  })
}

test('RSA certificates and signatures are checked as Node checks them, with every digest', () => {
  for (const modulusLength of [1024, 1031, 2048])
    expectSameChecks(
      nodeCrypto.generateKeyPairSync('rsa', { modulusLength }),
      RSA_SIGNATURES,
      `RSA ${modulusLength}`,
    )
})

test('ECDSA certificates and signatures are checked as Node checks them, with every curve and digest', () => {
  for (const [namedCurve, reported] of Object.entries(CURVES)) {
    const keys = nodeCrypto.generateKeyPairSync('ec', { namedCurve })
    expect(webKeyOf(keys.publicKey).asymmetricKeyDetails).toEqual({ namedCurve: reported })
    expectSameChecks(keys, EC_SIGNATURES, namedCurve)
  }
})

test('the authorities that come with Node read the same, and sign themselves', () => {
  expect(nodeTls.rootCertificates.length).toBeGreaterThan(100)
  for (const pem of nodeTls.rootCertificates) {
    const ours = web(pem)
    expect(seen(ours)).toEqual(seen(node(pem)))
    expect(ours.verify(ours.publicKey), ours.subject).toBe(true)
  }
})

test('a certificate is read from DER, from PEM, and with something behind it', () => {
  const bytes = certificate()
  const pem = node(bytes).toString()
  const ways = [
    new Uint8Array(bytes),
    pem,
    `Subject: someone\n${pem}`,
    Buffer.from(pem.replaceAll('\n', '\r\n')),
    Buffer.concat([bytes, Buffer.alloc(3)]),
  ]
  for (const way of ways) expect(seen(web(way))).toEqual(seen(node(bytes)))
})

const utf16 = (text: string) => Buffer.from(text, 'utf16le').swap16()

test('names read as Node reads them', () => {
  const names = {
    Korean: commonName(utf8('홍길동')),
    'Korean, two bytes for each character': commonName(der(0x1e, utf16('홍길동'))),
    'Korean, four bytes for each character': commonName(der(0x1c, [0, 0, 0xd6, 0x4d])),
    'Korean UTF-8 under the label Teletex': commonName(der(0x14, '홍길동')),
    'beyond the first plane': commonName(utf8('a😀')),
    'byte order mark': commonName(utf8('\ufeffa')),
    'byte order mark, two bytes': commonName(der(0x1e, [0xfe, 0xff, 0, 65])),
    Teletex: commonName(der(0x14, [0xe9, 0x41])),
    Printable: commonName(der(0x13, 'Someone')),
    Numeric: commonName(der(0x12, '123')),
    IA5: name(attribute('1.2.840.113549.1.9.1', der(0x16, 'someone@example.com'))),
    escapes: commonName(utf8('#a,b+c"d\\e<f>g;h=i\n\0\x7f\x80 ')),
    space: commonName(utf8(' ')),
    spaces: commonName(utf8('  ')),
    'number sign': commonName(utf8('#')),
    'space and number sign': commonName(utf8(' #')),
    'line feed': commonName(utf8('\n')),
    'no value': commonName(utf8('')),
    'two values in one part': sequence(
      der(0x31, attribute('2.5.4.10', utf8('b')), attribute('2.5.4.3', utf8('a'))),
      der(0x31, attribute('2.5.4.10', utf8('c'))),
    ),
    'an empty part': sequence(der(0x31), der(0x31, attribute('2.5.4.3', utf8('a')))),
    'unknown attribute': name(attribute('1.2.3.4.5', utf8('a'))),
    'attribute named after a UUID': name(
      attribute('2.25.329800735698586629295641978511506172918', utf8('a')),
    ),
    'attribute with a long number': name(
      attribute(`1.2.${Array(30).fill('12345').join('.')}`, utf8('a')),
    ),
  }
  for (const [place, subject] of Object.entries(names)) {
    const bytes = certificate({ subject, issuer: subject })
    expect(seen(web(bytes)), place).toEqual(seen(node(bytes)))
  }
})

test('the usual attributes have the names that Node gives them', () => {
  const attributes = [
    ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 20].map((last) => `2.5.4.${last}`),
    ...[41, 42, 43, 44, 45, 46, 65, 72, 97].map((last) => `2.5.4.${last}`),
    ...[1, 3, 25].map((last) => `0.9.2342.19200300.100.1.${last}`),
    ...[1, 2, 8].map((last) => `1.2.840.113549.1.9.${last}`),
    ...[1, 2, 3].map((last) => `1.3.6.1.4.1.311.60.2.1.${last}`),
  ]
  const subject = name(...attributes.map((type) => attribute(type, utf8('a'))))
  const bytes = certificate({ subject })
  expect(web(bytes).subject).toBe(node(bytes).subject)
  expect(web(bytes).subject).not.toMatch(/^\d/m)
})

test('a certificate without a subject has an empty one', () => {
  expect(web(certificate({ subject: sequence() })).subject).toBe('')
})

test('serial numbers and times read as Node reads them', () => {
  for (const serial of [[0], [1], [0x7f], [0x80], [0xff], [0, 0x80], [0x0a, 0xbc], [0xfe, 1, 2]]) {
    const bytes = certificate({ serial: integer(...serial) })
    expect(web(bytes).serialNumber).toBe(node(bytes).serialNumber)
  }
  const times = [
    ...['240229235959Z', '491231235959Z', '500101000000Z', '991130010203Z'].map(utcTime),
    ...['19491231235959Z', '20500101000000Z', '99991231235959Z', '00010101000000Z'].map(
      generalizedTime,
    ),
  ]
  for (const time of times) {
    const bytes = certificate({ from: time, to: time })
    expect(web(bytes).validFrom).toBe(node(bytes).validFrom)
    expect(web(bytes).validTo).toBe(node(bytes).validTo)
  }
  for (const time of [
    ...['240230000000Z', '241301000000Z', '240101240000Z', '240101000060Z', 'garbage', ''].map(
      utcTime,
    ),
    utf8('240101000000Z'),
  ])
    expect(() => web(certificate({ to: time }))).toThrow()
})

test('a key that cannot be checked is named by its type and accepts nothing', () => {
  const keys = [
    nodeCrypto.generateKeyPairSync('rsa-pss', { modulusLength: 1024 }),
    nodeCrypto.generateKeyPairSync('dsa', { modulusLength: 1024, divisorLength: 160 }),
    nodeCrypto.generateKeyPairSync('ed25519'),
    nodeCrypto.generateKeyPairSync('ed448'),
    nodeCrypto.generateKeyPairSync('x25519'),
    nodeCrypto.generateKeyPairSync('x448'),
    nodeCrypto.generateKeyPairSync('ec', { namedCurve: 'secp224r1' }),
  ]
  const signature = nodeCrypto.sign('sha256', DATA, ec.privateKey)
  for (const { publicKey } of keys) {
    const key = webKeyOf(publicKey)
    expect(key.asymmetricKeyType).toBe(publicKey.asymmetricKeyType)
    expect(webCrypto.verify('sha256', DATA, key, signature)).toBe(false)
  }
  expect(webKeyOf(keys.at(-1)!.publicKey).asymmetricKeyDetails.namedCurve).toBe('1.3.132.0.33')

  const point = spkiOf(ec.publicKey).subarray(-65)
  const moved = Buffer.from(point)
  moved[64]! ^= 1
  const P256 = oid('1.2.840.10045.3.1.7')
  const curveKeys = {
    'not on its curve': [P256, moved],
    'too short': [P256, point.subarray(0, 64)],
    'at infinity': [P256, [0]],
    'on another curve': [oid('1.3.132.0.34'), point],
    'on no curve': [NULL, point],
  } as const
  for (const [place, [curve, bytes]] of Object.entries(curveKeys)) {
    const key = sequence(sequence(oid('1.2.840.10045.2.1'), curve), bits(bytes))
    const ours = web(certificate({ key }))
    expect(ours.publicKey.asymmetricKeyType, place).toBe('ec')
    expect(ours.verify(ours.publicKey), place).toBe(false)
  }
  const unknown = web(certificate({ key: sequence(sequence(oid('1.2.3.4')), bits(point)) }))
  expect(unknown.publicKey.asymmetricKeyType).toBeUndefined()
  expect(unknown.verify(unknown.publicKey)).toBe(false)
})

test('a compressed point is the same key', () => {
  const spki = spkiOf(ec.publicKey)
  const compressed = [2 + (spki.at(-1)! & 1), ...spki.subarray(-64, -32)]
  const algorithm = sequence(oid('1.2.840.10045.2.1'), oid('1.2.840.10045.3.1.7'))
  const bytes = certificate({ key: sequence(algorithm, bits(compressed)) })
  const [ours, theirs] = [web(bytes), node(bytes)]
  expect(ours.verify(ours.publicKey)).toBe(true)
  expect(theirs.verify(theirs.publicKey)).toBe(true)
})

test('the algorithm outside a certificate has to be the one inside', () => {
  const plain = sequence(oid('1.2.840.10045.4.3.2'))
  const withNull = sequence(oid('1.2.840.10045.4.3.2'), NULL)
  const pairs = {
    'the same': { algorithm: plain },
    'the same, with NULL': { algorithm: withNull },
    'NULL outside only': { algorithm: plain, outerAlgorithm: withNull },
    'another digest': { algorithm: plain, outerAlgorithm: EC_SIGNATURES[3]! },
    'an RSA algorithm': { algorithm: RSA_SHA256 },
    'an unknown algorithm': { algorithm: sequence(oid('1.2.3.4')) },
  }
  const answers = Object.entries(pairs).map(([place, parts]) => {
    const bytes = certificate(parts)
    const answer = web(bytes).verify(web(bytes).publicKey)
    expect(answer, place).toBe(node(bytes).verify(ec.publicKey))
    return answer
  })
  expect(answers).toEqual([true, true, false, false, false, false])
})

const extension = (...parts: Bytes[]) => der(0xa3, sequence(sequence(oid('2.5.29.19'), ...parts)))

test('what Node refuses to read is refused', () => {
  const value = der(0x04, sequence())
  const damaged: Record<string, Buffer | string> = {
    nothing: Buffer.alloc(0),
    'some text': 'nope',
    'base64 without its frame': certificate().toString('base64'),
    'UTF-8 with a wrong byte': certificate({ subject: commonName(der(0x0c, [0xff, 0x41])) }),
    'UTF-8, overlong': certificate({ subject: commonName(der(0x0c, [0xc0, 0x80])) }),
    'UTF-8, half of a pair': certificate({ subject: commonName(der(0x0c, [0xed, 0xa0, 0x80])) }),
    'two bytes, half a character': certificate({ subject: commonName(der(0x1e, [0, 65, 0])) }),
    'two bytes, a pair': certificate({ subject: commonName(der(0x1e, utf16('😀'))) }),
    'four bytes, beyond Unicode': certificate({ subject: commonName(der(0x1c, [0, 17, 0, 0])) }),
    'a name that is a number': certificate({ subject: commonName(integer(1)) }),
    'a name with a third part': certificate({
      subject: name(sequence(oid('2.5.4.3'), utf8('a'), NULL)),
    }),
    'empty object identifier': certificate({ subject: name(sequence(der(0x06), utf8('a'))) }),
    'unfinished object identifier': certificate({
      subject: name(sequence(der(0x06, [0x55, 0x84]), utf8('a'))),
    }),
    'padded object identifier': certificate({
      subject: name(sequence(der(0x06, [0x55, 0x80, 0x01]), utf8('a'))),
    }),
    'empty serial number': certificate({ serial: integer() }),
    'padded serial number': certificate({ serial: integer(0, 1) }),
    'padded negative serial number': certificate({ serial: integer(0xff, 0xff) }),
    'padded version': certificate({ version: integer(0, 2) }),
    'an extension without its value': certificate({ rest: [extension()] }),
    'an extension with another type of value': certificate({ rest: [extension(utf8('a'))] }),
    'an extension with a long truth value': certificate({
      rest: [extension(der(0x01, [1, 1]), value)],
    }),
    'an extension with a fourth part': certificate({
      rest: [extension(der(0x01, [255]), value, NULL)],
    }),
    'extensions around nothing': certificate({ rest: [der(0xa3)] }),
    'something behind the key': certificate({ rest: [NULL] }),
    'something behind the extensions': certificate({ rest: [extension(value), NULL] }),
    'unique identifiers in the wrong order': certificate({
      rest: [der(0x82, [0, 1]), der(0x81, [0, 1])],
    }),
    'a third part in an algorithm': certificate({
      algorithm: sequence(oid('1.2.840.10045.4.3.2'), NULL, NULL),
    }),
    'a truth value without content beside an algorithm': certificate({
      algorithm: sequence(oid('1.2.840.10045.4.3.2'), der(0x01)),
    }),
    'NULL with content beside an algorithm': certificate({
      algorithm: sequence(oid('1.2.840.10045.4.3.2'), der(0x05, [0])),
    }),
    'eight unused bits': certificate({ signature: (signature) => der(0x03, [8], signature) }),
  }
  for (const [place, bytes] of Object.entries(damaged)) {
    expect(() => node(bytes), place).toThrow()
    expect(() => web(bytes), place).toThrow()
  }
  const whole = certificate({
    rest: [der(0x81, [0, 1]), der(0x82, [0, 1]), extension(der(0x01, [255]), value)],
  })
  expect(web(whole).verify(web(whole).publicKey)).toBe(true)
})

test('lengths that lie are refused, wherever a certificate ends', () => {
  const bytes = certificate()
  for (let end = 0; end < bytes.length; end++)
    expect(() => web(bytes.subarray(0, end)), `${end} bytes`).toThrow()
  const body = web(bytes).raw.subarray(4)
  expect(bytes[1]).toBe(0x82)
  for (const length of [
    [0x80],
    [0x83, 0, bytes[2]!, bytes[3]!],
    [0x84, 0xff, 0xff, 0xff, 0xff],
    [0x88, 0, 0, 0, 0, 0, 0, bytes[2]!, bytes[3]!],
    [0xff],
  ])
    expect(() =>
      web(Buffer.concat([Buffer.from([0x30, ...length]), body, Buffer.alloc(2)])),
    ).toThrow()
})

test('huge values are read or refused at once', () => {
  const million = new Uint8Array(1_000_000).fill(0x81)
  const positive = der(0x02, [1], million)
  expect(web(certificate({ serial: positive })).serialNumber).toHaveLength(2_000_002)
  expect(() =>
    web(certificate({ subject: name(sequence(der(0x06, million, [1]), utf8('a'))) })),
  ).toThrow()
  const signature = nodeCrypto.sign('sha256', DATA, rsa.privateKey)
  const modulus = magnitude(modulusOf(rsa.publicKey))
  for (const [n, e] of [
    [positive, integer(3)],
    [modulus, positive],
    [positive, positive],
  ] as const) {
    const key = sequence(sequence(oid('1.2.840.113549.1.1.1'), NULL), bits(sequence(n, e)))
    for (const bytes of [signature, new Uint8Array(1_000_001).fill(1)])
      expect(webCrypto.verify('sha256', DATA, web(certificate({ key })).publicKey, bytes)).toBe(
        false,
      )
  }
})

function modulusOf(key: nodeCrypto.KeyObject): bigint {
  const { n } = key.export({ format: 'jwk' })
  return BigInt(`0x${Buffer.from(n!, 'base64url').toString('hex')}`)
}
const bytesOf = (value: bigint, size: number) =>
  Buffer.from(value.toString(16).padStart(size * 2, '0'), 'hex')

const DIGEST_INFOS = {
  sha256: '3031300d060960864801650304020105000420',
  sha384: '3041300d060960864801650304020205000430',
}
function paddedDigest(data: Uint8Array, size: number, hash: keyof typeof DIGEST_INFOS = 'sha256') {
  const digest = nodeCrypto.createHash(hash).update(data).digest()
  const content = Buffer.concat([Buffer.from(DIGEST_INFOS[hash], 'hex'), digest])
  const padding = Buffer.alloc(size - 3 - content.length, 0xff)
  return Buffer.concat([Buffer.from([0, 1]), padding, Buffer.from([0]), content])
}

test('RSA keys that Node does not use accept nothing', () => {
  const n = modulusOf(rsa.publicKey)
  const itsOwn = (data: Buffer) => nodeCrypto.sign('sha256', data, rsa.privateKey)
  const unlocked = (size: number) => (data: Buffer) => paddedDigest(data, size)
  const keys = {
    'its own': [n, 65537n, itsOwn],
    'no modulus': [0n, 65537n, itsOwn],
    'no exponent': [n, 0n, itsOwn],
    'another exponent': [n, 3n, itsOwn],
    'an exponent beyond the modulus': [n, n + 65537n, itsOwn],
    'an exponent that changes nothing': [n, 1n, unlocked(128)],
    'an even modulus': [n - 1n, 1n, unlocked(128)],
    'as many bits as Node allows': [(1n << 16384n) - 1n, 1n, unlocked(2048)],
    'more bits than Node allows': [(1n << 16385n) - 1n, 1n, unlocked(2049)],
  } as const
  const accepted = Object.entries(keys).filter(([place, [modulus, exponent, sign]]) => {
    const numbers = sequence(magnitude(modulus), magnitude(exponent))
    const key = sequence(sequence(oid('1.2.840.113549.1.1.1'), NULL), bits(numbers))
    const bytes = rsaCertificate({ key, sign })
    const theirs = node(bytes)
    const answer = web(bytes).verify(web(bytes).publicKey)
    expect(answer, place).toBe(theirs.verify(theirs.publicKey))
    return answer
  })
  expect(accepted.map(([place]) => place)).toEqual([
    'its own',
    'an exponent that changes nothing',
    'as many bits as Node allows',
  ])
})

test('an RSA key in a form that Node reads is read', () => {
  const n = magnitude(modulusOf(rsa.publicKey))
  const value = n.subarray(-128)
  const e = integer(1, 0, 1)
  const keys = {
    'without the zero before the modulus': sequence(der(0x02, value), e),
    'with a needless zero before the modulus': sequence(der(0x02, [0, 0], value), e),
    'with bytes behind it': Buffer.concat([sequence(n, e), Buffer.from([0])]),
  }
  for (const [form, key] of Object.entries(keys)) {
    const bytes = rsaCertificate({
      key: sequence(sequence(oid('1.2.840.113549.1.1.1'), NULL), bits(key)),
    })
    for (const read of [web, node])
      expect(read(bytes).publicKey.asymmetricKeyType, form).toBe('rsa')
    expect(web(bytes).verify(web(bytes).publicKey), form).toBe(true)
    expect(node(bytes).verify(node(bytes).publicKey), form).toBe(true)
  }
})

test('RSA keys too short for eight bytes of padding accept nothing', () => {
  const answers = [512, 616, 624].map((modulusLength) => {
    const { publicKey, privateKey } = nodeCrypto.generateKeyPairSync('rsa', { modulusLength })
    const size = modulusLength / 8
    const block = size < 77 ? Buffer.alloc(size, 1) : paddedDigest(DATA, size, 'sha384')
    const signature = nodeCrypto.privateEncrypt(
      { key: privateKey, padding: nodeCrypto.constants.RSA_NO_PADDING },
      block,
    )
    const answer = webCrypto.verify('sha384', DATA, webKeyOf(publicKey), signature)
    expect(answer).toBe(nodeCrypto.verify('sha384', DATA, publicKey, signature))
    return answer
  })
  expect(answers).toEqual([false, false, true])
})

test('only the one right RSA padding is accepted', () => {
  const size = 128
  const digest = nodeCrypto.createHash('sha256').update(DATA).digest()
  const info = Buffer.from(DIGEST_INFOS.sha256, 'hex')
  const infoWithoutNull = Buffer.from('302f300b0609608648016503040201', 'hex')
  const content = Buffer.concat([info, digest])
  const block = (
    tail: Bytes,
    { type = 1, fill = size - 3 - tail.length, end = [] as Bytes } = {},
  ) =>
    Buffer.concat([
      Buffer.from([0, type]),
      Buffer.alloc(fill, 0xff),
      Buffer.from([0]),
      Buffer.from(tail as Uint8Array),
      Buffer.from(end as Uint8Array),
      Buffer.alloc(size),
    ]).subarray(0, size)
  const withByte = (at: number, value: number) => {
    const bytes = block(content)
    bytes[at] = value
    return bytes
  }
  const blocks = {
    right: block(content),
    'eight bytes of padding, then zeros': block(content, { fill: 8 }),
    'eight bytes of padding, then anything': block(content, {
      fill: 8,
      end: nodeCrypto.randomBytes(size),
    }),
    'no padding': block(content, { fill: 0 }),
    'one byte short, one byte behind': block(content, {
      fill: size - 4 - content.length,
      end: [1],
    }),
    'padding for encryption': block(content, { type: 2 }),
    'padding of zeros': block(content, { type: 0 }),
    'a wrong first byte': withByte(0, 1),
    'a hole in the padding': withByte(40, 0),
    'a wrong byte in the padding': withByte(40, 0xfe),
    'no separator': withByte(size - content.length - 1, 0xff),
    'the digest without its name': block(digest),
    'no NULL behind the digest': block(
      Buffer.concat([infoWithoutNull, Buffer.from([4, 32]), digest]),
    ),
    'garbage in place of NULL': block(
      Buffer.concat([
        Buffer.from('3041301d06096086480165030402010510', 'hex'),
        Buffer.alloc(16, 7),
        Buffer.from([4, 32]),
        digest,
      ]),
    ),
    'the name of another digest': block(
      Buffer.concat([Buffer.from('3031300d060960864801650304020305000420', 'hex'), digest]),
    ),
  }
  const key = webKeyOf(rsa.publicKey)
  const accepted = Object.entries(blocks).filter(([place, bytes]) => {
    const signature = nodeCrypto.privateEncrypt(
      { key: rsa.privateKey, padding: nodeCrypto.constants.RSA_NO_PADDING },
      bytes,
    )
    const answer = webCrypto.verify('sha256', DATA, key, signature)
    expect(answer, place).toBe(nodeCrypto.verify('sha256', DATA, rsa.publicKey, signature))
    return answer
  })
  expect(accepted.map(([place]) => place)).toEqual(['right'])
})

test('an RSA signature has one form', () => {
  const { publicKey, privateKey } = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 1023 })
  const size = 128
  const signature = nodeCrypto.sign('sha256', DATA, privateKey)
  const signed = BigInt(`0x${signature.toString('hex')}`)
  const signatures = {
    right: signature,
    'and the modulus': bytesOf(signed + modulusOf(publicKey), size),
    'a zero before': bytesOf(signed, size + 1),
    'a zero behind': Buffer.concat([signature, Buffer.alloc(1)]),
    'one byte short': signature.subarray(1),
    'only zeros': Buffer.alloc(size),
    nothing: Buffer.alloc(0),
  }
  const accepted = Object.entries(signatures).filter(([place, bytes]) => {
    const answer = webCrypto.verify('sha256', DATA, webKeyOf(publicKey), bytes)
    expect(answer, place).toBe(nodeCrypto.verify('sha256', DATA, publicKey, bytes))
    return answer
  })
  expect(accepted.map(([place]) => place)).toEqual(['right'])
})

test('ECDSA signatures are accepted as Node accepts them, in DER only', () => {
  const order = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551')
  const raw = nodeCrypto.sign('sha256', DATA, { key: ec.privateKey, dsaEncoding: 'ieee-p1363' })
  const r = BigInt(`0x${raw.subarray(0, 32).toString('hex')}`)
  const s = BigInt(`0x${raw.subarray(32).toString('hex')}`)
  const shortest = (value: bigint) => {
    const bytes = magnitude(value).subarray(2)
    return bytes[1]! < 0x80 ? bytes.subarray(1) : bytes
  }
  const [R, S] = [der(2, shortest(r)), der(2, shortest(s))]
  const signatures = {
    right: sequence(R, S),
    'the other s': sequence(R, der(2, shortest(order - s))),
    'r of zero': sequence(integer(0), S),
    's of zero': sequence(R, integer(0)),
    'both zero': sequence(integer(0), integer(0)),
    'r of the order': sequence(der(2, shortest(order)), S),
    'r and the order': sequence(der(2, shortest(r + order)), S),
    's and the order': sequence(R, der(2, shortest(s + order))),
    'negative r': sequence(der(2, bytesOf((1n << 264n) - r, 33)), S),
    'negative s': sequence(R, der(2, bytesOf((1n << 264n) - s, 33))),
    'padded r': sequence(der(2, [0], shortest(r)), S),
    'padded s': sequence(R, der(2, [0], shortest(s))),
    'empty r': sequence(der(2), S),
    'something behind': Buffer.concat([sequence(R, S), Buffer.alloc(1)]),
    'something behind s': sequence(R, S, NULL),
    'a long length': Buffer.concat([Buffer.from([0x30, 0x81, R.length + S.length]), R, S]),
    'an open length': Buffer.concat([Buffer.from([0x30, 0x80]), R, S, Buffer.alloc(2)]),
    'a set': der(0x31, R, S),
    'r only': sequence(R),
    'without DER': raw,
    nothing: Buffer.alloc(0),
  }
  const key = webKeyOf(ec.publicKey)
  const accepted = Object.entries(signatures).filter(([place, signature]) => {
    const answer = webCrypto.verify('sha256', DATA, key, signature)
    expect(answer, place).toBe(nodeCrypto.verify('sha256', DATA, ec.publicKey, signature))
    return answer
  })
  expect(accepted.map(([place]) => place)).toEqual(['right', 'the other s'])
})

function seededNumbers(seed: number) {
  let state = seed
  return (below: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return (state >> 8) % below
  }
}

const REFUSED = 0
function answer(check: () => boolean) {
  try {
    return check() ? 2 : 1
  } catch {
    return REFUSED
  }
}

test('one changed byte never gets a kinder answer than from Node', () => {
  const below = seededNumbers(28)
  const change = (bytes: Buffer) => {
    const changed = Buffer.from(bytes)
    changed[below(bytes.length)]! ^= 1 + below(255)
    return changed
  }
  for (const [keys, algorithm] of [
    [rsa, RSA_SHA256],
    [ec, EC_SHA256],
  ] as const) {
    const key = webKeyOf(keys.publicKey)
    const sign = (data: Buffer) => nodeCrypto.sign('sha256', data, keys.privateKey)
    let signedPart: Buffer = Buffer.alloc(0)
    const bytes = certificate({
      algorithm,
      key: spkiOf(keys.publicKey),
      subject: name(attribute('2.5.4.3', utf8('홍길동')), attribute('1.2.3', der(0x13, 'O'))),
      rest: [der(0x81, [0, 1]), extension(der(0x01, [255]), der(0x04, sequence()))],
      sign: (data) => {
        signedPart = data
        return sign(data)
      },
    })
    const expectNotKinder = (changed: Buffer) => {
      const ours = answer(() => web(changed).verify(key))
      const theirs = answer(() => node(changed).verify(keys.publicKey))
      expect(ours, changed.toString('hex')).toBeLessThanOrEqual(theirs)
      return ours
    }
    const signature = sign(DATA)
    const answers = new Set<number>()
    for (let round = 0; round < 500; round++) {
      expectNotKinder(change(bytes))
      const data = change(signedPart)
      answers.add(expectNotKinder(sequence(data, algorithm, bits(sign(data)))))
      const changed = change(signature)
      expect(webCrypto.verify('sha256', DATA, key, changed), changed.toString('hex')).toBe(
        nodeCrypto.verify('sha256', DATA, keys.publicKey, changed),
      )
    }
    expect(answers).toEqual(new Set([REFUSED, 1, 2]))
  }
})

test('SHA-224 and keys derived from passwords match Node, and require() gets everything', async () => {
  const byDefault = webCrypto.default
  expect(byDefault).toMatchObject({
    X509Certificate: webCrypto.X509Certificate,
    verify: webCrypto.verify,
    randomBytes: webCrypto.randomBytes,
    createDecipheriv: webCrypto.createDecipheriv,
  })
  expect(webCrypto.getHashes()).toEqual(expect.arrayContaining(['sha224', 'sha256', 'md5']))
  for (const hash of ['sha224', 'SHA-224', 'sha256', 'md5'])
    expect(byDefault.createHash(hash).update(DATA).digest('hex')).toBe(
      nodeCrypto.createHash(hash).update(DATA).digest('hex'),
    )
  for (const hash of HASHES) {
    const expected = nodeCrypto.pbkdf2Sync(DATA, 'salt', 100, 50, hash).toString('hex')
    expect(byDefault.pbkdf2Sync(DATA, 'salt', 100, 50, hash).toString('hex')).toBe(expected)
    const later = await new Promise<WebBuffer>((resolve, reject) =>
      byDefault.pbkdf2(DATA, 'salt', 100, 50, hash, (error, key) =>
        error ? reject(error) : resolve(key),
      ),
    )
    expect(later.toString('hex')).toBe(expected)
  }
  expect(byDefault.pbkdf2Sync).toHaveLength(5)
  expect(() => webCrypto.verify('nope', DATA, webKeyOf(ec.publicKey), DATA)).toThrow(/nope/)
})

function identityFile(algorithm: '3des' | 'aes256', password: string): Buffer {
  const pem = rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const privateKey = forge.pki.privateKeyFromPem(pem)
  const signer = forge.pki.createCertificate()
  signer.publicKey = forge.pki.setRsaPublicKey(privateKey.n, privateKey.e)
  signer.serialNumber = '0a'
  signer.validity.notBefore = new Date('2024-01-01T00:00:00Z')
  signer.validity.notAfter = new Date('2034-01-01T00:00:00Z')
  const person = [{ name: 'commonName', value: '홍길동', valueTagClass: 12 as never }]
  signer.setSubject(person)
  signer.setIssuer(person)
  signer.sign(privateKey, forge.md.sha256.create())
  const options = { algorithm, prfAlgorithm: 'sha256', count: 2048 }
  const file = forge.pkcs12.toPkcs12Asn1(privateKey, [signer], password, options)
  return Buffer.from(forge.asn1.toDer(file).getBytes(), 'binary')
}

test('GenOffice opens an identity file and describes its certificate as it does over Node', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../../apps/pdf/src/main/pdf-sign.ts', import.meta.url))],
    bundle: true,
    platform: 'node',
    external: ['buffer'],
    format: 'cjs',
    write: false,
    logLevel: 'error',
  })
  const require = createRequire(import.meta.url)
  const load = (crypto: unknown, buffer: unknown) => {
    const loaded = {
      exports: {} as { inspectCertificate(file: Buffer, password: string): unknown },
    }
    const modules: Record<string, unknown> = { crypto, 'node:crypto': crypto }
    const run = new Function('module', 'exports', 'require', 'Buffer', outputFiles[0]!.text)
    run(loaded, loaded.exports, (id: string) => modules[id] ?? require(id), buffer)
    return loaded.exports
  }
  const inBrowser = load(webCrypto, WebBuffer)
  const onDesktop = load(nodeCrypto, Buffer)
  for (const algorithm of ['aes256', '3des'] as const) {
    const file = identityFile(algorithm, 'correct horse')
    const opened = inBrowser.inspectCertificate(file, 'correct horse')
    expect(opened).toMatchObject({
      ok: true,
      signer: { commonName: '홍길동', keyAlgorithm: 'RSA 1024', selfSigned: true },
    })
    expect(opened).toEqual(onDesktop.inspectCertificate(file, 'correct horse'))
    expect(inBrowser.inspectCertificate(file, 'wrong')).toEqual({
      ok: false,
      error: 'cert-password',
    })
  }
})
