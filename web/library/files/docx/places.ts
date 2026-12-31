import {
  listComments,
  listNotes,
  listRevisions,
  type OpenDocument,
} from '../../../../packages/cli/src/formats/docx'
import { listSections } from '../../../../packages/cli/src/formats/docx-sections'
import { sdtMeta, sdtRanges } from '../../../../packages/docx-engine/src/parse-sdt'
import type { SdtShell } from '../../../../packages/docx-engine/src/types'
import { runPictureAltOf } from '../../../../packages/docx-engine/src/run-picture'
import {
  isPictureParagraph,
  isTrackedDeleted,
  liveText,
  shownPictures,
} from '../../../../apps/docs/src/renderer/ai/doc-utils'
import type { Change, Edit, Place, Places as PlacesOf } from '../contract'
import { EditFailure, EditRefused, WrongPlace, type NameOf } from '../editing'
import { withPlaces, type FoundPlace } from '../fields'
import {
  createdName,
  entryNow,
  inOrder,
  insertInto,
  line,
  lineOf,
  longestCommon,
  Names,
  removeFrom,
  takenAway,
  type Entry,
  type Line,
} from '../follow'
import { written } from '../rules'
import { FONTS_NOT_IN_TABLES, type EditRule, type Reach } from './edits'
import { settledHtml } from './html'
import { COMMENTS_PART, NOTE_PARTS, partsEditedAsXml, propertiesOf } from './parts'
import { isWhollySettled, trackedAs, type Gone } from './settled'

export type Node = OpenDocument['editor']['state']['doc']
export type Op = Record<string, unknown> & { op: string }
type Axis = 'rows' | 'cols'

const goneBy = ({ op }: Op): Gone | undefined =>
  op === 'accept_changes' ? 'del' : op === 'reject_changes' ? 'ins' : undefined
const GONE_OF: Readonly<Record<string, Gone>> = {
  deletion: 'del',
  insertion: 'ins',
  moveFrom: 'del',
  moveTo: 'ins',
}

export type DocumentPlace = PlacesOf['docx']

export type Block = {
  first?: number
  firstXml?: string
  firstNode?: Node
  node: Node
  removedBy?: number
  replacedBy?: readonly Block[]
  newBlocksBeside?: readonly Block[]
  movedBy?: number
  lossOrdered?: 'rows or columns' | 'anything'
  settled: Set<string>
  joinedTo?: Block
  reshapedBy?: number
  table?: Record<Axis, Line>
  pictures: Line
}
type Named =
  | { is: 'block'; block: Block }
  | { is: 'line'; block: Block; axis: Axis; entry: Entry }
  | { is: 'section'; entry: Entry }
  | { is: 'comment'; kept: Kept }
  | { is: 'note'; kept: Kept }

export type HeaderOf = {
  kind: 'header' | 'footer'
  view: 'default' | 'first' | 'even'
  section: Entry
  sectionInFile: number
}
export type Touched = {
  edit: number
  block?: Block
  row?: Entry
  col?: Entry
  section?: Entry
  sectionEnd?: Block | 'end'
  kept?: Kept
  header?: HeaderOf
}

type Kept = {
  part: string
  id: string
  isInFile: boolean
  written: string
  isAnchored: boolean
  removedBy?: number
  leftBehindBy?: number
}
type AllKept = { first: ReadonlyMap<string, Kept>; now: ReadonlyMap<string, Kept>; ever: Kept[] }
type Revision = { entry: Entry; key: string; block?: Block; tracked?: { gone: Gone; as: string } }

/** A section goes on to the block that holds its end, and the last one to the end of the document. */
type SectionsNow = { ends: (Block | 'end')[]; looks: string[] }

type Running = {
  made: Named[]
  named: Block[]
  table?: Block
  cells: Pick<Touched, 'row' | 'col'>[]
  hasChanged?: true
}

const NAME_OF_TYPE: Readonly<Record<string, string>> = {
  docParagraph: 'a paragraph',
  docHeading: 'a heading',
  docListItem: 'an item of a list',
  docTable: 'a table',
}

export const childrenOf = (node: Node): Node[] =>
  Array.from({ length: node.childCount }, (_, index) => node.child(index))
/** A note counts its number again when another one comes or goes before it. The editor marks what an edit named. */
const contentOf = (node: Node) =>
  JSON.stringify(node, (key, value: { type?: string; attrs?: object } | null) =>
    key === 'aiChanged'
      ? undefined
      : value?.type === 'docNoteRef'
        ? { ...value, attrs: { ...value.attrs, num: null } }
        : value,
  )
const isSameContent = (one: Node, other: Node) =>
  one.eq(other) || contentOf(one) === contentOf(other)
const kindOf = ({ part }: Kept) => (part === NOTE_PARTS.footnote ? 'footnote' : 'endnote')
const isTable = (node: Node) => node.type.name === 'docTable'
export const isPicture = ({ type, attrs }: Node) =>
  type.name === 'docProtected' && attrs.blockType === 'image'
/** A picture in a line of text keeps its alternative text in its own XML until an edit sets one. */
export const altTextOf = ({ altText, imageAlt, xml }: Readonly<Record<string, unknown>>) =>
  altText ?? imageAlt ?? (typeof xml === 'string' ? runPictureAltOf(xml) : null)

const inLines = (node: Node): Node[] =>
  node.type.name === 'docProtected' ? [] : shownPictures(node).map(({ node }) => node)

export const picturesOf = (node: Node): Readonly<Record<string, unknown>>[] =>
  isPicture(node)
    ? [
        {
          widthPx: node.attrs.imageWidthPx,
          heightPx: node.attrs.imageHeightPx,
          altText: altTextOf(node.attrs),
        },
      ]
    : inLines(node).map(({ attrs }) => ({ ...attrs, altText: altTextOf(attrs) }))

const TEXT = ['docParagraph', 'docHeading', 'docListItem']
const REACHED: Readonly<Record<Reach, (node: Node) => boolean>> = {
  text: ({ type }) => TEXT.includes(type.name),
  'text and tables': ({ type }) => type.name !== 'docProtected',
  'body text and lists': ({ type }) => type.name === 'docParagraph' || type.name === 'docListItem',
  lists: ({ type }) => type.name === 'docListItem',
  pictures: (node) => picturesOf(node).length > 0,
  all: (node) => !isTrackedDeleted(node),
}

