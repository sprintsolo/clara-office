import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { arrayAt, at, dictAt, freeName, itemsAt, name } from '../compose/objects'
import { LeftoverError, type Area } from './area'
import {
  contentOf,
  operationsIn,
  replaced,
  unpacked,
  usedIn,
  usedOnly,
  withContent,
  type Change,
  type Operation,
} from './content'
import {
  boxOf,
  isInside,
  linesOutside,
  longestBy,
  moved,
  pointsAlong,
  surfaceOutside,
  times,
  type Box,
  type Matrix,
  type Path,
} from './cut'
import { readAsPages } from './as-pages'
import { draw, OPERANDS_OF, written, type Draft } from './paths'
import type { Letter } from './reading'
import { dotsThatGo, onlySeenIn, pictureWithout, type Goes } from './pictures-behind'
import { meet } from './rects'

const AS_IT_IS: Matrix = [1, 0, 0, 1, 0, 0]
/** The thinnest line is one dot of the screen or the paper, whatever width it is given. */
const THINNEST = 1

type State = {
  matrix: Matrix
  width: number
  isDashed: boolean
  clip: Box
  fillPattern?: PDFStream
  strokePattern?: PDFStream
}
const EVERYTHING: Box = [-Infinity, -Infinity, Infinity, Infinity]
const START: State = { matrix: AS_IT_IS, width: 1, isDashed: false, clip: EVERYTHING }
const CORNERS = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 1],
] as const
const DOTS_OF_A_SMALL_PICTURE = [32, 32] as const
const FILLS = new Set(['g', 'rg', 'k', 'cs', 'sc', 'scn'])
const LINES = new Set(['G', 'RG', 'K', 'CS', 'SC', 'SCN'])

type Painting = { fill?: 'f' | 'f*'; strokes?: true; closes?: true }
const PAINTING: ReadonlyMap<string, Painting> = new Map(
  Object.entries<Painting>({
    f: { fill: 'f' },
    F: { fill: 'f' },
    'f*': { fill: 'f*' },
    S: { strokes: true },
    s: { strokes: true, closes: true },
    B: { fill: 'f', strokes: true },
    'B*': { fill: 'f*', strokes: true },
    b: { fill: 'f', strokes: true, closes: true },
    'b*': { fill: 'f*', strokes: true, closes: true },
    n: {},
  }),
)

const numbersOf = ({ operands }: Operation, count: number): number[] | undefined => {
  const numbers = operands.filter((each) => typeof each === 'number').slice(-count)
  return numbers.length === count ? numbers : undefined
}
const numbersIn = (items: readonly PDFObject[]) =>
  items.flatMap((item) => (item instanceof PDFNumber ? [item.asNumber()] : []))
const matrixOf = ({ dict }: PDFStream): Matrix => {
  const numbers = numbersIn(itemsAt(dict, 'Matrix'))
  return numbers.length === 6 ? (numbers as unknown as Matrix) : AS_IT_IS
}
const isDash = (lengths: readonly unknown[]) => lengths.some((length) => Number(length) > 0)

const common = (a: Box, b: Box): Box => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
]
const boundsOf = (path: Path, matrix: Matrix): Box =>
  boxOf(path.flatMap(({ start, pieces }) => [start, ...pieces.flat()]).map((p) => moved(p, matrix)))

type Content = { content: Uint8Array; resources: PDFDict | undefined }
type Within = { forms: readonly PDFObject[]; goes?: Goes; linesGo?: Goes }

type Painted = { pattern: PDFStream; matrix: Matrix; shapes: Box[] }
const EDGE_OF_SHAPE = 0.5
const withoutEdge = ([left, bottom, right, top]: Box): Box => [
  left + EDGE_OF_SHAPE,
  bottom + EDGE_OF_SHAPE,
  right - EDGE_OF_SHAPE,
  top - EDGE_OF_SHAPE,
]

type Wanted = 'on pages' | 'behind shapes'

class Cutter {
  count = 0
  readonly pictures = new Set<PDFStream>()
  private readonly painted = new Map<string, Painted>()
  private readonly lettersIn = new Map<PDFStream, readonly Letter[]>()

  constructor(
    private readonly document: PDFDocument,
    private readonly page: number,
    private readonly areas: readonly Box[],
    private readonly wanted: Wanted,
  ) {}

