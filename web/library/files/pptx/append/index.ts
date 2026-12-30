import { randomUUID } from 'node:crypto'
import {
  getSections,
  readCustomShows,
  reparseDeck,
  setCustomShows,
  setSections,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { ensurePageMaster } from '../../../../../packages/pptx-engine/src/page-master'
import {
  addContentTypeOverride,
  appendRelationship,
} from '../../../../../packages/pptx-engine/src/part-registry'
import { normalizeSections } from '../../../../../packages/pptx-engine/src/sections'
import { nextSlideId } from '../../../../../packages/pptx-engine/src/slide-ids'
import { linkedFrom, PartsCopy, relative, setText } from '../../append/parts'
import { CannotAppend } from '../../append/refusal'
import { partOf } from '../../links'
import { defaultTextWriter } from './default-text'
import { fitOf, fitted, withChartTextSizes } from './fit'
import { joinFonts } from './fonts'
import { sameParts, withList } from './parts'
import { quoteDouble } from './usual-form'

export { inUsualForm } from './usual-form'

const PRESENTATION = 'ppt/presentation.xml'
export const TABLE_STYLES = 'ppt/tableStyles.xml'
const AUTHORS = 'ppt/commentAuthors.xml'
const NEWER_AUTHORS = 'ppt/authors.xml'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const OF_PRESENTATION = 'application/vnd.openxmlformats-officedocument.presentationml'
const NEWER_AUTHORS_LINK = 'http://schemas.microsoft.com/office/2018/10/relationships/authors'
const NEWER_AUTHOR = /<(\w+:author)\b(?:[^>]*\/>|[\s\S]*?<\/\1>)/g
const NEWER_COMMENTS = 'application/vnd.ms-powerpoint.comments+xml'
const NEWER_AUTHORS_TYPE = 'application/vnd.ms-powerpoint.authors+xml'
const WHERE_GENOFFICE_LOOKS = {
  slide: 'ppt/slides/slide1.xml',
  slideLayout: 'ppt/slideLayouts/slideLayout1.xml',
  slideMaster: 'ppt/slideMasters/slideMaster1.xml',
}
const FIRST_LAYOUT_NUMBER = 2_147_483_648

const DRAWN =
  /\.(?:slide|slideLayout|slideMaster|theme|themeOverride|chart|chartex|chartshapes|diagramData|diagramDrawing|comments)\+xml$/
const WITH_BOXES = /\.(?:slide|slideLayout|slideMaster)\+xml$/
const CHART = /\.chart\+xml$/
const MASTER = /\.slideMaster\+xml$/

type Archive = OpenedPptx['archive']
const change = (archive: Archive, part: string, to: (xml: string) => string) =>
  setText(archive, part, to(archive.readText(part)!))
const newId = () => `{${randomUUID().toUpperCase()}}`

export type AppendedDeck = {
  parts: ReadonlyMap<string, string>
  renamed: (said: string) => string
  resized: boolean
}

function assertPossible({ archive }: OpenedPptx): void {
  const macros = linkedFrom(archive, PRESENTATION, 'vbaProject')
  if (macros || archive.has('ppt/vbaProject.bin')) throw new CannotAppend('it has macros.')
}

function assertOneKind(into: Archive, from: Archive): void {
  const isStrict = (archive: Archive) =>
    archive.readText(PRESENTATION)!.includes('"http://purl.oclc.org/ooxml/presentationml/main"')
  if (isStrict(into) !== isStrict(from) || isStrict(from))
    throw new CannotAppend(
      `the ${isStrict(from) ? 'second' : 'first'} file is saved as "Strict Open XML", and one file cannot hold both kinds. Save it as an ordinary PowerPoint file first.`,
    )
}

export function appendDeck(opened: OpenedPptx, second: OpenedPptx): AppendedDeck {
  assertPossible(second)
  const [into, from] = [opened.archive, second.archive]
  for (const part of [PRESENTATION, AUTHORS, NEWER_AUTHORS, TABLE_STYLES]) quoteDouble(into, part)
  assertOneKind(into, from)
  const slides = second.deck.slides.map(({ path }) => path)

  const fit = fitOf(second.deck.size, opened.deck.size)
  const resize = (xml: string, of: 'slide' | 'master' | 'other') =>
    fit ? fitted(xml, fit, of) : xml
  const writeText = defaultTextWriter(from, into, (xml) => resize(xml, 'other'))
  const ids = {
    tableStyles: joinTableStyles(into, from, (xml) => resize(xml, 'other')),
    slides: slideNumbers(into, from, slides),
    shows: showNumbers(opened, second),
    sections: sectionIds(opened, second),
    comments: commentNumbers(into, from),
  }

  const master = notesMasterFor(opened, second, slides)
  const copy = new PartsCopy(from, into, WHERE_GENOFFICE_LOOKS)
  const rewritten = (xml: string, part: string): string => {
    const type = copy.typeOf(part)
    if (fit && CHART.test(type)) xml = withChartTextSizes(xml)
    if (DRAWN.test(type))
      xml = resize(xml, MASTER.test(type) ? 'master' : WITH_BOXES.test(type) ? 'slide' : 'other')
    if (WITH_BOXES.test(type)) xml = writeText?.(xml) ?? xml
    if (type === NEWER_COMMENTS) xml = withNewCommentIds(xml)
    return withNewIds(xml, ids)
  }
  if (master) copy.use(master.theirs, master.ours)
  useSameMasters(into, from, copy, (part) => rewritten(copy.textOf(part), part))
  slides.forEach((slide) => copy.take(slide))
  joinFonts(opened, second, copy)
  const nextNumber = freeNumbers(into)
  copy.write((xml, part) => {
    const own = rewritten(xml, part)
    if (!MASTER.test(copy.typeOf(part))) return own
    return own.replace(LAYOUT_NUMBER, (_, before: string) => before + nextNumber())
  })

  for (const [theirs, ours] of copy.to)
    if (MASTER.test(copy.typeOf(theirs)) && !isListed(into, ours))
      listMaster(into, ours, nextNumber())
  for (const slide of slides) listSlide(into, copy.to.get(slide)!, ids.slides.get(slide)!.now)
  joinAuthors(into, from, copy, ids.comments)
  const before = opened.deck.slides.length
  opened.deck.slides.push(...reparseDeck(opened).deck.slides.slice(before))
  joinSections(opened, second, before, ids.sections)
  joinShows(opened, second, before, ids.shows)
  const renamed = (said: string) =>
    copy.to.get(said) ?? ids.tableStyles.get(said) ?? withNewIds(copy.withPaths(said), ids)
  return { parts: copy.to, renamed, resized: !!fit }
}

type NewIds = {
  tableStyles: ReadonlyMap<string, string>
  slides: ReadonlyMap<string, { was: number; now: number }>
  shows: ReadonlyMap<number, number>
  sections: ReadonlyMap<string, string>
  comments: ReadonlyMap<number, AuthorNow>
}
type AuthorNow = { id: number; after: number }

function withNewIds(
  xml: string,
  { tableStyles, slides, shows, sections, comments }: NewIds,
): string {
  const slideNumber = new Map([...slides.values()].map(({ was, now }) => [was, now]))
  const by =
    <K>(ids: ReadonlyMap<K, string | number>, read: (id: string) => K) =>
    (whole: string, before: string, id: string) => {
      const now = ids.get(read(id))
      return now === undefined ? whole : before + now
    }
  return xml
    .replace(/(<a:tableStyleId>)([^<]+)/g, by(tableStyles, String))
    .replace(/(ppaction:\/\/customshow\?id=)(\d+)/g, by(shows, Number))
    .replace(/(<\w+:(?:sldMk|sldZmObj)\b[^>]*?\ssldId=")(\d+)/g, by(slideNumber, Number))
    .replace(
      /(<\w+:(?:sectionZmObj|summaryZmObj)\b[^>]*?\ssectionId=")([^"]+)/g,
      by(sections, String),
    )
    .replace(/<(?:p:cm|p15:parentCm)\b[^>]*>/g, (tag) => {
      const author = comments.get(numberIn(tag, 'authorId'))
      if (!author) return tag
      return tag
        .replace(/(\sauthorId=")\d+/, `$1${author.id}`)
        .replace(
          /(\sidx=")(\d+)/,
          (_, before: string, idx) => before + (author.after + Number(idx)),
        )
    })
}
const numberIn = (tag: string, name: string) =>
  Number(new RegExp(`\\s${name}=["'](\\d+)["']`).exec(tag)?.[1] ?? Number.NaN)

const withNewCommentIds = (xml: string) =>
  xml.replace(
    /(<\w+:(?:cm|reply)\b[^>]*?\sid=")\{[^}"]*\}/g,
    (_, before: string) => before + newId(),
  )

export const TABLE_STYLE =
  /<a:tblStyle\b[^>]*?\sstyleId="([^"]+)"(?:[^>]*\/>|[^>]*[^/]>[\s\S]*?<\/a:tblStyle>)/g

function joinTableStyles(
  into: Archive,
  from: Archive,
  resize: (xml: string) => string,
): Map<string, string> {
  const renamed = new Map<string, string>()
  const theirs = from.readText(TABLE_STYLES)
  if (!theirs) return renamed
  const ours = into.readText(TABLE_STYLES) ?? ''
  const here = new Map([...ours.matchAll(TABLE_STYLE)].map(([xml, id]) => [id!, xml]))
  const builtIn = new Set(
    [...into.entries.keys()]
      .filter((name) => /^ppt\/slides\/[^/]+\.xml$/.test(name))
      .flatMap((name) => [...into.readText(name)!.matchAll(/<a:tableStyleId>([^<]+)/g)])
      .flatMap(([, id]) => (here.has(id!) ? [] : [id!])),
  )
  const added = [...theirs.matchAll(TABLE_STYLE)].flatMap(([was, id]) => {
    const xml = resize(was)
    const same = here.get(id!)
    if (same === xml) return []
    if (same === undefined && xml === was && !builtIn.has(id!)) return [xml]
    renamed.set(id!, newId())
    return [xml.replace(id!, renamed.get(id!)!)]
  })
  addToList(into, from, TABLE_STYLES, 'a:tblStyleLst', added, {
    link: `${OFFICE}/tableStyles`,
    type: `${OF_PRESENTATION}.tableStyles+xml`,
  })
  return renamed
}

function slideNumbers(into: Archive, from: Archive, slides: readonly string[]): NewIds['slides'] {
  const links = from.readRels(PRESENTATION)
  const numbers = new Map<string, number>()
  for (const [tag] of from.readText(PRESENTATION)!.matchAll(/<p:sldId\s[^>]*>/g)) {
    const link = links.get(/\sr:id="([^"]+)"/.exec(tag)?.[1] ?? '')
    const part = link && partOf(PRESENTATION, link)
    if (part) numbers.set(part, Number(/\sid="(\d+)"/.exec(tag)?.[1]))
  }
  let list = into.readText(PRESENTATION)!
  return new Map(
    slides.map((slide) => {
      const now = nextSlideId(list)
      list += `<p:sldId id="${now}"/>`
      return [slide, { was: numbers.get(slide)!, now }]
    }),
  )
}

const nextAfter = (used: readonly number[]) => Math.max(-1, ...used) + 1

function showNumbers(opened: OpenedPptx, second: OpenedPptx): Map<number, number> {
  const next = nextAfter(readCustomShows(opened).map(({ id }) => id))
  return new Map(readCustomShows(second).map(({ id }, index) => [id, next + index]))
}

function sectionIds(opened: OpenedPptx, second: OpenedPptx): Map<string, string> {
  const used = new Set(getSections(opened).map(({ id }) => id))
  const taken = getSections(second).filter(({ id }) => used.has(id))
  return new Map(taken.map(({ id }) => [id, newId()]))
}

/** A file has one master for notes. */
function notesMasterFor(opened: OpenedPptx, { archive }: OpenedPptx, slides: readonly string[]) {
  const notes = slides.flatMap((slide) => linkedFrom(archive, slide, 'notesSlide') ?? [])
  const [theirs] = notes.flatMap((part) => linkedFrom(archive, part, 'notesMaster') ?? [])
  return theirs && { theirs, ours: ensurePageMaster(opened.archive, 'notes')! }
}

const mastersIn = (archive: Archive) =>
  [...archive.readRels(PRESENTATION).values()]
    .filter(({ type }) => type.endsWith('/slideMaster'))
    .flatMap((link) => partOf(PRESENTATION, link) ?? [])

function useSameMasters(
  into: Archive,
  from: Archive,
  copy: PartsCopy,
  textOf: (part: string) => string,
): void {
  const ours = mastersIn(into)
  for (const part of mastersIn(from))
    for (const here of ours) {
      const same = sameParts({ archive: into, part: here }, { archive: from, part, textOf })
      if (!same) continue
      for (const [theirs, own] of same) copy.use(theirs, own)
      break
    }
}

const LAYOUT_NUMBER = /(<p:sldLayoutId\b[^>]*?\sid=")\d+/g
const numbersIn = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<p:${tag}\\b[^>]*?\\sid=["'](\\d+)["']`, 'g'))].map(([, id]) =>
    Number(id),
  )

/** The numbers of masters and layouts are of one row, and each stands for one of them. */
function freeNumbers(into: Archive): () => number {
  const used = new Set([
    ...numbersIn(into.readText(PRESENTATION)!, 'sldMasterId'),
    ...mastersIn(into).flatMap((name) => numbersIn(into.readText(name) ?? '', 'sldLayoutId')),
  ])
  let next = FIRST_LAYOUT_NUMBER
  return () => {
    while (used.has(next)) next++
    return next++
  }
}

const isListed = (archive: Archive, part: string) =>
  [...archive.readRels(PRESENTATION).values()].some((link) => partOf(PRESENTATION, link) === part)

const link = (into: Archive, type: string, part: string) =>
  appendRelationship(into, PRESENTATION, `${OFFICE}/${type}`, relative(PRESENTATION, part))

function listMaster(into: Archive, part: string, id: number): void {
  const entry = `<p:sldMasterId id="${id}" r:id="${link(into, 'slideMaster', part)}"/>`
  change(into, PRESENTATION, (xml) => xml.replace('</p:sldMasterIdLst>', (end) => entry + end))
}

function listSlide(into: Archive, part: string, id: number): void {
  const entry = `<p:sldId id="${id}" r:id="${link(into, 'slide', part)}"/>`
  change(into, PRESENTATION, (xml) => {
    const list = xml.replace(/<p:sldIdLst\s*\/>/, '<p:sldIdLst></p:sldIdLst>')
    return list.includes('</p:sldIdLst>')
      ? list.replace('</p:sldIdLst>', (end) => entry + end)
      : list.replace(/<p:sldSz\b/, (next) => `<p:sldIdLst>${entry}</p:sldIdLst>${next}`)
  })
}

const AUTHOR = /<p:cmAuthor\b(?:[^>]*\/>|[\s\S]*?<\/p:cmAuthor>)/g
const authorsIn = (archive: Archive) => archive.readText(AUTHORS)?.match(AUTHOR) ?? []
const numberOf = (author: string) => numberIn(author, 'id')
const nameOf = (author: string) =>
  ['name', 'initials']
    .map((name) => new RegExp(`\\s${name}="([^"]*)"`).exec(author)?.[1])
    .join('\n')

function lastComments(archive: Archive): Map<number, number> {
  const last = new Map(
    authorsIn(archive).map((author) => [numberOf(author), numberIn(author, 'lastIdx') || 0]),
  )
  for (const name of archive.entries.keys()) {
    if (!/^ppt\/comments\/[^/]+\.xml$/.test(name)) continue
    for (const [tag] of archive.readText(name)!.matchAll(/<p:cm\b[^>]*>/g)) {
      const author = numberIn(tag, 'authorId')
      last.set(author, Math.max(last.get(author) ?? 0, numberIn(tag, 'idx') || 0))
    }
  }
  return last
}

function commentNumbers(into: Archive, from: Archive): Map<number, AuthorNow> {
  const last = lastComments(into)
  const known = new Map(authorsIn(into).map((author) => [nameOf(author), numberOf(author)]))
  const theirs = new Map(authorsIn(from).map((author) => [numberOf(author), nameOf(author)]))
  const numbers = new Map<number, AuthorNow>()
  for (const [number, amount] of lastComments(from)) {
    const name = theirs.get(number)
    const id = known.get(name ?? '') ?? nextAfter([...last.keys()])
    const after = last.get(id) ?? 0
    numbers.set(number, { id, after })
    last.set(id, after + amount)
    if (name !== undefined) known.set(name, id)
  }
  return numbers
}

function joinAuthors(
  into: Archive,
  from: Archive,
  copy: PartsCopy,
  numbers: ReadonlyMap<number, AuthorNow>,
): void {
  const has = (type: string) => [...copy.to.keys()].some((part) => copy.typeOf(part) === type)
  if (has(`${OF_PRESENTATION}.comments+xml`)) {
    const last = lastComments(into)
    const here = new Set(authorsIn(into).map(numberOf))
    const counted = (author: string, id: number) =>
      author.replace(/(\sid=")\d+/, `$1${id}`).replace(/(\slastIdx=")\d+/, `$1${last.get(id) ?? 0}`)
    const added = authorsIn(from).flatMap((author) => {
      const { id } = numbers.get(numberOf(author))!
      if (here.has(id)) return []
      here.add(id)
      return [counted(author, id)]
    })
    addToList(into, from, AUTHORS, 'p:cmAuthorLst', added, {
      link: `${OFFICE}/commentAuthors`,
      type: `${OF_PRESENTATION}.commentAuthors+xml`,
    })
    if (into.has(AUTHORS))
      change(into, AUTHORS, (xml) =>
        xml.replace(AUTHOR, (author) => counted(author, numberOf(author))),
      )
  }
  if (has(NEWER_COMMENTS)) {
    const people = (archive: Archive) => archive.readText(NEWER_AUTHORS)?.match(NEWER_AUTHOR) ?? []
    const idOf = (author: string) => /\sid="([^"]*)"/.exec(author)?.[1]
    const known = new Set(people(into).map(idOf))
    const added = people(from).filter((author) => !known.has(idOf(author)))
    addToList(into, from, NEWER_AUTHORS, '\\w+:authorLst', added, {
      link: NEWER_AUTHORS_LINK,
      type: NEWER_AUTHORS_TYPE,
    })
  }
}