type Target = {
  blockIndexes?: unknown[]
  nodeType?: string
  headingLevel?: number
  containsText?: string
  matchCase?: boolean
}
function isMeant(node: Node, { nodeType, headingLevel, containsText, matchCase }: Target): boolean {
  const type = node.type.name
  if (nodeType === 'image' && !isPicture(node) && !isPictureParagraph(node)) return false
  const wanted = nodeType === 'table' ? 'docTable' : nodeType
  if (wanted !== undefined && wanted !== 'image' && wanted !== type) return false
  if (headingLevel !== undefined && !(type === 'docHeading' && node.attrs.level === headingLevel))
    return false
  const fold = (text: string) => (matchCase === false ? text.toLowerCase() : text)
  const { label, previewText } = node.attrs as Record<string, unknown>
  const text =
    type === 'docProtected' ? [label, previewText].filter(Boolean).join(' ') : liveText(node)
  return !containsText || fold(text).includes(fold(containsText))
}

const isAsRead = ({ first, now }: Line) =>
  first.length === now.length && first.every((entry, at) => entry === now[at])
const togetherWith = (block: Block): unknown =>
  block.joinedTo ? togetherWith(block.joinedTo) : (block.replacedBy ?? block)
const tagOf = ({ tag }: Op) => `${tag ?? ''}`.trim()

const rowsAndCellsMarked = (table: Node, gone: Gone) =>
  childrenOf(table)
    .flatMap((row) => [
      row.attrs.rowRevision,
      ...childrenOf(row).map((cell) => cell.attrs.cellRevision),
    ])
    .filter((revision) => (revision as { kind?: string } | null)?.kind === gone).length

const MIXED_RANGE =
  'A range goes from one place of your file to another. A name stands for one place: give it as both ends.'
const OTHER_PICTURES =
  '"pictureIndex" means another place in each of these blocks by now. Name one block.'
const HEADERS = /^word\/(?:header|footer)\d*\.xml$/
const sideOf = (doc: OpenDocument) =>
  JSON.stringify({ ...doc.side, properties: propertiesOf(doc) }, (_key, value: unknown) =>
    value instanceof Map ? [...value] : value instanceof Set ? [...value] : value,
  )
/** GenOffice tells nothing of a control that holds one table and no more. */
function aroundOnlyTable(docxIndex: number, xml: string): SdtShell[] {
  if (!xml.startsWith('<w:sdt>')) return []
  const table = xml.search(/<w:tbl[ >]/)
  return sdtRanges(xml)
    .filter(({ openStart }) => openStart < table)
    .map(({ openStart, openEnd, closeStart, closeEnd }) => ({
      ...sdtMeta(xml.slice(openStart, closeEnd)),
      openXml: xml.slice(openStart, openEnd),
      closeXml: xml.slice(closeStart, closeEnd),
      openBlock: docxIndex,
      openOffset: openStart,
    }))
}

export function controlsAround({ parsed }: OpenDocument, node: Node | undefined) {
  const docxIndex = node?.attrs.docxIndex as number
  const { sdtShells, sdtShell, originalXml } = parsed.blocks[docxIndex] ?? {}
  return sdtShells ?? (sdtShell ? [sdtShell] : aroundOnlyTable(docxIndex, originalXml ?? ''))
}

export class Places {
  readonly first: readonly Block[]
  now: Block[]
  readonly touched: Touched[] = []
  private readonly sideWrittenBy = new Set<number>()
  private editedAsXml: ReadonlyMap<string, string> = new Map()
  private readonly partsWritten: { part: string; edit: number }[] = []
  private lastSettledBy?: number
  private readonly wrapped: { tag: string; block: Block }[] = []
  private readonly names = new Names<Named>()
  private side: string
  private readonly sections: Line
  private endsInFile: readonly (Block | 'end')[]
  private sectionsNow: SectionsNow
  private readonly comments: AllKept = { first: new Map(), now: new Map(), ever: [] }
  private readonly notes: AllKept = { first: new Map(), now: new Map(), ever: [] }
  private readonly revisions: { line: Line; now: Revision[] }
  private readonly settled = new Set<Block>()
  private running: Running = { made: [], named: [], cells: [] }

  constructor(
    private readonly doc: OpenDocument,
    readonly nameOf: NameOf,
  ) {
    this.now = this.nodes().map((node, first) => {
      const xml = doc.parsed.blocks[node.attrs.docxIndex as number]?.originalXml ?? undefined
      return { ...this.track(node), first, firstNode: node, ...(xml && { firstXml: xml }) }
    })
    this.first = [...this.now]
    this.side = sideOf(doc)
    this.sectionsNow = this.readSections()
    this.endsInFile = this.sectionsNow.ends
    this.sections = line(this.sectionsNow.ends.length)
    this.followKept()
    this.comments.first = this.comments.now
    this.notes.first = this.notes.now
    const revisions = this.revisionsNow()
    const all = line(revisions.length)
    this.revisions = {
      line: all,
      now: revisions.map((each, at) => ({ ...each, entry: all.now[at]! })),
    }
  }

  private nodes = () => childrenOf(this.doc.editor.state.doc)
  private revisionsNow = (): Omit<Revision, 'entry'>[] =>
    listRevisions(this.doc).map(({ id: _id, blockIndex, ...rest }) => {
      const gone = GONE_OF[rest.kind] ?? GONE_OF[rest.type]
      return {
        key: written(rest),
        ...(this.now[blockIndex] && { block: this.now[blockIndex] }),
        ...(gone && { tracked: { gone, as: trackedAs(gone, rest.author, rest.date) } }),
      }
    })

  private track(node: Node): Block {
    const size = this.sizeOf(node)
    return {
      node,
      settled: new Set(),
      pictures: line(inLines(node).length),
      ...(size && { table: { rows: line(size.rows), cols: line(size.cols) } }),
    }
  }

  private sizeOf(node: Node) {
    return isTable(node) ? this.doc.mods.tableOps.describeTable(node) : undefined
  }

  resolve = (edit: Edit, rule: EditRule, index: number): Generator<Op> =>
    this.inSteps(edit, index, (each) => this.settle(each, rule, index))

  passOn = (edit: Edit, rule: EditRule, index: number): Edit[] => [
    ...this.inSteps(edit, index, (each) => this.passedOn(each, rule, index)),
  ]

