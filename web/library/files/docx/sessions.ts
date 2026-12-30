import { closeDocument } from '../../../../packages/cli/src/formats/docx'
import { CannotAppend } from '../append/refusal'
import { openSecond } from '../append/second'
import type { Change, Edit } from '../contract'
import {
  EditFailure,
  EditRefused,
  refusalOf,
  WrongPlace,
  type Editing,
  type NameOf,
  type Problem,
} from '../editing'
import { withPlaces } from '../fields'
import { createdName, inOrder } from '../follow'
import { written } from '../rules'
import { appendDocument, First, Second, type AppendedDocument } from './append'
import { notJoined, partsJoined } from './append/check'
import { APPEND, PICTURES, ruleOf } from './edits'
import { COMMENTS_PART, NOTE_PARTS, partsOf } from './parts'
import { Places, type DocumentPlace } from './places'
import { ownOrInheritedPart, type Saved } from './check'
import { openSaved, Session } from './session'

type Counts = ReturnType<Places['counts']>
type Appended = {
  edit: number
  name?: string
  base: Counts
  second: Counts
  firstBlock: number
  inheritsFromBefore: readonly string[]
  more: AppendedDocument['more']
  ids: Readonly<Record<'comment' | 'note', readonly string[]>>
  places: readonly DocumentPlace[]
  changed: readonly string[]
}
type Past = { session: Session; changes: readonly Change[]; next: Appended }

const INSIDE = {
  block: 'block',
  after: 'block',
  section: 'section',
  comment: 'id',
  note: 'id',
  revision: 'id',
} as const
const EXAMPLE = { block: 0, section: 0, id: '1' } as const

function placeIn(
  { name, base, second, firstBlock, more, ids }: Appended,
  value: object,
  kind: string,
) {
  const key = INSIDE[kind as keyof typeof INSIDE] as 'block' | 'section' | 'id' | undefined
  const said = key && (value as Record<string, unknown>)[key]
  if (said === undefined)
    throw new WrongPlace(
      `${written(name)} names a whole file: pass a place of it as well, as {"created": ${written(name)}, ${key ? `"${key}": ${written(EXAMPLE[key])}` : '"block": 0'}}.`,
    )
  const none = (has: string) =>
    new WrongPlace(`The file ${written(name)} has no ${kind} ${written(said)}. ${has}`)
  if (key !== 'id') {
    const count = key === 'block' ? second.blocks : second.sections
    if (!Number.isInteger(said) || (said as number) < 0 || (said as number) >= count)
      throw none(`It has ${count}, from 0.`)
    return (said as number) + (key === 'block' ? firstBlock : base.sections)
  }
  if (kind === 'revision') {
    const number = Number(/^r([1-9]\d*)$/.exec(`${said as string}`)?.[1])
    if (!(number <= second.revisions)) throw none(`It has ${second.revisions}, from r1.`)
    return `r${number + base.revisions}`
  }
  const of = kind as 'comment' | 'note'
  if (!ids[of].includes(said as string)) throw none(`It has ${ids[of].join(', ') || 'none'}.`)
  return `${Number(said) + more[of]}`
}

const VIEWS = ['default', 'first', 'even'] as const
const headersMissing = (merged: Saved, section: number) =>
  (['header', 'footer'] as const).flatMap((kind) =>
    VIEWS.filter((view) => ownOrInheritedPart(merged, { kind, view }, section) === undefined).map(
      (view) => `${view} ${kind}`,
    ),
  )

const endOfPages = (block: number, edit: number, nameOf: NameOf) =>
  new WrongPlace(
    `Block ${block} is the last one before the pages of the file that ${nameOf(edit)} appends, and holds the setup of the pages up to it. Put this edit before that one.`,
    edit,
  )

function enter(edit: Edit, appended: Appended, nameOf: NameOf): Edit {
  const rule = ruleOf(edit)!
  return withPlaces(rule.shape, edit, ({ shape, value }) => {
    if (appended.name !== undefined && createdName(value) === appended.name)
      return placeIn(appended, value as object, shape.place!)
    const header = `${(edit.view as string | undefined) ?? 'default'} ${edit.kind as string}`
    const isBefore = shape.place === 'section' && (value as number) < appended.base.sections
    if (edit.op === 'set_header_footer' && isBefore && appended.inheritsFromBefore.includes(header))
      throw new WrongPlace(
        `The file that ${nameOf(appended.edit)} appends has no ${header}, and its pages would get this one. Put this edit before that one.`,
        appended.edit,
      )
    const isMoved = shape.place === 'block' && rule.moving !== undefined
    if (value === appended.firstBlock - 1 && (isMoved || shape.place === 'after'))
      throw endOfPages(value, appended.edit, nameOf)
    return value
  }) as Edit
}