  async cut(
    { content, resources }: Content,
    outside: State,
    within: Within,
  ): Promise<Content | undefined> {
    const changes: Change[] = []
    const kept: State[] = []
    const renamed: { kind: string; name: PDFName }[] = []
    const lists = new Map<string, PDFDict>()
    let state = outside
    let path: Draft[] = []
    let drawing: number[] = []
    let clip: string | undefined

    const rename = (
      { start, end, operator, operands }: Operation,
      kind: string,
      part: PDFObject,
    ) => {
      const before = operands.at(-1) as PDFName
      const list = lists.get(kind) ?? dictAt(resources, kind)!.clone(this.document.context)
      lists.set(kind, list)
      const after = name(freeName(before.decodeText(), (each) => list.has(name(each))))
      list.set(after, part)
      renamed.push({ kind, name: before })
      changes.push({ start, end, by: `\n${after} ${operator}\n` })
    }

    const operations = operationsIn(content)
    for (const [index, operation] of operations.entries()) {
      const { operator, operands, start, end } = operation
      const count = OPERANDS_OF.get(operator)
      const painting = PAINTING.get(operator)
      const named = operands.at(-1)
      if (count !== undefined) {
        const numbers = numbersOf(operation, count)
        if (numbers) draw(path, operator, numbers)
        drawing.push(index)
      } else if (operator === 'W' || operator === 'W*') {
        clip = operator
        drawing.push(index)
      } else if (painting) {
        const bounds = common(boundsOf(path, state.matrix), state.clip)
        const patterns = [
          painting.fill && state.fillPattern,
          painting.strokes && state.strokePattern,
        ]
        if (this.wanted === 'behind shapes')
          for (const pattern of patterns)
            if (pattern) this.notePattern(pattern, outside.matrix, bounds)
        if (within.linesGo && (painting.fill || painting.strokes))
          for (const point of path.flatMap((each) => [...pointsAlong(each, state.matrix)]))
            if (isInside(point, state.clip) && within.linesGo(point)) this.refuseBehind('a drawing')
        const isWanted = this.wanted === 'on pages' || within.goes
        const by = isWanted ? this.outside(path, painting, clip, state) : undefined
        if (by !== undefined) {
          this.count++
          for (const at of drawing)
            changes.push({ start: operations[at]!.start, end: operations[at + 1]!.start, by: '' })
          changes.push({ start, end, by: `\n${by}\n` })
        }
        if (clip) state = { ...state, clip: bounds }
        ;[path, drawing, clip] = [[], [], undefined]
      } else if (operator === 'q') kept.push(state)
      else if (operator === 'Q') state = kept.pop() ?? state
      else if (operator === 'cm') {
        const matrix = numbersOf(operation, 6)
        if (matrix) state = { ...state, matrix: times(matrix as unknown as Matrix, state.matrix) }
      } else if (operator === 'w')
        state = { ...state, width: numbersOf(operation, 1)?.[0] ?? state.width }
      else if (operator === 'd' && Array.isArray(operands[0]))
        state = { ...state, isDashed: isDash(operands[0]) }
      else if (FILLS.has(operator) || LINES.has(operator)) {
        const pattern = named instanceof PDFName && dictAt(resources, 'Pattern')?.lookup(named)
        const given = pattern instanceof PDFStream ? pattern : undefined
        state = { ...state, [FILLS.has(operator) ? 'fillPattern' : 'strokePattern']: given }
      } else if (operator === 'BI') {
        if (within.goes && dotsThatGo(...DOTS_OF_A_SMALL_PICTURE, state.matrix, within.goes).length)
          this.refuseBehind('a picture')
      } else if (operator === 'gs' && named instanceof PDFName) {
        const given = dictAt(resources, 'ExtGState')?.lookup(named)
        if (!(given instanceof PDFDict)) continue
        const [width, dash] = [at(given, 'LW'), arrayAt(given, 'D')?.lookup(0)]
        if (width instanceof PDFNumber) state = { ...state, width: width.asNumber() }
        if (dash instanceof PDFArray)
          state = { ...state, isDashed: isDash(numbersIn(dash.asArray())) }
        const mask = this.wanted === 'behind shapes' ? dictAt(given, 'SMask') : undefined
        const goes: Goes = (point) => this.areas.some((area) => isInside(point, area))
        await this.refuseTextThatGoes(at(mask, 'G'), resources, state.matrix, goes)
        const group = await this.formWithout(at(mask, 'G'), resources, state, { goes, ...within })
        if (!mask || !group) continue
        const [own, ownMask] = [given, mask].map((each) => each.clone(this.document.context))
        ownMask!.set(name('G'), group)
        own!.set(name('SMask'), ownMask!)
        rename(operation, 'ExtGState', own!)
      } else if (operator === 'Do' && named instanceof PDFName) {
        const form = dictAt(resources, 'XObject')?.lookup(named)
        const own = await this.formWithout(form, resources, state, within)
        if (own) rename(operation, 'XObject', own)
      }
    }
    if (!changes.length) return undefined

    const left = replaced(content, changes)
    if (!renamed.length) return { content: left, resources }
    const own = resources!.clone(this.document.context)
    for (const [kind, list] of lists) own.set(name(kind), list)
    const used = usedIn(this.document, left, own)
    for (const { kind, name: before } of renamed)
      if (!used.get(kind)!.has(before)) lists.get(kind)!.delete(before)
    return { content: left, resources: own }
  }

