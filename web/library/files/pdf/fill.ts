import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFSignature,
  PDFString,
  PDFTextField,
  pdfDocEncodingDecode,
  type PDFDocument,
  type PDFField,
  type PDFForm,
  type PDFObject,
} from 'pdf-lib'
import { fontCoversText } from '../../../../apps/pdf/src/main/font-cmap'
import { applyFormFields } from '../../../../apps/pdf/src/main/save-pdf'
import type {
  FormFieldInput,
  FormValueInput,
  FormWidgetEditInput,
} from '../../../../apps/pdf/src/shared/ipc'
import {
  drawAllInsteadOfAsking,
  drawFieldsWithFonts,
  isWrittenFromTheRight,
} from '../../../pdf/draw-fields'
import { lettersDrawnFor } from '../../../pdf/drawn-letters'
import { EditFailure } from '../editing'
import { formOf } from './form'
import { showOption } from './lists'
import { loadKoreanFont, loadStandIn } from './own-fonts'
import type { Request } from './rule'

const key = (text: string) => PDFName.of(text)
const [VALUE, KIDS, APPEARANCE, RECT] = [key('V'), key('Kids'), key('AP'), key('Rect')]
const [FORMATTED_VALUE, CHOSEN_INDEXES] = [key('RV'), key('I')]
const [CALCULATION_ORDER, OPTIONS, LONGEST] = [key('CO'), key('Opt'), key('MaxLen')]
const NONE = key('Off')

const fonts = () => [loadKoreanFont(), loadStandIn('arial', 'Regular')!]
const covers = (text: string) => (font: Buffer) =>
  fontCoversText(font, text.replace(/[\n\r]/g, ' '))
const fontFor = (text: string) => fonts().find(covers(text)) ?? null
drawFieldsWithFonts(fontFor, () => {})

function assertDrawable(field: string, text: string): void {
  const letters = lettersDrawnFor(text)
  const called = `the field ${JSON.stringify(field)}`
  if (isWrittenFromTheRight(letters))
    throw new Error(`Text that is written from the right can not be shown in ${called}.`)
  if (fontFor(letters)) return
  const missing = [...new Set(letters)].filter((letter) => letter.trim() && !fontFor(letter))
  const which = missing.length ? missing.join(' ') : 'all of these letters together'
  throw new Error(`No font here can write ${which} in ${called}.`)
}

const isText = (object: PDFObject | undefined): object is PDFString | PDFHexString =>
  object instanceof PDFString || object instanceof PDFHexString

const inherited = (field: PDFField, name: PDFName) =>
  field.doc.context.lookup(field.acroField.getInheritableAttribute(name))

function setText(field: PDFTextField, text: string): void {
  if (!field.isMultiline() && /[\r\n]/.test(text)) throw new Error('The field takes one line.')
  const most = inherited(field, LONGEST)
  if (most instanceof PDFNumber && text.length > most.asNumber())
    throw new Error(`The field takes ${most} letters at most, and the value has ${text.length}.`)
  field.setText(text)
  field.acroField.dict.delete(FORMATTED_VALUE)
}

type Choice = PDFDropdown | PDFOptionList

/** pdf-lib writes the name of the option in the place of its code. A field without a value shows its default one. */
function choose(field: Choice, option: string): void {
  const { dict } = field.acroField
  dict.delete(CHOSEN_INDEXES)
  if (!option) return dict.set(VALUE, PDFHexString.of(''))
  const known = field.getOptions().indexOf(option)
  const takesOther = field instanceof PDFDropdown && field.isEditable()
  if (known < 0 && !takesOther) throw new Error(`${JSON.stringify(option)} is no option.`)
  const code = field.acroField.getOptions()[known]?.value.decodeText() ?? option
  dict.set(VALUE, PDFHexString.fromText(code))
}

function draw(field: PDFField): void {
  if (field instanceof PDFSignature) return
  if (field instanceof PDFOptionList) {
    const [chosen] = field.acroField.getValues().map((value) => value.decodeText())
    const codes = field.acroField.getOptions().map(({ value }) => value.decodeText())
    showOption(field, Math.max(0, codes.indexOf(chosen!)))
  }
  field.defaultUpdateAppearances(field.doc.getForm().getDefaultFont())
}

type Button = PDFCheckBox | PDFRadioGroup
const isButton = (field: PDFField): field is Button =>
  field instanceof PDFCheckBox || field instanceof PDFRadioGroup

