import { PDFHexString, PDFName, PDFNumber, PDFOptionList, PDFString } from 'pdf-lib'

const [FIRST_SHOWN, DEFAULT_APPEARANCE] = [PDFName.of('TI'), PDFName.of('DA')]
const SMALLEST_SIZE_OF_PDF_LIB = 4
const TALLEST_LINE = 1.4

function sizeIn(list: PDFOptionList): number {
  const forAllFields = list.doc
    .getForm()
    .acroForm.dict.lookupMaybe(DEFAULT_APPEARANCE, PDFString, PDFHexString)
  const [widget] = list.acroField.getWidgets()
  const appearance =
    widget?.getDefaultAppearance() ??
    list.acroField.getDefaultAppearance() ??
    forAllFields?.decodeText() ??
    ''
  return Number(/([\d.]+)\s+Tf\b/.exec(appearance)?.[1]) || SMALLEST_SIZE_OF_PDF_LIB
}

/** Programs show a list from its first line, or from the one that the field names. */
export function showOption(list: PDFOptionList, chosen: number): void {
  const heights = list.acroField.getWidgets().map((widget) => widget.getRectangle().height)
  const fitting = Math.max(1, Math.floor(Math.min(...heights) / (sizeIn(list) * TALLEST_LINE)))
  const { dict } = list.acroField
  if (chosen < fitting) dict.delete(FIRST_SHOWN)
  else dict.set(FIRST_SHOWN, PDFNumber.of(Math.min(chosen, list.getOptions().length - fitting)))
}

const { defaultUpdateAppearances } = PDFOptionList.prototype
PDFOptionList.prototype.defaultUpdateAppearances = function (font) {
  const first = this.acroField.dict.lookupMaybe(FIRST_SHOWN, PDFNumber)?.asNumber() ?? 0
  const shown = this.getOptions().slice(first)
  const fromThere = Object.create(this, { getOptions: { value: () => shown } }) as PDFOptionList
  defaultUpdateAppearances.call(fromThere, font)
}
