import type { NewTableCellSpec } from '@genoffice/pptx-engine'
import { parse } from '../runtime/clipboard'

export interface Grid {
  widthsPx: number[]
  heightsPx: number[]
  rows: NewTableCellSpec[][]
}
type Paragraphs = NonNullable<NewTableCellSpec['paragraphs']>
type Run = Paragraphs[number]['runs'][number]

const COLUMN = 72
const ROW = 20
const MOST_PER_SIDE = 75
/** Spreadsheets write black where no color was chosen, and a slide may be dark. */
const NO_CHOICE = '#000000'
const ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const
const ANCHORS = { top: 't', middle: 'ctr', bottom: 'b' } as const

/** Excel names its formats in a style sheet, and a document that is not shown applies none. */
function inlineStyleSheets(document: Document): void {
  const styles = new Map<HTMLElement, string>()
  for (const { textContent } of document.querySelectorAll('style')) {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(textContent!.replace(/<!--|-->/g, ''))
    for (const rule of sheet.cssRules)
      if (rule instanceof CSSStyleRule)
        for (const element of document.querySelectorAll<HTMLElement>(rule.selectorText))
          styles.set(element, `${styles.get(element) ?? ''};${rule.style.cssText}`)
  }
  for (const [element, css] of styles) element.style.cssText = `${css};${element.style.cssText}`
}

const paint = new OffscreenCanvas(1, 1).getContext('2d')!
function hex(color: string): string | null {
  if (!color) return null
  paint.fillStyle = '#010203'
  paint.fillStyle = color
  const read = paint.fillStyle as string
  if (read.startsWith('#')) return read === '#010203' ? null : read
  const [r, g, b, alpha] = read.match(/[\d.]+/g)!.map(Number)
  return alpha === 0 ? null : `#${[r, g, b].map((n) => n!.toString(16).padStart(2, '0')).join('')}`
}

const pixels = (size: string | null | undefined): number => {
  const value = Number.parseFloat(size ?? '')
  if (!(value > 0) || size!.endsWith('%')) return 0
  return size!.endsWith('pt') ? value / 0.75 : value
}

function* ancestorsWithin(node: Node, table: Element): Generator<HTMLElement> {
  for (let at = node.parentElement; at && at !== table.parentElement; at = at.parentElement)
    yield at
}

function formatOf(node: Node, table: Element, isFilled: boolean): Omit<Run, 'text'> {
  const elements = [...ancestorsWithin(node, table)]
  const first = (read: (element: HTMLElement) => string | null) => {
    for (const element of elements) {
      const value = read(element)
      if (value) return value
    }
    return ''
  }
  const isInside = (tags: string) => elements.some((element) => element.matches(tags))
  const weight = first(({ style }) => style.fontWeight)
  const lines = elements.map(({ style }) => `${style.textDecoration} ${style.textDecorationLine}`)
  const fontSize = pixels(first(({ style }) => style.fontSize)) * 0.75
  const color = hex(first((element) => element.style.color || element.getAttribute('color')))
  const slant = first(({ style }) => style.fontStyle)
  return {
    bold: weight ? weight === 'bold' || Number(weight) >= 600 : isInside('b, strong, th'),
    italic: slant ? slant === 'italic' : isInside('i, em'),
    underline: isInside('u') || lines.some((line) => line.includes('underline')),
    strike: isInside('s, strike, del') || lines.some((line) => line.includes('line-through')),
    ...(fontSize ? { fontSize: Math.round(fontSize * 10) / 10 } : {}),
    ...(color && (isFilled || color !== NO_CHOICE) ? { color } : {}),
  }
}

