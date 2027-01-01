import { PDFString, type PDFStream } from 'pdf-lib'
import { LeftoverError } from './area'
import { unpacked } from './content'

export function unpackedIfPossible(stream: PDFStream): Uint8Array | undefined {
  try {
    return unpacked(stream)
  } catch (error) {
    if (error instanceof LeftoverError) return undefined
    throw error
  }
}

export function decoded(bytes: Uint8Array, code: string): string | undefined {
  try {
    return new TextDecoder(code, { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

const startsWith = (bytes: Uint8Array, ...mark: number[]) =>
  mark.every((byte, index) => bytes[index] === byte)

export function markedCodeOf(bytes: Uint8Array): string | undefined {
  if (startsWith(bytes, 0xef, 0xbb, 0xbf)) return 'utf-8'
  if (startsWith(bytes, 0xfe, 0xff)) return 'utf-16be'
  return startsWith(bytes, 0xff, 0xfe) ? 'utf-16le' : undefined
}

const inCodeOfPdf = (bytes: Uint8Array) => {
  let text = ''
  for (let at = 0; at < bytes.length; at += 4096)
    text += PDFString.of(
      Array.from(bytes.subarray(at, at + 4096), (byte) =>
        byte === 0x5c ? '\\\\' : String.fromCharCode(byte),
      ).join(''),
    ).decodeText()
  return text
}

const isAscii = (bytes: Uint8Array) => bytes.every((byte) => byte > 0 && byte < 0x80)
export const OLD_CODES = [
  ...['windows-1252', 'euc-kr', 'shift_jis', 'gbk', 'big5'],
  ...['windows-1250', 'windows-1251', 'macintosh', 'euc-jp', 'windows-1253', 'windows-1254'],
  ...['windows-1255', 'windows-1256', 'windows-1257', 'windows-1258', 'windows-874', 'koi8-r'],
  ...['koi8-u', 'ibm866', 'iso-8859-2', 'iso-8859-5', 'iso-8859-6', 'iso-8859-7', 'iso-8859-8'],
]
const UTF_16 = ['utf-16be', 'utf-16le']
const CODES_WITHOUT_MARK = ['utf-8', ...OLD_CODES, ...UTF_16]

/**
 * Programs also write UTF-16 and the codes of their countries, without the mark that ISO 32000-2, 7.9.2.2 asks for.
 */
export function readingsOf(bytes: Uint8Array): string[] {
  const code = markedCodeOf(bytes)
  if (code) return [new TextDecoder(code).decode(bytes)]
  const usual = inCodeOfPdf(bytes)
  if (isAscii(bytes)) return [usual]
  const others = CODES_WITHOUT_MARK.flatMap((each) => decoded(bytes, each) ?? [])
  return [usual, ...others]
}

export function readingsAmid(bytes: Uint8Array): string[] {
  const readAs = (code: string, from = 0) => new TextDecoder(code).decode(bytes.subarray(from))
  return [
    ...['utf-8', ...OLD_CODES].map((code) => readAs(code)),
    ...UTF_16.flatMap((code) => [readAs(code), readAs(code, 1)]),
  ]
}