/** What the places of a field choose, one for each of them, when they are not called by it. */
function namesOf(field: PDFField): PDFArray | undefined {
  const names = inherited(field, OPTIONS)
  return names instanceof PDFArray ? names : undefined
}

function statesOf(field: Button): { state: PDFName; option: string }[] {
  const names = namesOf(field)
  return field.acroField.getWidgets().flatMap((widget, index) => {
    const state = widget.getOnValue()
    if (!state) return []
    const named = names && index < names.size() ? names.lookup(index) : undefined
    const option = isText(named) ? named.decodeText() : pdfDocEncodingDecode(state.asBytes())
    return { state, option }
  })
}

/** LibreOffice names the look of a box that is not chosen as if it were another choice, so no program knows which is which. */
const hasTwoLooksForChosen = (field: Button) =>
  field.acroField.getWidgets().some((widget) => {
    const looks = widget.getAppearances()?.normal
    return looks instanceof PDFDict && looks.keys().filter((state) => state !== NONE).length > 1
  })

function setState(field: Button, state: PDFName): void {
  field.acroField.dict.set(VALUE, state)
  for (const widget of field.acroField.getWidgets())
    widget.setAppearanceState(widget.getOnValue() === state ? state : NONE)
}

function press(field: Button, { value, checked }: FormValueInput): void {
  if (!statesOf(field).length || hasTwoLooksForChosen(field)) draw(field)
  const found = statesOf(field).find(({ option }) => checked ?? option === value)
  setState(field, found?.state ?? NONE)
}

const isRef = (each: unknown): each is PDFRef => each instanceof PDFRef

function refsOfPlaces(field: PDFField): PDFRef[] {
  const kids = field.acroField.dict.lookup(KIDS)
  return kids instanceof PDFArray ? kids.asArray().filter(isRef) : [field.ref]
}

function takeOut(holder: PDFArray | undefined, ref: PDFRef): void {
  for (let index = (holder?.size() ?? 0) - 1; index >= 0; index--)
    if (holder!.get(index) === ref) holder!.remove(index)
}

const sidesOf = (dict: PDFDict) =>
  dict
    .lookup(RECT, PDFArray)
    .asArray()
    .map((side) => (side instanceof PDFNumber ? side.asNumber() : 0)) as [
    number,
    number,
    number,
    number,
  ]
const sizeOf = ([x1, y1, x2, y2]: readonly [number, number, number, number]) => [
  Math.abs(x2 - x1),
  Math.abs(y2 - y1),
]
const SMALLEST_CHANGE = 0.01

const ONE_NAME = /^[!-~]+$/

class FilledForm {
  readonly #form: PDFForm
  #byName: Map<string, PDFField[]> | undefined
  readonly gone = new Set<PDFRef>()

  constructor(private readonly document: PDFDocument) {
    this.#form = formOf(document)
  }

