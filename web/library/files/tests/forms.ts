import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from 'pdf-lib'
import type { Edit, PdfContent } from '../contract'
import { pdfOf, stream, text } from './pdfs'

export const FIRST_FIELD = 102
export const LOOK = '101 0 R'
const HEIGHT_OF_A_ROW = 24

/** A page with a form. Each object is the entries of a field, of a group of buttons, or of one of its buttons. */
export function formOf(objects: readonly string[], form = ''): Uint8Array {
  const all = objects.map((_, index) => index)
  const fields = all.filter((index) => !objects[index]!.includes('/Parent'))
  const places = all.filter((index) => !objects[index]!.includes('/Kids'))
  const refs = (indexes: readonly number[]) =>
    indexes.map((index) => `${FIRST_FIELD + index} 0 R`).join(' ')
  const size = [400, objects.length * HEIGHT_OF_A_ROW + 60] as const
  return pdfOf(
    [{ size, drawing: text('A form', 20, 20), entries: `/Annots [${refs(places)}]` }],
    [
      `<< /Fields [${refs(fields)}] /DA (/Helv 12 Tf 0 g) /DR << /Font << /Helv << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> ${form} >>`,
      stream('0 0 1 rg 2 2 8 8 re f', '/Type /XObject /Subtype /Form /BBox [0 0 12 12]'),
      ...objects.map((entries, index) => {
        const bottom = 40 + index * HEIGHT_OF_A_ROW
        const rect = entries.includes('/Rect') ? '' : `/Rect [20 ${bottom} 200 ${bottom + 18}]`
        return places.includes(index)
          ? `<< /Type /Annot /Subtype /Widget /F 4 /P 3 0 R ${rect} ${entries} >>`
          : `<< ${entries} >>`
      }),
    ],
    '/AcroForm 100 0 R',
  )
}

export const textField = (name: string, more = '') => `/FT /Tx /T (${name}) ${more}`
export const box = (name: string, state: string, now = 'Off') =>
  `/FT /Btn /T (${name}) /V /${now} /AS /${now} /AP << /N << /${state} ${LOOK} /Off ${LOOK} >> >>`
const TAKES_ONE = 1 << 15
/** The group comes first in its form, and then its buttons. */
export const radioButtons = (
  name: string,
  states: readonly string[],
  { chosen = 'Off', more = '' } = {},
) => [
  `/FT /Btn /Ff ${TAKES_ONE} /T (${name}) /V /${chosen} /Kids [${states.map((_, index) => `${FIRST_FIELD + 1 + index} 0 R`).join(' ')}] ${more}`,
  ...states.map(
    (state) =>
      `/Parent ${FIRST_FIELD} 0 R /AS /${state === chosen ? state : 'Off'} /AP << /N << /${state} ${LOOK} /Off ${LOOK} >> >>`,
  ),
]
const DROPS_DOWN = 1 << 17
export const dropdown = (name: string, options: string, more = '', flags = 0) =>
  `/FT /Ch /Ff ${DROPS_DOWN | flags} /T (${name}) /Opt [${options}] ${more}`
export const listBox = (name: string, options: string, more = '') =>
  `/FT /Ch /T (${name}) /Opt [${options}] ${more}`

/** A text of a PDF in any language. */
export const written = (words: string) =>
  `<feff${Buffer.from(words, 'utf16le').swap16().toString('hex')}>`

export const fill = (name: string, kind: string, value: string | boolean): Edit => ({
  op: 'setFormValue',
  value: { name, kind, ...(typeof value === 'boolean' ? { checked: value } : { value }) },
})
export const addField = (field: object): Edit => ({
  op: 'addFormField',
  field: { pageIndex: 0, rect: [220, 40, 380, 58], ...field },
})
export function changePlace(content: PdfContent, name: string, input: object, index = 0): Edit {
  const { widgetId } = fieldOf(content, name).widgets[index]!
  return { op: 'editFormWidget', widgetId, fieldName: name, input }
}

export const fieldOf = ({ fields }: PdfContent, name: string) =>
  fields.find(({ place }) => place.field === name)!
export const valuesOf = ({ fields }: PdfContent) =>
  Object.fromEntries(fields.map(({ place, value }) => [place.field, value]))

/** The objects of the fields, as another program finds them. */
export async function objectsOf(file: Uint8Array): Promise<Map<number, PDFDict>> {
  const { context } = await PDFDocument.load(file, { updateMetadata: false })
  const objects = context.enumerateIndirectObjects()
  return new Map(
    objects.flatMap(([ref, object]): [number, PDFDict][] =>
      object instanceof PDFDict ? [[ref.objectNumber, object]] : [],
    ),
  )
}

export const entryOf = (object: PDFDict | undefined, name: string) =>
  object?.lookup(PDFName.of(name))?.toString()

/** What is drawn in a field, and the fonts that it is drawn with. */
export function lookOf(object: PDFDict): { drawing: string; fonts: string[] } {
  const look = object.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N')) as PDFRawStream
  const fonts = look.dict
    .lookupMaybe(PDFName.of('Resources'), PDFDict)
    ?.lookupMaybe(PDFName.of('Font'), PDFDict)
  return {
    drawing: Buffer.from(decodePDFRawStream(look).decode()).toString('latin1'),
    fonts: (fonts?.values() ?? []).map((font) => {
      const found =
        font instanceof PDFRef ? object.context.lookup(font, PDFDict) : (font as PDFDict)
      return entryOf(found, 'BaseFont')!
    }),
  }
}