  private async formWithout(
    form: PDFObject | undefined,
    given: PDFDict | undefined,
    state: State,
    within: Within,
  ): Promise<PDFObject | undefined> {
    if (!(form instanceof PDFStream) || within.forms.includes(form)) return undefined
    if (at(form.dict, 'Subtype') === name('Image')) {
      if (!within.goes) {
        const bounds = boxOf(CORNERS.map((corner) => moved(corner, state.matrix)))
        if (this.areas.some((area) => meet(area, bounds))) this.pictures.add(form)
        return undefined
      }
      const left = await pictureWithout(this.document, form, state.matrix, within.goes)
      if (left === 'cannot be written') this.refuseBehind('a picture')
      if (left === 'as it is') return undefined
      this.count++
      return left
    }
    const own = dictAt(form.dict, 'Resources')
    const cut = await this.cut(
      { content: unpacked(form), resources: own ?? given },
      { ...state, matrix: times(matrixOf(form), state.matrix) },
      { ...within, forms: [...within.forms, form] },
    )
    if (!cut) return undefined
    const ref = withContent(this.document, form.dict, cut.content)
    if (cut.resources && cut.resources !== (own ?? given))
      this.document.context
        .lookup(ref, PDFStream)
        .dict.set(name('Resources'), usedOnly(this.document, cut.resources, [cut.content]))
    return ref
  }

  private notePattern(pattern: PDFStream, matrix: Matrix, shape: Box): void {
    const key = `${this.document.context.getObjectRef(pattern)} ${matrix.join(' ')}`
    const painted = this.painted.get(key) ?? { pattern, matrix, shapes: [] }
    this.painted.set(key, painted)
    painted.shapes.push(shape)
  }

  async refuseCutPatterns(): Promise<void> {
    const isGone = (shape: Box) =>
      this.areas.some((area) => common(area, shape).every((x, i) => x === shape[i]))
    for (const { pattern, matrix, shapes } of this.painted.values()) {
      const cut = shapes.filter((shape) => this.areas.some((area) => meet(area, shape)))
      if (cut.length && !shapes.every(isGone))
        await this.refuseCutPattern({ pattern, matrix, shapes }, cut[0]!)
    }
  }

  private async refuseCutPattern(painted: Painted, rect: Box): Promise<void> {
    const { pattern, matrix, shapes } = painted
    const [across = 0] = numbersIn([at(pattern.dict, 'XStep') ?? this.document.context.obj(null)])
    const [up = 0] = numbersIn([at(pattern.dict, 'YStep') ?? this.document.context.obj(null)])
    const inSteps = [times(matrixOf(pattern), matrix), [across, up]] as const
    const goes = onlySeenIn(this.areas, shapes, ...inSteps)
    const linesGo = onlySeenIn(this.areas, shapes.map(withoutEdge), ...inSteps)
    await this.refuseTextThatGoes(pattern, undefined, matrix, goes, rect)
    const inside = new Cutter(this.document, this.page, [], this.wanted)
    const within = { forms: [], goes, linesGo }
    if (await inside.formWithout(pattern, undefined, { ...START, matrix }, within))
      this.refuseBehind('a picture', rect)
  }

