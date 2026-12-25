import { readFileSync } from 'node:fs'
import { brotliDecompressSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { keepFirstAnswer, seeWhenAskedLater, splitChineseFaces } from '../chinese-fonts-on-demand'

const DOCS = new URL('../../apps/docs/src/renderer/', import.meta.url)
const css = ['fonts.generated.css', 'fonts.css']
  .map((name) => readFileSync(new URL(`fonts/${name}`, DOCS), 'utf8'))
  .join('\n')
const PARTS = new URL('../apps/fonts/', import.meta.url)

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
  [...sheet.matchAll(/@font-face \{([^}]*CJKsc-[^}]*)\}/g)].map(([, face]) => ({
    family: /font-family: '(.*?)'/.exec(face!)![1]!,
    file: /url\('.*\/(.*?)'\)/.exec(face!)![1]!,
    ranges: [
      ...(/unicode-range:([^;]*)/.exec(face!)?.[1] ?? 'U+0-10FFFF').matchAll(
        /U\+([\dA-F]+)(?:-([\dA-F]+))?/gi,
      ),
    ].map(([, from, to]): Range => [parseInt(from!, 16), parseInt(to ?? from!, 16)]),
  }))
const charactersOf = (faces: { ranges: Range[] }[]) => {
  const claimed = new Set<number>()
  for (const [from, to] of faces.flatMap(({ ranges }) => ranges))
    for (let character = from; character <= to; character++) claimed.add(character)
  return claimed
}
const missingFrom = (some: Set<number>, wanted: Set<number>) =>
  [...wanted].filter((character) => !some.has(character))

const before = facesOf(css)
const after = facesOf(splitChineseFaces(css, '../parts'))
const isPart = ({ file }: { file: string }) => file.includes('without-Han')

test('each family claims the characters that it claimed before, none of them twice', () => {
  expect(before.length).toBeGreaterThanOrEqual(10)
  for (const { family, ranges } of before) {
    const [was, is] = [before, after].map((faces) => faces.filter((face) => face.family === family))
    const [claimed, claimedNow] = [charactersOf(was!), charactersOf(is!)]
    expect(claimedNow.size, family).toBe(claimed.size)
    expect(missingFrom(claimedNow, claimed), family).toEqual([])
    const own = charactersOf([{ ranges }])
    expect(is!.reduce((sum, face) => sum + charactersOf([face]).size, 0)).toBe(own.size)
  }
})

test('a small file draws everything that it is asked for and the big one could draw', () => {
  for (const style of ['Sans', 'Serif']) {
    const whole = charactersIn(new URL(`fonts/Noto${style}CJKsc-Regular-subset.woff2`, DOCS))
    const part = charactersIn(new URL(`Noto${style}CJKsc-without-Han.woff2`, PARTS))
    expect(whole).toContain('中'.codePointAt(0))
    expect(missingFrom(whole, part)).toEqual([])

    const [small, big] = [true, false].map((wanted) =>
      charactersOf(after.filter((face) => face.file.includes(style) && isPart(face) === wanted)),
    )
    expect([...part].filter((character) => big!.has(character))).toEqual([])
    const lost = [...small!].filter((character) =>
      [...String.fromCodePoint(character).normalize('NFD')].some((base) => {
        const drawn = base.codePointAt(0)!
        return whole.has(drawn) && !part.has(drawn)
      }),
    )
    expect(lost).toEqual([])
  }
})

test('the build stops when GenOffice no longer has what is changed', () => {
  expect(() => splitChineseFaces(css.replaceAll('NotoSerifCJKsc', 'Other'), '')).toThrow('Chinese')
  expect(() => keepFirstAnswer('')).toThrow('typeof document')
  expect(() => seeWhenAskedLater('')).toThrow('fontAvailableIn')
})
