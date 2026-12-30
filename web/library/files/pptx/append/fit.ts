import type { OpenedPptx } from '@genoffice/pptx-engine'

type Size = OpenedPptx['deck']['size']

export type Fit = {
  by: number
  right: number
  down: number
  /** Motion paths count in widths and heights of the slide. */
  ofWidth: number
  ofHeight: number
}

/** Programs round the same size differently, by a few hundred of its millions. */
const SAME = 0.001

export function fitOf(from: Size, into: Size): Fit | undefined {
  const [across, along] = [into.cx / from.cx, into.cy / from.cy]
  if (Math.abs(across - 1) < SAME && Math.abs(along - 1) < SAME) return
  const by = Math.min(across, along)
  return {
    by,
    right: (into.cx - by * from.cx) / 2,
    down: (into.cy - by * from.cy) / 2,
    ofWidth: by / across,
    ofHeight: by / along,
  }
}

const LENGTHS: Readonly<Record<string, string>> = {
  ext: 'cx cy',
  chOff: 'x y',
  chExt: 'cx cy',
  gridCol: 'w',
  tr: 'h',
  ln: 'w',
  lnL: 'w',
  lnR: 'w',
  lnT: 'w',
  lnB: 'w',
  lnTlToBr: 'w',
  lnBlToTr: 'w',
  bodyPr: 'lIns tIns rIns bIns spcCol',
  tcPr: 'marL marR marT marB',
  tab: 'pos',
  outerShdw: 'blurRad dist',
  innerShdw: 'blurRad dist',
  prstShdw: 'dist',
  reflection: 'blurRad dist',
  glow: 'rad',
  softEdge: 'rad',
  blur: 'rad',
  bevel: 'w h',
  bevelT: 'w h',
  bevelB: 'w h',
  sp3d: 'z extrusionH contourW',
  tile: 'tx ty sx sy',
  pos: 'x y',
}
const OF_TEXT: Readonly<Record<string, string>> = {
  spcPts: 'val',
  buSzPts: 'val',
  rPr: 'sz spc kern',
  defRPr: 'sz spc kern',
  endParaRPr: 'sz spc kern',
}
const OF_A_PARAGRAPH = 'marL marR indent defTabSz'
const attributesOf = (name: string) =>
  LENGTHS[name] ??
  OF_TEXT[name] ??
  (/^(?:(?:lvl\d)?pPr|defPPr)$/.test(name) ? OF_A_PARAGRAPH : undefined)

/** What a program takes when the attribute is not there. */
const MARGINS = { l: 91_440, r: 91_440, t: 45_720, b: 45_720 }
const INSETS = Object.entries(MARGINS).map(([side, length]) => [`${side}Ins`, length] as const)
const CELL_MARGINS = Object.entries(MARGINS).map(
  ([side, length]) => [`mar${side.toUpperCase()}`, length] as const,
)
const TILE = [
  ['sx', 100_000],
  ['sy', 100_000],
] as const
const LARGEST_MARKER = 72
const NO_LIMITS = [-Infinity, Infinity]
/** What the schemas of ECMA-376 allow. */
const LIMITS = {
  text: [100, 400_000],
  space: [0, 158_400],
  line: [0, 20_116_800],
}
const limitsOf = (tag: string, name: string) => {
  if (name === 'sz' || /^<a:buSzPts\b/.test(tag)) return LIMITS.text
  if (/^<a:spcPts\b/.test(tag)) return LIMITS.space
  if (/^<a:ln[LRTB]?\b/.test(tag)) return LIMITS.line
  return NO_LIMITS
}

type Of = 'slide' | 'master' | 'other'

