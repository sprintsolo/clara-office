import { LeftoverError, redactForGood, type RedactedPlace } from '../../../pdf/redact'
import type { Change, Done, PagePlace, PdfContent, PdfPartPlace, PdfRect } from '../contract'
import { EditFailure, WrongPlace } from '../editing'
import { list, object, oneOf } from '../fields'
import type { Expected } from './effect'
import type { Look } from './look'
import { isOfOneColor } from './pictures'
import { meet, rounded } from './rects'
import {
  assertOnPage,
  isTurnedOver,
  page,
  pageOf,
  rect,
  rule,
  WRONG_WAY,
  type PdfRule,
} from './rule'

type Area = Required<PagePlace>
type Given = {
  areas: readonly Area[]
  elsewhere?: 'refuse' | 'keep'
  unreadableFiles?: 'refuse' | 'drop' | 'keep'
}
export type Redacted = {
  bytes: Uint8Array
  areas: readonly Area[]
  changed: readonly Change[]
  stillShown: Done['stillShown']
}

const named = ({ page, rect }: Area) => `The area ${rect.join(', ')} of page ${page}`

function assertIsPlace(file: PdfContent, area: Area): void {
  const [left, bottom, right, top] = area.rect
  const corners = [
    [left, bottom],
    [right, top],
  ]
  try {
    const itsPage = pageOf(file, area.page)
    if (isTurnedOver(area.rect)) throw new WrongPlace(`${named(area)}: ${WRONG_WAY}`)
    assertOnPage(itsPage, corners, named(area))
  } catch (error) {
    if (!(error instanceof WrongPlace)) throw error
    throw new WrongPlace(error.message, error.earlierEdit, [area])
  }
}

export const REDACTION: Readonly<Record<string, PdfRule>> = {
  redact: rule<Given>(
    { areas: list(object({ page, rect }), 1) },
    {
      elsewhere: oneOf(['refuse', 'keep']),
      unreadableFiles: oneOf(['refuse', 'drop', 'keep']),
    },
    {
      usage:
        '{areas:[{page,rect:[left,bottom,right,top]},…],elsewhere?:"refuse"|"keep",unreadableFiles?:"refuse"|"drop"|"keep"}',
      limits:
        'Takes the text and the pictures of these areas out for good and paints them black, and takes the same words out of the properties, bookmarks, comments, form values, links, scripts and attached files. "areas" are places as `find` of `read` gives them. It stands alone in its list. When a page shows the same words outside of the areas, or letters there that the file does not name, the edit is "failed" with their places: add these to "areas", or pass "elsewhere": "keep". An attached file that can not be looked into is "failed" as well, unless "unreadableFiles" says to "drop" or to "keep" it. Words in pictures and scans are not known, so they are not looked for in the rest of the file.',
      rewritesPage: true,
      annotates: true,
      standsAlone: true,
      placesOf: ({ areas }) => [...areas],
      effectOf({ areas, elsewhere = 'refuse', unreadableFiles = 'refuse' }, file) {
        for (const area of areas) assertIsPlace(file, area)
        return { kind: 'redaction', areas, elsewhere, unreadableFiles }
      },
      requestOf: () => ({}),
    },
  ),
}

export function assertHoldSomething(
  { content, widgets, closely }: Look,
  areas: readonly Area[],
): void {
  for (const area of areas) {
    const { annotations, links } = content.pages[area.page]!
    const { drawnLetters, unreadable, picture } = closely.get(area.page)!
    const places = [...annotations, ...links, ...widgets.map(({ widget }) => widget)]
    const rects: PdfRect[] = [
      ...unreadable,
      ...drawnLetters.map(({ rect }) => rect),
      ...places.flatMap(({ place }) => (place.page === area.page ? [place.rect] : [])),
    ]
    if (!rects.some((each) => meet(each, area.rect)) && isOfOneColor(picture, area.rect))
      throw new WrongPlace(`${named(area)} holds nothing.`, null, [area])
  }
}

const PROPERTIES = ['title', 'author', 'subject', 'keywords', 'creator', 'producer']

function placeOf(place: RedactedPlace): PagePlace | PdfPartPlace {
  if ('page' in place) return { ...place, ...(place.rect && { rect: rounded(place.rect) }) }
  if (!('property' in place)) return place
  const known = PROPERTIES.find((name) => name === place.property.toLowerCase())
  return known ? { property: known } : place
}

export async function redacted(
  bytes: Uint8Array,
  { edit, effect: { areas, ...options } }: Expected<'redaction'>,
): Promise<Redacted> {
  try {
    const { changed, unread, ...made } = await redactForGood(bytes, areas, options)
    const changes = changed.map(({ before, after }): Change => ({
      edit,
      before: placeOf(before),
      after: after && placeOf(after),
    }))
    const shown = [...made.stillShown, ...(unread.length ? [{ text: null, places: unread }] : [])]
    const stillShown = shown.map(({ text, places }) => ({
      text,
      places: places.map((place) => placeOf(place) as PagePlace),
    }))
    return { ...made, areas, changed: changes, stillShown }
  } catch (error) {
    if (!(error instanceof LeftoverError)) throw error
    throw new EditFailure('apply', edit, `${error.message}.`, null, error.places.map(placeOf))
  }
}