  private *inSteps<Settled extends Op | Edit>(
    edit: Edit,
    index: number,
    settle: (edit: Edit) => Settled,
  ): Generator<Settled> {
    this.running = { made: [], named: [], cells: [] }
    const { count, range } = edit
    if (/^deleteTable/.test(edit.op) && count !== undefined) {
      const key = edit.row !== undefined ? 'row' : 'col'
      const from = edit[key]
      if (count !== 1 && createdName(from) !== undefined)
        throw new WrongPlace(
          `"count" goes on in the lines of your file, and ${written(from)} is new. Delete it with an edit of its own.`,
        )
      for (let step = 0; step < (count as number); step++) {
        const at = step ? (from as number) + step : from
        yield settle({ ...edit, count: undefined, [key]: at })
      }
      return
    }
    const isOfLater = this.tableIsLater(edit) || !this.knowsAll(range ?? {})
    if (edit.op !== 'setTableCellFormat' || range === undefined || isOfLater) {
      yield settle(edit)
      return
    }
    const { rows, cols } = this.runsNow(edit, index)
    for (const [row, rowEnd] of rows)
      for (const [col, colEnd] of cols)
        yield {
          ...settle({ ...edit, range: undefined }),
          range: { row, rowEnd, col, colEnd },
        }
  }

  private knows = (value: unknown) => {
    const name = createdName(value)
    return name === undefined || this.names.kindOf(name) !== undefined
  }
  private knowsAll = (values: object) => Object.values(values).every(this.knows)
  private tableIsLater = ({ target }: Edit) =>
    !this.knowsAll((target as Target | undefined)?.blockIndexes ?? [])

  private passedOn(edit: Edit, rule: EditRule, index: number): Edit {
    const isLater = this.tableIsLater(edit)
    const { blockIndexes } = (edit.target ?? {}) as Target
    const isNamed = !!blockIndexes
    const passed = withPlaces(rule.shape, edit, ({ shape, value, key }) => {
      if (!this.knows(value)) return value
      if (shape.place !== 'row' && shape.place !== 'column')
        return this.placeOf({ shape, value, key }, edit, index)
      if (isLater) return value
      if (isNamed) return this.placeOf({ shape, value, key }, edit, index)
      const hasLines = this.now.some(({ table }) => table && !Object.values(table).every(isAsRead))
      if (typeof value === 'number' && !hasLines) return value
      throw new WrongPlace(
        'An edit before the second document changed the rows or columns of a table. Pass the block of the table that is meant in "blockIndexes".',
      )
    }) as Edit
    this.nameKind(edit, passed)
    const ends = (edit.blockRange as unknown[] | undefined) ?? [
      edit.startBlockIndex,
      edit.endBlockIndex ?? edit.startBlockIndex,
    ]
    const known = ends.filter(this.knows).length
    if (known === 1) throw new WrongPlace(MIXED_RANGE)
    if (known) {
      const [from, to] = this.spanIn(edit, index) ?? []
      if (edit.startBlockIndex !== undefined)
        Object.assign(passed, { startBlockIndex: from, endBlockIndex: to })
      if (edit.blockRange !== undefined) passed.blockRange = [from, to]
    }
    if (typeof edit.html === 'string') passed.html = this.htmlNow(edit.html, index)
    if (edit.pictureIndex !== undefined) {
      if (!isNamed && !this.now.every(({ pictures }) => isAsRead(pictures)))
        throw new WrongPlace(
          'An edit before the second document changed the pictures in a text. Pass the block of the picture in "blockIndexes".',
        )
      const now = isNamed ? this.pictureNow(edit, index) : edit.pictureIndex
      if (isLater && now !== edit.pictureIndex) throw new WrongPlace(OTHER_PICTURES)
      passed.pictureIndex = now
    }
    return passed
  }

  private placeOf(
    { shape, value, key }: Pick<FoundPlace, 'shape' | 'value' | 'key'>,
    edit: Edit,
    index: number,
  ): unknown {
    switch (shape.place!) {
      case 'block':
        return this.blockNow(value, index, key === 'blockIndexes')
      case 'after':
        return value === -1 ? -1 : this.blockNow(value, index)
      case 'section':
        return entryNow(
          this.sections,
          value,
          this.names.find(value, 'section')?.entry,
          'section',
          index,
          this.nameOf,
        )
      case 'row':
        return this.lineNow('rows', value, edit, index)
      case 'column':
        return this.lineNow('cols', value, edit, index)
      case 'comment':
        return this.keptNow(this.comments, 'comment', value, [value as string], index)
      case 'note': {
        const made = this.names.find(value, 'note')?.kept
        if (made && edit.kind !== undefined && edit.kind !== kindOf(made))
          throw new WrongPlace(
            `${written(createdName(value))} is the name of a note of another kind.`,
          )
        const kinds = edit.kind === undefined ? ['footnote', 'endnote'] : [edit.kind as string]
        return this.keptNow(
          this.notes,
          'note',
          value,
          kinds.map((kind) => `${kind}:${value as string}`),
          index,
        )
      }
      case 'revision':
        return this.revisionNow(value, index)
    }
  }

  private nameKind(edit: Edit, op: Op | Edit): void {
    if (edit.op !== 'edit_note' || edit.kind !== undefined || !this.knows(edit.id)) return
    const made = this.names.find(createdName(edit.id) === undefined ? undefined : edit.id, 'note')
    const inFile = Object.keys(NOTE_PARTS).flatMap(
      (kind) => this.notes.first.get(`${kind}:${edit.id as string}`) ?? [],
    )
    const [note, another] = made ? [made.kept] : inFile
    if (note && !another) op.kind = kindOf(note)
  }

  private settle(edit: Edit, rule: EditRule, index: number): Op {
    const { as: _name, ...fields } = edit
    const op = withPlaces(rule.shape, fields, (found) => {
      const now = this.placeOf(found, edit, index)
      const isHeader = found.shape.place === 'section' && edit.op === 'set_header_footer'
      return isHeader ? this.sectionInFile(now as number) : now
    }) as Op
    this.nameKind(edit, op)
    const { blockIndexes, ...rest } = (edit.target ?? {}) as Target
    if (edit.op === 'setImageProperties' && !blockIndexes)
      this.running.named = this.now.filter(
        ({ node, pictures }) =>
          isPicture(node) || pictures.first.length > Number(edit.pictureIndex ?? 0),
      )
    this.running.named = this.running.named.filter(({ node }) => isMeant(node, rest))
    this.assertReach(edit, op, rule, index)
    if (edit.op === 'mergeTableCells') {
      const { rows, cols } = this.runsNow(edit, index)
      if (rows.length > 1 || cols.length > 1)
        throw new WrongPlace('Another row or column stands between the cells of your file by now.')
    }
    const [from, to] = this.spanIn(edit, index) ?? []
    if (edit.startBlockIndex !== undefined)
      Object.assign(op, { startBlockIndex: from, endBlockIndex: to })
    if (edit.blockRange !== undefined) op.blockRange = [from, to]
    if (typeof edit.html === 'string') op.html = this.htmlNow(edit.html, index)
    if (edit.pictureIndex !== undefined) op.pictureIndex = this.pictureNow(edit, index)
    if (op.url instanceof Uint8Array || op.image instanceof Uint8Array) {
      const key = op.url ? 'url' : 'image'
      op[key] = `data:image/png;base64,${Buffer.from(op[key] as Uint8Array).toString('base64')}`
    }
    return op
  }