function paragraphsOf(cell: HTMLTableCellElement, table: Element, isFilled: boolean): Paragraphs {
  const lines: Run[][] = [[]]
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const isKept = [...ancestorsWithin(node, table)].some(({ style }) =>
        /pre/.test(style.whiteSpace),
      )
      const pieces = isKept
        ? node.textContent!.split(/\r\n?|\n/)
        : [node.textContent!.replace(/[ \t\r\n]+/g, ' ')]
      pieces.forEach((text, index) => {
        if (index) lines.push([])
        if (text) lines.at(-1)!.push({ text, ...formatOf(node, table, isFilled) })
      })
      return
    }
    const isBlock = node instanceof HTMLElement && node.matches('p, div, li')
    if (node.nodeName === 'BR' || (isBlock && lines.at(-1)!.length)) lines.push([])
    node.childNodes.forEach(walk)
  }
  cell.childNodes.forEach(walk)
  const blank = (line: Run[]) => line.every(({ text }) => !text.trim())
  while (lines.length > 1 && blank(lines.at(-1)!)) lines.pop()
  const align = ALIGNMENTS.find(
    (each) => each === (cell.style.textAlign || cell.getAttribute('align')),
  )
  return lines.map((runs) => ({
    runs: blank(runs) ? [{ text: '' }] : runs,
    ...(align ? { align } : {}),
  }))
}

const isShown = (element: HTMLElement) => element.style.display !== 'none'

export function rangeOfCells(html: string): Grid | null {
  if (!/<table\b/i.test(html)) return null
  const document = parse(html)
  const tables = document.querySelectorAll('table')
  const [table] = tables
  if (tables.length !== 1 || table!.rows.length > MOST_PER_SIDE) return null
  inlineStyleSheets(document)
  const outside = document.body.cloneNode(true) as HTMLElement
  outside.querySelectorAll('table, style').forEach((element) => element.remove())
  if (outside.textContent!.trim() || outside.querySelector('img')) return null

  const rows: NewTableCellSpec[][] = []
  const heights: number[] = []
  const widths = [...table!.querySelectorAll('col')].flatMap((column) =>
    Array<number>(column.span).fill(pixels(column.getAttribute('width') ?? column.style.width)),
  )
  const shown = [...table!.rows].filter(isShown)
  shown.forEach((row, at) => {
    rows[at] ??= []
    heights[at] = pixels(row.style.height || row.getAttribute('height'))
    let column = 0
    for (const cell of [...row.cells].filter(isShown)) {
      while (rows[at]![column]) column++
      const down = Math.min(cell.rowSpan || shown.length, shown.length - at)
      const fill = hex(
        cell.style.backgroundColor || cell.getAttribute('bgcolor') || row.style.backgroundColor,
      )
      const anchor =
        ANCHORS[(cell.style.verticalAlign || cell.vAlign.toLowerCase()) as keyof typeof ANCHORS]
      for (let y = 0; y < down; y++)
        for (let x = 0; x < cell.colSpan; x++)
          (rows[at + y] ??= [])[column + x] = {
            ...(x ? { hMerge: true } : {}),
            ...(y ? { vMerge: true } : {}),
            ...(fill ? { fillColor: fill } : {}),
          }
      Object.assign(rows[at]![column]!, {
        paragraphs: paragraphsOf(cell, table!, fill !== null),
        ...(cell.colSpan > 1 ? { gridSpan: cell.colSpan } : {}),
        ...(down > 1 ? { rowSpan: down } : {}),
        ...(anchor ? { anchor } : {}),
      })
      if (cell.colSpan === 1)
        widths[column] ||= pixels(cell.style.width || cell.getAttribute('width'))
      column += cell.colSpan
    }
  })
  const columns = Math.max(0, ...rows.map((row) => row.length))
  if (rows.length * columns < 2 || columns > MOST_PER_SIDE) return null
  return {
    widthsPx: Array.from({ length: columns }, (_, at) => widths[at] || COLUMN),
    heightsPx: heights.map((height) => height || ROW),
    rows: rows.map((row) => Array.from({ length: columns }, (_, at) => row[at] ?? {})),
  }
}
