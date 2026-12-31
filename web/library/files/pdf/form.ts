import { PDFDocument, type PDFForm } from 'pdf-lib'

const FORM_WITHOUT_FIELDS = { getFields: () => [] } as Partial<PDFForm> as PDFForm
const { getForm } = PDFDocument.prototype
/**
 * GenOffice draws each field without a picture of its own at every save, in another font, and pdf-lib drops the XFA of a
 * form that it opens. Only an edit of the form may open it, with `formOf`.
 */
PDFDocument.prototype.getForm = () => FORM_WITHOUT_FIELDS

export function formOf(document: PDFDocument): PDFForm {
  document.getForm = getForm
  return document.getForm()
}