  private async refuseTextThatGoes(
    form: PDFObject | undefined,
    given: PDFDict | undefined,
    outside: Matrix,
    goes: Goes,
    rect?: Box,
  ): Promise<void> {
    if (!(form instanceof PDFStream)) return
    const letters = this.lettersIn.get(form) ?? (await this.readLetters(form, given))
    this.lettersIn.set(form, letters)
    const matrix = times(matrixOf(form), outside)
    const middleOf = ({ rect: [left, bottom, right, top] }: Letter) =>
      moved([(left + right) / 2, (bottom + top) / 2], matrix)
    if (letters.some((letter) => goes(middleOf(letter)))) this.refuseBehind('text', rect)
  }

  private async readLetters(form: PDFStream, given: PDFDict | undefined) {
    const resources = dictAt(form.dict, 'Resources') ?? given
    const read = await readAsPages(this.document, [() => ({ contents: form, resources })])
    return read.flatMap(({ letters }) => letters)
  }

  private refuseBehind(what: 'text' | 'a picture' | 'a drawing', rect?: Box): never {
    throw new LeftoverError(
      `An area covers ${what} that a shape is filled with or seen through, and nothing of it can be taken out`,
      [{ page: this.page, ...(rect && { rect }) }],
    )
  }

  private outside(
    path: Path,
    { fill, strokes, closes }: Painting,
    clip: string | undefined,
    { matrix, width, isDashed }: State,
  ): string | undefined {
    const last = path.at(-1)
    if (!last) return undefined
    const whole = closes ? [...path.slice(0, -1), { ...last, isClosed: true }] : path
    const bounds = boundsOf(whole, matrix)
    if (!this.areas.some((area) => meet(area, bounds))) return undefined

    const isSurface = fill || clip || !strokes
    const surface = isSurface ? surfaceOutside(whole, matrix, this.areas) : whole
    const thickness = Math.max(THINNEST, width * longestBy(matrix))
    const lines = strokes ? linesOutside(whole, matrix, this.areas, thickness) : whole
    if (surface === whole && lines === whole) return undefined
    if (isDashed && lines.some((line) => !whole.includes(line)))
      throw new LeftoverError(
        'An area ends in the middle of a dashed line. It has to cover all of the drawing or none of it',
        [{ page: this.page, rect: bounds }],
      )

    const area = written(surface, matrix)
    const line = written(lines, matrix)
    const clipped = `${area || '0 0 0 0 re'}\n${clip}`
    if (!strokes) {
      if (clip) return `${clipped} ${fill && area ? fill : 'n'}`
      return fill && area ? `${area}\n${fill}` : ''
    }
    return [fill && area && `${area}\n${fill}`, line && `${line}\nS`, clip && `${clipped} n`]
      .filter(Boolean)
      .join('\n')
  }
}

type Cut = {
  count: number
  pictures: PDFStream[]
}

async function cutAll(document: PDFDocument, areas: readonly Area[], wanted: Wanted): Promise<Cut> {
  const pages = document.getPages()
  const all: Cut = { count: 0, pictures: [] }
  for (const page of new Set(areas.map((area) => area.page))) {
    const { node } = pages[page]!
    const boxes = areas.flatMap((area) => (area.page === page ? [area.rect] : []))
    const cutter = new Cutter(document, page, boxes, wanted)
    const cut = await cutter.cut(
      { content: contentOf(document, node), resources: node.Resources() },
      START,
      { forms: [] },
    )
    await cutter.refuseCutPatterns()
    all.count += cutter.count
    all.pictures.push(...cutter.pictures)
    if (!cut) continue
    node.set(PDFName.Contents, withContent(document, document.context.obj({}), cut.content))
    if (cut.resources) node.set(PDFName.Resources, cut.resources)
  }
  return all
}

export const cutDrawings = (document: PDFDocument, areas: readonly Area[]): Promise<Cut> =>
  cutAll(document, areas, 'on pages')

/** PDFium writes soft masks at another place, so what an area has of them is taken out before it. */
export const cutBehindShapes = (document: PDFDocument, areas: readonly Area[]): Promise<Cut> =>
  cutAll(document, areas, 'behind shapes')