function addToList(
  into: Archive,
  from: Archive,
  part: string,
  list: string,
  added: readonly string[],
  as: { link: string; type: string },
): void {
  if (!added.length) return
  const opening = new RegExp(`<(${list})\\b[^>]*>`)
  const [open = '', name = ''] = opening.exec(from.readText(part)!) ?? []
  if (!into.has(part)) {
    const elsewhere = linkedFrom(into, PRESENTATION, as.link.split('/').at(-1)!)
    if (elsewhere)
      throw new CannotAppend(
        `the first file has the list ${elsewhere} where other programs have ${part}, and a file can have it once. Save the first file in PowerPoint before.`,
      )
    const empty = open.replace(/\s*\/>$/, '>')
    setText(
      into,
      part,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${empty}</${name}>`,
    )
    addContentTypeOverride(into, part, as.type)
    appendRelationship(into, PRESENTATION, as.link, relative(PRESENTATION, part))
  }
  const [here = '', nameHere = ''] = opening.exec(into.readText(part)!) ?? []
  const own = added.map((xml) => withNamespaces(xml, open, here)).join('')
  change(into, part, (xml) =>
    xml
      .replace(new RegExp(`(<${nameHere}\\b[^>]*?)\\s*/>`), `$1></${nameHere}>`)
      .replace(`</${nameHere}>`, (end) => own + end),
  )
}

/** An element takes the meaning of its prefixes from the list that it stood in. */
function withNamespaces(xml: string, from: string, into: string): string {
  const missing = [...from.matchAll(/\sxmlns:([\w.-]+)="[^"]*"/g)].filter(
    ([declared, prefix]) => new RegExp(`[<\\s]${prefix}:`).test(xml) && !into.includes(declared),
  )
  return xml.replace(/^<[\w:.-]+/, (tag) => tag + missing.map(([declared]) => declared).join(''))
}

/** In a file with sections every slide is in one. */
function joinSections(
  opened: OpenedPptx,
  second: OpenedPptx,
  before: number,
  renamed: ReadonlyMap<string, string>,
): void {
  const [ours, theirs] = [opened, second].map(getSections)
  if (!ours!.length && !theirs!.length) return
  const whole = (list: typeof ours, amount: number) => {
    const { lead, sections } = normalizeSections(list!, amount)
    return lead.length
      ? [{ id: newId(), name: 'Default Section', slideIndices: lead }, ...sections]
      : sections
  }
  setSections(opened, [
    ...whole(ours, before),
    ...whole(theirs, second.deck.slides.length).map((section) => ({
      ...section,
      id: renamed.get(section.id) ?? section.id,
      slideIndices: section.slideIndices.map((index) => index + before),
    })),
  ])
}

function joinShows(
  opened: OpenedPptx,
  second: OpenedPptx,
  before: number,
  numbers: ReadonlyMap<number, number>,
): void {
  const [ours, theirs] = [readCustomShows(opened), readCustomShows(second)]
  if (!theirs.length) return
  const names = new Set(ours.map(({ name }) => name))
  const free = (name: string) => {
    let own = name
    for (let number = 2; names.has(own); number++) own = `${name} (${number})`
    names.add(own)
    return own
  }
  const added = theirs.map(({ id, name, slideIndexes }) => ({
    id: numbers.get(id)!,
    name: free(name),
    slideIndexes: slideIndexes.map((index) => index + before),
  }))
  if (!ours.length)
    change(opened.archive, PRESENTATION, (xml) =>
      xml.includes('<p:custShowLst') ? xml : withList(xml, '<p:custShowLst/>'),
    )
  setCustomShows(opened, [...ours, ...added])
}
