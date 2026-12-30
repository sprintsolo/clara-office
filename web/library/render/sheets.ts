export type Letters = { family: string; bold: boolean; italic: boolean; text: string }

export type Story = 'header' | 'footer' | 'footnotes' | 'endnotes'

type RowsSeen = {
  block: number
  /** Null when GenOffice left out rows before and after these, in the copy of a long table. */
  first: number | null
  isGoingOn: boolean
  steps: number[]
}

export type Sheet = {
  section: number
  blocks: number[]
  rowsSeen: RowsSeen[]
  stories: Story[]
  letters: Letters[]
  picturesNotDrawn: (number | Story)[]
}

export type BlockOfText = { block: number; rows: number }

/**
 * Runs in the page, and stands alone for that. GenOffice lays out only the sheets of the part that
 * it is about to print.
 */
export function readSheets(
  blockByDataIdx: Record<string, BlockOfText>,
): [page: number, sheet: Sheet][] {
  // TABLE_SEAM_PX and ROW_SEAM_TOL_PX of GenOffice: so much of a border shows on the next sheet too.
  const SEAM_PX = 1.5
  const STORIES: [Story, string][] = [
    ['header', '.page-hf-header'],
    ['footer', '.page-hf-footer'],
    ['footnotes', '.pv-footnotes'],
    ['endnotes', '.pv-endnotes'],
  ]
  const areSeenTogether = (a: DOMRect, b: DOMRect) =>
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SEAM_PX &&
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > SEAM_PX
  const lettersOf = (element: Element): Letters[] => {
    const all: Letters[] = []
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const { data, parentElement } = texts.currentNode as Text
      if (!data.trim() || !parentElement!.checkVisibility()) continue
      const { fontFamily, fontWeight, fontStyle } = getComputedStyle(parentElement!)
      const [bold, italic] = [Number(fontWeight) > 500, fontStyle !== 'normal']
      all.push({ family: fontFamily, bold, italic, text: data })
    }
    return all
  }
  const lacksPicture = (element: Element) =>
    [...element.querySelectorAll<HTMLImageElement>('img[src]')].some((each) => !each.naturalWidth)
  const rowsSeenIn = (table: HTMLTableElement, window: DOMRect, count: number) => {
    const rows = [...table.rows]
    const seen = [...rows.keys()].filter((at) =>
      areSeenTogether(rows[at]!.getBoundingClientRect(), window),
    )
    const [first] = seen
    if (first === undefined) return
    const isLeftOut = (row: HTMLTableRowElement) => row.classList.contains('pv-prune-row')
    const fromTheEnd = count - rows.length + first
    return {
      first: !rows.slice(0, first).some(isLeftOut)
        ? first
        : !rows.slice(first).some(isLeftOut)
          ? fromTheEnd
          : null,
      isGoingOn: rows[first]!.getBoundingClientRect().top < window.top - SEAM_PX,
      steps: seen.map((at) => at - first),
    }
  }

  const pages = document.querySelectorAll<HTMLElement>(
    '.pagination-preview .pv-page:not(.pv-print-skip)',
  )
  return [...pages].map((page) => {
    const shown = new Set<number>()
    const sheet: Sheet = {
      section: Number(page.dataset.pvSection),
      blocks: [],
      rowsSeen: [],
      stories: [],
      letters: [],
      picturesNotDrawn: [],
    }
    for (const clip of page.querySelectorAll('.pv-clip')) {
      const window = clip.getBoundingClientRect()
      for (const element of clip.querySelectorAll<HTMLElement>('[data-idx]')) {
        const found = blockByDataIdx[element.dataset.idx!]
        if (!found || !areSeenTogether(element.getBoundingClientRect(), window)) continue
        if (!element.checkVisibility({ visibilityProperty: true })) continue
        const { block, rows } = found
        shown.add(block)
        sheet.letters.push(...lettersOf(element))
        if (lacksPicture(element)) sheet.picturesNotDrawn.push(block)
        if (!rows) continue
        const table = element.matches('table') ? element : element.querySelector('table')!
        const seen = rowsSeenIn(table as HTMLTableElement, window, rows)
        if (seen) sheet.rowsSeen.push({ block, ...seen })
      }
    }
    for (const box of page.querySelectorAll('.pv-cell-page-box'))
      sheet.letters.push(...lettersOf(box))
    for (const [story, selector] of STORIES)
      for (const element of page.querySelectorAll(selector)) {
        sheet.stories.push(story)
        sheet.letters.push(...lettersOf(element))
        if (lacksPicture(element)) sheet.picturesNotDrawn.push(story)
      }
    sheet.blocks = [...shown].sort((a, b) => a - b)
    return [Number(page.dataset.pvPage), sheet]
  })
}

export const readCommentsShown = (): string[] =>
  [
    ...document.querySelectorAll(
      '.pagination-preview .pv-page:not(.pv-print-skip) .pv-comment-bubble:not(.pv-rev-bubble)',
    ),
  ].map((bubble) => bubble.textContent)

export type Row = { block: number; row: number }

export function rowsOfSheets(sheets: readonly Sheet[]): Row[][] {
  const last = new Map<number, number>()
  return sheets.map(({ rowsSeen }) => {
    const rows = new Map<string, Row>()
    for (const { block, first, isGoingOn, steps } of rowsSeen) {
      const before = last.get(block) ?? -1
      const start = first ?? (isGoingOn ? before : before + 1)
      for (const step of steps) rows.set(`${block} ${start + step}`, { block, row: start + step })
      last.set(block, Math.max(before, start + steps.at(-1)!))
    }
    return [...rows.values()]
  })
}
