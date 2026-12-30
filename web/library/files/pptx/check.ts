import {
  getSlideComments,
  getSlideNotes,
  reparseDeck,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { resolveTarget } from '../../../../packages/pptx-engine/src/zip'
import { differenceBy } from '../compare'
import type { Problem } from '../editing'
import { onlyEdit } from '../follow'
import { countIn, shortOf, sumOf, type Holdings as Held } from '../holdings'
import { brokenLinks, newlyBroken, type Link } from '../links'
import { TABLE_STYLE, TABLE_STYLES, type AppendedDeck } from './append'
import { setText } from '../append/parts'
import type { TrackedElement, TrackedSlide, Places } from './places'

const HOLDS = {
  picture:
    /<a:blip\b(?:[^>]*\br:(?:embed|link)="[^"]+"|(?:[^>]*[^/])?>(?:(?!<\/a:blip>)[\s\S])*?<asvg:svgBlip\b)/g,
  chart: /<(?:c|cx):chart\b[^>]*\br:id="[^"]+"/g,
  'embedded file': /<p:(?:embed|link)\b/g,
  'sound or video': /<a:(?:videoFile|audioFile|quickTimeFile|wavAudioFile)\b/g,
  '3D model': /<am3d:model3d\b/g,
} as const
export type Kind = keyof typeof HOLDS
export type Holdings = Held<Kind>

const NOT_COUNTED = /<mc:Fallback\b[\s\S]*?<\/mc:Fallback>|<a:buBlip>[\s\S]*?<\/a:buBlip>/g

export function holdingsOf(opened: OpenedPptx, slidePath: string, whole: string): Holdings {
  const xml = whole.replace(NOT_COUNTED, '')
  const found = countIn(xml, HOLDS)
  const [, data] = /<dgm:relIds\b[^>]*\br:dm="([^"]+)"/.exec(xml) ?? []
  if (data) {
    const { archive } = opened
    const target = archive.readRels(slidePath).get(data)?.target
    const part = target && archive.readText(resolveTarget(slidePath, target))
    const inside = part?.match(HOLDS.picture)?.length
    if (inside) found.picture = (found.picture ?? 0) + inside
  }
  return found
}

type Contents = { notes: string; comments: Map<string, string> }

export const commentKey = ({ authorId, idx }: { authorId?: unknown; idx?: unknown }) =>
  `${authorId}:${idx}`
export const commentsOf = ({ archive }: OpenedPptx, path: string) =>
  new Map(getSlideComments(archive, path).map((each) => [commentKey(each), each.text]))

const contentsOf = (opened: OpenedPptx, path: string): Contents => ({
  notes: getSlideNotes(opened.archive, path).trim(),
  comments: commentsOf(opened, path),
})

const SLIDE = /^ppt\/slides\/[^/]+$/
const linksIn = ({ archive }: OpenedPptx) =>
  brokenLinks(
    {
      names: archive.entries.keys(),
      has: (name) => archive.has(name),
      textOf: (name) => archive.readText(name),
      linksOf: (name) => archive.readRels(name),
    },
    SLIDE,
  )

export class Kept {
  readonly contents = new Map<TrackedSlide, Contents>()
  readonly broken: Link[]

  constructor(opened: OpenedPptx, slides: readonly TrackedSlide[]) {
    this.broken = linksIn(opened)
    this.keepContents(opened, slides)
  }

  add(
    opened: OpenedPptx,
    second: OpenedPptx,
    slides: readonly TrackedSlide[],
    parts: ReadonlyMap<string, string>,
  ): void {
    this.keepContents(opened, slides)
    for (const { part, id } of linksIn(second))
      if (parts.has(part)) this.broken.push({ part: parts.get(part)!, id })
  }

  private keepContents(opened: OpenedPptx, slides: readonly TrackedSlide[]): void {
    for (const slide of slides) this.contents.set(slide, contentsOf(opened, slide.path))
  }
}

