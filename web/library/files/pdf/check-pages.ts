import type { Composed, LostPart, PagePick } from '../../../pdf/compose'
import type {
  Change,
  Loss,
  PagePlace,
  PdfAnnotation,
  PdfBookmark,
  PdfContent,
  PdfField,
  PdfPage,
  PdfRect,
  PdfTarget,
  Place,
} from '../contract'
import type { Problem } from '../editing'
import { isSameAnnotation, shown } from './check'
import { Difference, differ, same } from './difference'
import { ofKind, type Expected } from './effect'
import type { Look } from './look'
import { ownValuesOf } from './own-values'
import { around } from './rects'

export type Input = { look: Look; edit: number | null; bytes: Uint8Array }

export class NewPlaces {
  private readonly places: ReadonlyMap<string, number>
  constructor(readonly picks: readonly PagePick[]) {
    this.places = new Map(picks.map(({ input, page }, now) => [`${input} ${page}`, now]))
  }
  of(place: Place | null): Place | null {
    if (!place || !('page' in place) || place.page === undefined) return place
    const page = this.pageOf(0, place.page as number)
    return page === undefined ? null : ({ ...place, page } as Place)
  }
  pageOf = (input: number, page: number): number | undefined => this.places.get(`${input} ${page}`)
}

const sorted = (all: readonly unknown[]) => all.map((each) => JSON.stringify(each)).sort()

const hasAll = (found: readonly unknown[], due: readonly unknown[]) => {
  const all = new Set(found.map((each) => JSON.stringify(each)))
  return due.every((each) => all.has(JSON.stringify(each)))
}

const withWholeAddress = (target: PdfTarget): PdfTarget =>
  typeof target === 'string' && URL.canParse(target) ? new URL(target).href : target

function targetNow(target: PdfTarget, input: number, now: NewPlaces): PdfTarget | undefined {
  if (typeof target === 'string') return withWholeAddress(target)
  const page = now.pageOf(input, target.page)
  return page === undefined ? undefined : { page }
}

const onPage = <Placed extends { place: PagePlace }>(all: readonly Placed[], page: number) =>
  all.map((each) => ({ ...each, place: { ...each.place, page } }))

/** A bracket is the other one of its pair in a text that goes the other way. */
const lettersOf = ({ lines }: PdfPage) =>
  lines
    .flatMap(({ text }) => [...text.replace(/\s/g, '').replace(/\p{Bidi_M}/gu, '|')])
    .sort()
    .join('')
const roomOf = ({ lines }: PdfPage) => lines.length && around(lines.map(({ place }) => place.rect))

/** In which direction a file is read decides what PDFium takes for a line, and the first file says it for all. */
const hasSameText = (was: PdfPage, is: PdfPage, { input }: PagePick) =>
  same(onPage(was.lines, is.place.page), is.lines) ||
  (input > 0 && lettersOf(was) === lettersOf(is) && same(roomOf(was), roomOf(is)))

function comparePage(
  was: PdfPage,
  is: PdfPage,
  pick: PagePick,
  now: NewPlaces,
  edit: number | null,
) {
  const { page } = is.place
  const from = edit === null ? `Page ${pick.page}` : `Page ${pick.page} of the second file`
  const isLost = (what: string) =>
    differ(`${from} has lost or changed ${what}.`, edit, { page: pick.page })
  for (const part of ['box', 'rotation'] as const)
    if (!same(was[part], is[part])) isLost(`its ${part}`)
  if (!hasSameText(was, is, pick)) isLost('its text')
  const annotations = onPage(was.annotations, page)
  if (annotations.length !== is.annotations.length) isLost('an annotation')
  annotations.forEach((annotation, index) => {
    if (!isSameAnnotation(withoutIdentity(annotation), withoutIdentity(is.annotations[index]!)))
      isLost(shown(annotation))
  })
  const links = onPage(was.links, page).flatMap((link) => {
    const target = targetNow(link.target, pick.input, now)
    return target === undefined ? [] : [{ ...link, target }]
  })
  const found = is.links.map((link) => ({ ...link, target: withWholeAddress(link.target) }))
  if (!hasAll(found, links)) isLost('a link')
}

const withoutIdentity = ({ annot: _, ...annotation }: PdfAnnotation) => annotation

const leading = (bookmarks: readonly PdfBookmark[], input: number, now: NewPlaces): unknown[] =>
  bookmarks.flatMap(({ title, target, children }) => {
    const place = target && targetNow(target, input, now)
    return [...(place === undefined ? [] : [{ title, place }]), ...leading(children, input, now)]
  })

type NameNow = (what: 'field' | 'attachment', input: number, name: string) => string

