import { MEASURES, type Description, type Measure, type Measured } from './speed.ts'

export interface Measurements {
  document: string
  desktop: Measured[]
  browser: Measured[]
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

export type Verdict = 'holds' | 'over the limit' | 'worse than the desktop' | 'within the spread'

export function verdict(browser: number[], desktop: number[], limit = Infinity, step = 0): Verdict {
  if (median(browser) > limit) return 'over the limit'
  if (!desktop.length || median(browser) <= median(desktop) + step) return 'holds'
  return Math.min(...browser) > Math.max(...desktop)
    ? 'worse than the desktop'
    : 'within the spread'
}

export function table(all: Measurements[]): { text: string; holds: boolean } {
  let holds = true
  const lines: string[] = []
  for (const { document, desktop, browser } of all) {
    const pages = Math.max(...browser.map((values) => values.pages ?? 0))
    const limits = pages >= 100 ? LIMITS.long : pages <= 5 ? LIMITS.short : {}
    lines.push(
      `${document}, ${pages} pages, ${browser.length} times each: median (lowest to highest)`,
      '',
      '| What | Limit | Browser | Desktop | |',
      '| --- | ---: | ---: | ---: | --- |',
    )
    for (const [measure, { what, unit, step }] of Object.entries<Description>(MEASURES)) {
      const of = (side: Measured[]) => side.flatMap((values) => values[measure as Measure] ?? [])
      const [here, there] = [of(browser), of(desktop)]
      if (!here.length) continue
      const digits = unit === 'MB' && measure === 'download' ? 2 : unit === '%' ? 1 : 0
      const shown = (values: number[]) => {
        if (!values.length) return ''
        const [middle, low, high] = [median(values), Math.min(...values), Math.max(...values)]
        return `${middle.toFixed(digits)} (${low.toFixed(digits)} to ${high.toFixed(digits)})`
      }
      const limit = limits[measure as Measure]
      const result = verdict(here, there, limit, step)
      if (result === 'over the limit' || result === 'worse than the desktop') holds = false
      lines.push(
        `| ${what}, ${unit} | ${limit ?? ''} | ${shown(here)} | ${shown(there)} | ${result} |`,
      )
    }
    lines.push('')
  }
  return { text: lines.join('\n'), holds }
}
