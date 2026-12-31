import {
  decryptOoxml,
  encryptOoxml,
  OoxmlDecryptError,
} from '../../../packages/electron-utils/src/ooxml-encryption'
import type { Failed, Locked, Unsupported } from './contract'
import { HAS_PASSWORD, hasStream, isLocked, recognise } from './recognise'

export type Unlocked = {
  bytes: Uint8Array
  lockAsBefore(file: Uint8Array): Promise<Uint8Array | Unsupported | Failed>
}

const LONGEST_PASSWORD = 255

const bufferOf = ({ buffer, byteOffset, byteLength }: Uint8Array) =>
  Buffer.from(buffer, byteOffset, byteLength)

const unsupported = (reason: string): Unsupported => ({ status: 'unsupported', edit: null, reason })
const failed = (step: Failed['step'], reason: string): Failed => ({
  status: 'failed',
  edit: null,
  step,
  earlierEdit: null,
  reason,
  places: [],
})

async function lockedWith(password: string, file: Buffer) {
  if (password.length > LONGEST_PASSWORD)
    return unsupported(
      `A password of more than ${LONGEST_PASSWORD} characters cannot be set again.`,
    )
  const locked = encryptOoxml(file, password)
  const opened = await decryptOoxml(locked, password).catch(() => undefined)
  return opened?.equals(file)
    ? locked
    : failed('check', 'The edited file does not open with its password once it is locked.')
}

export async function unlock(
  source: Uint8Array,
  password: string | undefined,
): Promise<Unlocked | Locked | Unsupported | Failed> {
  if (!isLocked(source)) return { bytes: source, lockAsBefore: async (file) => file }
  if (!hasStream(source, 'EncryptionInfo'))
    return unsupported('The file is locked in a way that has no password.')
  if (!password)
    return {
      status: 'locked',
      password: 'missing',
      reason: `${HAS_PASSWORD} The request has none.`,
    }
  let bytes: Uint8Array
  try {
    bytes = await decryptOoxml(bufferOf(source), password)
  } catch (error) {
    if (error instanceof OoxmlDecryptError && error.reason === 'wrong-password')
      return {
        status: 'locked',
        password: 'wrong',
        reason: `${HAS_PASSWORD} The one in the request does not open it.`,
      }
    return unsupported(
      'The file is locked in a way that GenOffice does not open, or its lock is damaged.',
    )
  }
  const found = recognise(bytes)
  if ('reason' in found)
    return failed(
      'open',
      `The password is right, and what it opens is damaged or no Office file. ${found.reason}`,
    )
  if (found.format === 'pptx') return unsupported(HAS_PASSWORD)
  return { bytes, lockAsBefore: (file) => lockedWith(password, bufferOf(file)) }
}
