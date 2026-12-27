import { MEASURES, type Description, type Measure, type Measured } from './speed.ts'

export interface Measurements {
  document: string
  desktop: Measured[]
  browser: Measured[]
  failures: string[]
}

export interface Rule {
  limit?: number
  mayBeSlowerThanDesktop?: boolean
  stopsGrowing?: boolean
}

export const STOPS_GROWING_MB = 15

/**
 * Limits from "Speed and size" of:
 * - https://github.com/sprintsolo/clara-office/issues/6 (including the 26 December 2026 changes)
 * - https://github.com/sprintsolo/clara-office/issues/28
 */
const WORD_LIMITS: Record<'short' | 'longText' | 'longRich', Partial<Record<Measure, Rule>>> = {
  short: {
    firstParagraphOverLine: { limit: 1600 },
    key: { limit: 48 },
    memory: { limit: 350 },
    download: { limit: 5.5 },
    growthLate: { stopsGrowing: true },
  },
  longText: {
    firstParagraph: { limit: 1200 },
    allPages: { limit: 2500 },
    firstParagraphOverLine: { limit: 2000 },
    key: { limit: 72 },
    scrollUntouched: { limit: 50 },
    scrollTyped: {},
    scrollLaidOut: { limit: 50 },
    save: { limit: 100, mayBeSlowerThanDesktop: true },
    memory: { limit: 750 },
    growthLate: { stopsGrowing: true },
  },
  longRich: {
    firstParagraph: { limit: 1200 },
    allPages: { limit: 2500 },
    firstParagraphOverLine: { limit: 2000 },
    key: {},
    scrollUntouched: { limit: 50 },
    scrollTyped: {},
    scrollLaidOut: { limit: 50 },
    save: { limit: 150, mayBeSlowerThanDesktop: true },
    memory: {},
    growthLate: { stopsGrowing: true },
  },
}

const SHEETS_LIMITS: Record<
  'small' | 'formula200k' | 'large10mb',
  Partial<Record<Measure, Rule>>
> = {
  small: {
    key: { limit: 80 },
    download: { limit: 11.0 },
    growthLate: { stopsGrowing: true },
  },
  formula200k: {
    longestPause: { limit: 1000 },
    key: { limit: 144 },
    memory: { limit: 1200, mayBeSlowerThanDesktop: true },
  },
  large10mb: {
    opened: { limit: 3000, mayBeSlowerThanDesktop: true },
    save: { limit: 4000, mayBeSlowerThanDesktop: true },
    memory: { limit: 1200, mayBeSlowerThanDesktop: true },
  },
}

