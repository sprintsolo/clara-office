import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { formOf } from '../compose/form'
import { at, dictAt, isText, name, textAt, withParents } from '../compose/objects'
import type { Drawing } from './as-pages'
import { unpacked } from './content'
import { annotationsOf, isKind, numbersAt, type Annotation } from './file-places'
import { saidByMarkup } from './markup'
import type { Rect } from './rects'
import { isPicture } from './said'
import { readingsOf } from './text-bytes'

const [INVISIBLE, HIDDEN] = [1, 2]
const [PASSWORD, PUSH_BUTTON, DROPDOWN] = [1 << 13, 1 << 16, 1 << 17]

const inherited = (field: PDFDict, key: string): PDFObject | undefined =>
  withParents(field)
    .map((each) => at(each, key))
    .find(Boolean)

const flagsAt = (value: PDFObject | undefined) =>
  value instanceof PDFNumber ? value.asNumber() : 0

export const isSeen = ({ dict, rect: [left, bottom, right, top] }: Annotation): boolean =>
  !isKind(dict, 'Popup') &&
  !(flagsAt(at(dict, 'F')) & (INVISIBLE | HIDDEN)) &&
  left < right &&
  bottom < top

function lookOf(annotation: PDFDict): PDFRawStream | undefined {
  const looks = at(dictAt(annotation, 'AP'), 'N')
  const ofState = (states: PDFDict) => {
    const state = at(annotation, 'AS')
    if (state instanceof PDFName) return states.lookup(state)
    const values = withParents(annotation).map((each) => at(each, 'V'))
    const chosen = values.find((value) => value instanceof PDFName && states.has(value))
    return states.lookup((chosen as PDFName | undefined) ?? name('Off'))
  }
  const look = looks instanceof PDFDict ? ofState(looks) : looks
  return look instanceof PDFRawStream && !isPicture(look) ? look : undefined
}

export const lookSeenOf = (annotation: Annotation): PDFRawStream | undefined =>
  isSeen(annotation) ? lookOf(annotation.dict) : undefined

/** ISO 32000-2, 12.5.5. */
function placeOf(look: PDFStream, [left, bottom, right, top]: Rect): string {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = numbersAt(look.dict, 'Matrix')
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = numbersAt(look.dict, 'BBox')
  const corners = [x1, x2].flatMap((x) => [y1, y2].map((y) => [x, y] as const))
  const xs = corners.map(([x, y]) => a * x + c * y + e)
  const ys = corners.map(([x, y]) => b * x + d * y + f)
  const [startX, startY] = [Math.min(...xs), Math.min(...ys)]
  const [width, height] = [Math.max(...xs) - startX, Math.max(...ys) - startY]
  const wide = width ? (right - left) / width : 1
  const high = height ? (top - bottom) / height : 1
  return [wide, 0, 0, high, left - startX * wide, bottom - startY * high]
    .map((number) => PDFNumber.of(number))
    .join(' ')
}

const drawingOf =
  (looks: readonly { rect: Rect; look: PDFRawStream }[], ofPage: PDFDict | undefined) =>
  (file: PDFContext): Drawing => {
    const forms = file.obj({})
    const contents = looks.map(({ rect, look }, index) => {
      const dict = look.dict.clone(file)
      dict.set(name('Subtype'), name('Form'))
      if (ofPage && !dictAt(look.dict, 'Resources')) dict.set(name('Resources'), ofPage)
      const key = name(`Look${index}`)
      forms.set(key, file.register(PDFRawStream.of(dict, look.contents)))
      return `q ${placeOf(look, rect)} cm ${key} Do Q\n`
    })
    return { contents: file.stream(contents.join('')), resources: file.obj({ XObject: forms }) }
  }

export const textsOf = (value: PDFObject | undefined): string[] => {
  if (isText(value)) return [value.decodeText()]
  if (value instanceof PDFStream) return readingsOf(unpacked(value)).slice(0, 1)
  return value instanceof PDFArray
    ? value.asArray().flatMap((_, index) => textsOf(value.lookup(index)))
    : []
}

/** A choice has a value and a name (ISO 32000-2, 12.7.5.4). */
function valueShownBy(field: PDFDict): string {
  const kind = inherited(field, 'FT')
  const flags = flagsAt(inherited(field, 'Ff'))
  const values = textsOf(inherited(field, 'V'))
  if (kind === name('Btn'))
    return flags & PUSH_BUTTON ? textsOf(at(dictAt(field, 'MK'), 'CA')).join('\n') : ''
  if (kind === name('Tx')) {
    const said = values.length ? values : textsOf(inherited(field, 'RV')).flatMap(saidByMarkup)
    return flags & PASSWORD ? '' : said.join('\n')
  }
  if (kind !== name('Ch')) return ''
  const choices = inherited(field, 'Opt')
  const names = new Map(
    (choices instanceof PDFArray ? choices.asArray() : []).map((_, index) => {
      const [value = '', shown = value] = textsOf((choices as PDFArray).lookup(index))
      return [value, shown]
    }),
  )
  const shown = flags & DROPDOWN ? values.map((value) => names.get(value) ?? value) : names.values()
  return [...shown].join('\n')
}

function textDrawnByViewer({ dict }: Annotation): string {
  if (isKind(dict, 'Widget')) return valueShownBy(dict)
  if (!isKind(dict, 'FreeText')) return ''
  return textAt(dict, 'Contents') ?? textsOf(at(dict, 'RC')).flatMap(saidByMarkup).at(-1) ?? ''
}

export type Written = {
  page: number
  rect: Rect
  text: string
  hasLook: boolean
  isAlwaysDrawn: boolean
}

export function shownOverPages(document: PDFDocument, isWanted: (page: number) => boolean) {
  const form = formOf(document)
  const drawsFields = at(form, 'NeedAppearances') === PDFBool.True
  const looks = new Map<number, { rect: Rect; look: PDFRawStream }[]>()
  const texts: Written[] = []
  for (const annotation of annotationsOf(document)) {
    const { dict, page, rect } = annotation
    if (!isWanted(page) || !isSeen(annotation)) continue
    const look = lookSeenOf(annotation)
    if (look) looks.set(page, [...(looks.get(page) ?? []), { rect, look }])
    const text = textDrawnByViewer(annotation)
    if (text.trim())
      texts.push({
        ...{ page, rect, text, hasLook: !!look },
        isAlwaysDrawn: drawsFields && isKind(dict, 'Widget'),
      })
  }
  const pages = document.getPages()
  const drawings = Array.from(looks, ([page, each]) => ({
    page,
    draw: drawingOf(each, pages[page]!.node.Resources()),
  }))
  return { drawings, texts }
}
