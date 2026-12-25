import { readFileSync } from 'node:fs'
import { brotliDecompressSync } from 'node:zlib'
import { expect, test } from 'vitest'
import {
  keepUnseen,
  narrowChineseFaces,
  seeSecondTime,
  takeWideQuotes,
} from '../chinese-fonts-on-demand'

const DOCS = new URL('../../apps/docs/src/renderer/', import.meta.url)
const css = readFileSync(new URL('fonts/fonts.css', DOCS), 'utf8')
const narrow = (sheet: string) => narrowChineseFaces(sheet, '../parts')

/** Every character that a WOFF2 file has a glyph for. */
function charactersIn(file: URL): Set<number> {
  const woff = readFileSync(file)
  let at = 48
  const base128 = () => {
    let value = 0
    for (;;) {
      const byte = woff[at++]!
      value = value * 128 + (byte & 127)
      if (byte < 128) return value
    }
  }
  const [CMAP, GLYF, LOCA, OTHER] = [0, 10, 11, 63]
  let offset = 0
  let start: number | undefined
  for (let left = woff.readUInt16BE(12); left; left--) {
    const flags = woff[at++]!
    const tag = flags & 63
    if (tag === OTHER) at += 4
    const length = base128()
    const transformed = tag === GLYF || tag === LOCA ? flags >> 6 !== 3 : flags >> 6 !== 0
    if (tag === CMAP) start = offset
    offset += transformed ? base128() : length
  }
  const cmap = brotliDecompressSync(woff.subarray(at, at + woff.readUInt32BE(20))).subarray(start)
  const found = new Set<number>()
  for (let table = 0; table < cmap.readUInt16BE(2); table++) {
    const sub = cmap.subarray(cmap.readUInt32BE(4 + table * 8 + 4))
    const format = sub.readUInt16BE(0)
    const add = (from: number, to: number) => {
      for (let character = from; character <= to; character++) found.add(character)
    }
    if (format === 4) {
      const size = sub.readUInt16BE(6)
      for (let i = 0; i < size; i += 2)
        add(sub.readUInt16BE(16 + size + i), sub.readUInt16BE(14 + i))
    } else if (format === 12)
      for (let i = 0; i < sub.readUInt32BE(12); i++)
        add(sub.readUInt32BE(16 + i * 12), sub.readUInt32BE(20 + i * 12))
  }
  return found
}

type Range = readonly [from: number, to: number]
const facesOf = (sheet: string) =>
  [...sheet.matchAll(/@font-face \{([^}]*font-family: 'Noto (?:Sans|Serif) CJK[^}]*)\}/g)]
    .map(([, face]) => ({
      family: /font-family: '(.*?)'/.exec(face!)![1]!,
      file: /url\('(.*?)'\)/.exec(face!)![1]!,
      ranges: [
        ...(/unicode-range:([^;]*)/.exec(face!)?.[1] ?? 'U+0-10FFFF').matchAll(
          /U\+([\dA-F]+)(?:-([\dA-F]+))?/gi,
        ),
      ].map(([, from, to]): Range => [parseInt(from!, 16), parseInt(to ?? from!, 16)]),
    }))
    .filter(({ file }) => /CJKsc|blank/.test(file))
const covers = (ranges: Range[], character: number) =>
  ranges.some(([from, to]) => from <= character && character <= to)
const claimedBy = (ranges: Range[]) => {
  const claimed = new Set<number>()
  for (const [from, to] of ranges)
    for (let character = from; character <= to; character++) claimed.add(character)
  return claimed
}

const SPACE = 0x20
const before = facesOf(css)
const after = facesOf(narrow(css))
const chinese = after.filter(({ file }) => file.includes('CJKsc'))

test('a Chinese face gives up the space, and only characters that its file cannot draw', () => {
  expect(chinese).toHaveLength(4)
  for (const { family, file, ranges } of chinese) {
    const drawn = charactersIn(new URL(`fonts/${file}`, DOCS))
    expect(drawn).toContain('中'.codePointAt(0))
    const claimed = before.find((face) => face.family === family)!.ranges
    const lost = [...drawn].filter(
      (character) => covers(claimed, character) && !covers(ranges, character),
    )
    expect(lost, family).toEqual(covers(claimed, SPACE) ? [SPACE] : [])
  }
})

test('the blank face of the same family claims what the Chinese face gave up', () => {
  for (const { family, ranges } of before) {
    const now = after.filter((face) => face.family === family).flatMap((face) => face.ranges)
    const [claimed, claimedNow] = [claimedBy(ranges), claimedBy(now)]
    expect(claimedNow.size, family).toBe(claimed.size)
    expect(
      [...claimed].filter((character) => !claimedNow.has(character)),
      family,
    ).toEqual([])
  }
})

test('Korean text asks for no Chinese face, and Chinese characters, kana and ㈠ do', () => {
  for (const { family, ranges } of chinese) {
    for (const character of '가힣뷁ㄱㅎᄀ㈜㉠㎡㎏')
      expect(covers(ranges, character.codePointAt(0)!), `${character} in ${family}`).toBe(false)
    for (const character of '甲乙中かナㄅ㈠㈩、，')
      expect(covers(ranges, character.codePointAt(0)!), `${character} in ${family}`).toBe(true)
  }
})

test('the build stops when GenOffice no longer has what is changed', () => {
  expect(() => narrow(css.replaceAll("'Noto Sans CJK GO'", "'Renamed'"))).toThrow('each Chinese')
  expect(() => keepUnseen('')).toThrow('typeof document')
  expect(() => seeSecondTime('')).toThrow('fontAvailableIn')
  expect(() => takeWideQuotes('.doc-ea-quotes { color: red }')).toThrow('doc-ea-quotes')
})