const nameNowBy =
  (renamed: Composed['renamed']): NameNow =>
  (what, input, name) =>
    renamed.find((each) => each.what === what && each.input === input && each.before === name)
      ?.after ?? name

function fieldNow(field: PdfField, input: number, now: NewPlaces, nameNow: NameNow) {
  const widgets = field.widgets.flatMap((widget) => {
    const page = now.pageOf(input, widget.place.page)
    return page === undefined ? [] : [{ ...widget, place: { ...widget.place, page } }]
  })
  if (!widgets.length) return
  const { value } = field
  const isChosenHere = widgets.some(({ option }) => option === undefined || option === value)
  return {
    field: {
      ...field,
      place: { field: nameNow('field', input, field.place.field) },
      value: typeof value === 'string' && !isChosenHere ? null : value,
      widgets,
    },
    isWhole: widgets.length === field.widgets.length,
  }
}

const isSameChoice = (due: PdfField['value'], is: PdfField['value'] | undefined) =>
  same(due, is) || (due === null && is === false) || (typeof due === 'string' && is === true)

const NOT_CHOSEN = ['', 'Off']
const isOwnValue = ({ kind, value }: PdfField, own: readonly string[]) =>
  kind === 'text'
    ? own.includes(String(value))
    : own.some((each) => NOT_CHOSEN.includes(each) !== Boolean(value))

const inAnyOrder = ({ kind, options }: PdfField) =>
  kind === 'choice' || !options ? options : [...options].sort()

async function compareFields(
  inputs: readonly Input[],
  is: PdfContent,
  now: NewPlaces,
  nameNow: NameNow,
): Promise<void> {
  const left = new Map(is.fields.map((field) => [field.place.field, field]))
  const byPlace = ({ widgets }: Pick<PdfField, 'widgets'>) =>
    sorted(widgets.map(({ place }) => place))
  for (const [input, { look, edit, bytes }] of inputs.entries())
    for (const field of look.content.fields) {
      const due = fieldNow(field, input, now, nameNow)
      if (!due) continue
      const found = left.get(due.field.place.field)
      left.delete(due.field.place.field)
      const { widgets: _, isCalculated, dateFormat, ...value } = due.field
      const {
        widgets: __,
        isCalculated: isCalculatedNow,
        dateFormat: dateFormatNow,
        ...valueNow
      } = found ?? ({} as PdfField)
      const isLost = () =>
        differ(`The new file has lost or changed the field "${field.place.field}".`, edit)
      if (!found || !same(byPlace(due.field), byPlace(found))) return isLost()
      const hasItsValue =
        due.isWhole || field.kind === 'text'
          ? same(
              { ...value, options: inAnyOrder(field) },
              { ...valueNow, options: inAnyOrder(found) },
            ) &&
            (input > 0 || (isCalculated === isCalculatedNow && dateFormat === dateFormatNow))
          : isSameChoice(value.value, valueNow.value)
      if (hasItsValue) continue
      if (due.isWhole) return isLost()
      const pages = new Set(
        field.widgets.flatMap(({ place: { page } }) =>
          now.pageOf(input, page) === undefined ? [] : page,
        ),
      )
      if (!isOwnValue(found, await ownValuesOf(bytes, field.place.field, pages))) isLost()
    }
  const [more] = left.keys()
  if (more !== undefined)
    differ(`The new file has a field "${more}" that should not be there.`, null)
}

function compareLabels(inputs: readonly Input[], is: PdfContent, { picks }: NewPlaces): void {
  picks.forEach(({ input, page: was }, page) => {
    const { label: before } = inputs[input]!.look.content.pages[was]!
    const { label } = is.pages[page]!
    const isNumbered = before === undefined && label === String(page + 1)
    if (label !== before && !isNumbered)
      differ(`Page ${page} of the new file has another label.`, null)
  })
}

async function compared(
  inputs: readonly Input[],
  after: Look,
  now: NewPlaces,
  renamed: Composed['renamed'],
): Promise<void> {
  const { content: is } = after
  const [{ look: before }] = inputs as [Input]
  if (is.pages.length !== now.picks.length)
    differ(`The new file has ${is.pages.length} pages, and should have ${now.picks.length}.`, null)
  if (!before.opensWithoutPassword && after.opensWithoutPassword)
    differ('The new file opens without its password.', null)
  now.picks.forEach((pick, page) => {
    const { look, edit } = inputs[pick.input]!
    comparePage(look.content.pages[pick.page]!, is.pages[page]!, pick, now, edit)
    if (!same(look.pictures[pick.page], after.pictures[page]))
      differ(`Page ${page} of the new file shows other pictures than before.`, edit)
  })
  compareLabels(inputs, is, now)
  const nameNow = nameNowBy(renamed)
  await compareFields(inputs, is, now, nameNow)
  const bookmarks = inputs.flatMap(({ look }, input) => leading(look.content.bookmarks, input, now))
  const inNewFile = new NewPlaces(now.picks.map((_, page) => ({ input: 0, page })))
  if (!hasAll(leading(is.bookmarks, 0, inNewFile), bookmarks))
    differ('The new file has lost or changed a bookmark.', null)
  const attachments = inputs.flatMap(({ look }, input) =>
    look.content.attachments.map(({ place, ...file }) => ({
      ...file,
      place: { attachment: nameNow('attachment', input, place.attachment) },
    })),
  )
  if (
    !same(
      sorted(attachments),
      sorted(is.attachments.map(({ place, ...file }) => ({ ...file, place }))),
    )
  )
    differ('The new file has lost or changed an attached file.', null)
  for (const part of ['properties', 'allowed'] as const)
    if (!same(before.content[part], is[part])) differ(`The new file has other ${part}.`, null)
}

