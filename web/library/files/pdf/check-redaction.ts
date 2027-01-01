import type {
  Change,
  PagePlace,
  PdfBookmark,
  PdfContent,
  PdfPage,
  PdfRect,
  Place,
} from '../contract'
import { compared, hasLostTags, orProblem, withOverhang, type Comparison } from './check'
import { differ, same } from './difference'
import { withAnswers } from './edits'
import type { Expected } from './effect'
import type { Widget } from './fields'
import { literally } from './find'
import { isWithin, lettersOfEdits } from './letters'
import { LONGEST_SIDE, type CloseLook, type Look } from './look'
import { looksOtherwise } from './pictures'
import { meet, rounded } from './rects'
import type { Redacted } from './redaction'

const [EDIT, MASK] = [0, '■■■']
const POINTS_LOST_IN_WRITING = 0.01
const TAGS =
  'The text beside the areas has lost its accessibility tags, so a screen reader does not know what it is.'

type Areas = Redacted['areas']
type Covered = (place: PagePlace) => boolean

const coveredBy =
  (areas: Areas): Covered =>
  ({ page, rect }) =>
    areas.some((area) => area.page === page && !!rect && meet(area.rect, rect))

const areClose = (sides: readonly number[], a: PdfRect, b: PdfRect) =>
  sides.every((side) => Math.abs(a[side]! - b[side]!) < POINTS_LOST_IN_WRITING)
/** PDFium gives a note without a look the size of its icon, so its other corner is another one than in the file. */
const [LOWER_CORNER, BOTH_CORNERS] = [
  [0, 1],
  [0, 1, 2, 3],
]

function asRead(place: Place | null, { pages }: PdfContent): Place | null {
  if (!place || !('page' in place) || !place.rect) return place
  const { page, rect } = place as Required<PagePlace>
  const { annotations, links } = pages[page]!
  const all: readonly { place: Required<PagePlace> }[] = [...annotations, ...links]
  const findBy = (sides: readonly number[]) =>
    all.find((each) => areClose(sides, each.place.rect, rect))?.place
  return findBy(BOTH_CORNERS) ?? findBy(LOWER_CORNER) ?? place
}

class Rest {
  constructor(
    readonly areas: Areas,
    readonly changed: readonly Change[],
    readonly side: 'before' | 'after',
  ) {}

  private changeAt(place: Place): Change | undefined {
    return this.changed.find((change) => same(change[this.side], place))
  }

  of(look: Look): Look {
    const isCovered = coveredBy(this.areas)
    const withArea = new Set(this.areas.map(({ page }) => page))
    return {
      ...look,
      closely: new Map(),
      content: this.content(look.content, isCovered, withArea),
      widgets: look.widgets.map((widget) => this.widget(widget)),
      pictures: look.pictures.map((rects, page) =>
        rects.filter((rect) => !isCovered({ page, rect })),
      ),
    }
  }

  private content(content: PdfContent, isCovered: Covered, withArea: ReadonlySet<number>) {
    const properties = Object.entries(content.properties).filter(
      ([property]) => !this.changeAt({ property }),
    )
    return {
      ...content,
      bookmarks: this.bookmarks(content.bookmarks),
      attachments: content.attachments.filter(({ place }) => !this.changeAt(place)),
      properties: Object.fromEntries(properties),
      pages: content.pages.map((page) => ({
        ...page,
        lines: withArea.has(page.place.page) ? [] : page.lines,
        annotations: page.annotations.map((annotation) => {
          if (!this.changeAt(annotation.place)) return annotation
          const { text: _, author: __, file: ___, ...rest } = annotation
          return rest
        }),
        links: page.links.flatMap((link) => {
          if (this.side === 'before' && isCovered(link.place)) return []
          const change = this.changeAt(link.place)
          if (!change) return link
          return change.after ? { ...link, target: '' } : []
        }),
      })),
    }
  }

  private bookmarks(bookmarks: readonly PdfBookmark[]): PdfBookmark[] {
    return bookmarks.map((bookmark) => {
      const children = this.bookmarks(bookmark.children)
      const { place } = bookmark
      return this.changeAt(place) ? { place, title: '', children } : { ...bookmark, children }
    })
  }

  private widget(widget: Widget): Widget {
    const change = this.changeAt(widget.place)
    if (!change) return widget
    const { kind, required, readOnly, widget: its } = widget
    return {
      ...{ kind, required, readOnly, options: [], value: null },
      place: change.before as Widget['place'],
      widget: { place: its.place, widgetId: its.widgetId },
    }
  }
}

