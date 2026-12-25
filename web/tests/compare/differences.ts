import { strFromU8, unzipSync } from 'fflate'
import { TOLERANCE_PX, type Layout, type Line } from './layout.ts'

export type Kind =
  | 'opening'
  | 'page count'
  | 'page breaks'
  | 'line breaks'
  | 'line positions'
  | 'sheets'
  | 'calculated values'
  | 'calculated values after edit'
  | 'slide count'
  | 'slide size'
  | 'element positions'
  | 'pictures'
  | 'saved file'
  | 'schema'

export interface Difference {
  kind: Kind
  what: string
  all?: string[]
}

export interface CellValue {
  value: string | number | boolean | null
  type: number | null
  formula: string | null
  sharedId: string | null
}

export interface SheetSnapshot {
  name: string
  cells: Record<string, CellValue>
}

export interface WorkbookSnapshot {
  sheets: SheetSnapshot[]
}

export interface DeckNode {
  id: string
  type: string
  left: number
  top: number
  width: number
  height: number
  lines: string[][]
}

export interface DeckSlide {
  width: number
  height: number
  nodes: DeckNode[]
}

export interface DeckSnapshot {
  slides: DeckSlide[]
}

const MOST_NAMED = 3
const EDGES = ['left', 'top', 'right', 'bottom'] as const
const BOX_EDGES = ['left', 'top', 'width', 'height'] as const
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
    if (all.length) found.push({ kind, what: what + summary(all), all })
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
    else if (there && here && Math.abs(there.start - here.start) > TOLERANCE_PX)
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
    const by = EDGES.map((edge) => other[edge] - line[edge])
    const most = by.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))
    if (Math.abs(most) <= TOLERANCE_PX) continue
    furthest = Math.max(furthest, Math.abs(most))
    const edge = EDGES[by.indexOf(most)]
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

function sameNumber(a: number, b: number): boolean {
  if (Object.is(a, b)) return true
  if (a === 0 && b === 0) return true
  return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b))
}

function sameCell(a: CellValue | undefined, b: CellValue | undefined): boolean {
  if (!a || !b) return false
  const sameValue =
    typeof a.value === 'number' && typeof b.value === 'number'
      ? sameNumber(a.value, b.value)
      : a.value === b.value
  return sameValue && a.type === b.type && a.formula === b.formula && a.sharedId === b.sharedId
}

const describeCell = (cell: CellValue | undefined) => {
  if (!cell) return 'empty'
  const parts = [JSON.stringify(cell.value)]
  if (cell.formula) parts.push(`formula ${JSON.stringify(cell.formula)}`)
  if (cell.sharedId) parts.push(`si=${cell.sharedId}`)
  return parts.join(' ')
}

export function workbookDifferences(
  desktop: WorkbookSnapshot,
  browser: WorkbookSnapshot,
  kind: 'calculated values' | 'calculated values after edit' = 'calculated values',
): Difference[] {
  const found: Difference[] = []
  const add = (which: Kind, all: string[], what = '') => {
    if (all.length) found.push({ kind: which, what: what + summary(all), all })
  }
  const desktopNames = desktop.sheets.map(({ name }) => name)
  const browserNames = browser.sheets.map(({ name }) => name)
  if (
    kind === 'calculated values' &&
    (desktopNames.length !== browserNames.length ||
      desktopNames.some((name, index) => name !== browserNames[index]))
  ) {
    add('sheets', [
      `${desktopNames.join(', ') || 'none'} on the desktop, ${browserNames.join(', ') || 'none'} here`,
    ])
  }

  const diffs: string[] = []
  let total = 0
  const browserByName = new Map(browser.sheets.map((sheet) => [sheet.name, sheet]))
  for (const sheet of desktop.sheets) {
    const other = browserByName.get(sheet.name)
    if (!other) continue
    const keys = new Set([...Object.keys(sheet.cells), ...Object.keys(other.cells)])
    total += keys.size
    for (const key of keys) {
      const a = sheet.cells[key]
      const b = other.cells[key]
      if (!sameCell(a, b))
        diffs.push(
          `${sheet.name}!${key}: ${describeCell(a)} on the desktop, ${describeCell(b)} here`,
        )
    }
  }
  add(kind, diffs, `${diffs.length} of ${total} cells: `)
  return found
}