export async function problemWithPages(
  inputs: readonly Input[],
  after: Look,
  now: NewPlaces,
  renamed: Composed['renamed'],
): Promise<Problem | undefined> {
  try {
    await compared(inputs, after, now, renamed)
  } catch (error) {
    if (!(error instanceof Difference)) throw error
    return error.problem
  }
}

export function placeOfSameBookmark(
  { bookmark }: { bookmark: readonly number[] },
  before: PdfContent,
  after: PdfContent,
  now: NewPlaces,
): Place | null {
  const [index] = bookmark as [number]
  const { title, target } = before.bookmarks[index]!
  const due = target && targetNow(target, 0, now)
  return (
    after.bookmarks.find((each) => each.title === title && same(each.target, due))?.place ?? null
  )
}

export function changesOfPages(
  expected: readonly Expected[],
  now: NewPlaces,
  inputs: readonly Input[],
): Change[] {
  const placeNow = (input: number, page: number) => {
    const found = now.pageOf(input, page)
    return found === undefined ? null : { page: found }
  }
  const left = (edit: number, page: number): Change => ({
    edit,
    before: { page },
    after: placeNow(0, page),
  })
  const [{ look }] = inputs as [Input]
  return [
    ...ofKind(expected, 'rotation').flatMap(({ edit, effect }) =>
      effect.pages.map((page) => left(edit, page)),
    ),
    ...ofKind(expected, 'removal').map(({ edit, effect }) => left(edit, effect.page)),
    ...ofKind(expected, 'order').flatMap(({ edit }) =>
      look.content.pages
        .map(({ place }) => left(edit, place.page))
        .filter(({ before, after }) => !same(before, after)),
    ),
    ...ofKind(expected, 'insertion').flatMap(({ edit, effect }) => {
      const input = inputs.findIndex((each) => each.edit === edit)
      return [
        ...effect.replaces.map((page) => left(edit, page)),
        ...inputs[input]!.look.content.pages.map(({ place }): Change => ({
          edit,
          before: null,
          after: placeNow(input, place.page),
        })),
      ]
    }),
  ]
}

const REASONS: Readonly<Record<LostPart, string>> = {
  links:
    'The links on these places lead to a page that is not in the new file. They are still there, and lead nowhere.',
  scripts:
    'The scripts that act on the form or on the whole file are left out. They find fields by names that can be other ones now.',
  tags: 'The accessibility tags are left out, so a screen reader does not know what the texts on the added pages are.',
  xfa: 'The older form of the kind XFA describes the pages as they were, and is left out. The fields and their values are there.',
  articles: 'The articles, which lead a reader from one column to the next, are left out.',
  templates: 'The hidden pages from which scripts make new ones are left out.',
  colorProfile:
    'The color profile that the added pages were meant to be printed with is left out. Their colors can look slightly different.',
  looksOfFields:
    'Another file asks viewers to draw all fields again, and that holds for the whole new file. The values are there, and can stand slightly differently.',
  signatures:
    'The signature holds for the file as it was signed, and is left out. What it looks like on the page is still there.',
  applicationData: 'What a program kept for itself of the pages that it made is left out.',
}

const WORDS_FOR_SEVERAL_PAGES =
  'Words that a screen reader says for a part on several pages are left out, because some of the pages are. What the parts are is still there.'

export const lossesOf = ({ lost }: Composed, inputs: readonly Input[]): Loss[] =>
  lost.map(({ input, what, places }) => {
    const { edit } = inputs[input]!
    return {
      what,
      reason: what === 'tags' && edit === null ? WORDS_FOR_SEVERAL_PAGES : REASONS[what],
      ...(edit !== null && { edit }),
      places: places.map(({ page, rect }) => ({ page, ...(rect && { rect: rect as PdfRect }) })),
    }
  })