function removals(
  { content, widgets }: Look,
  isCovered: Covered,
  changed: readonly Change[],
): Expected[] {
  const isTaken = (place: Place) =>
    changed.some(({ before, after }) => !after && same(before, place))
  const countOf = new Map<string, number>()
  return [
    ...content.pages.flatMap(({ place: { page }, annotations }) =>
      annotations.flatMap(({ place }, annotation): Expected[] => {
        const gone = withAnswers(annotations, annotation)
        if (!isCovered(place) && !isTaken(place)) return []
        return [{ edit: EDIT, effect: { kind: 'deletion', page, annotation, withAnswers: gone } }]
      }),
    ),
    ...widgets.flatMap(({ place: { field }, widget }): Expected[] => {
      const index = countOf.get(field) ?? 0
      countOf.set(field, index + 1)
      if (!isCovered(widget.place)) return []
      return [{ edit: EDIT, effect: { kind: 'widget', field, index, change: 'removal' } }]
    }),
  ]
}

const isMasked = (was: string, is: string) =>
  is.includes(MASK) && new RegExp(`^${is.split(MASK).map(literally).join('.+')}$`, 'su').test(was)

function withMaskedLabels(before: PdfContent, after: PdfContent): PdfContent {
  const pages = before.pages.map((page, index) => {
    const label = after.pages[index]?.label
    return page.label && label && isMasked(page.label, label) ? { ...page, label } : page
  })
  return { ...before, pages }
}

const withoutTakenScripts = (before: readonly Widget[], after: readonly Widget[]): Widget[] =>
  before.map((widget) => {
    const is = after.find(
      (each) => same(each.place, widget.place) && same(each.widget.place, widget.widget.place),
    )
    if (!is) return widget
    const { isCalculated, dateFormat, ...rest } = widget
    return {
      ...rest,
      ...(isCalculated && is.isCalculated && { isCalculated }),
      ...(dateFormat && is.dateFormat && { dateFormat }),
    }
  })

/** The edge of a black area can be drawn in the next pixel. */
function withEdges({ box }: PdfPage, [left, bottom, right, top]: PdfRect): PdfRect {
  const pixel = Math.max(box[2] - box[0], box[3] - box[1]) / LONGEST_SIDE
  return [left - pixel, bottom - pixel, right + pixel, top + pixel]
}

function compareCovered(content: PdfPage, was: CloseLook, is: CloseLook, areas: Areas): boolean {
  const { page } = content.place
  const rects = areas.map(({ rect }) => rect)
  const { lost, added } = lettersOfEdits(was.drawnLetters, is.drawnLetters, [])
  const other = lost.find(({ rect }) => !rects.some((area) => meet(area, rect))) ?? added[0]
  if (other)
    differ(`Letters outside of the areas of page ${page} are lost or move.`, EDIT, {
      page,
      rect: rounded(other.rect),
    })
  const left = areas.find((area) => is.drawnLetters.some(({ rect }) => isWithin(rect, area.rect)))
  if (left) differ(`Page ${page} still has letters in an area.`, EDIT, left)
  if (
    looksOtherwise(
      was.picture,
      is.picture,
      [
        ...rects.map((rect) => withEdges(content, rect)),
        ...lost.map(({ rect }) => withOverhang(rect)),
      ],
      is.drawnLetters.map(({ rect }) => withOverhang(rect)),
    )
  )
    differ(
      `Outside of the areas of page ${page} a colour, a line or a picture becomes another one.`,
      EDIT,
      { page },
    )
  const { untagged } = is
  const withoutBoxes = untagged && { ...untagged, others: untagged.others - rects.length }
  return (
    is.drawnLetters.length > 0 &&
    hasLostTags(was.untagged, withoutBoxes, { newWithoutTags: [], allReplaced: lost })
  )
}

export const compareRedacted = (
  before: Look,
  after: Look,
  { areas, ...redacted }: Redacted,
): Comparison =>
  orProblem(() => {
    const changed = redacted.changed.map((change) => ({
      ...change,
      before: asRead(change.before, before.content),
      after: asRead(change.after, after.content),
    }))
    const was = new Rest(areas, changed, 'before').of(before)
    const is = new Rest(areas, changed, 'after').of(after)
    const due = {
      ...was,
      content: withMaskedLabels(was.content, is.content),
      widgets: withoutTakenScripts(was.widgets, is.widgets),
    }
    const { lost } = compared(due, is, removals(was, coveredBy(areas), changed))
    const pages = [...Map.groupBy(areas, ({ page }) => page)].flatMap(([page, its]) =>
      compareCovered(
        before.content.pages[page]!,
        before.closely.get(page)!,
        after.closely.get(page)!,
        its,
      )
        ? { page }
        : [],
    )
    return {
      changes: [...areas.map((area) => ({ edit: EDIT, before: area, after: area })), ...changed],
      lost: [
        ...lost,
        ...(pages.length ? [{ what: 'tags' as const, reason: TAGS, places: pages }] : []),
      ],
    }
  })