const TAG = /<!--[\s\S]*?-->|<(\/?)([\w:.-]+)((?:"[^"]*"|'[^']*'|[^"'<>])*?)(\/?)>/g
const local = (name = '') => name.slice(name.indexOf(':') + 1)

export function fitted(xml: string, fit: Fit, of: Of): string {
  const open: string[] = []
  let inherits = false
  let path = { x: false, y: false }
  let hasMargins = true

  const times = (value: string, by = fit.by, more = 0, [least, most] = NO_LIMITS) =>
    String(Math.min(most!, Math.max(least!, Math.round(Number(value) * by + more))))
  const change = (tag: string, name: string, to: (value: string) => string) =>
    tag.replace(
      new RegExp(`(\\s${name}\\s*=\\s*["'])(-?\\d+(?:\\.\\d+)?)(?=["'])`),
      (_, before: string, value: string) => before + to(value),
    )
  const changeAll = (tag: string, names: string) =>
    names
      .split(' ')
      .reduce(
        (all, name) => change(all, name, (value) => times(value, fit.by, 0, limitsOf(tag, name))),
        tag,
      )
  const add = (tag: string, all: readonly (readonly [string, number])[]) => {
    const missing = all.filter(([name]) => !new RegExp(`\\s${name}\\s*=`).test(tag))
    const written = missing.map(([name, value]) => ` ${name}="${times(String(value))}"`).join('')
    return tag.replace(/\s*\/?>$/, (end) => written + end.trim())
  }

  const place = (tag: string) => {
    const holders = open.filter((name) => local(name) === 'grpSp').length
    const ownsPlace = local(open.at(-2)) === 'grpSpPr' ? 1 : 0
    const ofObject = /^p\d*:/.test(open.at(-2) ?? '')
    const onSlide = open.includes('p:spTree') && ofObject && holders === ownsPlace
    if (!onSlide) return changeAll(tag, 'x y')
    const moved = change(tag, 'x', (value) => times(value, fit.by, fit.right))
    return change(moved, 'y', (value) => times(value, fit.by, fit.down))
  }

  const motion = (tag: string) => {
    let count = 0
    return tag.replace(
      /(\spath\s*=\s*")([^"]*)/,
      (_, before: string, steps: string) =>
        before +
        steps.replace(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g, (value) =>
          String(Number((Number(value) * (count++ % 2 ? fit.ofHeight : fit.ofWidth)).toFixed(6))),
        ),
    )
  }

  const changed = (tag: string, full: string): string => {
    const name = local(full)
    const holder = local(open.at(-1))
    if (name === 'sp' || name === 'cxnSp') inherits = false
    if (name === 'ph') inherits = of === 'slide'
    if (name === 'tc') hasMargins = false
    if (name === 'off') return /xfrm$/i.test(holder) ? place(tag) : tag
    if (name === 'animMotion') return motion(tag)
    if (holder === 'animMotion' && /^(?:by|from|to|rCtr)$/.test(name))
      return change(
        change(tag, 'x', (value) => times(value, fit.ofWidth)),
        'y',
        (value) => times(value, fit.ofHeight),
      )
    if (name === 'path' && holder === 'pathLst') {
      const size = (side: string) => Number(new RegExp(`\\s${side}="(\\d+)"`).exec(tag)?.[1] ?? 0)
      path = { x: !size('w'), y: !size('h') }
    }
    if (name === 'pt' && open.includes('a:path')) {
      const across = path.x ? change(tag, 'x', times) : tag
      return path.y ? change(across, 'y', times) : across
    }
    if (name === 'arcTo') {
      const across = path.x ? change(tag, 'wR', times) : tag
      return path.y ? change(across, 'hR', times) : across
    }
    if (name === 'rect' && holder === 'custGeom') return changeAll(tag, 'l t r b')
    if (name === 'size' && holder === 'marker')
      return change(tag, 'val', (value) =>
        String(Math.min(LARGEST_MARKER, Math.max(2, Number(times(value))))),
      )
    if (full.startsWith('am3d:')) return name === 'objViewport' ? changeAll(tag, 'viewportSz') : tag
    const attributes = attributesOf(name)
    if (!attributes) return tag
    const own = changeAll(tag, attributes)
    if (name === 'tile') return add(own, TILE)
    if (name === 'tcPr') {
      hasMargins = true
      return add(own, CELL_MARGINS)
    }
    if (name === 'bodyPr' && open.some((each) => local(each) === 'sp') && !inherits)
      return add(own, INSETS)
    return own
  }

  return xml.replace(
    TAG,
    (tag, closes: string, name: string | undefined, _: string, ends: string) => {
      if (!name) return tag
      if (closes) {
        if (open.includes(name)) open.length = open.lastIndexOf(name)
        if (local(name) !== 'tc' || hasMargins) return tag
        return add('<a:tcPr/>', CELL_MARGINS) + tag
      }
      const missing = local(name) === 'extLst' && local(open.at(-1) ?? '') === 'tc' && !hasMargins
      if (missing) hasMargins = true
      const own = (missing ? add('<a:tcPr/>', CELL_MARGINS) : '') + changed(tag, name)
      if (!ends) open.push(name)
      return own
    },
  )
}

/** ECMA-376 leaves these to the program. Office takes 10 points, and 18 for the title. */
const CHART_TEXT = 1000
const CHART_TITLE = 1800
const sized = (size: number) =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`
const withSize = (xml: string, tag: string, size: number) =>
  xml.replace(new RegExp(`<a:${tag}\\b(?![^>]*\\ssz=)`, 'g'), (open) => `${open} sz="${size}"`)
const saysSize = (xml: string) => /\ssz="/.test(xml)

const DRAWING = ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
export const withChartTextSizes = (chart: string): string =>
  withSizes(chart).replace(/<c:chartSpace\b[^>]*>/, (tag) =>
    /\sxmlns:a\s*=/.test(tag) ? tag : tag.replace(/>$/, `${DRAWING}>`),
  )

function withSizes(xml: string): string {
  const end = xml.lastIndexOf('</c:chart>')
  if (end < 0) return xml
  const chart = xml
    .slice(0, end)
    .replace(
      /(<c:chart\b[^>]*>\s*)(<c:title\b[^>]*\/>|<c:title\b[\s\S]*?<\/c:title>)/,
      (_, before: string, title: string) => before + withTitleSize(title),
    )
  const rest = xml.slice(end)
  const [text] = /<c:txPr>[\s\S]*?<\/c:txPr>/.exec(rest) ?? []
  if (text)
    return (
      chart +
      (saysSize(text) ? rest : rest.replace(text, () => withSize(text, 'defRPr', CHART_TEXT)))
    )
  const next = /<c:(?:externalData|printSettings|userShapes|extLst)\b|<\/c:chartSpace>/
  return chart + rest.replace(next, (tag) => sized(CHART_TEXT) + tag)
}

function withTitleSize(title: string): string {
  if (/<a:defRPr\b[^>]*\ssz="/.test(title)) return title
  if (title.includes('<c:rich>'))
    return withSize(title.replace(/<a:r>(?!\s*<a:rPr\b)/g, '<a:r><a:rPr/>'), 'rPr', CHART_TITLE)
  if (title.includes('<c:txPr>')) return withSize(title, 'defRPr', CHART_TITLE)
  const open = title.replace(/\s*\/>$/, '></c:title>')
  return open.replace(/<c:extLst\b|<\/c:title>$/, (tag) => sized(CHART_TITLE) + tag)
}
