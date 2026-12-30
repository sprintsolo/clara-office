type Parts = readonly (readonly [element: string, look: string])[]

const BOLD_ENDS: Parts = [
  ['firstColumn', 'b text'],
  ['lastColumn', 'b text'],
]
const FILLED_ENDS: Parts = [
  ['firstColumn', 'b paper fill:own'],
  ['lastColumn', 'b paper fill:own'],
]
const stripes = (fill: string): Parts => [
  ['firstRowStripe', `fill:${fill}`],
  ['firstColumnStripe', `fill:${fill}`],
]
const around = (line: string) =>
  ['left', 'right', 'top', 'bottom'].map((side) => `${side}:${line}`).join(' ')
const LIGHT_1: Parts = [
  ['wholeTable', 'deep top:thin/own bottom:thin/own'],
  ['headerRow', 'b deep bottom:thin/own'],
  ['totalRow', 'b deep top:thin/own'],
  ['firstColumn', 'b deep'],
  ['lastColumn', 'b deep'],
  ...stripes('pale'),
]
const LIGHT_8: Parts = [
  ['wholeTable', `text ${around('thin/own')}`],
  ['headerRow', 'b paper fill:own'],
  ['totalRow', 'b text top:double/own'],
  ...BOLD_ENDS,
  ['firstRowStripe', 'top:thin/own'],
  ['secondRowStripe', 'top:thin/own'],
  ['firstColumnStripe', 'left:thin/own'],
  ['secondColumnStripe', 'left:thin/own'],
]
const LIGHT_15: Parts = [
  ['wholeTable', `text ${around('thin/own')} vertical:thin/own horizontal:thin/own`],
  ['headerRow', 'b text bottom:medium/own'],
  ['totalRow', 'b text top:double/own'],
  ...BOLD_ENDS,
  ...stripes('pale'),
]
const MEDIUM_1: Parts = [
  ['wholeTable', `text ${around('thin/light')} horizontal:thin/light`],
  ['headerRow', 'b paper fill:own'],
  ['totalRow', 'b text top:double/own'],
  ...BOLD_ENDS,
  ...stripes('pale'),
]
const MEDIUM_8: Parts = [
  ['wholeTable', 'text fill:pale vertical:thin/paper horizontal:thin/paper'],
  ['headerRow', 'b paper fill:own bottom:thick/paper'],
  ['totalRow', 'b paper fill:own top:thick/paper'],
  ...FILLED_ENDS,
  ...stripes('soft'),
]
const medium15 = (sides: string): Parts => [
  ['wholeTable', `text ${sides}top:medium/text bottom:medium/text`],
  ['headerRow', 'b paper fill:own bottom:medium/text'],
  ['totalRow', 'top:double/text'],
  ...FILLED_ENDS,
  ...stripes('gray'),
]
const MEDIUM_22: Parts = [
  [
    'wholeTable',
    `text fill:pale ${around('thin/light')} vertical:thin/light horizontal:thin/light`,
  ],
  ['headerRow', 'b text'],
  ['totalRow', 'b text top:medium/own'],
  ...BOLD_ENDS,
  ...stripes('soft'),
]
const dark1 = (whole: string, band: string, total: string): Parts => [
  ['wholeTable', `paper fill:${whole}`],
  ['headerRow', 'b paper fill:text bottom:medium/paper'],
  ['totalRow', `b paper fill:${total} top:medium/paper`],
  ['firstColumn', `b paper fill:${band} right:medium/paper`],
  ['lastColumn', `b paper fill:${band} left:medium/paper`],
  ...stripes(band),
]
const DARK_8: Parts = [
  ['wholeTable', 'fill:pale'],
  ['headerRow', 'paper fill:next'],
  ['totalRow', 'b text top:double/text'],
  ...BOLD_ENDS,
  ...stripes('soft'),
]
const SEVEN = 7
const OF_FAMILY: Readonly<Record<string, readonly Parts[]>> = {
  Light: [LIGHT_1, LIGHT_8, LIGHT_15],
  Medium: [MEDIUM_1, MEDIUM_8, medium15(''), MEDIUM_22],
  Dark: [dark1('own', 'deep', 'deepest'), DARK_8],
}

const [PAPER, TEXT, FIRST_ACCENT] = [0, 1, 4]
type ColorOf = (slot: number, tint?: number) => string

function colorsFor(accent: number, next: number, colorOf: ColorOf): Record<string, string> {
  const [own, isGray] = [accent ? FIRST_ACCENT + accent - 1 : TEXT, accent === 0]
  const tinted = (gray: number, colored: number) =>
    isGray ? colorOf(PAPER, gray) : colorOf(own, colored)
  return {
    paper: colorOf(PAPER),
    text: colorOf(TEXT),
    own: colorOf(own),
    next: next ? colorOf(FIRST_ACCENT + next - 1) : colorOf(TEXT),
    gray: colorOf(PAPER, -0.15),
    pale: tinted(-0.15, 0.8),
    soft: tinted(-0.35, 0.6),
    light: isGray ? colorOf(TEXT) : colorOf(own, 0.4),
    deep: isGray ? colorOf(TEXT) : colorOf(own, -0.25),
    deepest: colorOf(own, -0.5),
    dark: colorOf(TEXT, 0.45),
    darker: colorOf(TEXT, 0.25),
    darkest: colorOf(TEXT, 0.15),
  }
}

const SIDES = ['left', 'right', 'top', 'bottom', 'vertical', 'horizontal']

/** The formats of a style that is built into Excel, which a file only names, with the colors of a theme. */
export function builtInStyle(
  name: string,
  colorOf: ColorOf,
): { element: string; format: string }[] | undefined {
  const [, family = '', digits] = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(name) ?? []
  const number = Number(digits) - 1
  const accent = number % SEVEN
  let parts = OF_FAMILY[family]?.[Math.floor(number / SEVEN)]
  let [own, next] = [accent, accent]
  if (family === 'Dark' && number >= SEVEN)
    [own, next] = accent ? [2 * accent - 1, 2 * accent] : [0, 0]
  if (family === 'Dark' && number === 0) parts = dark1('dark', 'darker', 'darkest')
  if (family === 'Medium' && number === 2 * SEVEN)
    parts = medium15('left:thin/text right:thin/text vertical:thin/text horizontal:thin/text ')
  if (!parts || own > 6 || next > 6) return
  const colors = colorsFor(own, next, colorOf)
  const colored = (tag: string, color: string) => `<${tag} rgb="FF${colors[color]!}"/>`
  return parts.map(([element, look]) => {
    const words = look.split(' ')
    const font = words.filter((word) => !word.includes(':'))
    const said = new Map(
      words.flatMap((word) => (word.includes(':') ? [word.split(':') as [string, string]] : [])),
    )
    const fill = said.get('fill')
    const lines = SIDES.flatMap((side) => {
      const [style, color] = said.get(side)?.split('/') ?? []
      return style ? `<${side} style="${style}">${colored('color', color!)}</${side}>` : []
    })
    return {
      element,
      format: [
        font.length &&
          `<font>${font.map((word) => (word === 'b' ? '<b/>' : colored('color', word))).join('')}</font>`,
        fill &&
          `<fill><patternFill patternType="solid">${colored('fgColor', fill)}${colored('bgColor', fill)}</patternFill></fill>`,
        lines.length && `<border>${lines.join('')}</border>`,
      ]
        .filter(Boolean)
        .join(''),
    }
  })
}
