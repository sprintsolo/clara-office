import { randomUUID } from 'node:crypto'
import {
  ensureCreationId,
  getSections,
  getSlideComments,
  getSlideAnimations,
  listSlideLayouts,
  groupChildSlices,
  patchedElementXml,
  type OpenedPptx,
  type PassthroughElement,
  type Slide,
  type SlideComment,
  type SlideElement,
  type TableElement,
} from '@genoffice/pptx-engine'
import {
  elementDurableId,
  slideDurableId,
  type EditParagraph,
  type Op,
  type OpRecord,
} from '@genoffice/pptx-ops'
import { openEmptyCells } from '../../../../packages/pptx-engine/src/table-edit'
import { splitTableCellsXml } from '../../../../packages/pptx-engine/src/table-split'
import { resolveTarget } from '../../../../packages/pptx-engine/src/zip'
import type { Change, Edit, PartPlace, SlidePlace } from '../contract'
import { WrongPlace, type NameOf } from '../editing'
import { withPlaces, type FoundPlace } from '../fields'
import {
  copyOfLine,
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
import { withoutLost } from '../holdings'
import { written } from '../rules'
import { commentKey, commentsOf, holdingsOf, type Holdings } from './check'
import { chartOf, leftOut, type Chart } from './charts'
import type { EditRule } from './edits'

type Axis = 'rows' | 'cols'

export type TrackedElement = {
  shapeId: string
  xml: string
  first?: { id: string; group?: TrackedElement }
  names: ReadonlySet<string>
  group?: TrackedElement
  holder?: TrackedElement
  copyOf?: TrackedElement
  groupedBy?: number
  removedBy?: number
  replacedBy?: readonly TrackedElement[]
  lossOrdered?: true
  holds: Holdings
  table?: Record<Axis, Line>
  items?: {
    first: ReadonlyMap<string, string>
    now: readonly string[]
    removedBy: Map<string, number>
  }
}
type CommentNumber = { authorId: number; idx: number }
export type TrackedSlide = {
  path: string
  first?: { index: number; id: string }
  appended?: { edit: number; index: number; id: string }
  commentsNow?: ReadonlyMap<string, CommentNumber>
  removedBy?: number
  lossOrdered?: true
  backgroundOrdered?: true
  notesDeletedBy?: number
  holds: Holdings
  elements: TrackedElement[]
  xml: string
  rest: string
  timeline: Line
  effects: string[]
  comments: ReadonlySet<string>
  commentsDeleted: Map<string, number>
}

type Named =
  | { is: 'slide'; slide: TrackedSlide }
  | { is: 'element'; slide: TrackedSlide; element: TrackedElement }
  | { is: 'line'; element: TrackedElement; axis: Axis; entry: Entry }
  | { is: 'animation'; slide: TrackedSlide; entry: Entry }
  | { is: 'item'; element: TrackedElement; id: string }
  | { is: 'section'; id: string }
  | { is: 'comment'; slide: TrackedSlide; authorId: number; idx: number }
  | { is: 'document'; slides: readonly TrackedSlide[] }

type Touched = {
  edit: number
  slide?: TrackedSlide
  element?: TrackedElement
  row?: Entry
  col?: Entry
  part?: string
}

type Running = {
  pointedAt: Map<string, TrackedElement>
  targetSlide?: TrackedSlide
  target?: TrackedElement
  cells: Pick<Touched, 'row' | 'col'>[]
  made: Named[]
  unseen?: TrackedElement
  chart?: Chart
  held?: Holdings
  second?: OpenedPptx
}
const nothingYet = (): Running => ({ pointedAt: new Map(), cells: [], made: [] })

export type CutLink = { from: TrackedSlide; id: string; to: TrackedSlide }

const EFFECT_GROUPS: Record<string, string> = {
  groupId: 'sourceId',
  triggerGroupId: 'triggerId',
}
const WITH_LAYOUT = new Set(['addSlideWithLayout', 'setSlideLayout'])
const SLIDE = /^ppt\/slides\/slide[^/]*\.xml$/
const PARTS_WITH_PLACES =
  /^ppt\/slides\/slide[^/]*\.xml$|(?:^|\/)_rels\/|^\[Content_Types\]\.xml$|\/$/

/** A copy has the comments of its slide in the same order, under numbers of its own. */
const commentsBeside = (theirs: readonly SlideComment[], ours: readonly SlideComment[]) =>
  new Map(
    theirs.flatMap((comment, index) => {
      const own = ours[index]
      return own ? [[commentKey(comment), { authorId: own.authorId, idx: own.idx }] as const] : []
    }),
  )
const axisOf = (kind: unknown): Axis => (String(kind).endsWith('row') ? 'rows' : 'cols')

const sameBytes = (a?: Uint8Array, b?: Uint8Array) =>
  a === b || (!!a && !!b && Buffer.compare(a, b) === 0)
/**
 * GenOffice gives a new field another id each time it writes the slide, and makes new text a field
 * when it stands where one was.
 */
function settleText({ op, paragraphs }: Op): void {
  for (const { runs } of (paragraphs as EditParagraph[] | undefined) ?? [])
    for (const run of runs) {
      if (run.field) run.fieldId ??= `{${randomUUID().toUpperCase()}}`
      else if (run.srcRun === undefined && op !== 'addElement') run.field = null
    }
}

type Cell = { row: number; col: number }
type Split = Cell & { cols?: number; rows?: number; cells?: Cell[] }

type Found = { shapeId: string; xml: string; group?: Found; holder?: Found }

function membersIn(holder: Found): Found[] {
  const found: Found[] = []
  let rest = ''
  let from = 0
  for (const { nvId = '', xml, start, end } of groupChildSlices(holder.xml)) {
    rest += holder.xml.slice(from, start)
    from = end
    const member: Found = { shapeId: nvId, xml, group: holder.group ?? holder, holder }
    found.push(member, ...(isGroup(xml) ? membersIn(member) : []))
  }
  holder.xml = rest + holder.xml.slice(from)
  return found
}
const isInside = (element: TrackedElement, holders: ReadonlySet<TrackedElement>): boolean =>
  holders.has(element) || (!!element.holder && isInside(element.holder, holders))
const isGroup = (xml: string) => xml.startsWith('<p:grpSp')

type Written = { xml: string; found: Found[]; rest: string }

function writtenSlide({ bodyPrefix, elements, bodySuffix }: Slide): Written {
  let xml = bodyPrefix
  let rest = bodyPrefix
  const found: Found[] = []
  for (const element of elements) {
    const own = patchedElementXml(element)
    const { gapAfter = '' } = element.anchor
    const object: Found = { shapeId: shapeIdIn(own), xml: own }
    found.push(object, ...(isGroup(own) ? membersIn(object) : []))
    xml += own + gapAfter
    rest += gapAfter
  }
  return { xml: xml + bodySuffix, found, rest: rest + bodySuffix }
}

type Pairable = { shapeId: string; xml: string; group?: object }
const SAMENESS: ((a: Pairable, b: Pairable) => boolean)[] = [
  (a, b) => a.xml === b.xml && !a.group === !b.group,
  (a, b) => a.xml === b.xml,
  (a, b) => idIn(a) === idIn(b) && !a.group === !b.group,
  () => true,
]

function pairs<A extends Pairable, B extends Pairable>(
  before: readonly A[],
  after: readonly B[],
): { both: [A, B][]; gone: A[]; added: B[] } {
  const waiting = new Map<string, B[]>()
  for (const each of after) waiting.set(each.shapeId, [...(waiting.get(each.shapeId) ?? []), each])
  const found = new Map<A, B>()
  for (const same of SAMENESS)
    for (const each of before) {
      const left = found.has(each) ? [] : (waiting.get(each.shapeId) ?? [])
      const at = left.findIndex((other) => same(each, other))
      if (at >= 0) found.set(each, left.splice(at, 1)[0]!)
    }
  return {
    both: before.flatMap((each): [A, B][] => (found.has(each) ? [[each, found.get(each)!]] : [])),
    gone: before.filter((each) => !found.has(each)),
    added: [...waiting.values()].flat(),
  }
}

const memberById = (element: SlideElement, shapeId: string): SlideElement | undefined => {
  if (element.type !== 'group') return
  for (const child of element.children) {
    const found =
      String((child as { nvId?: unknown }).nvId) === shapeId ? child : memberById(child, shapeId)
    if (found) return found
  }
}
const shapeIdIn = (xml: string) => /<p:cNvPr\b[^>]*\bid="([^"]+)"/.exec(xml)?.[1] ?? ''
const shapeIdOf = (element: SlideElement) => shapeIdIn(element.anchor.originalXml)

