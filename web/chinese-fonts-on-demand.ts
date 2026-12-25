import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import type { Plugin } from 'vite'

type Range = readonly [from: number, to: number]

const EVERY_CHARACTER: Range[] = [[0, 0x10ffff]]
/** The second and the third hold variants, which are drawn with a glyph of the first. */
const HAN: Range[] = [
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
  [0x2f800, 0x2fa1f],
]
const OTHERS: Range[] = [
  [0, 0x4dff],
  [0xa000, 0xf8ff],
  [0xfb00, 0x2f7ff],
  [0x2fa20, 0x10ffff],
]

const FACE = /@font-face \{[^}]*url\('\.\/Noto(Sans|Serif)CJKsc-Regular-subset\.woff2'\)[^}]*\}/g
const RANGE = /\s*unicode-range:([^;]*);/

const parse = (declared: string) =>
  [...declared.matchAll(/U\+([\dA-F]+)(?:-([\dA-F]+))?/gi)].map(([, from, to]): Range => [
    parseInt(from!, 16),
    parseInt(to ?? from!, 16),
  ])
const print = (ranges: Range[]) =>
  ranges.map((range) => `U+${range.map((at) => at.toString(16)).join('-')}`).join(', ')
const inBoth = (some: Range[], others: Range[]) =>
  some
    .flatMap(([a, b]) => others.map(([c, d]): Range => [Math.max(a, c), Math.min(b, d)]))
    .filter(([from, to]) => from <= to)

/**
 * The fonts have no spacing rule between a Chinese character and anything else, so text looks the
 * same when these come from two files. The browser draws the "missing" glyph of the first face that
 * claims a character. It is blank in these fonts and a box in most, so nothing goes unclaimed.
 */
export function splitChineseFaces(css: string, parts: string): string {
  const styles = new Set<string>()
  const split = css.replace(FACE, (rule, style: string) => {
    styles.add(style)
    const declared = RANGE.exec(rule)
    const ranges = declared ? parse(declared[1]!) : EVERY_CHARACTER
    const claiming = (face: string, claimed: Range[]) =>
      claimed.length
        ? face.replace(RANGE, '').replace(/\}$/, `  unicode-range: ${print(claimed)};\n}`)
        : ''
    const withoutHan = rule.replace(
      /url\('[^']*'\)/,
      `url('${parts}/Noto${style}CJKsc-without-Han.woff2')`,
    )
    return `${claiming(rule, inBoth(ranges, HAN))}\n${claiming(withoutHan, inBoth(ranges, OTHERS))}`
  })
  if (styles.size !== 2) throw new Error('fonts.css no longer declares the two Chinese fonts')
  return split
}

const replaceOnce = (from: string, to: string) => (code: string) => {
  if (code.split(from).length !== 2) throw new Error(`this is no longer there once: ${from}`)
  return code.replace(from, () => to)
}

/**
 * GenOffice measures a text with Chinese characters to see whether a font is installed. On the
 * desktop the first measurement of a Chinese face comes back before its file is read, and does not
 * see it. `isFontAvailable` keeps that answer. `fontAvailableIn` measures again when it is asked
 * later, and sees it then.
 */
const IS_CHINESE = '/^Noto (?:Sans|Serif) CJK (?:SC|GO)$/.test'
const NOT_IN_A_PAGE = "if (typeof document === 'undefined') return false\n"
export const keepFirstAnswer = replaceOnce(
  NOT_IN_A_PAGE,
  `${NOT_IN_A_PAGE}  if (${IS_CHINESE}(font)) return false\n`,
)
const MEASURE =
  'function fontAvailableIn(cx: CanvasRenderingContext2D, family: string): boolean {\n'
export const seeWhenAskedLater = replaceOnce(
  MEASURE,
  `const askedBefore = new Set<string>()
${MEASURE}  if (${IS_CHINESE}(family)) {
    setTimeout(() => askedBefore.add(family))
    return askedBefore.has(family)
  }
`,
)

/** The page asks for the Chinese characters, 2 to 3 MB, only when a text has one. */
export function chineseFontsOnDemand(renderer: string): Plugin {
  const parts = relative(`${renderer}fonts`, resolve(import.meta.dirname, 'apps/fonts'))
  const generated = readFileSync(`${renderer}fonts/fonts.generated.css`, 'utf8')
  const importGenerated = replaceOnce("@import './fonts.generated.css';", generated)
  const edits = new Map([
    [`${renderer}fonts/fonts.css`, (css: string) => splitChineseFaces(importGenerated(css), parts)],
    [`${renderer}text-layout/font-rules/availability.ts`, keepFirstAnswer],
    [`${renderer}font-check.ts`, seeWhenAskedLater],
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
