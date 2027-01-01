import {
  PDFArray,
  PDFDict,
  PDFInvalidObject,
  PDFName,
  PDFRef,
  PDFStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { at, dictOf, isText, name, type Text } from '../compose/objects'
import { LeftoverError } from './area'
import { COMMON_NAMES } from './common-names'
import {
  contentOf,
  isContent,
  isContentText,
  operationsIn,
  unpacked,
  type ContentText,
  type Operand,
} from './content'
import { saidByMarkup } from './markup'
import { readingsOf } from './text-bytes'

export type Place = {
  container: PDFDict | PDFArray
  at: PDFName | number
  value: PDFObject
  dict: PDFDict
  under: string
  within: string
  top: PDFDict
}

export function* placesIn({ context, catalog }: PDFDocument): Generator<Place> {
  const seen = new Set<PDFObject>()
  const left: { object: PDFObject; dict: PDFDict; under: string; top?: PDFDict }[] = []
  const info = context.lookup(context.trailerInfo.Info)
  if (info instanceof PDFDict) left.push({ object: info, dict: info, under: 'Info' })
  left.push({ object: catalog, dict: catalog, under: 'Root' })
  while (left.length > 0) {
    const { object, dict, under, ...above } = left.pop()!
    const own = dictOf(object)
    const top = above.top ?? own ?? dict
    const container = own ?? (object instanceof PDFArray ? object : undefined)
    if (!container || seen.has(container)) continue
    seen.add(container)
    const items: [PDFName | number, PDFObject][] =
      container instanceof PDFDict
        ? container.entries()
        : container.asArray().map((item, index) => [index, item])
    for (const [key, item] of items) {
      const value = context.lookup(item)
      if (!value) continue
      if (value instanceof PDFInvalidObject)
        throw new LeftoverError('Part of the file is damaged and cannot be read', [])
      const next = own ? { dict: own, under: (key as PDFName).decodeText() } : { dict, under }
      yield { container, at: key, value, ...next, within: own ? under : '', top }
      left.push({ object: value, ...next, top: item instanceof PDFRef ? undefined : top })
    }
  }
}

const DATE = /^D:\d{4,14}(?:Z|[-+]\d{2})?[\d'Z]*$/
const LANGUAGE = /^[a-z]{2,3}(?:-[\da-z]{1,8})*$/i
const DATA = new Set(
  (
    'CharSet Panose Registry Ordering CMapName UseCMap Encoding Differences Subtype Filter ' +
    'DA CheckSum Cert ID Digest DigestValue'
  ).split(' '),
)
export const isTagId = ({ dict, under }: Place) =>
  under === 'ID' && at(dict, 'S') instanceof PDFName
const isColorTable = ({ container, at: index }: Place) =>
  index === 3 && container instanceof PDFArray && container.get(0) === name('Indexed')
const isSignature = ({ dict, under }: Place) => under === 'Contents' && dict.has(name('ByteRange'))

export function isData(place: Place): boolean {
  if (DATA.has(place.under) && place.within !== 'Info' && !isTagId(place)) return true
  if (isColorTable(place) || isSignature(place)) return true
  if (!isText(place.value)) return false
  const text = place.value.decodeText()
  return DATE.test(text) || (place.under === 'Lang' && LANGUAGE.test(text))
}

export function saidByName(each: PDFName): readonly string[] {
  const text = each.decodeText()
  return text.length < 3 || COMMON_NAMES.has(text) ? [] : readingsOf(each.asBytes())
}

const MARKUP = new Set(['RC', 'RV'])
export const isMarkup = ({ under }: Place) => MARKUP.has(under)
const saidByText = (place: Place, text: Text): readonly string[] => {
  const readings = readingsOf(text.asBytes())
  return isMarkup(place) ? readings.flatMap(saidByMarkup) : readings
}

const NOT_TEXT = new Set(
  'FontFile FontFile2 FontFile3 ToUnicode CIDToGIDMap CIDSet Encoding UseCMap JBIG2Globals DestOutputProfile Thumb'.split(
    ' ',
  ),
)
const NOT_TEXT_WITH = ['FunctionType', 'HalftoneType', 'ShadingType'].map(name)
const ATTACHED = new Set(['EmbeddedFile', 'Sound', '3D'].map(name))
const PICTURES = ['DCTDecode', 'JPXDecode', 'JBIG2Decode', 'CCITTFaxDecode'].map(name)
export function isPicture({ dict }: PDFStream): boolean {
  const filters = at(dict, 'Filter')
  const last =
    filters instanceof PDFArray && filters.size() ? filters.lookup(filters.size() - 1) : filters
  return at(dict, 'Subtype') === name('Image') || PICTURES.some((filter) => filter === last)
}
const TEXTS = new Set(['JS', 'XFA', 'RC', 'RV', 'V', 'DV', 'DS', 'Contents'])
type StreamKind = 'content' | 'attached' | 'metadata' | 'data' | 'text' | 'unknown'

const isAnnotation = (dict: PDFDict) =>
  at(dict, 'Type') === name('Annot') || (dict.has(name('Subtype')) && dict.has(name('Rect')))

export function kindOfStream(place: Place, stream: PDFStream): StreamKind {
  const { container, under, within } = place
  const type = at(stream.dict, 'Type')
  if (within === 'EF' || (type instanceof PDFName && ATTACHED.has(type))) return 'attached'
  if (under === 'Metadata' || type === name('Metadata')) return 'metadata'
  const isColor = container instanceof PDFArray && container.get(0) === name('ICCBased')
  if (
    isColor ||
    isPicture(stream) ||
    NOT_TEXT.has(under) ||
    NOT_TEXT_WITH.some((key) => stream.dict.has(key))
  )
    return 'data'
  const isOfPage = under === 'Contents' && !isAnnotation(place.dict)
  if (isOfPage || within === 'CharProcs' || isContent(stream)) return 'content'
  return TEXTS.has(under) ? 'text' : 'unknown'
}

function* textsOf(operand: Operand | undefined): Generator<ContentText> {
  if (isContentText(operand)) yield operand
  else if (Array.isArray(operand)) for (const item of operand) yield* textsOf(item)
  else if (operand instanceof Map) for (const item of operand.values()) yield* textsOf(item)
}
export const textsBeside = (content: Uint8Array): ContentText[] =>
  operationsIn(content).flatMap(({ operator, operands }) =>
    operator === 'BDC' || operator === 'DP' ? [...textsOf(operands[1])] : [],
  )

const NAME = /\/([^\s()<>[\]{}/%\0]+)/g
const hasName = (operand: Operand): boolean =>
  operand instanceof PDFName ||
  operand instanceof Map ||
  (Array.isArray(operand) && operand.some(hasName))

type NameInContent = { name: PDFName; start: number; end: number }

export function namesInContent(content: Uint8Array): NameInContent[] {
  return operationsIn(content).flatMap(({ operator, operands, start, end }) => {
    if (operator === 'BI' || !operands.some(hasName)) return []
    const bytes = Buffer.from(content.subarray(start, end))
    for (const text of textsOf([...operands])) bytes.fill(' ', text.start - start, text.end - start)
    return Array.from(
      bytes.toString('latin1').matchAll(NAME),
      ({ 0: whole, 1: letters, index }) => ({
        name: name(letters!),
        start: start + index,
        end: start + index + whole.length,
      }),
    )
  })
}

const saidByNamesIn = (content: Uint8Array): string[] =>
  namesInContent(content).flatMap((each) => saidByName(each.name))

export function contentAt(place: Place): PDFDict | PDFStream | undefined {
  const { container, dict, under, value } = place
  const isStream = value instanceof PDFStream
  if (under === 'Contents' && !isSignature(place) && !isAnnotation(dict))
    return container === dict && (isStream || value instanceof PDFArray) ? dict : undefined
  return isStream && kindOfStream(place, value) === 'content' ? value : undefined
}

export function saidByStream(place: Place, stream: PDFStream): readonly string[] {
  const kind = kindOfStream(place, stream)
  return kind === 'content' || kind === 'attached' || kind === 'data'
    ? []
    : readingsOf(unpacked(stream)).flatMap(saidByMarkup)
}

type Said = { place: Place; texts: readonly string[] }

export function* saidIn(document: PDFDocument): Generator<Said> {
  const read = new Set<PDFObject>()
  for (const place of placesIn(document)) {
    const { value, at: key } = place
    if (key instanceof PDFName && place.within !== 'CharProcs')
      yield { place, texts: saidByName(key) }
    if (place.under === 'DA' && isText(value))
      yield { place, texts: saidByNamesIn(value.asBytes()) }
    if (isData(place)) continue
    if (value instanceof PDFName) yield { place, texts: saidByName(value) }
    else if (isText(value)) yield { place, texts: saidByText(place, value) }
    const owner = contentAt(place)
    if (owner && !read.has(owner)) {
      read.add(owner)
      const content = contentOf(document, owner)
      const beside = textsBeside(content).flatMap(({ bytes }) => readingsOf(bytes))
      yield { place, texts: [...beside, ...saidByNamesIn(content)] }
    }
    if (!owner && value instanceof PDFStream && !read.has(value)) {
      if (kindOfStream(place, value) === 'data') continue
      read.add(value)
      yield { place, texts: saidByStream(place, value) }
    }
  }
}