  /** A form can have several fields of one name, which programs fill in together. */
  #fieldsNamed(name: string): PDFField[] {
    this.#byName ??= Map.groupBy(this.#form.getFields(), (field) => field.getName())
    return this.#byName.get(name) ?? []
  }

  fillIn(input: FormValueInput): void {
    const { name, value = '' } = input
    const fields = this.#fieldsNamed(name)
    if (!fields.length) throw new Error(`pdf-lib finds no field ${JSON.stringify(name)}.`)
    for (const field of fields) {
      if (isButton(field)) {
        press(field, input)
        continue
      }
      if (field instanceof PDFTextField) setText(field, value)
      else if (field instanceof PDFDropdown || field instanceof PDFOptionList) choose(field, value)
      else throw new Error(`${JSON.stringify(name)} can not be filled in.`)
      assertDrawable(name, field instanceof PDFOptionList ? field.getOptions().join('\n') : value)
      draw(field)
    }
  }

  addField(input: FormFieldInput): void {
    const { name, kind, value = '', options = [], exportValue } = input
    const [group] = this.#fieldsNamed(name)
    const names = group && namesOf(group)?.asArray().slice(0, group.acroField.getWidgets().length)
    for (const text of [value, ...options]) assertDrawable(name, text)
    applyFormFields(this.document, [input])
    this.#byName = undefined
    const [field] = this.#fieldsNamed(name)
    if (group && kind === 'radio')
      this.#nameButton(field as PDFRadioGroup, names, exportValue!, input.checked)
    else if (field && (kind === 'text' || kind === 'choice')) draw(field)
  }

  /** pdf-lib calls the new button by its number, also when the others are not, or one of them has that number. */
  #nameButton(
    group: PDFRadioGroup,
    names: readonly PDFObject[] | undefined,
    option: string,
    isChosen = false,
  ): void {
    if (!names && !ONE_NAME.test(option))
      throw new Error('A new button of this group takes an "exportValue" of Latin letters alone.')
    const [widget, ...others] = group.acroField.getWidgets().toReversed()
    const taken = new Set(others.map((other) => other.getOnValue()))
    let number = others.length
    while (taken.has(key(String(number)))) number++
    const state = key(names ? String(number) : option)
    const given = widget!.getOnValue()!
    for (const [, looks] of widget!.dict.lookup(APPEARANCE, PDFDict).entries()) {
      const states = this.document.context.lookup(looks, PDFDict)
      const look = states.get(given)!
      states.delete(given)
      states.set(state, look)
    }
    const { dict } = group.acroField
    if (names)
      dict.set(OPTIONS, this.document.context.obj([...names, PDFHexString.fromText(option)]))
    else dict.delete(OPTIONS)
    if (isChosen) setState(group, state)
  }

  changePlace({ widgetId, fieldName, rect, required, remove }: FormWidgetEditInput): void {
    const isPlace = (ref: PDFRef) => ref.objectNumber === Number.parseInt(widgetId)
    const fields = this.#fieldsNamed(fieldName)
    const field = fields.find((each) => refsOfPlaces(each).some(isPlace))
    const ref = field && refsOfPlaces(field).find(isPlace)
    if (!field || !ref)
      throw new Error(`${widgetId} is no place of the field ${JSON.stringify(fieldName)}.`)
    if (remove) return this.#remove(field, ref)
    if (required) fields.forEach((each) => each.enableRequired())
    if (required === false) fields.forEach((each) => each.disableRequired())
    if (!rect) return
    const { context } = this.document
    const place = context.lookup(ref, PDFDict)
    const before = sizeOf(sidesOf(place))
    place.set(RECT, context.obj([...rect]))
    const isResized = sizeOf(rect).some(
      (side, axis) => Math.abs(side - before[axis]!) > SMALLEST_CHANGE,
    )
    if (isResized) draw(field)
  }

  /** pdf-lib can not remove a field without a look, and leaves a group on the button that is gone. */
  #remove(field: PDFField, place: PDFRef): void {
    const index = refsOfPlaces(field).indexOf(place)
    this.gone.add(place)
    for (const page of this.document.getPages()) takeOut(page.node.Annots(), place)
    if (field.acroField.getWidgets().length > 1) {
      field.acroField.removeWidget(index)
      const names = isButton(field) && namesOf(field)
      if (names && index < names.size()) names.remove(index)
      if (
        isButton(field) &&
        !statesOf(field).some(({ state }) => state === inherited(field, VALUE))
      )
        setState(field, NONE)
      return
    }
    const { acroForm } = this.#form
    takeOut(acroForm.dict.lookupMaybe(CALCULATION_ORDER, PDFArray), field.ref)
    acroForm.removeField(field.acroField)
    this.gone.add(field.ref)
    this.#byName = undefined
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function changeForm(
  document: PDFDocument,
  requests: readonly Request[],
): ReadonlySet<PDFRef> {
  const changesForm = ({ formValues, formFields, formWidgetEdits }: Request) =>
    formValues ?? formFields ?? formWidgetEdits
  const firstEdit = requests.findIndex(changesForm)
  if (firstEdit < 0) return new Set()
  const form = new FilledForm(document)
  for (const [edit, { formValues, formFields, formWidgetEdits }] of requests.entries())
    try {
      formValues?.forEach((each) => form.fillIn(each))
      formFields?.forEach((each) => form.addField(each))
      formWidgetEdits?.forEach((each) => form.changePlace(each))
    } catch (error) {
      throw new EditFailure('apply', edit, messageOf(error))
    }
  const [notShown] = drawAllInsteadOfAsking(document)
  if (notShown)
    throw new EditFailure(
      'apply',
      firstEdit,
      `The file leaves it to each program to draw its fields, and some then show no values. The field ${JSON.stringify(notShown.getName())} can not be drawn here instead.`,
    )
  return form.gone
}
