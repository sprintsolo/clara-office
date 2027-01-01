import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { Pdfium } from './pdfium'

/** FX_Charset::kHangul in PDFium, which is HANGUL_CHARSET of Windows. */
const HANGUL = 129
const NAME = Buffer.from('Clara Sans KR\0')
const [NO_FONT, KOREAN_FONT] = [0, 1]
/** The record of a table in the directory of a TrueType font. */
const [FIRST_RECORD, RECORD, TABLE_COUNT] = [12, 16, 4]

function tableOf(font: Buffer, tag: number): Buffer | undefined {
  if (!tag) return font
  const count = font.readUInt16BE(TABLE_COUNT)
  const records = Array.from({ length: count }, (_, index) => FIRST_RECORD + index * RECORD)
  const record = records.find((at) => font.readUInt32BE(at) === tag >>> 0)
  if (record === undefined) return
  const start = font.readUInt32BE(record + 8)
  return font.subarray(start, start + font.readUInt32BE(record + 12))
}

/** PDFium has fonts of its own for Latin letters. It asks here for a font that the file lacks. */
export function connectKoreanFont(pdfium: Pdfium): void {
  let font: Buffer | undefined
  const koreanFont = () =>
    (font ??= gunzipSync(readFileSync(join(__dirname, 'ClaraSansKR-Regular.ttf.gz'))))
  const give = (data: Buffer, to: number, room: number) => {
    if (to && room >= data.length) pdfium.memory.HEAPU8.set(data, to)
    return data.length
  }
  /** FPDF_SYSFONTINFO of fpdf_sysfontinfo.h, whose functions get the struct itself first. */
  const release = () => {}
  const enumerateFonts = () => {}
  const mapFont = (_: number, _weight: number, _italic: number, charset: number) =>
    charset === HANGUL ? KOREAN_FONT : NO_FONT
  const getFont = () => NO_FONT
  const getFontData = (_: number, _font: number, tag: number, to: number, room: number) => {
    const table = tableOf(koreanFont(), tag)
    return table ? give(table, to, room) : 0
  }
  const getFaceName = (_: number, _font: number, to: number, room: number) => give(NAME, to, room)
  const getCharset = () => HANGUL
  const deleteFont = () => {}
  const functions: [(...args: number[]) => number | void, string][] = [
    [release, 'vi'],
    [enumerateFonts, 'vii'],
    [mapFont, 'iiiiiiii'],
    [getFont, 'iii'],
    [getFontData, 'iiiiii'],
    [getFaceName, 'iiiii'],
    [getCharset, 'iii'],
    [deleteFont, 'vii'],
  ]
  const { pdfium: module, memory } = pdfium
  const pointers = functions.map(([call, signature]) =>
    module.addFunction(call as () => void, signature),
  )
  const struct = Int32Array.of(1, ...pointers)
  const start = module.wasmExports.malloc(struct.byteLength)
  memory.HEAP32.set(struct, start >> 2)
  pdfium.FPDF_SetSystemFontInfo(start)
}
