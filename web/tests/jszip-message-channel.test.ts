import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { jszipMessageChannelIn } from '../jszip-message-channel'

const JSZIP_MIN = new URL('../../node_modules/jszip/dist/jszip.min.js', import.meta.url)

describe('jszipMessageChannel', () => {
  test('skips postMessage in jszip.min.js so setimmediate falls through to MessageChannel', () => {
    const code = readFileSync(JSZIP_MIN, 'utf8')
    const transformed = jszipMessageChannelIn(code)
    expect(transformed).toContain('if(!1&&r.postMessage&&!r.importScripts)')
    expect(transformed).toContain(':r.MessageChannel?((t=new MessageChannel)')
  })

  test('throws when jszip.min.js no longer contains the expected branch once', () => {
    expect(() => jszipMessageChannelIn('')).toThrow('MessageChannel')
  })
})