const SLIDES_LIMITS: Record<'slides100' | 'photos60', Partial<Record<Measure, Rule>>> = {
  slides100: {
    opened: { limit: 2000, mayBeSlowerThanDesktop: true },
    slideTyping: { limit: 48 },
    save: { limit: 100 },
    download: { limit: 7.0 },
    growthLate: { stopsGrowing: true },
  },
  photos60: {
    opened: { limit: 3500, mayBeSlowerThanDesktop: true },
    key: { limit: 64 },
    slideTyping: { limit: 48 },
    save: { limit: 600 },
    memory: { limit: 600 },
  },
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

export type Verdict =
  'holds' | 'over the limit' | 'worse than the desktop' | 'within the spread' | 'still growing'

export function verdict(
  browser: number[],
  desktop: number[],
  limitOrRule: number | Rule = Infinity,
  negligible = 0,
): Verdict {
  const rule: Rule = typeof limitOrRule === 'number' ? { limit: limitOrRule } : limitOrRule
  if (rule.stopsGrowing) {
    if (median(browser) <= STOPS_GROWING_MB) return 'holds'
    if (!desktop.length) return 'still growing'
    if (median(browser) <= median(desktop)) return 'holds'
    return Math.min(...browser) <= Math.max(...desktop) ? 'within the spread' : 'still growing'
  }
  if (rule.limit !== undefined && median(browser) > rule.limit) return 'over the limit'
  if (
    rule.mayBeSlowerThanDesktop ||
    !desktop.length ||
    median(browser) <= median(desktop) + negligible
  )
    return 'holds'
  return Math.min(...browser) > Math.max(...desktop)
    ? 'worse than the desktop'
    : 'within the spread'
}

function limitsFor(sample: Measured | undefined): Partial<Record<Measure, Rule>> {
  if (!sample) return {}
  const editor = sample.editor ?? 'docs'
  if (editor === 'docs') {
    const pages = sample.pages ?? 0
    if (pages >= 100) return sample.rich ? WORD_LIMITS.longRich : WORD_LIMITS.longText
    if (pages <= 5) return WORD_LIMITS.short
    return {}
  }
  if (editor === 'sheets') {
    if ((sample.fileMegabytes ?? 0) >= 8 || (sample.cells ?? 0) >= 1_000_000)
      return SHEETS_LIMITS.large10mb
    if ((sample.cells ?? 0) >= 100_000 && (sample.formulas ?? 0) >= 5_000)
      return SHEETS_LIMITS.formula200k
    if ((sample.cells ?? 0) <= 50_000) return SHEETS_LIMITS.small
    return {}
  }
  if ((sample.fileMegabytes ?? 0) >= 20) return SLIDES_LIMITS.photos60
  if ((sample.slides ?? 0) >= 80) return SLIDES_LIMITS.slides100
  return {}
}

function conditionsDiffer({ desktop, browser }: Measurements): string[] {
  const keys = ['pages', 'slides', 'cells', 'formulas', 'devicePixelRatio'] as const
  return keys.flatMap((what) => {
    const seen = new Set(
      [...desktop, ...browser].map((values) => values[what]).filter((value) => value !== undefined),
    )
    return seen.size > 1 ? [`the runs differ in ${what}: ${[...seen].join(', ')}`] : []
  })
}

interface Row extends Description {
  rule?: Rule
  here: number[]
  there: number[]
  result?: Verdict | 'not measured' | 'measured with --long-use'
}

function rowsOf({ desktop, browser }: Measurements, longUse: boolean): Row[] {
  const sample = browser[0] ?? desktop[0]
  const editor = sample?.editor ?? 'docs'
  const rules = limitsFor(sample)
  return Object.entries<Description>(MEASURES).flatMap(([name, description]): Row[] => {
    const measure = name as Measure
    const rule = rules[measure]
    const of = (side: Measured[]) => side.flatMap((values) => values[measure] ?? [])
    const row: Row = { ...description, rule, here: of(browser), there: of(desktop) }
    if (row.here.length) {
      if (row.explains) return [row]
      if (!rule && editor !== 'docs') return [row]
      const applied: Rule =
        rule ?? (editor === 'docs' && measure === 'save' ? { mayBeSlowerThanDesktop: true } : {})
      const result = verdict(row.here, row.there, applied, row.negligible)
      return [{ ...row, result }]
    }
    if (!rule) return []
    const left = measure === 'growthLate' && !longUse
    return [{ ...row, result: left ? 'measured with --long-use' : 'not measured' }]
  })
}

function shown(values: number[], unit: Description['unit']): string {
  if (!values.length) return ''
  const digits = unit === 'ms' ? 0 : 1
  const [middle, low, high] = [median(values), Math.min(...values), Math.max(...values)]
  return `${middle.toFixed(digits)} (${low.toFixed(digits)} to ${high.toFixed(digits)})`
}

function shownLimit(rule?: Rule): string {
  if (!rule) return ''
  if (rule.stopsGrowing) return `<= ${STOPS_GROWING_MB} or desktop`
  if (rule.limit !== undefined) return String(rule.limit)
  return 'desktop'
}

function summaryHeading({ document, desktop, browser }: Measurements): string {
  const sample = browser[0] ?? desktop[0]
  const editor = sample?.editor ?? 'docs'
  const size =
    editor === 'docs'
      ? `${sample?.pages ?? 0} pages${sample?.rich ? ' (pictures & tables)' : ''}`
      : editor === 'sheets'
        ? `${sample?.cells ?? 0} cells, ${sample?.formulas ?? 0} formulas`
        : `${sample?.slides ?? 0} slides, ${sample?.fileMegabytes ?? 0} MB`
  return (
    `${document}, ${size}, desktop ${desktop.length} and browser ` +
    `${browser.length} times: median (lowest to highest)`
  )
}

const FAILS: Row['result'][] = [
  'over the limit',
  'worse than the desktop',
  'still growing',
  'not measured',
]

export function table(all: Measurements[], longUse: boolean): { text: string; holds: boolean } {
  let holds = true
  const lines: string[] = []
  for (const measurements of all) {
    const problems = [...measurements.failures, ...conditionsDiffer(measurements)]
    const rows = rowsOf(measurements, longUse)
    if (problems.length || !rows.length || rows.some(({ result }) => FAILS.includes(result)))
      holds = false
    lines.push(
      summaryHeading(measurements),
      ...problems.map((problem) => `FAILED: ${problem}`),
      '',
      '| What | Limit | Browser | Desktop | |',
      '| --- | ---: | ---: | ---: | --- |',
      ...rows.map(
        ({ what, unit, rule, here, there, result }) =>
          `| ${what}, ${unit} | ${shownLimit(rule)} | ${shown(here, unit)} | ${shown(there, unit)} | ${result ?? ''} |`,
      ),
      '',
    )
  }
  return { text: lines.join('\n'), holds }
}