  private blockOf(value: unknown, index: number): Block {
    const block = this.names.find(value, 'block')?.block ?? this.first[value as number]
    if (!block)
      throw new WrongPlace(
        `The document has no block ${written(value)}. It has ${this.first.length}, from 0.`,
      )
    this.assertFollowed(block, index)
    if (block.removedBy !== undefined) throw takenAway(this.nameOf, index, block.removedBy)
    return block
  }

  private assertFollowed({ first, table, reshapedBy: by }: Block, index: number): void {
    if (by === undefined) return
    const did = table ? 'changed its rows or cells' : 'joined it with another paragraph'
    throw this.refusal(
      index,
      `${this.nameOf(index)} points at ${first === undefined ? 'a new block' : `block ${first}`}, and ${this.nameOf(by)} ${did}. Save, and make this edit in the next call, by the places of the new file.`,
    )
  }

  private refusal = (edit: number, reason: string) =>
    new EditRefused({ status: 'unsupported', edit, reason })

  private blockNow(value: unknown, index: number, inTarget = false): number {
    const block = this.blockOf(value, index)
    if (inTarget) this.running.named.push(block)
    return this.now.indexOf(block)
  }

  private spanIn(edit: Edit, index: number): [number, number] | undefined {
    const [start, end = start] = (edit.blockRange as unknown[] | undefined) ?? [
      edit.startBlockIndex,
      edit.endBlockIndex,
    ]
    if (start === undefined) return
    const [first, last] = [this.blockOf(start, index), this.blockOf(end, index)]
    const [from, to] = [this.now.indexOf(first), this.now.indexOf(last)]
    if (first === last) return [from, to]
    if (first.first === undefined || last.first === undefined) throw new WrongPlace(MIXED_RANGE)
    if (first.first > last.first)
      throw new WrongPlace(`The range ends at block ${last.first}, before it starts.`)
    for (let at = first.first; at <= last.first; at++) {
      const block = this.blockOf(at, index)
      const there = this.now[from + at - first.first]
      if (there === block) continue
      const by =
        there && there.first === undefined
          ? this.editsOf(there)[0]
          : (there?.movedBy ?? block.movedBy)
      const what = 'The blocks of the range do not stand together any more.'
      throw new WrongPlace(
        by === undefined ? what : `${what} ${this.nameOf(by)} moved one, or put another between.`,
        by ?? null,
      )
    }
    return [from, to]
  }

  private tablesMeant({ target }: Edit, index: number): Block[] {
    const { blockIndexes, ...rest } = (target ?? {}) as Target
    return (blockIndexes?.map((each) => this.blockOf(each, index)) ?? this.now).filter(
      ({ node }) => isTable(node) && isMeant(node, rest),
    )
  }

  private tableOf(edit: Edit, index: number): Block {
    const [table, another] = this.tablesMeant(edit, index)
    if (!table || another)
      throw new WrongPlace(
        `"target" has to be one table, and it is ${another ? 'several' : 'none'}. Pass its block in "blockIndexes".`,
      )
    this.assertFollowed(table, index)
    this.running.table = table
    return table
  }

  private lineNow(axis: Axis, value: unknown, edit: Edit, index: number): number {
    const table = this.tableOf(edit, index)
    const made = this.names.find(value, 'line')
    if (made && (made.block !== table || made.axis !== axis))
      throw new WrongPlace(`${written(createdName(value))} is not in the ${axis} of this table.`)
    return entryNow(table.table![axis], value, made?.entry, axis.slice(0, -1), index, this.nameOf)
  }

  private runsNow(edit: Edit, index: number): Record<Axis, [number, number][]> {
    const range = edit.range as Record<'row' | 'col' | 'rowEnd' | 'colEnd', unknown>
    const runs = (axis: Axis, from: unknown, to: unknown): [number, number][] => {
      const [start, end] = [from, to].map((each) => this.lineNow(axis, each, edit, index))
      if (typeof from !== 'number' || typeof to !== 'number') {
        if (start !== end) throw new WrongPlace(MIXED_RANGE)
        return [[start!, end!]]
      }
      if (to < from) throw new WrongPlace('The range ends before it starts.')
      return Array.from({ length: to - from + 1 }, (_, step) => from + step)
        .map((each) => this.lineNow(axis, each, edit, index))
        .sort((a, b) => a - b)
        .reduce<[number, number][]>((found, each) => {
          const last = found.at(-1)
          if (last && last[1] === each - 1) last[1] = each
          else found.push([each, each])
          return found
        }, [])
    }
    const rows = runs('rows', range.row, range.rowEnd ?? range.row)
    const cols = runs('cols', range.col, range.colEnd ?? range.col)
    const { table } = this.running.table!
    const within = (all: [number, number][], { now }: Line) =>
      now.filter((_, at) => all.some(([from, to]) => at >= from && at <= to))
    this.running.cells = within(rows, table!.rows).flatMap((row) =>
      within(cols, table!.cols).map((col) => ({ row, col })),
    )
    return { rows, cols }
  }

  private keptNow(
    { first }: AllKept,
    is: 'comment' | 'note',
    value: unknown,
    keys: readonly string[],
    index: number,
  ): string {
    const made = this.names.find(value, is)?.kept
    const kept = made ?? keys.map((key) => first.get(key)).find((each) => each)
    if (!kept)
      throw new WrongPlace(
        `The document has no ${is} ${written(value)}. It has ${[...first.keys()].join(', ') || 'none'}.`,
      )
    const by = kept.removedBy ?? kept.leftBehindBy
    if (by !== undefined) throw takenAway(this.nameOf, index, by)
    return kept.id
  }

  private revisionNow(value: unknown, index: number): string {
    const at = /^r([1-9]\d*)$/.exec(`${value as string}`)?.[1]
    const { line } = this.revisions
    const now = entryNow(line, Number(at) - 1, undefined, 'tracked change', index, this.nameOf)
    return `r${now + 1}`
  }

  private htmlNow(html: string, index: number): string {
    const settled = settledHtml(html, (at, picture) => {
      const block = this.blockOf(at, index)
      if (picture >= block.pictures.first.length)
        throw new WrongPlace(`Block ${at} has no picture ${picture} in its text.`)
      return `doc:${this.now.indexOf(block)}.${this.pictureIn(block, picture, index)}`
    })
    if (typeof settled === 'string') return settled
    throw new EditFailure('apply', index, settled.problem)
  }

