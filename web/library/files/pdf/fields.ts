import type { OpenPdf } from '../../pdf/open'
import { utf16, type Pdfium } from '../../pdf/pdfium'
import type { PdfField } from '../contract'
import { annotationsOn } from './annotations'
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
const [READ_ONLY, REQUIRED] = [1 << 0, 1 << 1]
const NOT_CHOSEN = ['', 'Off']

type Widget = Omit<PdfField, 'options' | 'widgets'> & {
  options: string[]
  widget: PdfField['widgets'][number]
}

function readWidget(
  pdfium: Pdfium,
  { form }: OpenPdf,
  annotation: number,
  page: number,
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
  const read = (
    value: PdfField['value'],
    options: string[] = [],
    widget: Partial<PdfField['widgets'][number]> = {},
  ): Widget => ({
    place: { field },
    kind,
    value,
    options,
    required: Boolean(flags & REQUIRED),
    readOnly: Boolean(flags & READ_ONLY),
    widget: { place: { page, rect }, ...widget },
  })
  if (kind === 'signature') return read(null)
  if (kind === 'text') return read(text)
  if (kind === 'checkbox') return read(!NOT_CHOSEN.includes(text))
  if (kind === 'radio') {
    const option = utf16(pdfium, (start, bytes) =>
      pdfium.EPDFAnnot_GetButtonExportValue(annotation, start, bytes),
    )
    return read(NOT_CHOSEN.includes(text) ? null : text, option ? [option] : [], { option })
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

export function readFieldsOn(pdfium: Pdfium, pdf: OpenPdf, page: number, number: number): Widget[] {
  return [
    ...annotationsOn(pdfium, page, (annotation) => readWidget(pdfium, pdf, annotation, number)),
  ].flatMap((widget) => widget ?? [])
}

/** A field can stand in several places, and every radio button is one of them. */
export function fieldsOf(all: readonly Widget[]): PdfField[] {
  const byName = Map.groupBy(all, ({ place }) => place.field)
  return [...byName.values()].map((widgets) => {
    const { widget: _, options: __, ...field } = widgets[0]!
    const options = [...new Set(widgets.flatMap((each) => each.options))]
    return {
      ...field,
      ...(options.length && { options }),
      widgets: widgets.map(({ widget }) => widget),
    }
  })
}
