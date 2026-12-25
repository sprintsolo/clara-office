import { relative, resolve } from 'node:path'
import type { Plugin } from 'vite'

type Range = readonly [from: number, to: number]

/** Hangul, and signs of Korean text, for which GenOffice's Chinese fonts have no glyph. */
const KOREAN: Range[] = [
  [0x1100, 0x11ff],
  [0x3130, 0x318f],
  [0x3200, 0x321f],
  [0x3260, 0x327f],
  [0x3300, 0x33ff],
  [0xa960, 0xa97f],
  [0xac00, 0xd7ff],
]
/** The browser asks the first font that claims the space for the height of a line. */
const SPACE: Range = [0x20, 0x20]
const TAKEN_OVER = [SPACE, ...KOREAN]
const EVERYTHING: Range[] = [[0, 0x10ffff]]

const FACES = ['Sans CJK SC', 'Serif CJK SC', 'Sans CJK GO', 'Serif CJK GO'].map(
  (name) => `Noto ${name}`,
)
const FACE =
  /@font-face \{\s*font-family: '(Noto (Sans|Serif) CJK (?:SC|GO))';\s*src: url\('\.\/Noto(?:Sans|Serif)CJKsc-[^}]*\}/g

const parse = (declared: string) =>
  [...declared.matchAll(/U\+([\dA-F]+)(?:-([\dA-F]+))?/gi)].map(([, from, to]): Range => [
    parseInt(from!, 16),
    parseInt(to ?? from!, 16),
  ])
const print = (ranges: Range[]) =>
  ranges.map((range) => `U+${range.map((at) => at.toString(16)).join('-')}`).join(', ')

const both = (some: Range[], others: Range[]) =>
  some
    .flatMap(([a, b]) => others.map(([c, d]): Range => [Math.max(a, c), Math.min(b, d)]))
    .filter(([from, to]) => from <= to)
const without = (ranges: Range[], taken: Range[]) =>
  taken.reduce(
    (left, [from, to]) =>
      both(left, [
        [0, from - 1],
        [to + 1, 0x10ffff],
      ]),
    ranges,
  )

function face(family: string, file: string, ranges?: Range[]): string {
  const url = `src: url('${file}') format('woff2');`
  const range = ranges ? ` unicode-range: ${print(ranges)};` : ''
  return `@font-face { font-family: '${family}'; ${url}${range} font-display: block; }`
}

/**
 * For a character that no font has, the browser draws the "missing" glyph of the first font that
 * claims it. GenOffice's is blank and most are a box, so a font of 1 KB with that glyph, the same
 * space and the same height takes over what the Chinese faces no longer claim.
 */
export function narrowChineseFaces(css: string, parts: string): string {
  const found: string[] = []
  const narrowed = css.replace(FACE, (rule, family: string, style: string) => {
    found.push(family)
    const declared = /unicode-range:([^;]*);\s*/.exec(rule)
    const ranges = declared ? parse(declared[1]!) : EVERYTHING
    const rest = `unicode-range: ${print(without(ranges, TAKEN_OVER))};\n}`
    return [
      rule.replace(declared?.[0] ?? '', '').replace(/\}$/, rest),
      face(
        family,
        `${parts}/noto-${style.toLowerCase()}-cjk-blank.woff2`,
        both(ranges, TAKEN_OVER),
      ),
    ].join('\n')
  })
  if (found.sort().join() !== FACES.toSorted().join())
    throw new Error(`fonts.css no longer declares each Chinese face once: found ${found}`)
  return `${narrowed}\n${face('Wide Quotes', `${parts}/noto-serif-cjk-quotes.woff2`)}\n`
}

const once = (from: string, to: string) => (code: string) => {
  if (code.split(from).length !== 2) throw new Error(`this is no longer there once: ${from}`)
  return code.replace(from, to)
}

/**
 * GenOffice measures text to see whether a font is installed, and measuring a Chinese face downloads
 * it. The desktop is still reading the file at the first measurement and does not see the face.
 * One place keeps that answer, and the other measures again and then finds the face.
 */
const IS_CHINESE_FACE = '/^Noto (?:Sans|Serif) CJK (?:SC|GO)$/.test'
const NOT_IN_A_PAGE = "if (typeof document === 'undefined') return false\n"
export const keepUnseen = once(
  NOT_IN_A_PAGE,
  `${NOT_IN_A_PAGE}  if (${IS_CHINESE_FACE}(font)) return false\n`,
)
const MEASURE =
  'function fontAvailableIn(cx: CanvasRenderingContext2D, family: string): boolean {\n'
export const seeSecondTime = once(
  MEASURE,
  `const seen = new Set<string>()\n${MEASURE}  if (${IS_CHINESE_FACE}(family)) return seen.has(family) || !seen.add(family)\n`,
)

/** Korean text has these quotes too. */
const QUOTES = '.doc-ea-quotes {\n  font-family: '
export const takeWideQuotes = once(`${QUOTES}'Noto Serif CJK SC';`, `${QUOTES}'Wide Quotes';`)

/**
 * The Chinese faces are files on the desktop and downloads of 2 to 3 MB here, so the page asks for
 * them only when a text has a character that they draw.
 */
export function chineseFontsOnDemand(renderer: string): Plugin {
  const parts = relative(`${renderer}fonts`, resolve(import.meta.dirname, 'apps/fonts'))
  const edits = new Map([
    [`${renderer}fonts/fonts.css`, (css: string) => narrowChineseFaces(css, parts)],
    [`${renderer}text-layout/font-rules/availability.ts`, keepUnseen],
    [`${renderer}font-check.ts`, seeSecondTime],
    [`${renderer}styles.css`, takeWideQuotes],
  ])
  const unused = new Set(edits.keys())
  return {
    name: 'chinese-fonts-on-demand',
    enforce: 'pre',
    transform(code, id) {
      const edit = edits.get(id)
      if (!edit) return null
      unused.delete(id)
      return { code: edit(code), map: null }
    },
    renderStart() {
      if (unused.size) this.error(`the editor no longer uses ${[...unused]}`)
    },
  }
}