function placeBefore({ base, more }: Appended, place: DocumentPlace): DocumentPlace | null {
  if ('block' in place) return place.block < base.blocks ? place : null
  if ('section' in place) return place.section < base.sections ? place : null
  if (place.id === undefined) return place
  const from = place.part === COMMENTS_PART ? more.comment : more.note
  return Number(place.id) < from ? place : null
}

const editsUpToNext = (edits: readonly Edit[], from: number) => {
  const next = edits.findIndex(({ op }, at) => at >= from && op === APPEND)
  return edits.slice(from, next < 0 ? undefined : next)
}

/** GenOffice reads a file that holds two of them anew, so its blocks and ids are counted again. */
export class Sessions implements Editing {
  private readonly past: Past[] = []
  private readonly names = new Set<string>()
  private last: readonly Change[] = []
  private parts?: { first: ReadonlySet<string>; now: ReadonlySet<string> }

  private constructor(
    private readonly source: Uint8Array,
    private session: Session,
    private readonly nameOf: NameOf,
    private readonly edits: readonly Edit[],
  ) {}
  static open = async (source: Uint8Array, nameOf: NameOf, edits: readonly Edit[]) =>
    new Sessions(source, await Session.open(source, nameOf, editsUpToNext(edits, 0)), nameOf, edits)

  async apply(edit: Edit, index: number): Promise<void> {
    if (edit.op === APPEND) await this.append(edit, index)
    else {
      let passed: Edit[] = [edit]
      for (const [at, { session, next }] of this.past.entries()) {
        const rule = ruleOf(edit)!
        passed = this.asCounted(at, () =>
          passed
            .flatMap((each) => session.places.passOn(each, rule, index))
            .map((each) => enter(each, next, this.nameOf)),
        )
      }
      try {
        await this.session.apply(edit, index, passed)
      } catch (error) {
        throw this.counted(this.past.length, error)
      }
      for (const [at, { next }] of this.past.entries())
        if (
          !this.inNew({ section: next.base.sections - 1 }, at) ||
          this.takesInNext({ block: next.firstBlock - 1 }, at)
        )
          throw this.counted(at + 1, endOfPages(next.firstBlock - 1, next.edit, this.nameOf))
    }
    if (edit.as === undefined) return
    if (this.names.has(edit.as))
      throw new WrongPlace(
        `Two edits of the list make ${written(edit.as)}. A name has one meaning.`,
      )
    this.names.add(edit.as)
  }

  private asCounted<T>(at: number, act: () => T): T {
    try {
      return act()
    } catch (error) {
      throw this.counted(at, error)
    }
  }
  private counted(at: number, error: unknown): unknown {
    if (error instanceof WrongPlace)
      return new WrongPlace(this.reason(at, error.message), error.earlierEdit)
    if (error instanceof EditFailure)
      return new EditFailure(
        error.step,
        error.edit,
        this.reason(at, error.message),
        error.earlierEdit,
      )
    if (error instanceof EditRefused)
      return new EditRefused({ ...error.answer, reason: this.reason(at, error.answer.reason) })
    return error
  }
  private reason = (at: number, said: string) =>
    at && /\b(?:block|section) \d|\br\d/i.test(said)
      ? `${said} Here, places are counted as ${this.nameOf(this.past[at - 1]!.next.edit)} left them.`
      : said

