import {
  getSections,
  getSlideHidden,
  type OpenedPptx,
  type SlideElement as Element,
} from '@genoffice/pptx-engine'
import {
  describeDeck,
  listDeckComments,
  type ElementSummary,
} from '../../../../packages/cli/src/formats/pptx'
import type { DeckContent, SlideElement } from '../contract'

const textOf = (paragraphs: readonly { runs: readonly { text: string }[] }[]) =>
  paragraphs.map(({ runs }) => runs.map(({ text }) => text).join('')).join('\n')

function elementOf(slide: number, element: Element, summary: ElementSummary, group?: string) {
  const { id, rows: _rows, cols: _cols, truncated: _truncated, children, text, ...rest } = summary
  const own = id ?? undefined
  const read: SlideElement = {
    place: { slide, ...(own && { el: own }), ...(group && { group }) },
    ...rest,
  }
  if (element.type === 'table')
    read.cells = element.rows.map((row) =>
      row.map((cell) => (cell.merged ? null : textOf(cell.text?.paragraphs ?? []))),
    )
  else if (text) read.text = text
  if (element.type === 'group')
    read.children = element.children.map((child, index) =>
      elementOf(slide, child, children![index]!, group ?? own),
    )
  return read
}

export function readDeck(opened: OpenedPptx): DeckContent {
  const { size, pages, layouts, customShows } = describeDeck(
    opened,
    undefined,
    true,
    undefined,
    true,
  )
  const comments = listDeckComments(opened)
  return {
    size: { cx: size.cx, cy: size.cy },
    slides: pages.map(({ index, id, elements, animations, notes }) => {
      const slide = opened.deck.slides[index]!
      return {
        place: { slide: index },
        id,
        hidden: getSlideHidden(slide),
        elements: slide.elements.map((element, at) => elementOf(index, element, elements[at]!)),
        notes: notes ?? '',
        comments: comments
          .filter((comment) => comment.slide === index)
          .map(({ authorId, idx, author, date, text }) => ({
            authorId,
            idx,
            author,
            ...(date && { date }),
            text,
          })),
        animations: (animations ?? []).map((each) => ({ ...each })),
      }
    }),
    sections: getSections(opened).map(({ id, name, slideIndices }) => ({
      id,
      name,
      slides: slideIndices,
    })),
    layouts: layouts ?? [],
    customShows: customShows ?? [],
  }
}