export function deckDifferences(desktop: DeckSnapshot, browser: DeckSnapshot): Difference[] {
  const found: Difference[] = []
  const add = (kind: Kind, all: string[], what = '') => {
    if (all.length) found.push({ kind, what: what + summary(all), all })
  }
  if (desktop.slides.length !== browser.slides.length)
    add('slide count', [`${desktop.slides.length} on the desktop, ${browser.slides.length} here`])

  const sizes: string[] = []
  const moves: string[] = []
  const wraps: string[] = []
  let totalNodes = 0
  let furthest = 0
  const count = Math.min(desktop.slides.length, browser.slides.length)
  for (let index = 0; index < count; index++) {
    const a = desktop.slides[index]!
    const b = browser.slides[index]!
    if (
      Math.abs(a.width - b.width) > TOLERANCE_PX ||
      Math.abs(a.height - b.height) > TOLERANCE_PX
    ) {
      sizes.push(
        `slide ${index + 1}: ${a.width.toFixed(1)}x${a.height.toFixed(1)} on the desktop, ` +
          `${b.width.toFixed(1)}x${b.height.toFixed(1)} here`,
      )
    }
    const byId = new Map(b.nodes.map((node) => [node.id, node]))
    const seen = new Set<string>()
    totalNodes += a.nodes.length
    for (const node of a.nodes) {
      seen.add(node.id)
      const other = byId.get(node.id)
      if (!other) {
        moves.push(`slide ${index + 1} ${node.id}: missing here`)
        continue
      }
      const deltas = BOX_EDGES.map((edge) => other[edge] - node[edge])
      const most = deltas.reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x))
      if (Math.abs(most) > TOLERANCE_PX) {
        furthest = Math.max(furthest, Math.abs(most))
        const edge = BOX_EDGES[deltas.indexOf(most)]
        moves.push(`slide ${index + 1} ${node.id} ${edge} ${pixels(most)}`)
      }
      if (JSON.stringify(node.lines) !== JSON.stringify(other.lines)) {
        const before = node.lines.flat().join(' | ')
        const after = other.lines.flat().join(' | ')
        wraps.push(
          `slide ${index + 1} ${node.id}: ${quoted(before)} on the desktop, ${quoted(after)} here`,
        )
      }
    }
    for (const node of b.nodes)
      if (!seen.has(node.id)) moves.push(`slide ${index + 1} ${node.id}: only here`)
  }
  add('slide size', sizes)
  add('line breaks', wraps)
  add(
    'element positions',
    moves,
    `${moves.length} of ${totalNodes} elements, up to ${furthest.toFixed(2)} px: `,
  )
  return found
}

interface ChangedPart {
  part: string
  at: string
}

const RANDOM_CREATION_ID = /(<a16:creationId[^>]*\bid="\{)[0-9A-Fa-f-]{36}(\}"[^>]*\/>)/g

function normalizeXmlPart(part: string, bytes: Uint8Array): Uint8Array {
  if (!part.endsWith('.xml')) return bytes
  const text = strFromU8(bytes)
  if (!text.includes('a16:creationId')) return bytes
  return Buffer.from(text.replace(RANDOM_CREATION_ID, '$100000000-0000-0000-0000-000000000000$2'))
}

export function differentParts(a: Uint8Array, b: Uint8Array): ChangedPart[] {
  const [left, right] = [unzipSync(a), unzipSync(b)]
  const names = [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .filter((name) => !name.endsWith('/'))
    .sort()
  return names.flatMap((part) => {
    const [rawX, rawY] = [left[part], right[part]]
    if (!rawX || !rawY) return [{ part, at: rawX ? 'only in the first' : 'only in the second' }]
    const [x, y] = [normalizeXmlPart(part, rawX), normalizeXmlPart(part, rawY)]
    if (Buffer.from(x).equals(y)) return []
    let at = 0
    while (x[at] === y[at]) at++
    if (!/\.(xml|rels)$/.test(part)) return [{ part, at: `byte ${at}` }]
    const near = (bytes: Uint8Array) =>
      JSON.stringify(strFromU8(bytes.subarray(Math.max(0, at - 30), at + 60)))
    return [{ part, at: `byte ${at}: ${near(x)} against ${near(y)}` }]
  })
}
