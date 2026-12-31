import type { EditorName } from '../embed/embed'

export const PROTOCOL_VERSION = 1

const LETTERS = '0123456789abcdefghjkmnpqrstvwxyz'
const CODE = new RegExp(`^(\\d{1,5})-((?:[${LETTERS}]{4}-){4}[${LETTERS}]{4})$`)
const RANDOM = /^[0-9a-f]{32}$/
const PROOF = /^[0-9a-f]{64}$/

export interface ConnectionCode {
  port: number
  secret: string
}
export const formatCode = ({ port, secret }: ConnectionCode): string =>
  `${port}-${secret.match(/.{4}/g)!.join('-')}`
export function parseCode(text: string): ConnectionCode | null {
  const [, port, secret] = CODE.exec(text.trim().toLowerCase()) ?? []
  if (!port || !secret || Number(port) < 1 || Number(port) > 65535) return null
  return { port: Number(port), secret: secret.replaceAll('-', '') }
}
export const newSecret = (): string =>
  [...crypto.getRandomValues(new Uint8Array(20))]
    .map((byte) => LETTERS[byte % LETTERS.length])
    .join('')

const toHex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
export const newNonce = (): string => toHex(crypto.getRandomValues(new Uint8Array(16)))

export interface Handshake {
  secret: string
  doorNonce: string
  pageNonce: string
}
type Prover = 'page' | 'agent'
const bytesOf = (text: string) => new TextEncoder().encode(text)
const keyOf = (secret: string) =>
  crypto.subtle.importKey('raw', bytesOf(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
const statementOf = (prover: Prover, { doorNonce, pageNonce }: Handshake) =>
  bytesOf([PROTOCOL_VERSION, prover, doorNonce, pageNonce].join('|'))

export async function prove(prover: Prover, handshake: Handshake): Promise<string> {
  const key = await keyOf(handshake.secret)
  return toHex(
    new Uint8Array(await crypto.subtle.sign('HMAC', key, statementOf(prover, handshake))),
  )
}
/** `verify` compares in constant time. */
export async function isProof(
  proof: string,
  prover: Prover,
  handshake: Handshake,
): Promise<boolean> {
  const given = Uint8Array.from(proof.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16))
  const key = await keyOf(handshake.secret)
  return crypto.subtle.verify('HMAC', key, given, statementOf(prover, handshake))
}

export type Challenge = { type: 'challenge'; version: number; nonce: string }
export type Proof = { type: 'proof'; version: number; nonce: string; proof: string }
export type Welcome = { type: 'welcome'; proof: string }
export type Request =
  { type: 'command'; id: number; name: string; input: unknown } | { type: 'describe'; id: number }
export type Answer =
  { type: 'answer'; id: number; value?: unknown } | { type: 'answer'; id: number; error: string }

export interface Description {
  editor: EditorName
  name: string | null
  visible: boolean
}

type Fields = Record<string, unknown>
function fieldsOf(data: unknown): Fields {
  if (typeof data !== 'string') return {}
  try {
    const parsed: unknown = JSON.parse(data)
    return typeof parsed === 'object' && parsed !== null ? (parsed as Fields) : {}
  } catch {
    return {}
  }
}
const matches = (pattern: RegExp, value: unknown): value is string =>
  typeof value === 'string' && pattern.test(value)

export function parseChallenge(data: unknown): Challenge | null {
  const { type, version, nonce } = fieldsOf(data)
  return type === 'challenge' && typeof version === 'number' && matches(RANDOM, nonce)
    ? { type, version, nonce }
    : null
}
export function parseProof(data: unknown): Proof | null {
  const { type, version, nonce, proof } = fieldsOf(data)
  return type === 'proof' &&
    typeof version === 'number' &&
    matches(RANDOM, nonce) &&
    matches(PROOF, proof)
    ? { type, version, nonce, proof }
    : null
}
export function parseWelcome(data: unknown): Welcome | null {
  const { type, proof } = fieldsOf(data)
  return type === 'welcome' && matches(PROOF, proof) ? { type, proof } : null
}
export function parseRequest(data: unknown): Request | null {
  const { type, id, name, input } = fieldsOf(data)
  if (typeof id !== 'number') return null
  if (type === 'describe') return { type, id }
  return type === 'command' && typeof name === 'string' ? { type, id, name, input } : null
}
export function parseAnswer(data: unknown): Answer | null {
  const { type, id, value, error } = fieldsOf(data)
  if (type !== 'answer' || typeof id !== 'number') return null
  if (error === undefined) return { type, id, value }
  return typeof error === 'string' ? { type, id, error } : null
}
const EDITORS = { word: true, excel: true, powerpoint: true, pdf: true } satisfies Record<
  EditorName,
  true
>
const isEditor = (name: unknown): name is EditorName =>
  typeof name === 'string' && Object.hasOwn(EDITORS, name)
export function parseDescription(value: unknown): Description | null {
  const { editor, name, visible } = (value ?? {}) as Fields
  return isEditor(editor) &&
    (name === null || typeof name === 'string') &&
    typeof visible === 'boolean'
    ? { editor, name, visible }
    : null
}
