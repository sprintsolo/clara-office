import { dateFormatFromActions } from '../../../../apps/pdf/src/renderer/date-format'
import { annotationsOn } from '../../pdf/annotations'
import type { OpenPdf } from '../../pdf/open'
import { utf16, type Pdfium } from '../../pdf/pdfium'
import type { PdfField } from '../contract'
import { rectFrom } from './rects'

const WIDGET = 20
/** By their numbers in fpdf_formfill.h. A button that is only pushed has no value. */
const KINDS = new Map<number, PdfField['kind']>([
  [2, 'checkbox'],
  [3, 'radio'],
  [4, 'choice'],
  [5, 'choice'],
  [6, 'text'],
  [7, 'signature'],
])
const [READ_ONLY, REQUIRED, TAKES_OTHER_TEXT] = [1 << 0, 1 << 1, 1 << 18]
/** The moments of a script in fpdf_annot.h. */
const [KEYSTROKE, FORMAT, CALCULATE] = [12, 13, 15]
const NOT_CHOSEN = ['', 'Off']

export type Widget = Omit<PdfField, 'options' | 'widgets'> & {
  options: string[]
  isChosen?: boolean
  widget: PdfField['widgets'][number]
}

function readWidget(
  pdfium: Pdfium,
  { form }: OpenPdf,
  annotation: number,
  pageIndex: number,
): Widget | undefined {
  if (pdfium.FPDFAnnot_GetSubtype(annotation) !== WIDGET) return
  const kind = KINDS.get(pdfium.FPDFAnnot_GetFormFieldType(form, annotation))
  const rect = rectFrom(pdfium, (start) => pdfium.FPDFAnnot_GetRect(annotation, start))
  if (!kind || !rect) return
  const field = utf16(pdfium, (start, bytes) =>
    pdfium.FPDFAnnot_GetFormFieldName(form, annotation, start, bytes),
  )
  const flags = pdfium.FPDFAnnot_GetFormFieldFlags(form, annotation)
  const text = utf16(pdfium, (start, bytes) =>
    pdfium.FPDFAnnot_GetFormFieldValue(form, annotation, start, bytes),
  )
  const scriptAt = (moment: number) =>
    utf16(pdfium, (start, bytes) =>
      pdfium.FPDFAnnot_GetFormAdditionalActionJavaScript(form, annotation, moment, start, bytes),
    )
  const dateFormat =
    kind === 'text' &&
    dateFormatFromActions({ Keystroke: [scriptAt(KEYSTROKE)], Format: [scriptAt(FORMAT)] })
  const objectNumber = pdfium.EPDFAnnot_GetObjectNumber(annotation)
  const read = (
    value: PdfField['value'],
    options: string[] = [],
    widget: Partial<PdfField['widgets'][number]> = {},
  ): Widget => ({
    place: { field },
    kind,
    value,
    options,
    ...(kind === 'choice' && flags & TAKES_OTHER_TEXT && { takesOtherText: true }),
    ...(dateFormat && { dateFormat }),
    ...((kind === 'text' || kind === 'choice') &&
      scriptAt(CALCULATE) && { isCalculated: true as const }),
    required: Boolean(flags & REQUIRED),
    readOnly: Boolean(flags & READ_ONLY),
    widget: {
      place: { page: pageIndex, rect },
      ...widget,
      ...(objectNumber && { widgetId: `${objectNumber}R` }),
    },
  })
  if (kind === 'signature') return read(null)
  if (kind === 'text') return read(text)
  if (kind === 'checkbox' || kind === 'radio') {
    const option = utf16(pdfium, (start, bytes) =>
      pdfium.FPDFAnnot_GetFormFieldExportValue(form, annotation, start, bytes),
    )
    const isChosen = Boolean(pdfium.FPDFAnnot_IsChecked(form, annotation))
    const value = NOT_CHOSEN.includes(text) ? null : text
    return {
      ...read(isChosen ? option || text : value, option ? [option] : [], option ? { option } : {}),
      isChosen,
    }
  }
  const count = Math.max(0, pdfium.FPDFAnnot_GetOptionCount(form, annotation))
  const options = Array.from({ length: count }, (_, index) =>
    utf16(pdfium, (start, bytes) =>
      pdfium.FPDFAnnot_GetOptionLabel(form, annotation, index, start, bytes),
    ),
  )
  const chosen = options.filter((_, index) =>
    pdfium.FPDFAnnot_IsOptionSelected(form, annotation, index),
  )
  return read(chosen.length > 1 ? chosen : (chosen[0] ?? (text || null)), options)
}

export function readFieldsOn(
  pdfium: Pdfium,
  pdf: OpenPdf,
  page: number,
  pageIndex: number,
): Widget[] {
  return [
    ...annotationsOn(pdfium, page, (annotation) => readWidget(pdfium, pdf, annotation, pageIndex)),
  ].flatMap((widget) => widget ?? [])
}

/** A field can stand in several places, and every radio button is one of them. */
function fieldOf(widgets: readonly Widget[]): PdfField {
  const chosen = widgets.find(({ value }) => value !== null)
  const { widget: _, options: own, isChosen: __, ...field } = chosen ?? widgets[0]!
  const options =
    field.kind === 'choice' ? own : [...new Set(widgets.flatMap((each) => each.options))]
  if (field.kind === 'checkbox' && options.length < 2)
    return {
      ...field,
      value: field.value !== null,
      widgets: widgets.map(({ widget: { option: ___, ...widget } }) => widget),
    }
  return {
    ...field,
    ...(options.length && { options }),
    widgets: widgets.map(({ widget }) => widget),
  }
}

export function fieldsOf(all: readonly Widget[]): PdfField[] {
  const byName = Map.groupBy(all, ({ place }) => place.field)
  return [...byName.values()].map(fieldOf)
}