/** PowerPoint shows what stands before the fallback, so a change of the fallback alone is not seen. */
const shown = (xml: string) =>
  xml.startsWith('<mc:AlternateContent')
    ? xml
        .replace(/<mc:Fallback\b[\s\S]*<\/mc:Fallback>/, '')
        .replace(/<a:ext uri="\{FF2B5EF4-[\s\S]*?<\/a:ext>/g, '')
        .replace('<a:extLst></a:extLst>', '')
        .replace(/(<p:cNvPr\b[^>]*)><\/p:cNvPr>/g, '$1/>')
    : xml

type ItemTree = readonly { children?: unknown[] }[]
function itemPaths(items: ItemTree, ids: readonly string[]): Map<string, number[]> {
  const paths = new Map<string, number[]>()
  const left = [...ids]
  const walk = (list: ItemTree, path: number[]) =>
    list.forEach((item, index) => {
      const own = [...path, index]
      const id = left.shift()
      if (id !== undefined) paths.set(id, own)
      walk((item.children ?? []) as ItemTree, own)
    })
  walk(items, [])
  return paths
}

export class Places {
  readonly first: readonly TrackedSlide[]
  now: TrackedSlide[]
  private readonly names = new Names<Named>()
  private readonly touched: Touched[] = []
  private readonly firstSections: readonly string[]
  private sections: readonly string[]
  private readonly sectionsRemoved = new Map<string, number>()
  private readonly firstLayouts: ReturnType<typeof listSlideLayouts>
  private readonly firstParts: ReadonlyMap<string, Uint8Array>
  private parts: Map<string, Uint8Array>
  private size: string
  private running = nothingYet()
  readonly cutLinks: CutLink[] = []

  constructor(
    private readonly opened: OpenedPptx,
    readonly nameOf: NameOf,
  ) {
    this.now = opened.deck.slides.map((slide, index) =>
      this.track(slide, { index, id: slideDurableId(slide) }),
    )
    this.first = [...this.now]
    this.firstSections = this.sections = getSections(opened).map(({ id }) => id)
    this.firstParts = this.parts = new Map(opened.archive.entries)
    this.size = written(opened.deck.size)
    this.firstLayouts = listSlideLayouts(opened.archive)
  }

  private layoutCalled(name: string): string {
    const wanted = name.trim().toLowerCase()
    const [layout, another] = this.firstLayouts.filter((each) => each.name.toLowerCase() === wanted)
    return layout && !another ? layout.path : name
  }

  private track(
    slide: Slide,
    first?: TrackedSlide['first'],
    appended?: TrackedSlide['appended'],
  ): TrackedSlide {
    const { xml, found, rest } = writtenSlide(slide)
    const given = first ?? appended
    const tracked: TrackedSlide = {
      path: slide.path,
      ...(first && { first }),
      ...(appended && {
        appended,
        commentsNow: commentsBeside(
          getSlideComments(
            this.running.second!.archive,
            this.running.second!.deck.slides[appended.index]!.path,
          ),
          getSlideComments(this.opened.archive, slide.path),
        ),
      }),
      elements: [],
      xml,
      rest,
      holds: given ? holdingsOf(this.opened, slide.path, rest) : {},
      effects: getSlideAnimations(slide).map(written),
      timeline: line(0),
      comments: new Set(commentsOf(this.opened, slide.path).keys()),
      commentsDeleted: new Map(),
    }
    tracked.timeline = line(tracked.effects.length)
    const groups = new Map<Found, TrackedElement>()
    for (const each of found) {
      const element = this.trackElement(each, each.group && groups.get(each.group))
      element.holder = each.holder && groups.get(each.holder)
      element.first = { id: placeId(element), ...(element.group && { group: element.group }) }
      if (given) element.holds = holdingsOf(this.opened, slide.path, each.xml)
      groups.set(each, element)
      tracked.elements.push(element)
    }
    this.readInside(slide, tracked)
    return tracked
  }

  private trackElement({ shapeId, xml }: Found, group?: TrackedElement): TrackedElement {
    const names = [idIn({ shapeId, xml }), shapeId && `e_${shapeId}`].filter(
      (name): name is string => !!name,
    )
    return { shapeId, xml, names: new Set(names), holds: {}, ...(group && { group }) }
  }

  private readInside(slide: Slide, tracked: TrackedSlide): void {
    for (const element of slide.elements) {
      if (element.type !== 'table' && element.type !== 'passthrough') continue
      const own = this.live(tracked).find(
        (each) => !each.group && each.shapeId === shapeIdOf(element),
      )
      if (!own) continue
      if (element.type === 'table')
        own.table ??= { rows: line(element.rows.length), cols: line(element.colWidths.length) }
      else if (element.diagram) {
        const { ids = [], items } = element.diagram
        const paths = [...itemPaths(items, ids)].map(([id, path]) => [written(path), id] as const)
        own.items ??= { first: new Map(paths), now: ids, removedBy: new Map() }
      }
    }
  }

  private live = (slide: TrackedSlide) =>
    slide.elements.filter(({ removedBy }) => removedBy === undefined);

  *resolve(edit: Edit, rule: EditRule, index: number): Generator<Op> {
    this.running = nothingYet()
    const target = (edit.target ?? {}) as Record<string, unknown>
    const slideRef = target.slide ?? edit.slideIndex
    this.running.targetSlide = slideRef === undefined ? undefined : this.slide(slideRef, index)
    this.running.target =
      this.running.targetSlide && target.el !== undefined
        ? this.element(this.running.targetSlide, target.el, edit.group, index)
        : undefined
    if (rule.deletes?.(edit)) this.running.held = this.heldNow()
    const { as: _name, ...fields } = edit
    const op = withPlaces(rule.shape, fields, (found) => this.replace(found, edit, index)) as Op
    settleText(op)
    if (WITH_LAYOUT.has(op.op) && typeof op.layout === 'string')
      op.layout = this.layoutCalled(op.layout)
    if (edit.group !== undefined && op.group === undefined) this.settleOutOfGroup(op)
    if (op.op === 'formatPicture' && op.group !== undefined) {
      const { target, group, ...rest } = op
      yield {
        ...rest,
        target: { slide: target!.slide },
        targets: [{ el: target!.el, group }],
      } as Op
      return
    }
    if (this.running.target?.table && edit.op === 'tableStructure') {
      yield* this.eachLine(op, edit, this.running.target.table, index)
      return
    }
    if (edit.op === 'deleteElement' && edit.els && !op.group) {
      for (const el of edit.els as unknown[]) {
        const element = this.element(this.running.targetSlide!, el, edit.group, index)
        const { els: _els, ...one } = op
        const id = this.idNow(this.running.targetSlide!, element)
        yield { ...one, target: { ...op.target, el: id } } as Op
      }
      return
    }
    if (edit.op === 'setChart') this.running.chart = this.chartNow()
    if (this.running.target && !this.running.target.group) {
      const model = this.modelOf(this.running.targetSlide!, this.running.target)
      if (model) ensureCreationId(model)
      this.readXml(this.running.targetSlide!)
    }
    yield op
  }

  private settleOutOfGroup(op: Op): void {
    if (op.op !== 'setTransform') return
    if (op.box !== undefined)
      throw new WrongPlace(
        'The group is gone, and "box" of a member counts in the lengths of its group. Pass "absBox", or put this edit before the one that took the group away.',
      )
    op.box = op.absBox
    delete op.absBox
  }

  private heldNow = (): Holdings | undefined =>
    this.running.target &&
    holdingsOf(this.opened, this.running.targetSlide!.path, this.running.target.xml)

  private replace(found: FoundPlace, edit: Edit, index: number) {
    const { shape, key, value, beside } = found
    const slide = this.running.targetSlide
    switch (shape.place!) {
      case 'slide':
        return this.positionOf(this.slide(value, index))
      case 'slideNumber':
        return this.positionOf(this.slide(typeof value === 'number' ? value - 1 : value, index)) + 1
      case 'element': {
        if (!slide) throw new WrongPlace(`"${key}" needs the slide that the element is on.`)
        const group = shape.group ? beside[shape.group] : edit.group
        const element = this.element(slide, value, group, index)
        const id = this.idNow(slide, element)
        this.running.pointedAt.set(id, element)
        return id
      }
      case 'group': {
        if (!slide) throw new WrongPlace(`"${key}" needs the slide that the group is on.`)
        const target = (edit.target ?? {}) as Record<string, unknown>
        const own = EFFECT_GROUPS[key] ? beside[EFFECT_GROUPS[key]] : (beside.el ?? target.el)
        const members = Array.isArray(edit.els) ? (edit.els as unknown[]) : own ? [own] : []
        const [holder, another] = members.length
          ? new Set(members.map((each) => this.element(slide, each, value, index).group))
          : [this.element(slide, value, undefined, index)]
        if (another)
          throw new WrongPlace('The members are not in one group any more. Use an edit for each.')
        return holder && this.idNow(slide, holder)
      }
      case 'row':
        return this.cellPart(edit, 'rows', key, value, beside, index)
      case 'column':
        return this.cellPart(edit, 'cols', key, value, beside, index)
      case 'line':
        return this.lineNow(axisOf(edit.kind), value, index)
      case 'animation':
        return this.animationNow(value, index)
      case 'item':
        return this.itemNow(key, value, index)
      case 'section':
        return this.section(value, index)
      case 'comment':
        return this.commentNow(key as 'authorId' | 'idx', value, beside, index)
    }
  }

  private slide(value: unknown, index: number): TrackedSlide {
    const slide = this.slideInAppended(value) ?? this.names.find(value, 'slide')?.slide
    return this.stillThere(slide ?? slideCalled(value, this.first), index)
  }

  private slideInAppended(value: unknown): TrackedSlide | undefined {
    const name = createdName(value)
    const { slide } = (value ?? {}) as { slide?: unknown }
    if (name === undefined || (slide === undefined && this.names.kindOf(name) !== 'document'))
      return
    const document = this.names.find(value, 'document')!
    if (slide === undefined)
      throw new WrongPlace(
        `${written(name)} names a whole file: pass the slide of it as well, as {"created": ${written(name)}, "slide": 0}.`,
      )
    return slideCalled(slide, document.slides)
  }

  private stillThere(slide: TrackedSlide, index: number): TrackedSlide {
    if (slide.removedBy !== undefined) throw takenAway(this.nameOf, index, slide.removedBy)
    return slide
  }

  private namedOn(slide: TrackedSlide, value: unknown): TrackedElement | undefined {
    const named = this.names.find(value, 'element')?.element
    if (!named) return
    const isIt = (each: TrackedElement): boolean =>
      each === named || (!!each.copyOf && isIt(each.copyOf))
    const found = slide.elements.find(isIt)
    if (!found)
      throw new WrongPlace(`What ${written(createdName(value))} names is not on this slide.`)
    return found
  }

  private element(
    slide: TrackedSlide,
    value: unknown,
    group: unknown,
    index: number,
  ): TrackedElement {
    const inNamedGroup = this.namedOn(slide, group)
    const made = this.namedOn(slide, value)
    const known = slide.elements.filter(({ first }) => first)
    const called = made ? [made] : known.filter(({ names }) => names.has(value as string))
    const found = called.filter((each) =>
      made || inNamedGroup
        ? true
        : group === undefined
          ? !each.first!.group
          : each.first!.group?.names.has(group as string),
    )
    if (!found.length && group === undefined)
      found.push(...called.filter((each) => !each.group && each.removedBy === undefined))
    const [element, another] = found
    if (!element) {
      const [elsewhere] = called
      if (elsewhere?.first?.group && group === undefined)
        throw new WrongPlace(
          `${written(value)} is in the group ${written(elsewhere.first.group.first!.id)}: pass it as "group".`,
        )
      const ids = known
        .filter((each) => (group === undefined ? !each.first!.group : each.first!.group))
        .map(({ first }) => first!.id)
      throw new WrongPlace(
        `The slide has no element ${written(value)}${group === undefined ? '' : ` in the group ${written(group)}`}. It has ${ids.join(', ') || 'none'}.`,
      )
    }
    if (another)
      throw new WrongPlace(
        `${found.length} elements of the slide have the id ${written(value)}, so it does not say which is meant.`,
      )
    if (element.removedBy !== undefined) throw takenAway(this.nameOf, index, element.removedBy)
    const holder = element.group
    const twins = this.live(slide).filter(
      (each) => each.group === holder && each.shapeId === element.shapeId,
    )
    if (holder && twins.length > 1)
      throw new WrongPlace(
        `${twins.length} elements of the group have the id ${element.shapeId}, and GenOffice cannot tell them apart.`,
      )
    const by = element.groupedBy
    if (holder && holder !== inNamedGroup && (made || by !== undefined)) {
      if (by === undefined)
        throw new WrongPlace(`${written(value)} is in a group: pass its name as "group".`)
      throw takenAway(
        this.nameOf,
        index,
        by,
        'put into a group',
        ` Change the order: put ${this.nameOf(index)} before ${this.nameOf(by)}.`,
      )
    }
    if (inNamedGroup && holder !== inNamedGroup)
      throw new WrongPlace(`${written(value)} is not in the group ${written(createdName(group))}.`)
    return element
  }

  private positionOf = (slide: TrackedSlide) => this.now.indexOf(slide)

  private modelOf(slide: TrackedSlide, element: TrackedElement): SlideElement | undefined {
    const model = this.opened.deck.slides[this.positionOf(slide)]
    if (element.group) {
      const holder = this.modelOf(slide, element.group)
      return holder && memberById(holder, element.shapeId)
    }
    const [only, ...others] = (model?.elements ?? []).filter(
      (each) => shapeIdOf(each) === element.shapeId,
    )
    return others.length
      ? [only!, ...others].find((each) => patchedElementXml(each) === element.xml)
      : only
  }

  private idNow = (slide: TrackedSlide, element: TrackedElement) =>
    this.modelOf(slide, element)?.id ?? `e_${element.shapeId}`

  private lineNow(axis: Axis, value: unknown, index: number): number {
    const own = this.running.target
    if (!own?.table) throw new WrongPlace('The element is not a table.')
    const made = this.names.find(value, 'line')
    if (made && (made.element !== own || made.axis !== axis))
      throw new WrongPlace(`${written(createdName(value))} is not in the ${axis} of this table.`)
    return entryNow(own.table[axis], value, made?.entry, axis.slice(0, -1), index, this.nameOf)
  }

  private cellPart(
    edit: Edit,
    axis: Axis,
    key: string,
    value: unknown,
    beside: Record<string, unknown>,
    index: number,
  ): number {
    const at = this.lineNow(axis, value, index)
    const { rows, cols } = this.running.target!.table!
    if (
      key === (edit.kind === 'merge-right' ? 'col' : 'row') &&
      /^merge-(?:right|down)$/.test(`${edit.kind}`)
    )
      this.assertNextIsNext(axis, beside, index)
    if (key === 'row' && beside.col !== undefined) {
      const col = this.lineNow('cols', beside.col, index)
      const model = this.modelOf(this.running.targetSlide!, this.running.target!) as TableElement
      if (edit.op !== 'tableMerge' && model.rows[at]?.[col]?.merged)
        throw new WrongPlace(
          `The cell in row ${written(value)}, column ${written(beside.col)} is covered by a cell that is merged over it.`,
        )
      this.running.cells.push({ row: rows.now[at], col: cols.now[col] })
    }
    if (key === 'row' && beside.col === undefined) this.running.cells.push({ row: rows.now[at] })
    if (key === 'col' && beside.row === undefined) this.running.cells.push({ col: cols.now[at] })
    return at
  }

  private assertNextIsNext(axis: Axis, { row, col }: Record<string, unknown>, index: number): void {
    const { rows, cols } = this.running.target!.table!
    const model = this.modelOf(this.running.targetSlide!, this.running.target!) as TableElement
    const [atRow, atCol] = [this.lineNow('rows', row, index), this.lineNow('cols', col, index)]
    const cell = model.rows[atRow]?.[atCol]
    const last = axis === 'cols' ? atCol + (cell?.gridSpan ?? 1) : atRow + (cell?.rowSpan ?? 1)
    const { first, now } = axis === 'cols' ? cols : rows
    const known = first.indexOf(now[last - 1]!)
    const next = known < 0 ? undefined : first[known + 1]
    if (!next || next === now[last]) return
    if (next.removedBy !== undefined) throw takenAway(this.nameOf, index, next.removedBy)
    throw new WrongPlace(
      'Another cell stands between this one and the next one of your file. Use "merge-range", which takes both ends.',
    )
  }

  private animationNow(value: unknown, index: number): number {
    const slide = this.running.targetSlide
    if (!slide) throw new WrongPlace('An animation needs the slide that it is on.')
    const made = this.names.find(value, 'animation')
    if (made && made.slide !== slide)
      throw new WrongPlace(`${written(createdName(value))} is not on this slide.`)
    return entryNow(slide.timeline, value, made?.entry, 'animation', index, this.nameOf)
  }

  private itemNow(key: string, value: unknown, index: number): unknown {
    const own = this.running.target
    if (!own?.items) throw new WrongPlace('The element is not a diagram whose items can be read.')
    const { diagram } = this.modelOf(this.running.targetSlide!, own) as PassthroughElement
    const made = this.names.find(value, 'item')
    if (made && made.element !== own)
      throw new WrongPlace(`${written(createdName(value))} is not in this diagram.`)
    const id = made?.id ?? (Array.isArray(value) ? own.items.first.get(written(value)) : value)
    if (typeof id !== 'string' || (!made && ![...own.items.first.values()].includes(id)))
      throw new WrongPlace(`The diagram has no item ${written(value)}.`)
    const by = own.items.removedBy.get(id)
    if (by !== undefined) throw takenAway(this.nameOf, index, by)
    return key === 'id' ? id : itemPaths(diagram!.items, diagram!.ids ?? []).get(id)
  }

  private commentNow(
    key: 'authorId' | 'idx',
    value: unknown,
    beside: Record<string, unknown>,
    index: number,
  ): unknown {
    const slide = this.running.targetSlide!
    const made = this.names.find(value, 'comment')
    if (made && made.slide !== slide)
      throw new WrongPlace(`${written(createdName(value))} is not on this slide.`)
    const given = commentKey({ ...beside, [key]: value })
    const asGiven = { ...beside, [key]: value } as CommentNumber
    const now = made ?? (slide.commentsNow ? slide.commentsNow.get(given) : asGiven)
    if (key === 'idx') {
      const comment = now && commentKey(now)
      if (!comment || (!made && !slide.comments.has(comment)))
        throw new WrongPlace(
          `The slide has no comment with the author ${written(beside.authorId)} and the number ${written(value)}.`,
        )
      const by = slide.commentsDeleted.get(comment)
      if (by !== undefined) throw takenAway(this.nameOf, index, by)
    }
    return now ? now[key] : value
  }

  private section(value: unknown, index: number): string {
    const id = this.names.find(value, 'section')?.id ?? value
    if (
      typeof id !== 'string' ||
      (createdName(value) === undefined && !this.firstSections.includes(id))
    )
      throw new WrongPlace(`The file has no section ${written(value)}.`)
    const by = this.sectionsRemoved.get(id)
    if (by !== undefined) throw takenAway(this.nameOf, index, by)
    return id
  }

  private *eachLine(op: Op, edit: Edit, table: Record<Axis, Line>, index: number): Generator<Op> {
    const count = (edit.count as number | undefined) ?? 1
    const axis = axisOf(edit.kind)
    const from = table[axis].first.indexOf(table[axis].now[op.index as number]!)
    if (count === 1 || !String(edit.kind).startsWith('delete')) {
      yield op
      return
    }
    if (from < 0)
      throw new WrongPlace(
        `"count" goes on in the ${axis} of your file, and ${written(edit.index)} is new. Delete it with an edit of its own.`,
      )
    const places = Array.from({ length: count }, (_, step) => from + step)
    for (const place of places) this.lineNow(axis, place, index)
    for (const place of places) {
      const el = this.idNow(this.running.targetSlide!, this.running.target!)
      yield {
        ...op,
        target: { ...op.target, el },
        index: this.lineNow(axis, place, index),
        count: 1,
      } as Op
    }
  }

  follow(
    op: Op,
    record: OpRecord,
    rule: EditRule,
    edit: Edit,
    index: number,
    second?: OpenedPptx,
  ): string | undefined {
    this.running.second = second
    const before = this.touched.length
    const xmlBefore = this.running.target?.xml ?? ''
    this.followSlides(op, index)
    if (op.op === 'addComment')
      this.running.made.push({
        is: 'comment',
        slide: this.running.targetSlide!,
        ...(record.after as { authorId: number; idx: number }),
      })
    const replaced = (
      op.op === 'mergeShapes'
        ? []
        : ((record.before as { removed?: string[] } | undefined)?.removed ?? [])
    ).flatMap((id) => this.running.pointedAt.get(id) ?? [])
    let changed = this.touched.length > before
    for (const slide of rule.on === 'deck' || !this.running.targetSlide
      ? this.now
      : [this.running.targetSlide])
      if (slide.removedBy === undefined && this.followSlide(slide, op, record, replaced, index))
        changed = true
    if (this.running.target?.items && this.running.target.removedBy === undefined)
      this.followItems(index)
    if (op.op === 'tableStructure') this.followLines(op, index)
    if (op.op === 'tableMerge') this.followSplit(op, xmlBefore)
    this.followSections(op, index)
    if (this.followParts(index)) changed = true
    if (!changed)
      return `${op.op} changed nothing in the file. It is as the edit asks already, or GenOffice passed over a value.`
    const { flipped, targets } = (record.after ?? {}) as { flipped?: number; targets?: unknown[] }
    const [asked, done] =
      op.op === 'flipElements'
        ? [(op.els as unknown[]).length, flipped]
        : op.op === 'formatPicture'
          ? [(op.targets as unknown[] | undefined)?.length ?? 1, targets?.length]
          : []
    if (asked !== done)
      return `${op.op} changed ${done} of ${asked} elements. GenOffice passed over the others: they are of another kind, or look that way already.`
    if (this.running.unseen)
      return `${op.op} changed only what older programs show of this element. PowerPoint shows another version of it, which GenOffice does not edit.`
    const chart = this.running.chart && this.chartNow()
    const left = chart && leftOut(this.running.chart!, chart, 'kind' in (edit.patch as object))
    if (left)
      return `The chart has ${left}, which GenOffice leaves out when it writes the chart again.`
    const own = { edit: index, slide: this.running.targetSlide, element: this.running.target }
    if (this.running.cells.length)
      this.touched.push(...this.running.cells.map((cell) => ({ ...own, ...cell })))
    else if (this.running.target) this.touched.push(own)
    else if (this.running.targetSlide && !this.touched.slice(before).some(({ slide }) => slide))
      this.touched.push(own)
    if (rule.deletes?.(edit)) this.noteOrderedLoss(op, index)
  }

  private noteOrderedLoss(op: Op, index: number): void {
    const slide = this.running.targetSlide!
    if (op.op === 'deleteSlide') slide.lossOrdered = true
    if (op.op === 'setBackground') slide.backgroundOrdered = true
    if (op.op === 'setNotes') slide.notesDeletedBy = index
    if (op.op === 'deleteComment')
      slide.commentsDeleted.set(commentKey(op as Record<string, unknown>), index)
    const { target, held } = this.running
    if (target && held && target.removedBy === undefined) {
      this.running.held = this.heldNow()!
      target.holds = withoutLost(target.holds, held, this.running.held)
    }
    const pointedAt = new Set(this.running.pointedAt.values())
    for (const element of slide.elements)
      if (element.removedBy === index && (/Narration$/.test(op.op) || isInside(element, pointedAt)))
        element.lossOrdered = true
  }

  private areSlidesAsTheyWere = () =>
    this.opened.deck.slides.map(({ path }) => path).join() ===
    this.now.map(({ path }) => path).join()

  /** GenOffice keeps the number of the slide that a link leads to, and does not count it again. */
  slidesWithMovedLinks(): number[] {
    const { deck, archive } = this.opened
    if (this.areSlidesAsTheyWere()) return []
    const isLinked = (path: string) =>
      [...archive.readRels(path).values()].some(({ type }) => type.endsWith('/slide'))
    return deck.slides.flatMap(({ path }, index) => (isLinked(path) ? [index] : []))
  }

  private followSlides(op: Op, index: number): void {
    if (this.areSlidesAsTheyWere()) return
    const byPath = new Map(this.now.map((slide) => [slide.path, slide]))
    const { second } = this.running
    const slidesOfSecond: TrackedSlide[] = []
    const next = this.opened.deck.slides.map((slide) => {
      const same = byPath.get(slide.path)
      if (same) return same
      const at = slidesOfSecond.length
      const appended = second && {
        edit: index,
        index: at,
        id: slideDurableId(second.deck.slides[at]!),
      }
      const added = this.track(slide, undefined, appended)
      if (second) slidesOfSecond.push(added)
      if (op.op === 'duplicateSlide') this.copyNames(this.running.targetSlide!, added)
      this.touched.push({ edit: index, slide: added })
      this.running.made.push({ is: 'slide', slide: added })
      return added
    })
    if (second) this.running.made.push({ is: 'document', slides: slidesOfSecond })
    for (const slide of this.now) {
      if (next.includes(slide)) continue
      slide.removedBy = index
      this.touched.push({ edit: index, slide })
      for (const from of next) this.cutLinks.push(...this.linksTo(slide, from))
    }
    if (op.op === 'moveSlide') this.touched.push({ edit: index, slide: this.running.targetSlide! })
    this.now = next
  }

  private linksTo(to: TrackedSlide, from: TrackedSlide): CutLink[] {
    const links = [...this.opened.archive.readRels(from.path).values()]
    return links
      .filter(({ target }) => resolveTarget(from.path, target) === to.path)
      .map(({ id }) => ({ from, id, to }))
  }

  private copyNames(from: TrackedSlide, to: TrackedSlide): void {
    const copies = new Map<TrackedElement, TrackedElement>()
    const { both, gone } = pairs(this.live(from), to.elements)
    for (const [source, copy] of both) copies.set(source, copy)
    const lost = [...gone, ...from.elements.filter(({ removedBy }) => removedBy !== undefined)]
    for (const source of lost) {
      const copy = { ...source }
      copies.set(source, copy)
      to.elements.push(copy)
    }
    for (const [source, copy] of copies) {
      const group = source.first?.group && copies.get(source.first.group)
      copy.first = source.first && { id: source.first.id, ...(group && { group }) }
      copy.names = source.names
      copy.copyOf = source
      copy.groupedBy = source.groupedBy
      copy.table = source.table && {
        rows: copyOfLine(source.table.rows),
        cols: copyOfLine(source.table.cols),
      }
      copy.items = source.items && { ...source.items, removedBy: new Map(source.items.removedBy) }
    }
    to.timeline = copyOfLine(from.timeline)
    to.commentsDeleted = new Map(from.commentsDeleted)
    const archive = this.opened.archive
    const beside = commentsBeside(
      getSlideComments(archive, from.path),
      getSlideComments(archive, to.path),
    )
    to.commentsNow = from.commentsNow
      ? new Map(
          [...from.commentsNow].flatMap(([given, now]) => {
            const own = beside.get(commentKey(now))
            return own ? [[given, own] as const] : []
          }),
        )
      : beside
    this.cutLinks.push(
      ...this.cutLinks.filter((link) => link.from === from).map((link) => ({ ...link, from: to })),
    )
  }

  private chartNow = () =>
    chartOf(this.opened, this.running.targetSlide!.path, this.running.target!.xml)

  private readXml(slide: TrackedSlide): void {
    const { xml, found, rest } = writtenSlide(this.opened.deck.slides[this.positionOf(slide)]!)
    Object.assign(slide, { xml, rest })
    for (const [element, { xml }] of pairs(this.live(slide), found).both) element.xml = xml
  }

  private followSlide(
    tracked: TrackedSlide,
    op: Op,
    record: OpRecord,
    replaced: readonly TrackedElement[],
    index: number,
  ): boolean {
    const slide = this.opened.deck.slides[this.positionOf(tracked)]!
    const { xml, found, rest } = writtenSlide(slide)
    if (xml === tracked.xml) return false
    const { both, gone, added } = pairs(
      this.live(tracked).filter((element) => !replaced.includes(element)),
      found,
    )
    const touch = (element: TrackedElement) =>
      this.touched.push({ edit: index, slide: tracked, element })
    const objects = new Map<Found, TrackedElement>(both.map(([element, each]) => [each, element]))
    for (const each of added) {
      const element = this.trackElement(each)
      objects.set(each, element)
      tracked.elements.push(element)
      touch(element)
      if (!each.group) this.running.made.push({ is: 'element', slide: tracked, element })
    }
    for (const element of replaced) element.replacedBy = added.map((each) => objects.get(each)!)
    for (const element of [...gone, ...replaced]) {
      element.removedBy = index
      touch(element)
    }
    for (const [each, element] of objects) {
      const group = each.group && objects.get(each.group)
      if (group && group !== element.group && op.op === 'groupElements') element.groupedBy = index
      if (group !== element.group || each.xml !== element.xml) touch(element)
      if (each.xml !== element.xml && shown(each.xml) === shown(element.xml))
        this.running.unseen = element
      element.group = group
      element.holder = each.holder && objects.get(each.holder)
      element.xml = each.xml
    }
    if (rest !== tracked.rest) this.touched.push({ edit: index, slide: tracked })
    Object.assign(tracked, { xml, rest })
    this.followTimeline(slide, tracked, op, record, index)
    this.readInside(slide, tracked)
    return true
  }

  private followTimeline(
    slide: Slide,
    tracked: TrackedSlide,
    op: Op,
    record: OpRecord,
    index: number,
  ): void {
    const effects = getSlideAnimations(slide).map(written)
    if (effects.join() === tracked.effects.join()) return
    const { timeline } = tracked
    const before = timeline.now
    if (op.op === 'reorderAnimation') {
      const [moved] = before.splice(op.seq as number, 1)
      before.splice(op.to as number, 0, moved!)
    } else if (op.op === 'addAnimation') {
      const entry: Entry = {}
      before.splice((record.after as { seq: number }).seq, 0, entry)
      this.running.made.push({ is: 'animation', slide: tracked, entry })
    } else if (op.op === 'removeAnimation' && op.seq !== undefined) {
      const [removed] = before.splice(op.seq as number, 1)
      removed!.removedBy = index
    } else {
      const next = effects.map((): Entry => ({}))
      const same = op.op === 'setAnimations' ? [] : longestCommon(tracked.effects, effects)
      for (const [from, to] of same) next[to] = before[from]!
      for (const entry of before) if (!next.includes(entry)) entry.removedBy = index
      for (const entry of next)
        if (!before.includes(entry))
          this.running.made.push({ is: 'animation', slide: tracked, entry })
      timeline.now = next
    }
    tracked.effects = effects
  }

  private followLines(op: Op, index: number): void {
    const element = this.running.target!
    const table = element.table!
    const axis = axisOf(op.kind)
    const count = (op.count as number | undefined) ?? 1
    const at = op.index as number
    const touch = (entries: Entry[]) => {
      for (const entry of entries)
        this.touched.push({
          edit: index,
          slide: this.running.targetSlide,
          element,
          [axis === 'rows' ? 'row' : 'col']: entry,
        })
    }
    if (String(op.kind).startsWith('delete')) touch(removeFrom(table[axis], at, count, index))
    else {
      const made = insertInto(table[axis], op.before ? at : at + 1, count)
      this.running.made.push(
        ...made.map((entry) => ({ is: 'line' as const, element, axis, entry })),
      )
      touch(made)
    }
  }

  private followSplit(op: Op, before: string): void {
    const { row, col, cols, rows, cells = [{ row, col }] } = op as Op & Split
    const table = this.running.target!.table!
    if (op.kind !== 'split' || (cols === undefined && rows === undefined)) return
    let mark = 0
    const marked = openEmptyCells(before).replace(
      /<a:(tr|gridCol)(?=[\s/>])/g,
      (tag) => `${tag} was="${mark++}"`,
    )
    const after = splitTableCellsXml(marked, cells, cols ?? 1, rows ?? 1)
    if (!after) return
    const lines = [...table.cols.now, ...table.rows.now]
    const where = (tag: string) =>
      [...after.matchAll(new RegExp(`<a:${tag}(?=[\\s/>])(?:[^>]*? was="(\\d+)")?`, 'g'))].map(
        ([, was]) => (was === undefined ? {} : lines[Number(was)]!),
      )
    table.cols.now = where('gridCol')
    table.rows.now = where('tr')
  }

  private followItems(index: number): void {
    const element = this.running.target!
    const { diagram } = this.modelOf(this.running.targetSlide!, element) as PassthroughElement
    const items = element.items!
    const ids = diagram?.ids ?? []
    for (const id of items.now) if (!ids.includes(id)) items.removedBy.set(id, index)
    for (const id of ids)
      if (!items.now.includes(id)) this.running.made.push({ is: 'item', element, id })
    items.now = ids
  }

  private followSections(op: Op, index: number): void {
    const sections = getSections(this.opened)
    const ids = sections.map(({ id }) => id)
    for (const id of this.sections) if (!ids.includes(id)) this.sectionsRemoved.set(id, index)
    for (const { id, slideIndices } of sections)
      if (!this.sections.includes(id) && slideIndices[0] === op.atSlideIndex)
        this.running.made.push({ is: 'section', id })
    this.sections = ids
  }

  private followParts(index: number): boolean {
    const { archive, deck } = this.opened
    const names = new Set([...this.parts.keys(), ...archive.entries.keys()])
    const changed = [...names].filter(
      (name) => !sameBytes(archive.entries.get(name), this.parts.get(name)),
    )
    const size = written(deck.size)
    const resized = size !== this.size
    if (!changed.some((name) => !SLIDE.test(name)) && !resized) {
      this.parts = new Map(archive.entries)
      return false
    }
    this.parts = new Map(archive.entries)
    this.size = size
    for (const part of changed)
      if (!PARTS_WITH_PLACES.test(part)) this.touched.push({ edit: index, part })
    return true
  }

  name = (name: string, { creates }: EditRule): void =>
    this.names.give(name, this.running.made, creates)

  changes = (): Change[] =>
    inOrder(
      this.touched.map((touched) => ({
        edit: touched.edit,
        before: this.before(touched),
        after: this.after(touched),
      })),
    )

  private before({ slide, element, row, col, part }: Touched): SlidePlace | PartPlace | null {
    if (part) return this.firstParts.has(part) ? { part } : null
    if (!slide?.first) return null
    const place: SlidePlace = { slide: slide.first.index }
    if (!element) return place
    if (!element.first) return null
    const at = lineOf(element.table, 'first', row, col)
    if (!at) return null
    const { id, group } = element.first
    return { ...place, el: id, ...(group && { group: group.first!.id }), ...at }
  }

  private after({ slide, element, row, col, part }: Touched): SlidePlace | PartPlace | null {
    if (part) return this.parts.has(part) ? { part } : null
    if (!slide || slide.removedBy !== undefined) return null
    const place: SlidePlace = { slide: this.positionOf(slide) }
    if (!element) return place
    if (element.removedBy !== undefined) return null
    const at = lineOf(element.table, 'now', row, col)
    if (!at) return null
    const { group } = element
    return { ...place, el: placeId(element), ...(group && { group: idIn(group) }), ...at }
  }

  meant(slide: TrackedSlide, element?: TrackedElement): SlidePlace[] {
    const place = this.before({ edit: 0, slide, element }) as SlidePlace | null
    return place ? [place] : []
  }

  called({ first, appended }: TrackedSlide): string | undefined {
    if (first) return `slide ${first.index}`
    return (
      appended && `slide ${appended.index} of the file that ${this.nameOf(appended.edit)} appends`
    )
  }

  editsOf(of: { slide?: TrackedSlide; element?: TrackedElement; part?: string }): number[] {
    const keys = Object.keys(of) as (keyof typeof of)[]
    const found = this.touched.filter((each) => keys.every((key) => each[key] === of[key]))
    return [...new Set(found.map(({ edit }) => edit))]
  }

  trackedOf(slide: TrackedSlide, element: SlideElement): TrackedElement | undefined {
    const shapeId = shapeIdOf(element)
    return this.live(slide).find((each) => !each.group && each.shapeId === shapeId)
  }

  read(slide: TrackedSlide, saved: Slide): { found: Map<TrackedElement, string>; rest: string } {
    const { found, rest } = writtenSlide(saved)
    const { both } = pairs(this.live(slide), found)
    return { found: new Map(both.map(([element, each]) => [element, each.xml])), rest }
  }
}

function slideCalled(value: unknown, slides: readonly TrackedSlide[]): TrackedSlide {
  const idOf = ({ first, appended }: TrackedSlide) => (first ?? appended)!
  const slide = slides.find((each) => idOf(each).index === value || idOf(each).id === value)
  if (slide) return slide
  const ids = slides.map((each) => idOf(each).id).join(', ')
  throw new WrongPlace(
    `The file has no slide ${written(value)}. It has ${slides.length}, from 0: ${ids}.`,
  )
}

const idIn = ({ xml, shapeId }: Pick<TrackedElement, 'xml' | 'shapeId'>) =>
  elementDurableId({ anchor: { originalXml: xml } } as SlideElement) ?? `e_${shapeId}`

/** Reading knows a member of a group by its number in the file only. */
const placeId = (element: TrackedElement) =>
  element.group ? `e_${element.shapeId}` : idIn(element)