function lostFrom(saved: OpenedPptx, places: Places, kept: Kept): Problem | undefined {
  const lost = (
    what: string,
    edit: number | null,
    slide: TrackedSlide,
    element?: TrackedElement,
  ) => ({
    reason:
      `The new file has lost ${what} of ${places.called(slide)}, and no edit was there to take it away.` +
      (edit === null ? '' : ` It went with ${places.nameOf(edit)}.`),
    edit,
    places: places.meant(slide, element),
  })
  for (const [slide, { notes, comments }] of kept.contents) {
    if (slide.lossOrdered) continue
    const at = places.now.indexOf(slide)
    const copy = saved.deck.slides[at]
    if (!copy) return lost('all', slide.removedBy ?? null, slide)
    const { path } = copy
    const now = contentsOf(saved, path)
    if (notes && !now.notes && slide.notesDeletedBy === undefined)
      return lost('the notes', null, slide)
    for (const [key, text] of comments)
      if (now.comments.get(key) !== text && !slide.commentsDeleted.has(key))
        return lost(`the comment ${JSON.stringify(text.slice(0, 80))}`, null, slide)

    const { found, rest } = places.read(slide, copy)
    const held = (xml: string) => holdingsOf(saved, path, xml)
    const background = !slide.backgroundOrdered && shortOf(slide.holds, held(rest))
    if (background) return lost(`a ${background} behind the objects`, null, slide)
    for (const element of slide.elements) {
      if (!element.first || element.lossOrdered) continue
      const inPlace = element.replacedBy ?? [element]
      const after = sumOf(inPlace.map((each) => held(found.get(each) ?? '')))
      const kind = shortOf(element.holds, after)
      if (kind) return lost(`a ${kind}`, element.removedBy ?? null, slide, element)
    }
  }
}

/** What GenOffice notes for itself, or works out from the layout, the theme and the text of a run. */
const NOT_IN_FILE =
  /^(?:id|anchor|originalXml|originalHash|structureDirty|paraMark|styleSrc|alignSrc|latinFamily|fontScriptHint|textMoved|.*ExplicitNone|effectsPatch|pPrExplicit|fieldCopied|dirty.*|.*Dirty|.*Inherited|.*Implicit)$/

type Read = Record<string, unknown>
const STATED_BY: Record<string, string> = {
  lineHeight: 'lnSpc',
  lineExact: 'lnSpc',
  spaceBefore: 'spcBef',
  spaceBeforePct: 'spcBef',
  spaceAfter: 'spcAft',
  spaceAfterPct: 'spcAft',
}
const OF_A_PARAGRAPH =
  /^(?:align|bullet|marL|marR|indent|tabLst|defTabSz|hangingPunct|latinLnBrk|eaLnBrk|line.*|space.*)$/

function workedOut(edited: Read, saved: Read, key: string, fresh: boolean): boolean {
  const { pPrExplicit: stated } = edited as { pPrExplicit?: Record<string, boolean> }
  if (!fresh && stated && OF_A_PARAGRAPH.test(key)) return !stated[STATED_BY[key] ?? key]
  if (key === 'level') return !edited.level && !saved.level
  if (key === 'type')
    return [edited, saved].every(({ type }) => type === 'text' || type === 'shape')
  if (key === 'fontFamily')
    return (
      !!(edited.fontImplicit || edited.latinFont || edited.eaFont) || /^\+/.test(`${edited[key]}`)
    )
  if (key === 'color') return !!(edited.colorInherited || edited.colorFollowsTheme)
  if (key === 'underline') return !!saved.underlineImplicit
  if (key === 'fillXml' || key === 'gradient') return !!edited.color && !edited.colorInherited
  if (key === 'effectsXml') return !!(edited.effectsPatch || edited.rawXml)
  return !fresh && !!edited[`${key}Implicit`]
}

type Run = { text: string }
const withLines = (text: string) => text.replace(/\r\n?/g, '\n')
const linesOf = (runs: readonly Run[]): Run[] =>
  runs.flatMap((run) =>
    withLines(run.text)
      .split(/(\n)/)
      .filter((text) => text !== '')
      .map((text) => ({ ...run, text })),
  )

