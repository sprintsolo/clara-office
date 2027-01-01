import {
  PDFArray,
  PDFContentStream,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { at, bytesIn, dictAt, dictOf, name } from '../compose/objects'
import { LeftoverError } from './area'
import { LINE_FEED, Reader, type ContentText, type Operand } from './tokens'

export { isContentText, type ContentText, type Operand } from './tokens'

export type Operation = {
  operator: string
  operands: readonly Operand[]
  start: number
  end: number
}

export const operationsIn = (content: Uint8Array): Operation[] => partsIn(content).operations

export function partsIn(content: Uint8Array): {
  operations: Operation[]
  comments: readonly ContentText[]
} {
  const reader = new Reader(content)
  const operations: Operation[] = []
  let operands: Operand[] = []
  let start: number | undefined
  for (let token = reader.next(); token; token = reader.next()) {
    if ('closes' in token) continue
    start ??= token.start
    if ('value' in token) {
      operands.push(token.value)
      continue
    }
    if (token.word === 'BI') operands = [reader.inlineImage()]
    operations.push({ operator: token.word, operands, start, end: reader.at })
    operands = []
    start = undefined
  }
  return { operations, comments: reader.comments }
}

export type Change = { start: number; end: number; by: string | Uint8Array }

export function replaced(content: Uint8Array, changes: readonly Change[]): Uint8Array {
  const parts: Uint8Array[] = []
  let done = 0
  for (const { start, end, by } of [...changes].sort((a, b) => a.start - b.start)) {
    parts.push(
      content.subarray(done, start),
      typeof by === 'string' ? Buffer.from(by, 'latin1') : by,
    )
    done = end
  }
  return Uint8Array.from(Buffer.concat([...parts, content.subarray(done)]))
}

function usesPredictor(dict: PDFDict): boolean {
  const given = at(dict, 'DecodeParms')
  const all = given instanceof PDFArray ? given.asArray() : [given]
  return all.some((each) => {
    const parameters = each && dict.context.lookup(each)
    const predictor = parameters instanceof PDFDict && at(parameters, 'Predictor')
    return predictor instanceof PDFNumber && predictor.asNumber() > 1
  })
}

export function unpacked(stream: PDFObject | undefined): Uint8Array {
  if (stream instanceof PDFContentStream) return stream.getUnencodedContents()
  if (!(stream instanceof PDFRawStream) || usesPredictor(stream.dict))
    throw new LeftoverError('Part of the file is packed in a way that cannot be read', [])
  try {
    return bytesIn(stream)
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    throw new LeftoverError(`Part of the file cannot be unpacked: ${why}`, [])
  }
}

export function contentOf({ context }: PDFDocument, owner: PDFDict | PDFStream): Uint8Array {
  if (owner instanceof PDFStream) return unpacked(owner)
  const contents = at(owner, 'Contents')
  if (!contents) return new Uint8Array()
  const parts = contents instanceof PDFArray ? contents.asArray() : [contents]
  const read = parts.flatMap((part) => {
    const stream = context.lookup(part)
    return stream ? [unpacked(stream), Uint8Array.of(LINE_FEED)] : []
  })
  return Uint8Array.from(Buffer.concat(read))
}

const PACKED_BY = new Set(['Filter', 'DecodeParms', 'Length'].map(name))

export function withContent({ context }: PDFDocument, dict: PDFDict, content: Uint8Array) {
  const stream = context.flateStream(content)
  for (const [key, value] of dict.entries()) if (!PACKED_BY.has(key)) stream.dict.set(key, value)
  return context.register(stream)
}

const KINDS = new Map(
  Object.entries({
    Do: 'XObject',
    gs: 'ExtGState',
    Tf: 'Font',
    scn: 'Pattern',
    SCN: 'Pattern',
    cs: 'ColorSpace',
    CS: 'ColorSpace',
    sh: 'Shading',
    BDC: 'Properties',
    DP: 'Properties',
  }),
)

/** A form without resources of its own takes from the same ones. */
export function usedIn(
  document: PDFDocument,
  content: Uint8Array,
  resources: PDFDict | undefined,
): Map<string, Set<PDFName>> {
  const used = new Map([...KINDS.values()].map((kind) => [kind, new Set<PDFName>()]))
  const left = [content]
  while (left.length > 0) {
    for (const { operator, operands } of operationsIn(left.pop()!)) {
      const kind = KINDS.get(operator)
      if (!kind) continue
      for (const operand of operands) {
        if (!(operand instanceof PDFName) || used.get(kind)!.has(operand)) continue
        used.get(kind)!.add(operand)
        const found = dictAt(resources, kind)?.lookup(operand)
        const part = at(dictAt(dictOf(found), 'SMask'), 'G') ?? found
        if (part instanceof PDFStream && isContent(part) && !dictAt(part.dict, 'Resources'))
          left.push(unpacked(part))
      }
    }
  }
  return used
}

export function usedOnly(
  document: PDFDocument,
  resources: PDFDict,
  contents: readonly Uint8Array[],
): PDFDict {
  const used = contents.map((content) => usedIn(document, content, resources))
  const own = resources.clone(document.context)
  for (const [kind, list] of own.entries()) {
    const items = document.context.lookup(list)
    if (!(items instanceof PDFDict)) continue
    const kept = items.clone(document.context)
    for (const key of kept.keys())
      if (!used.some((each) => each.get(kind.decodeText())?.has(key))) kept.delete(key)
    own.set(kind, kept)
  }
  return own
}

export const isContent = ({ dict }: PDFStream): boolean =>
  at(dict, 'Subtype') !== name('Image') &&
  (at(dict, 'Subtype') === name('Form') ||
    dict.has(name('PatternType')) ||
    (dict.has(name('BBox')) && !dict.has(name('ShadingType'))))

export function fill(stream: PDFStream, content: Uint8Array): void {
  if (!(stream instanceof PDFRawStream)) throw new TypeError('A stream that was just made')
  const packed = stream.dict.context.flateStream(content)
  Object.assign(stream, { contents: packed.contents })
  stream.dict.delete(name('DecodeParms'))
  stream.dict.set(name('Filter'), name('FlateDecode'))
}