  private pictureIn = ({ pictures }: Block, value: unknown, index: number) =>
    entryNow(pictures, value, undefined, 'picture in the text', index, this.nameOf)

  private pictureNow({ pictureIndex }: Edit, index: number): unknown {
    const [now = pictureIndex, other] = new Set(
      this.running.named
        .filter(({ node }) => !isPicture(node))
        .map((block) => this.pictureIn(block, pictureIndex, index)),
    )
    if (other !== undefined) throw new WrongPlace(OTHER_PICTURES)
    return now
  }

  /** GenOffice writes a header into the section that ends where one of the file ended. */
  private sectionInFile(now: number): number {
    const at = this.endsInFile.indexOf(this.sectionsNow.ends[now]!)
    if (at < 0)
      throw new WrongPlace(
        'An edit before this one changed where the section ends, and GenOffice writes headers by the sections of your file. Put this edit before that one.',
      )
    return at
  }

  private assertReach(edit: Edit, op: Op, { reach }: EditRule, index: number): void {
    if (!reach) return
    const other = this.running.named.find(({ node }) => !REACHED[reach](node))
    if (other) {
      const what = isTrackedDeleted(other.node)
        ? 'deleted in a tracked change already: accept_changes takes it away'
        : (NAME_OF_TYPE[other.node.type.name] ?? 'not a text')
      throw new EditFailure(
        'apply',
        index,
        `${edit.op} does nothing to block ${this.placeNow(other)}, which is ${what}.`,
      )
    }
    if (edit.op !== 'setFont') return
    const field = FONTS_NOT_IN_TABLES.find((name) => op[name] !== undefined)
    const [table] = field ? this.tablesMeant(edit, index) : []
    if (table)
      throw new EditFailure(
        'apply',
        index,
        `setFont leaves out "${field}" in a table, and block ${this.placeNow(table)} is one. Use setMatchedFont for its text, and name the other blocks here.`,
      )
  }

  private placeNow = (block: Block) => block.first ?? `${this.now.indexOf(block)} (now)`

  follow(op: Op, rule: EditRule, edit: Edit, index: number): string | undefined {
    const before = this.touched.length
    const nodes = this.nodes()
    const added = this.addedBehindTable(nodes, rule)
    const next = this.blocksAfter(op, rule, added ? nodes.slice(0, -1) : nodes, index)
    if (typeof next === 'string') return next
    if (added) next.push(this.track(added))
    this.now = next
    this.followSettled(op, index)
    for (const [at, block] of next.entries()) this.followBlock(block, nodes[at]!, op, index)
    this.followSections(op, index)
    this.followKept(index)
    this.followRevisions(op, index)
    const side = sideOf(this.doc)
    if (side !== this.side || this.touched.length !== before) this.running.hasChanged = true
    if (side !== this.side) this.sideWrittenBy.add(index)
    this.side = side
    const editedAsXml = partsEditedAsXml(this.doc)
    for (const [part, xml] of editedAsXml)
      if (this.editedAsXml.get(part) !== xml) this.partsWritten.push({ part, edit: index })
    this.editedAsXml = editedAsXml
    if (op.op === 'set_properties')
      for (const group of ['core', 'app', 'custom'])
        if (op[group] || op.clear)
          this.partsWritten.push({ part: `docProps/${group}.xml`, edit: index })
    if (/_changes$/.test(op.op)) this.lastSettledBy = index
    this.touchBeside(op, index)
    const left =
      rule.moving === 'delete' &&
      rule.reach &&
      this.running.named.find((each) => next.includes(each))
    if (left) return `${op.op} left block ${this.placeNow(left)} where it is.`
    return op.op === 'setImageProperties' ? this.wrongSize(op) : undefined
  }

  /** GenOffice does not list a change any more that it settled. */
  private followSettled(op: Op, index: number): void {
    const gone = goneBy(op)
    if (!gone) return
    const left = this.revisionsNow()
    for (const { block, tracked } of this.revisions.now) {
      if (!block || tracked?.gone !== gone) continue
      const holder = block.joinedTo ?? block
      if (!left.some((each) => each.block === holder && each.tracked?.as === tracked.as))
        block.settled.add(tracked.as)
    }
    for (const block of this.first) {
      if (block.removedBy !== index || block.table) continue
      const holder = block.joinedTo
      if (isWhollySettled(block.settled, block.firstXml ?? '')) {
        delete block.joinedTo
        continue
      }
      delete block.lossOrdered
      this.reshape(block, index)
      if (holder) holder.reshapedBy = index
    }
  }

  private reshape(block: Block, index: number): void {
    const by = this.touched.find(
      (each) => each.block === block && each.edit < index && (!block.table || each.row || each.col),
    )?.edit
    if (by !== undefined)
      throw this.refusal(
        index,
        `${this.nameOf(index)} ${block.table ? 'changes the rows or cells of' : 'joins another paragraph with'} block ${this.placeNow(block)}, where ${this.nameOf(by)} was before it. Save, and make this edit in the next call.`,
      )
    block.reshapedBy = index
  }

  whyNothingChanged = ({ op }: Edit): string | undefined =>
    this.running.hasChanged
      ? undefined
      : `${op} changed nothing in the file. It is as the edit asks already, or GenOffice passed over a value.`

  /** The editor puts an empty paragraph behind a table that has come to be the last block. */
  private addedBehindTable(nodes: readonly Node[], { moving }: EditRule): Node | undefined {
    const [table, last] = nodes.slice(-2)
    const isAdded =
      last &&
      (moving || nodes.length > this.now.length) &&
      isTable(table!) &&
      last.type.name === 'docParagraph' &&
      !last.childCount &&
      last.attrs.docxIndex === null &&
      !this.now.some(({ node }) => node === last)
    return isAdded ? last : undefined
  }