const COLOR = /^#[0-9a-f]{6,8}$/i
/** The file leaves out that a colour is solid, and a new colour keeps how solid the old one was. */
const sameColor = (edited: string, saved: string) =>
  edited.length === 7 ? saved.startsWith(edited) : edited.replace(/^(#.{6})FF$/, '$1') === saved
const LARGEST_FONT = 4000
/** The file has colours in capitals, sizes of text in hundredths and lengths as whole numbers. */
function sameInFile(edited: unknown, saved: unknown): boolean {
  if (typeof edited === 'string' && typeof saved === 'string')
    return COLOR.test(edited)
      ? sameColor(edited.toUpperCase(), saved.toUpperCase())
      : withLines(edited) === withLines(saved)
  if (typeof edited === 'number' && typeof saved === 'number')
    return Math.abs(edited - saved) <= (Math.abs(edited) > LARGEST_FONT ? 1 : 0.01)
  return Object.is(edited, saved)
}

type Passed = (at: string, edited: unknown, saved: unknown, of: Read) => boolean
const differenceBut = (passed: Passed, fresh = false) =>
  differenceBy({
    same: (edited, saved, at, of) => sameInFile(edited, saved) || passed(at, edited, saved, of),
    isNotInFile: (edited, saved, key) =>
      (key !== 'text' && edited.text === '\n') ||
      NOT_IN_FILE.test(key) ||
      workedOut(edited, saved, key, fresh),
    settled: (value, at) =>
      Array.isArray(value) && at.endsWith('.runs') ? linesOf(value as Run[]) : value,
  })

const NUMBER = /-?\d+(?:\.\d+)?/g
const sameButLengths = (a: string, b: unknown) =>
  a.trimStart().startsWith('<') ||
  (typeof b === 'string' && a.replace(NUMBER, '#') === b.replace(NUMBER, '#'))

/** A table names its style, and GenOffice draws the ones of Office a little differently when the file does not define them. */
function withStylesOf(opened: OpenedPptx, second: OpenedPptx): void {
  const [ours, theirs] = [opened, second].map(
    ({ archive }) => archive.readText(TABLE_STYLES) ?? '<a:tblStyleLst></a:tblStyleLst>',
  )
  const idOf = (style: string) => /\sstyleId="([^"]+)"/.exec(style)![1]!
  const missing = (ours!.match(TABLE_STYLE) ?? []).filter(
    (style) => !theirs!.includes(`styleId="${idOf(style)}"`),
  )
  if (!missing.length) return
  const all = theirs!
    .replace(/(<a:tblStyleLst\b[^>]*?)\s*\/>/, '$1></a:tblStyleLst>')
    .replace('</a:tblStyleLst>', (end) => missing.join('') + end)
  setText(second.archive, TABLE_STYLES, all)
  second.deck.slides = reparseDeck(second).deck.slides
}

export function notCarriedOver(
  second: OpenedPptx,
  opened: OpenedPptx,
  from: number,
  { renamed, resized }: AppendedDeck,
): string | undefined {
  const said = ({ archive }: OpenedPptx, path: string) =>
    getSlideComments(archive, path).map(({ author, dt, text }) => `${author} ${dt} ${text}`)
  const jump = (said: string) =>
    said.replace(/^slide:(\d+)$/, (_, index) => `slide:${from + Number(index)}`)
  const passed: Passed = (at, a, b, { field }) =>
    (at.endsWith('.text') && field === 'slidenum') ||
    (typeof a === 'string' && (renamed(jump(a)) === b || (resized && sameButLengths(a, b)))) ||
    (resized && typeof a === 'number' && typeof b === 'number')
  const difference = differenceBut(passed, true)
  withStylesOf(opened, second)
  for (const [index, slide] of second.deck.slides.entries()) {
    const copy = opened.deck.slides[from + index]
    const lost = (what: string) =>
      `Slide ${index} of the second file was not carried over: ${what}.`
    if (!copy) return lost('it is not there')
    const [before, after] = [
      contentsOf(second, slide.path).notes,
      contentsOf(opened, copy.path).notes,
    ]
    if (before !== after) return lost('its notes are not the same')
    if (said(second, slide.path).join('\n') !== said(opened, copy.path).join('\n'))
      return lost('its comments are not the same')
    const [held, holds] = [
      holdingsOf(second, slide.path, second.archive.readText(slide.path)!),
      holdingsOf(opened, copy.path, opened.archive.readText(copy.path)!),
    ]
    const kind = shortOf(held, holds)
    if (kind) return lost(`a ${kind} is missing`)
    const found = difference(slide, copy, '')
    if (found) return lost(found)
  }
}

