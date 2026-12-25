import { strFromU8, unzipSync } from 'fflate'
import { TOLERANCE, type Layout, type Line } from './layout.ts'

export const KINDS = [
  'opening',
  'page count',
  'page breaks',
  'line breaks',
  'line positions',
  'pictures',
  'saved file',
  'schema',
  'speed',
] as const
export type Kind = (typeof KINDS)[number]

export interface Difference {
  kind: Kind
  what: string
}

const MOST_NAMED = 3
const quoted = (text = '') => JSON.stringify(text.length > 40 ? `${text.slice(0, 40)}…` : text)
const quotedEnd = (text = '') => JSON.stringify(text.length > 24 ? `…${text.slice(-24)}` : text)
const pixels = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)} px`

function summary(all: string[]): string {
  const more = all.length - MOST_NAMED
  return all.slice(0, MOST_NAMED).join('; ') + (more > 0 ? `; and ${more} more` : '')
}

const keyOf = (lines: Line[]) => {
  const seen = new Map<number, number>()
  return lines.map((line) => {
    const inParagraph = seen.get(line.paragraph) ?? 0
    seen.set(line.paragraph, inParagraph + 1)
    return [`${line.paragraph}:${inParagraph}`, line] as const
  })
}

export function layoutDifferences(desktop: Layout, browser: Layout): Difference[] {
  const found: Difference[] = []
  const add = (kind: Kind, all: string[], what = '') => {
    if (all.length) found.push({ kind, what: what + summary(all) })
  }
  if (desktop.pages.length !== browser.pages.length)
    add('page count', [`${desktop.pages.length} on the desktop, ${browser.pages.length} here`])

  const firstText = ({ lines }: Layout, page: number) =>
    lines.find((line) => line.page === page && line.part === 'body')?.text
  const breaks: string[] = []
  for (let page = 1; page < Math.max(desktop.pages.length, browser.pages.length); page++) {
    const [there, here] = [desktop.pages[page], browser.pages[page]]
    const [before, after] = [firstText(desktop, page), firstText(browser, page)]
    if (before !== after)
      breaks.push(`page ${page + 1} starts with ${quoted(before)}, here with ${quoted(after)}`)
    else if (there && here && Math.abs(there.start - here.start) > TOLERANCE)
      breaks.push(`page ${page + 1} starts ${pixels(here.start - there.start)} along the text`)
  }
  add('page breaks', breaks)

  const wraps: string[] = []
  const moves: string[] = []
  let furthest = 0
  const here = new Map(keyOf(browser.lines))
  const there = new Map(keyOf(desktop.lines))
  for (const [key, line] of there) {
    const other = here.get(key)
    if (other?.text !== line.text) {
      wraps.push(
        `page ${line.page + 1}: a line ends ${quotedEnd(line.text)}, here ${quotedEnd(other?.text)}`,
      )
      continue
    }
    if (other.page !== line.page) {
      moves.push(`${quoted(line.text)} is on page ${line.page + 1}, here on ${other.page + 1}`)
      continue
    }
    const by = (['left', 'top', 'right', 'bottom'] as const).map((edge) => other[edge] - line[edge])
    const most = by.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))
    if (Math.abs(most) <= TOLERANCE) continue
    furthest = Math.max(furthest, Math.abs(most))
    const edge = (['left', 'top', 'right', 'bottom'] as const)[by.indexOf(most)]
    moves.push(`page ${line.page + 1} ${quoted(line.text)} ${edge} ${pixels(most)}`)
  }
  for (const [key, line] of here)
    if (!there.has(key)) wraps.push(`page ${line.page + 1}: only here ${quoted(line.text)}`)
  add('line breaks', wraps, `${wraps.length} of ${there.size} lines: `)
  add(
    'line positions',
    moves,
    `${moves.length} of ${there.size} lines, up to ${furthest.toFixed(2)} px: `,
  )
  return found
}

export interface ChangedPart {
  part: string
  /** Where the two first differ, with the text around it. */
  at: string
}

export function differentParts(a: Uint8Array, b: Uint8Array): ChangedPart[] {
  const [left, right] = [unzipSync(a), unzipSync(b)]
  const names = [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .filter((name) => !name.endsWith('/'))
    .sort()
  return names.flatMap((part) => {
    const [x, y] = [left[part], right[part]]
    if (!x || !y) return [{ part, at: x ? 'only in the first' : 'only in the second' }]
    if (Buffer.from(x).equals(y)) return []
    let at = 0
    while (x[at] === y[at]) at++
    if (!/\.(xml|rels)$/.test(part)) return [{ part, at: `byte ${at}` }]
    const near = (bytes: Uint8Array) =>
      JSON.stringify(strFromU8(bytes.subarray(Math.max(0, at - 30), at + 60)))
    return [{ part, at: `byte ${at}: ${near(x)} against ${near(y)}` }]
  })
}