  private blocksAfter(op: Op, rule: EditRule, nodes: Node[], index: number): Block[] | string {
    const { now } = this
    const more = nodes.length - now.length
    const make = (made: Node[]) =>
      made.map((node) => {
        const block = this.track(node)
        this.touched.push({ edit: index, block })
        this.running.made.push({ is: 'block', block })
        return block
      })
    const remove = (blocks: readonly Block[]) => {
      for (const block of blocks) {
        block.removedBy = index
        if (rule.deletes) block.lossOrdered = 'anything'
        this.touched.push({ edit: index, block })
      }
    }
    if (rule.moving === 'move') {
      const moved = new Set(op.blockIndexes as number[])
      const left = now.filter((_, at) => !moved.has(at))
      const behind = now[op.afterBlockIndex as number]
      const taken = now.filter((_, at) => moved.has(at))
      left.splice(behind ? left.indexOf(behind) + 1 : 0, 0, ...taken)
      if (left.every((block, at) => block === now[at])) return left
      for (const block of taken) {
        block.movedBy = index
        this.touched.push({ edit: index, block })
      }
      return left
    }
    if (rule.moving === 'insert') {
      if (now.length === 1 && nodes.every((node) => node !== now[0]!.node)) {
        remove(now)
        const made = make(nodes)
        now[0]!.replacedBy = made
        return made
      }
      const at = ((op.afterBlockIndex as number | undefined) ?? now.length - 1) + 1
      const blocks = [...now.slice(0, at), ...make(nodes.slice(at, at + more)), ...now.slice(at)]
      const other = blocks.findIndex(
        (block, place) => block.node !== nodes[place] && !this.sectionsNow.ends.includes(block),
      )
      return other < 0 ? blocks : `${op.op} changed a block beside the new ones (${other}).`
    }
    if (rule.moving === 'replace') {
      const [from, to] = [op.startBlockIndex as number, (op.endBlockIndex as number) + 1]
      const old = now.slice(from, to)
      const placed = nodes.slice(from, to + more).map((node) => {
        const kept = node.type.name === 'docProtected' && old.find((block) => block.node.eq(node))
        return kept || make([node])[0]!
      })
      const gone = old.filter((block) => !placed.includes(block))
      const made = placed.filter((block) => !old.includes(block))
      for (const block of gone) block.replacedBy = made
      if (!gone.length) for (const block of old) block.newBlocksBeside = made
      const last = made.at(-1)
      const isKeptBeside =
        made.length > 1 &&
        !`${op.html as string}`.includes('<img') &&
        childrenOf(last!.node).every(({ type }) => type.name === 'docInlineImage')
      if (isKeptBeside)
        this.running.made = this.running.made.filter(
          (each) => each.is !== 'block' || each.block !== last,
        )
      remove(gone)
      return [...now.slice(0, from), ...placed, ...now.slice(to)]
    }
    if (rule.moving === 'delete') {
      const left = new Map(now.map((block) => [block.node, block]))
      const byNumber = new Map(now.map((block) => [block.node.attrs.docxIndex as unknown, block]))
      byNumber.delete(null)
      const next = nodes.map((node) => {
        const same = left.get(node) ?? byNumber.get(node.attrs.docxIndex)
        if (!same) return make([node])[0]!
        left.delete(same.node)
        byNumber.delete(same.node.attrs.docxIndex)
        return same
      })
      const gone = now.filter((block) => !next.includes(block))
      remove(gone)
      if (goneBy(op))
        for (const block of gone)
          if (!block.table)
            block.joinedTo = now
              .slice(0, now.indexOf(block))
              .findLast((each) => next.includes(each))
      return next
    }
    return more ? `${op.op} left ${nodes.length} blocks of ${now.length}.` : now
  }

  private followBlock(block: Block, node: Node, op: Op, index: number): void {
    const before = block.node
    block.node = node
    if (before === node || isSameContent(before, node)) return
    if (/^deleteTable/.test(op.op)) block.lossOrdered ??= 'rows or columns'
    const gone = goneBy(op)
    if (gone && block.table && rowsAndCellsMarked(before, gone) !== rowsAndCellsMarked(node, gone))
      this.reshape(block, index)
    const touch = (more: Pick<Touched, 'row' | 'col'> = {}) =>
      this.touched.push({ edit: index, block, ...more })
    if (/^(?:insert|delete)Table/.test(op.op)) this.followLines(op, block, index)
    else if (this.running.table === block && this.running.cells.length)
      this.running.cells.forEach(touch)
    else if (op.op === 'splitTableCell') {
      const { row, col } = op.cell as { row: number; col: number }
      touch({ row: block.table!.rows.now[row], col: block.table!.cols.now[col] })
    } else touch()
    this.followPictures(block, before, index)
    const size = this.sizeOf(node)
    const { rows, cols } = block.table ?? {}
    if (
      block.reshapedBy === undefined &&
      size &&
      (size.rows !== rows!.now.length || size.cols !== cols!.now.length)
    )
      throw this.refusal(
        index,
        `${this.nameOf(index)} changes how many rows or columns block ${this.placeNow(block)} has, and they cannot be followed. Save, and make this edit in the next call.`,
      )
  }

  private followPictures({ node, pictures }: Block, before: Node, index: number): void {
    const [had, has] = [inLines(before), inLines(node)]
    if (had.length === has.length) return
    const left = pictures.now.map((entry, at) => ({ entry, node: had[at]! }))
    pictures.now = has.map((picture) => {
      const at = left.findIndex(({ node }) => node.eq(picture))
      return at < 0 ? {} : left.splice(0, at + 1).at(-1)!.entry
    })
    for (const entry of pictures.first) if (!pictures.now.includes(entry)) entry.removedBy ??= index
  }

  private followLines(op: Op, block: Block, index: number): void {
    const axis: Axis = op.row !== undefined ? 'rows' : 'cols'
    const at = op[axis === 'rows' ? 'row' : 'col'] as number
    const lines = block.table![axis]
    const count = (op.count as number | undefined) ?? 1
    const entries = op.op.startsWith('delete')
      ? removeFrom(lines, at, count, index)
      : insertInto(lines, op.position === 'before' ? at : at + 1, count)
    for (const entry of entries) {
      this.touched.push({ edit: index, block, [axis === 'rows' ? 'row' : 'col']: entry })
      if (!op.op.startsWith('delete')) this.running.made.push({ is: 'line', block, axis, entry })
    }
  }

  private readSections(): SectionsNow {
    const sections = listSections(this.doc)
    const holdsEnd = ({ node: { attrs } }: Block) =>
      `${(attrs.genXml as string | null) ?? this.doc.parsed.blocks[attrs.docxIndex as number]?.originalXml}`.includes(
        '<w:sectPr',
      )
    return {
      ends: sections.map(({ lastBlock }) => {
        const block = this.now[lastBlock]
        return block && holdsEnd(block) ? block : 'end'
      }),
      looks: sections.map(({ index: _i, firstBlock: _f, lastBlock: _l, ...look }) => written(look)),
    }
  }