/** The number that a layout shows is counted again when slides come and go. */
const countedByOrder: Passed = (at, _, __, { field }) =>
  /^decorations\..*\.text$/.test(at) && field === 'slidenum'

const difference = differenceBut(countedByOrder)

function notAsEdited(edited: OpenedPptx, saved: OpenedPptx, places: Places): Problem | undefined {
  const missed = (
    reason: string,
    of: { slide?: TrackedSlide; element?: TrackedElement; part?: string } = {},
  ): Problem => {
    const { slide, element, part } = of
    const by = places.editsOf(of)
    const { edit, names } = onlyEdit(by, places.nameOf)
    const meant = slide ? places.meant(slide, element?.first && element) : part ? [{ part }] : []
    return { reason: reason + names, edit, places: meant }
  }
  const [now, then] = [saved, edited].map(({ deck }) => deck.slides.map(({ path }) => path).join())
  if (now !== then) return missed('The new file does not have the slides that the edits left.')
  for (const [index, slide] of places.now.entries()) {
    if (saved.archive.readText(slide.path) !== slide.xml)
      return missed(`An edit of slide ${index} is not in the new file.`, { slide })
    const [before, after] = [edited, saved].map(({ deck }) => deck.slides[index]!)
    const found = difference(before, after, '')
    if (!found) continue
    const [, at] = /^elements\.(\d+)\./.exec(found) ?? []
    const element = at && places.trackedOf(slide, before!.elements[Number(at)]!)
    return missed(`Slide ${index} was read again, and ${found}.`, {
      slide,
      ...(element && { element }),
    })
  }
  const resized = difference(edited.deck.size, saved.deck.size, 'The size of a slide')
  if (resized) return missed(`The new file was read again, and ${resized}.`)
  const slides = new Set(places.now.map(({ path }) => path))
  for (const [part, bytes] of edited.archive.entries) {
    if (slides.has(part) || part.endsWith('/')) continue
    const written = saved.archive.entries.get(part)
    if (!written || Buffer.compare(bytes, written))
      return missed(`The part ${part} of the new file is not as the edits left it.`, { part })
  }
  for (const part of saved.archive.entries.keys())
    if (!edited.archive.entries.has(part) && !part.endsWith('/'))
      return missed(`The new file has a part that no edit made: ${part}.`)
}

function cutLink({ archive }: OpenedPptx, places: Places): Problem | undefined {
  const cut = places.cutLinks.find(({ from, id, to }) => {
    const link = archive.readRels(from.path).get(id)
    return (
      from.removedBy === undefined &&
      link &&
      resolveTarget(from.path, link.target) === to.path &&
      archive.readText(from.path)!.includes(`"${id}"`)
    )
  })
  if (!cut) return
  const { from, to } = cut
  const slide = to.first
    ? `slide ${to.first.index} of the first file`
    : (places.called(to) ?? 'a slide')
  return {
    reason: `Slide ${places.now.indexOf(from)} links to ${slide}, which ${places.nameOf(to.removedBy!)} took away. Take the link off with an edit before that one.`,
    edit: to.removedBy!,
    places: [from, to].flatMap((slide) => places.meant(slide)),
  }
}

function brokenLink(saved: OpenedPptx, places: Places, kept: Kept): Problem | undefined {
  const found = newlyBroken(kept.broken, linksIn(saved))
  const from = places.now.find(({ path }) => path === found?.part)
  return found && { reason: found.reason, edit: null, places: from ? places.meant(from) : [] }
}

export function problemOf(
  edited: OpenedPptx,
  saved: OpenedPptx,
  places: Places,
  kept: Kept,
): Problem | undefined {
  return (
    lostFrom(saved, places, kept) ??
    cutLink(saved, places) ??
    brokenLink(saved, places, kept) ??
    notAsEdited(edited, saved, places)
  )
}