  private async append(edit: Edit, index: number): Promise<void> {
    const { session, nameOf } = this
    let changes: readonly Change[] = []
    let bytes = session.source
    if (session.isEdited) {
      try {
        bytes = await session.save()
      } catch (error) {
        throw new EditRefused(refusalOf(error, 'save'))
      }
      const problem = await this.problemIn(bytes)
      if (problem)
        throw new EditRefused({ status: 'failed', step: 'check', earlierEdit: null, ...problem })
      changes = this.last
    }
    const second = await openSecond(edit.bytes, index, 'docx', async (source) => ({
      file: await Second.open(source),
      read: await openSaved(source),
    }))
    try {
      const appended = await appendDocument(await First.open(bytes), second.file)
      const next = await Session.open(appended.bytes, nameOf, editsUpToNext(this.edits, index + 1))
      this.session = next
      this.last = []
      const [first, merged] = [await session.read(), await next.read()]
      const problem = notJoined(first, second.read, merged, appended)
      if (problem) throw new EditFailure('check', index, problem)
      const [base, now] = [session.places.counts(), next.places.counts()]
      const own = new Places(second.read.doc, nameOf).counts()
      if (now.revisions !== base.revisions + own.revisions)
        throw new EditFailure(
          'check',
          index,
          `The second file was not carried over: the two files have ${base.revisions + own.revisions} tracked changes in the body, and the new one has ${now.revisions}.`,
        )
      const { comments, footnotes, endnotes } = second.read.doc.parsed
      const idsOf = (all: readonly { id: string }[]) => all.map(({ id }) => id)
      const kept = (part: string, ids: readonly string[], more: number) =>
        ids.map((id) => ({ part, id: `${Number(id) + more}` }))
      const { added, changed } = partsJoined(first.parts, merged.parts)
      this.past.push({
        session,
        changes,
        next: {
          edit: index,
          ...(edit.as !== undefined && { name: edit.as }),
          base,
          second: own,
          firstBlock: now.blocks - own.blocks,
          inheritsFromBefore: headersMissing(merged, base.sections),
          more: appended.more,
          ids: { comment: idsOf(comments), note: [...idsOf(footnotes), ...idsOf(endnotes)] },
          places: [
            ...numbers(base.blocks, now.blocks).map((block) => ({ block })),
            ...numbers(base.sections, now.sections).map((section) => ({ section })),
            ...kept(COMMENTS_PART, idsOf(comments), appended.more.comment),
            ...kept(NOTE_PARTS.footnote, idsOf(footnotes), appended.more.note),
            ...kept(NOTE_PARTS.endnote, idsOf(endnotes), appended.more.note),
            ...added.filter((part) => !PICTURES.test(part)).map((part) => ({ part })),
          ],
          changed,
        },
      })
    } catch (error) {
      if (!(error instanceof CannotAppend)) throw error
      throw new EditRefused({ status: 'unsupported', edit: index, reason: error.message })
    } finally {
      closeDocument(second.read.doc)
      session.close()
    }
  }

  save = async (): Promise<Uint8Array> =>
    this.past.length && !this.session.isEdited ? this.session.source : this.session.save()

  async problemIn(saved: Uint8Array): Promise<Problem | undefined> {
    this.parts = {
      first: new Set((await partsOf(this.source)).bytes.keys()),
      now: new Set((await partsOf(saved)).bytes.keys()),
    }
    if (saved === this.session.source) return
    const found = await this.session.check(saved)
    if (Array.isArray(found)) {
      this.last = found
      return
    }
    const at = this.past.length
    return {
      ...found,
      reason: this.reason(at, found.reason),
      places: found.places.flatMap((place) => this.inFirst(place as DocumentPlace, at) ?? []),
    }
  }

  private sessionsAfter = (at: number) =>
    [...this.past.map(({ session }) => session), this.session].slice(at + 1)

  private takesInNext(place: DocumentPlace, at: number): boolean {
    let found: DocumentPlace | null = place
    return this.sessionsAfter(at).some(({ places }) => {
      const isJoined = !!found && 'block' in found && places.isJoined(found.block)
      found = found && places.wentTo(found)
      return isJoined
    })
  }

  private inFirst(place: DocumentPlace | null, at: number): DocumentPlace | null {
    let found = place
    for (const { session, next } of this.past.slice(0, at).toReversed()) {
      const before: DocumentPlace | null = found && placeBefore(next, found)
      found = before && session.places.cameFrom(before)
    }
    return found && isPart(found) && !this.parts!.first.has(found.part) ? null : found
  }
  private inNew(place: DocumentPlace | null, at: number): DocumentPlace | null {
    let found = place
    for (const { places } of this.sessionsAfter(at)) found = found && places.wentTo(found)
    return found && isPart(found) && !this.parts!.now.has(found.part) ? null : found
  }

  changes = (): Change[] =>
    inOrder([
      ...[...this.past.map(({ changes }) => changes), this.last].flatMap((changes, at) =>
        changes.map(({ edit, before, after }) => ({
          edit,
          before: this.inFirst(before as DocumentPlace | null, at),
          after: this.inNew(after as DocumentPlace | null, at),
        })),
      ),
      ...this.past.flatMap(({ next: { edit, places, changed } }, at) => [
        ...places.map((place) => ({ edit, before: null, after: this.inNew(place, at) })),
        ...changed.map((part) => ({
          edit,
          before: this.inFirst({ part }, 0),
          after: this.inNew({ part }, at),
        })),
      ]),
    ])

  close = () => this.session.close()
}

const isPart = (place: DocumentPlace) => 'part' in place
const numbers = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, at) => from + at)