  private followSections(op: Op, index: number): void {
    const before = this.sectionsNow
    const after = (this.sectionsNow = this.readSections())
    const { now } = this.sections
    const known = new Map(
      before.ends.map((end, at) => [end, { entry: now[at]!, look: before.looks[at] }]),
    )
    for (const [end, found] of [...known]) {
      if (end === 'end') continue
      const inItsPlace = end.replacedBy?.find((block) => after.ends.includes(block))
      if (!inItsPlace || after.ends.includes(end)) continue
      known.set(inItsPlace, found)
      this.endsInFile = this.endsInFile.map((each) => (each === end ? inItsPlace : each))
    }
    const next = after.ends.map((end) => known.get(end)?.entry ?? {})
    if (op.op === 'insert_section_break') {
      const at = after.ends.findIndex((end) => !known.has(end))
      const behind = this.now[this.now.indexOf(after.ends[at] as Block) - 1]
      const isAlone = !behind || known.has(behind)
      if (!isAlone) next.splice(at, 2, next[at + 1]!, next[at]!)
      this.running.made.push({ is: 'section', entry: next[isAlone ? at : at + 1]! })
    }
    for (const entry of now)
      if (!next.includes(entry)) {
        entry.removedBy = index
        this.touched.push({ edit: index, section: entry })
      }
    for (const [at, entry] of next.entries())
      if (before.looks[now.indexOf(entry)] !== after.looks[at])
        this.touched.push({ edit: index, section: entry, sectionEnd: after.ends[at] })
    this.sections.now = next
  }

  private followKept(index?: number): void {
    const follow = (
      all: AllKept,
      is: 'comment' | 'note',
      found: { key: string; part: string; id: string; written: string; isAnchored: boolean }[],
    ) => {
      const now = new Map<string, Kept>()
      for (const { key, ...each } of found) {
        const known = all.now.get(key)
        const kept: Kept = known ?? { ...each, isInFile: index === undefined }
        now.set(key, kept)
        if (!known) all.ever.push(kept)
        if (index === undefined) continue
        if (!known) this.running.made.push({ is, kept })
        if (!known || known.written !== each.written) this.touched.push({ edit: index, kept })
        if (kept.isAnchored && !each.isAnchored) kept.leftBehindBy ??= index
        Object.assign(kept, each)
      }
      for (const [key, kept] of all.now)
        if (!now.has(key)) {
          kept.removedBy = index!
          this.touched.push({ edit: index!, kept })
        }
      all.now = now
    }
    const { side } = this.doc
    const comments = new Map(side.comments.map((comment) => [comment.id, written(comment)]))
    follow(
      this.comments,
      'comment',
      listComments(this.doc).map(({ id, blockIndex }) => ({
        key: id,
        part: COMMENTS_PART,
        id,
        written: comments.get(id)!,
        isAnchored: blockIndex !== undefined,
      })),
    )
    follow(
      this.notes,
      'note',
      listNotes(this.doc).map(({ kind, id, blockIndex }) => ({
        key: `${kind}:${id}`,
        part: NOTE_PARTS[kind],
        id,
        written: written(side[`${kind}s`].find((note) => note.id === id)),
        isAnchored: blockIndex !== undefined,
      })),
    )
  }

  private followRevisions(op: Op, index: number): void {
    if (!this.revisions.line.first.length) return
    const { line, now: before } = this.revisions
    const named = /^(?:accept|reject)_changes$/.test(op.op) ? (op.ids as string[] | undefined) : []
    const left = before.filter((_, at) => !named?.includes(`r${at + 1}`))
    const after = this.revisionsNow()
    const next = new Map<object, Entry>()
    const pair = (some: Revision[], others: Omit<Revision, 'entry'>[], isInOrder: boolean) => {
      const pairs = isInOrder
        ? some.map((_, at): [number, number] => [at, at])
        : longestCommon(
            some.map(({ key }) => key),
            others.map(({ key }) => key),
          )
      for (const [from, to] of pairs) next.set(others[to]!, some[from]!.entry)
    }
    for (const [block, others] of Map.groupBy(after, ({ block }) => block)) {
      const some = left.filter((each) => each.block === block)
      pair(some, others, some.length === others.length)
    }
    const known = new Set(next.values())
    pair(
      left.filter(({ entry }) => !known.has(entry)),
      after.filter((each) => !next.has(each)),
      false,
    )
    this.revisions.now = after.map((each) => ({ ...each, entry: next.get(each) ?? {} }))
    line.now = this.revisions.now.map(({ entry }) => entry)
    for (const { entry } of before) if (!line.now.includes(entry)) entry.removedBy = index
  }

  private touchBeside(op: Op, index: number): void {
    if (op.op === 'set_header_footer') {
      const {
        kind,
        view = 'default',
        section,
      } = op as unknown as Omit<HeaderOf, 'section'> & {
        section?: number
      }
      const sectionInFile = section ?? -1
      this.touched.push({
        edit: index,
        header: {
          kind,
          view,
          section: this.sections.now[this.sectionNow(sectionInFile)]!,
          sectionInFile,
        },
      })
    }
    if (op.op === 'wrap_content_control')
      for (const block of this.now.slice(
        op.startBlockIndex as number,
        (op.endBlockIndex as number) + 1,
      )) {
        this.touched.push({ edit: index, block })
        this.wrapped.push({ tag: tagOf(op), block })
      }
    if (op.op === 'unwrap_content_control')
      for (const block of this.now) {
        const isIn =
          controlsAround(this.doc, block.node).some(({ tag }) => tag === tagOf(op)) ||
          this.wrapped.some((each) => each.block === block && each.tag === tagOf(op))
        if (isIn) this.touched.push({ edit: index, block })
      }
  }

  private wrongSize({ widthPx, heightPx, pictureIndex }: Op): string | undefined {
    for (const block of this.running.named)
      for (const [at, picture] of picturesOf(block.node).entries()) {
        if (pictureIndex !== undefined && pictureIndex !== at) continue
        const isAsAsked =
          (widthPx === undefined || picture.widthPx === Math.round(widthPx as number)) &&
          (heightPx === undefined || picture.heightPx === Math.round(heightPx as number))
        if (!isAsAsked)
          return `GenOffice does not know the size of picture ${at} of block ${this.placeNow(block)}: pass both "widthPx" and "heightPx".`
      }
  }

  name = (name: string, { creates }: EditRule): void =>
    this.names.give(name, this.running.made, creates)

  changes(
    rules: readonly EditRule[],
    written: readonly string[],
    partOf: (header: HeaderOf, at: number) => string | undefined,
    had: (part: string) => boolean,
  ): Change[] {
    return inOrder([
      ...this.touched.map((touched) => {
        const { edit, header } = touched
        if (!header) return { edit, before: this.before(touched), after: this.after(touched) }
        const part = partOf(header, this.sections.now.indexOf(header.section!))
        return { edit, before: part && had(part) ? { part } : null, after: part ? { part } : null }
      }),
      ...rules.flatMap(({ parts }, edit) =>
        written
          .filter((part) => parts?.test(part) && this.isUnlisted(part, edit))
          .map((part) => ({ edit, before: had(part) ? { part } : null, after: { part } })),
      ),
    ])
  }

