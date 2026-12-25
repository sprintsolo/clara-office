import { MEASURES, type Description, type Measure, type Measured } from './speed.ts'

export interface Measurements {
  document: string
  desktop: Measured[]
  browser: Measured[]
  failures: string[]
}

/** "Speed and size" of https://github.com/sprintsolo/clara-office/issues/6 */
const LIMITS: Record<'short' | 'long', Partial<Record<Measure, number>>> = {
  short: {
    firstParagraphOverLine: 1600,
    key: 48,
    memory: 350,
    download: 5.5,
    growth: 10,
  },
  long: {
    firstParagraph: 1200,
    allPages: 2500,
    firstParagraphOverLine: 2000,
    key: 72,
    scrollUntouched: 50,
    scrollTyped: 50,
    scrollLaidOut: 50,
    save: 100,
    memory: 750,
    growth: 10,
  },
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

type Verdict = 'holds' | 'over the limit' | 'worse than the desktop' | 'within the spread'

export function verdict(browser: number[], desktop: number[], limit = Infinity, step = 0): Verdict {
  if (median(browser) > limit) return 'over the limit'
  if (!desktop.length || median(browser) <= median(desktop) + step) return 'holds'
  return Math.min(...browser) > Math.max(...desktop)
    ? 'worse than the desktop'
    : 'within the spread'
}

/** The same document in windows of the same scale, or the numbers say nothing about each other. */
function conditionsDiffer({ desktop, browser }: Measurements): string[] {
  return (['pages', 'scale'] as const).flatMap((what) => {
    const seen = new Set([...desktop, ...browser].map((values) => values[what]))
    return seen.size > 1 ? [`the runs differ in ${what}: ${[...seen].join(', ')}`] : []
  })
}

interface Row extends Description {
  limit?: number
  here: number[]
  there: number[]
  result?: Verdict | 'not measured' | 'measured with --long-use'
}

function rowsOf({ desktop, browser }: Measurements, longUse: boolean): Row[] {
  const pages = browser[0]?.pages ?? 0
  const limits = pages >= 100 ? LIMITS.long : pages <= 5 ? LIMITS.short : {}
  return Object.entries<Description>(MEASURES).flatMap(([name, description]): Row[] => {
    const measure = name as Measure
    const of = (side: Measured[]) => side.flatMap((values) => values[measure] ?? [])
    const row = { ...description, limit: limits[measure], here: of(browser), there: of(desktop) }
    if (row.here.length) {
      const result = verdict(row.here, row.there, row.limit, row.step)
      return [row.explains ? row : { ...row, result }]
    }
    if (!row.limit) return []
    const left = measure === 'growth' && !longUse
    return [{ ...row, result: left ? 'measured with --long-use' : 'not measured' }]
  })
}

function shown(values: number[], unit: Description['unit']): string {
  if (!values.length) return ''
  const digits = unit === 'ms' ? 0 : 1
  const [middle, low, high] = [median(values), Math.min(...values), Math.max(...values)]
  return `${middle.toFixed(digits)} (${low.toFixed(digits)} to ${high.toFixed(digits)})`
}

const FAILS: Row['result'][] = ['over the limit', 'worse than the desktop', 'not measured']

export function table(all: Measurements[], longUse: boolean): { text: string; holds: boolean } {
  let holds = true
  const lines: string[] = []
  for (const measurements of all) {
    const { document, desktop, browser } = measurements
    const problems = [...measurements.failures, ...conditionsDiffer(measurements)]
    const rows = rowsOf(measurements, longUse)
    if (problems.length || !rows.length || rows.some(({ result }) => FAILS.includes(result)))
      holds = false
    lines.push(
      `${document}, ${browser[0]?.pages ?? 0} pages, desktop ${desktop.length} and browser ` +
        `${browser.length} times: median (lowest to highest)`,
      ...problems.map((problem) => `FAILED: ${problem}`),
      '',
      '| What | Limit | Browser | Desktop | |',
      '| --- | ---: | ---: | ---: | --- |',
      ...rows.map(
        ({ what, unit, limit, here, there, result }) =>
          `| ${what}, ${unit} | ${limit ?? ''} | ${shown(here, unit)} | ${shown(there, unit)} | ${result ?? ''} |`,
      ),
      '',
    )
  }
  return { text: lines.join('\n'), holds }
}