  private isUnlisted(part: string, edit: number): boolean {
    const written = this.partsWritten.filter((each) => each.part === part)
    if (written.length || part.startsWith('docProps/'))
      return written.some((each) => each.edit === edit)
    const touched = this.touched.filter((each) => each.edit === edit)
    return HEADERS.test(part)
      ? this.sideWrittenBy.has(edit) && !touched.some(({ header }) => header)
      : !touched.length
  }

  before({ block, row, col, section, kept }: Touched): DocumentPlace | null {
    if (kept) return kept.isInFile ? { part: kept.part, id: kept.id } : null
    if (section) return sectionPlace(this.sections.first.indexOf(section))
    if (block?.first === undefined) return null
    const at = lineOf(block.table, 'first', row, col)
    return at ? { block: block.first, ...at } : null
  }

  after({ block, row, col, section, kept }: Touched): DocumentPlace | null {
    if (kept) return kept.removedBy === undefined ? { part: kept.part, id: kept.id } : null
    if (section) return sectionPlace(this.sections.now.indexOf(section))
    if (!block || block.removedBy !== undefined) return null
    const at = lineOf(block.table, 'now', row, col)
    return at ? { block: this.now.indexOf(block), ...at } : null
  }

  isJoined = (block: number): boolean => {
    const { table, reshapedBy } = this.first[block] ?? {}
    return !table && reshapedBy !== undefined
  }
  cameFrom = (place: DocumentPlace): DocumentPlace | null => this.between(place, 'now', 'first')
  wentTo = (place: DocumentPlace): DocumentPlace | null => this.between(place, 'first', 'now')

  private between(
    place: DocumentPlace,
    from: 'first' | 'now',
    to: 'first' | 'now',
  ): DocumentPlace | null {
    const told = (touched: Omit<Touched, 'edit'>) =>
      to === 'now' ? this.after({ edit: -1, ...touched }) : this.before({ edit: -1, ...touched })
    if ('section' in place) return told({ section: this.sections[from][place.section]! })
    if ('block' in place) {
      const block = this[from][place.block]
      const { rows, cols } = block?.table ?? {}
      return told({
        block: block!,
        ...(place.row !== undefined && rows && { row: rows[from][place.row]! }),
        ...(place.col !== undefined && cols && { col: cols[from][place.col]! }),
      })
    }
    if (place.id === undefined) return place
    const kept = [...this.comments.ever, ...this.notes.ever].find(
      ({ part, id }) => part === place.part && id === place.id,
    )
    return kept ? told({ kept }) : null
  }

  counts = () => ({
    blocks: this.now.length,
    sections: this.sections.now.length,
    revisions: this.revisions.now.length,
  })

  /** GenOffice counts numbered captions again when it saves. */
  followSave(): void {
    const nodes = this.nodes()
    for (const [at, block] of this.now.entries()) {
      if (block.node !== nodes[at]) this.settled.add(block)
      block.node = nodes[at]!
    }
  }

  /** Saving takes away the marks that a tracked move leaves behind when it is settled. */
  dropWhat(isGone: (xml: string) => boolean): void {
    const gone = this.now.filter(({ firstXml }) => firstXml !== undefined && isGone(firstXml))
    const { state, view } = this.doc.editor
    const { tr } = state
    let at = state.doc.content.size
    for (const block of this.now.toReversed()) {
      at -= block.node.nodeSize
      if (!gone.includes(block)) continue
      tr.delete(at, at + block.node.nodeSize)
      block.lossOrdered = 'anything'
      block.removedBy = this.lastSettledBy
    }
    if (!gone.length) return
    view.dispatch(tr)
    this.now = this.now.filter((block) => !gone.includes(block))
  }

  editsOf = (block: Block): number[] => [
    ...new Set(this.touched.filter((each) => each.block === block).map(({ edit }) => edit)),
  ]
  blocksOf = (edit: number): Block[] => [
    ...new Set(
      this.touched.flatMap(({ edit: by, block }) => (by === edit && block ? [block] : [])),
    ),
  ]
  touchedBy = (edit: number) => this.touched.some((each) => each.edit === edit)

  hasChanged = ({ node, firstNode }: Block): boolean =>
    !firstNode || !isSameContent(node, firstNode)

  isTouched = (block: Block): boolean =>
    this.touched.some((each) => each.block === block || each.sectionEnd === block) ||
    this.settled.has(block)

  private sectionNow = (inFile: number) =>
    this.sectionsNow.ends.indexOf(this.endsInFile.at(inFile)!)

  newSections = (): number[] =>
    this.sectionsNow.ends.flatMap((end, now) => (this.endsInFile.includes(end) ? [] : [now]))

  headersAsked = (): { edit: number; header: HeaderOf; section: number; goesOnIn: number }[] =>
    this.touched.flatMap(({ edit, header }) =>
      header
        ? [
            {
              edit,
              header,
              section: this.sections.now.indexOf(header.section),
              goesOnIn: this.sectionNow(header.sectionInFile),
            },
          ]
        : [],
    )

  sectionsStillInFile = (): [number, number][] =>
    this.endsInFile
      .map((_, index): [number, number] => [index, this.sectionNow(index)])
      .filter(([, now]) => now >= 0)

  leftBehind = (): { what: string; by: number; place: Place }[] => [
    ...[...this.comments.ever, ...this.notes.ever].flatMap(({ part, id, leftBehindBy: by }) =>
      by === undefined
        ? []
        : [{ what: `the place of ${part} ${id} in the text`, by, place: { part, id } }],
    ),
    ...this.sections.first.flatMap(({ removedBy: by }, section) =>
      by === undefined ? [] : [{ what: `the end of section ${section}`, by, place: { section } }],
    ),
  ]
  hasWrittenIn = (edit: number, part: string) =>
    this.touched.some(({ edit: by, kept }) => by === edit && kept?.part === part) ||
    this.partsWritten.some((each) => each.edit === edit && each.part === part)

  replacedTogether = (): Block[][] =>
    [...Map.groupBy(this.first, togetherWith).values()].map((blocks) =>
      blocks.sort((one, other) => Number(!!one.joinedTo) - Number(!!other.joinedTo)),
    )

  keptGone = (): { part: string; id: string; by: number }[] =>
    [...this.comments.ever, ...this.notes.ever].flatMap(({ part, id, isInFile, removedBy: by }) =>
      isInFile && by !== undefined ? [{ part, id, by }] : [],
    )
}

const sectionPlace = (at: number): DocumentPlace | null => (at < 0 ? null : { section: at })
