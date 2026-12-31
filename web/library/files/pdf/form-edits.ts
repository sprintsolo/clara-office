import type {
  FormFieldInput,
  FormValueInput,
  FormWidgetEditInput,
} from '../../../../apps/pdf/src/shared/ipc'
import { isValidDateInput } from '../../../../apps/pdf/src/renderer/date-format'
import type { PdfContent, PdfField } from '../contract'
import { WrongPlace } from '../editing'
import { flag, integer, like, list, number, object, oneOf, text, word } from '../fields'
import { onlyWith, place } from '../rules'
import { ofKind, type Expected } from './effect'
import {
  assertOnPage,
  isTurnedOver,
  page,
  pageOf,
  placeOf,
  rect,
  rule,
  WRONG_WAY,
  type PdfRule,
} from './rule'

type Value = { value: FormValueInput }
type NewField = { field: FormFieldInput }
type WidgetEdit = Pick<FormWidgetEditInput, 'widgetId' | 'fieldName'> & {
  input: Pick<FormWidgetEditInput, 'rect' | 'required' | 'remove'>
}

const KINDS = ['text', 'checkbox', 'radio', 'choice']
const LONGEST_VALUE = 32_767
const LARGEST_FONT = 1_000
const SMALLEST_SIDE = 1
/** A dot parts the names of a field and the group that it is in. */
const NAME = '^(?=.*\\S)[^./\\\\]{1,200}$'
const isTooSmall = ([left, bottom, right, top]: readonly number[]) =>
  right! - left! < SMALLEST_SIDE || top! - bottom! < SMALLEST_SIDE
const wrongRect = (rect: FormFieldInput['rect']) =>
  (isTurnedOver(rect) && WRONG_WAY) ||
  (isTooSmall(rect) && 'a field is at least 1 point wide and high.')

const listed = (names: readonly string[]) => names.map((name) => JSON.stringify(name)).join(', ')

function fieldOf(file: PdfContent, name: string, earlier: readonly Expected[]): PdfField {
  const field = file.fields.find(({ place }) => place.field === name)
  if (field) return field
  const added = ofKind(earlier, 'newField').find(({ effect }) => effect.field.place.field === name)
  throw new WrongPlace(
    `The form has no field ${JSON.stringify(name)}.${added ? ' Pass its value to the edit that adds it.' : ''}`,
    added?.edit,
  )
}

const placesLeft = ({ place, widgets }: PdfField, earlier: readonly Expected[]) =>
  widgets.filter(
    (_, index) =>
      !ofKind(earlier, 'widget').some(
        ({ effect }) =>
          effect.field === place.field && effect.index === index && effect.change === 'removal',
      ),
  )

function assertValueStays(
  field: PdfField,
  value: PdfField['value'],
  others: readonly Expected[],
  earlierEdit: number,
): void {
  const isThere = placesLeft(field, others).some(
    ({ option }) => value === null || option === undefined || option === value,
  )
  if (!isThere)
    throw new WrongPlace(
      `Edit ${earlierEdit} and this one fill in and remove the same place of ${JSON.stringify(field.place.field)}.`,
      earlierEdit,
    )
}

function assertFilledOnce(name: string, earlier: readonly Expected[]): void {
  const other =
    ofKind(earlier, 'value').find(({ effect }) => effect.field === name) ??
    ofKind(earlier, 'newField').find(
      ({ effect: { field } }) =>
        field.place.field === name && field.kind === 'radio' && field.value,
    )
  if (other)
    throw new WrongPlace(
      `Edit ${other.edit} already fills in the field ${JSON.stringify(name)}.`,
      other.edit,
    )
}

const isGroup = ({ kind, options }: PdfField) => kind === 'radio' || !!options

function valueFor(field: PdfField, { value = '', checked }: FormValueInput): PdfField['value'] {
  const name = JSON.stringify(field.place.field)
  if (field.kind === 'checkbox' && !isGroup(field)) {
    if (checked === undefined) throw new WrongPlace(`${name} takes "checked" and no "value".`)
    return checked
  }
  if (checked !== undefined)
    throw new WrongPlace(`${name} takes a "value", which is one of ${listed(field.options ?? [])}.`)
  if (field.kind === 'text') {
    if (field.dateFormat && !isValidDateInput(value, field.dateFormat))
      throw new WrongPlace(`${name} takes a date written as ${field.dateFormat}.`)
    return value
  }
  if (!value) return null
  const amount = field.options?.filter((option) => option === value).length ?? 0
  if (amount > 1)
    throw new WrongPlace(`Two options of ${name} are called ${JSON.stringify(value)}.`)
  if (!amount && !field.takesOtherText)
    throw new WrongPlace(`${name} takes one of ${listed(field.options ?? [])}.`)
  return value
}

const ONLY_WITH_KIND: readonly [keyof FormFieldInput, FormFieldInput['kind'][]][] = [
  ['multiLine', ['text']],
  ['maxLen', ['text']],
  ['fontSize', ['text']],
  ['textAlignment', ['text']],
  ['dateFormat', ['text']],
  ['value', ['text', 'choice']],
  ['checked', ['checkbox', 'radio']],
  ['exportValue', ['radio']],
  ['options', ['choice']],
]

function wrongField({ field }: NewField): string | false | undefined {
  const { kind, value, options = [], maxLen = 0, multiLine, dateFormat } = field
  for (const [name, kinds] of ONLY_WITH_KIND) {
    const what = `the kind ${kinds.join(' or ')}`
    const problem = onlyWith({ ...field }, [name], kinds.includes(kind), what)
    if (problem) return problem
  }
  if (kind === 'radio' && field.exportValue === undefined)
    return 'a radio button takes "exportValue", which is what it chooses.'
  if (kind === 'choice') {
    if (!options.length) return 'a choice takes "options".'
    if (new Set(options).size < options.length) return '"options" are different from each other.'
    if (value && !options.includes(value)) return '"value" is one of "options".'
  }
  if (kind === 'text' && value) {
    if (maxLen && value.length > maxLen) return '"value" is longer than "maxLen".'
    if (!multiLine && /[\r\n]/.test(value))
      return 'a "value" of several lines goes with "multiLine".'
    if (dateFormat && !isValidDateInput(value, dateFormat))
      return `"value" is a date written as ${dateFormat}.`
  }
  return wrongRect(field.rect)
}

const STATE_OF_A_NEW_CHECKBOX = 'Yes'

function fieldAdded({ field }: NewField): PdfField {
  const { name, kind, pageIndex, rect, value = '', checked = false, options, exportValue } = field
  const option = kind === 'checkbox' ? STATE_OF_A_NEW_CHECKBOX : exportValue
  const valueOf = {
    text: value,
    choice: value || null,
    checkbox: checked,
    radio: checked ? exportValue! : null,
    signature: null,
  }
  return {
    place: { field: name },
    kind,
    value: valueOf[kind],
    ...(kind === 'choice' && { options }),
    ...(option && { options: [option] }),
    ...(field.dateFormat && { dateFormat: field.dateFormat }),
    required: Boolean(field.required),
    readOnly: false,
    widgets: [{ place: { page: pageIndex, rect }, ...(option && { option }) }],
  }
}

/** GenOffice adds a button to a group, and takes every other name once. */
function assertNameIsFree(
  { field: { name, kind, exportValue } }: NewField,
  file: PdfContent,
  earlier: readonly Expected[],
): void {
  const added = ofKind(earlier, 'newField').map(({ edit, effect }) => ({ edit, ...effect.field }))
  const all = [...file.fields.map((field) => ({ edit: null, ...field })), ...added]
  const called = JSON.stringify(name)
  const group = all.find(({ place }) => place.field.startsWith(`${name}.`))
  if (group) throw new WrongPlace(`${called} is the name of a group of fields.`, group.edit)
  for (const other of all.filter(({ place }) => place.field === name)) {
    if (kind !== 'radio' || other.kind !== 'radio')
      throw new WrongPlace(`The form has a field ${called} already.`, other.edit)
    if (other.options?.includes(exportValue!))
      throw new WrongPlace(`${called} has a button for ${JSON.stringify(exportValue)}.`, other.edit)
  }
}

export const FORM_EDITS: Readonly<Record<string, PdfRule>> = {
  setFormValue: rule<Value>(
    {
      value: object(
        { name: place('field'), kind: oneOf(KINDS) },
        { value: like(`^[\\s\\S]{0,${LONGEST_VALUE}}$`), checked: flag },
      ),
    },
    {},
    {
      limits:
        'A checkbox takes "checked". Every other field takes "value": for a choice and radio buttons one of the "options" that `read` gives, by its name, and an empty text for none. No script of the file runs, so "lost" names the fields that one works out.',
      changesForm: true,
      annotates: true,
      placesOf: ({ value }) => [{ field: value.name }],
      effectOf({ value }, file, earlier) {
        const field = fieldOf(file, value.name, earlier)
        assertFilledOnce(value.name, earlier)
        const name = JSON.stringify(value.name)
        if (field.kind !== value.kind)
          throw new WrongPlace(`${name} is of the kind ${field.kind}, and not ${value.kind}.`)
        if (field.readOnly && !field.isCalculated) throw new WrongPlace(`${name} is read-only.`)
        const chosen = valueFor(field, value)
        const removal = ofKind(earlier, 'widget').findLast(
          ({ effect }) => effect.field === value.name && effect.change === 'removal',
        )
        if (removal) assertValueStays(field, chosen, earlier, removal.edit)
        return { kind: 'value', field: value.name, value: chosen }
      },
      requestOf: ({ value }) => ({ formValues: [value] }),
    },
  ),
  addFormField: rule<NewField>(
    {
      field: object(
        {
          name: like(NAME),
          kind: oneOf([...KINDS, 'signature']),
          pageIndex: page,
          rect,
        },
        {
          required: flag,
          multiLine: flag,
          maxLen: integer(0, LONGEST_VALUE),
          fontSize: number(1, LARGEST_FONT),
          textAlignment: oneOf(['left', 'center', 'right']),
          value: text,
          checked: flag,
          exportValue: word,
          options: list(word, 1),
          dateFormat: like('^(?=.*[ymdHhMst])[ymdHhMst ./:,-]+$'),
        },
      ),
    },
    {},
    {
      limits:
        'Radio buttons with one "name" are a group, and each has an "exportValue" of its own. A "signature" is an empty place for one.',
      changesForm: true,
      annotates: true,
      problem: wrongField,
      placesOf: ({ field }) => [placeOf(field)],
      effectOf(edit, file, earlier) {
        const { pageIndex, rect } = edit.field
        const [left, bottom, right, top] = rect
        assertOnPage(pageOf(file, pageIndex), [
          [left, bottom],
          [right, top],
        ])
        assertNameIsFree(edit, file, earlier)
        if (edit.field.kind === 'radio' && edit.field.checked)
          assertFilledOnce(edit.field.name, earlier)
        return { kind: 'newField', field: fieldAdded(edit) }
      },
      requestOf: ({ field }) => ({ formFields: [field] }),
    },
  ),
  editFormWidget: rule<WidgetEdit>(
    {
      widgetId: place('widget'),
      fieldName: place('field'),
      input: object({}, { rect, required: flag, remove: flag }),
    },
    {},
    {
      limits:
        'Moves, resizes or removes one of the places of a field. The field goes with its last place. "required" is for the whole field.',
      changesForm: true,
      annotates: true,
      problem: ({ input: { rect, required, remove } }) =>
        remove
          ? (rect ?? required) !== undefined && '"remove" goes alone.'
          : rect === undefined
            ? required === undefined && 'name "rect", "required" or "remove".'
            : wrongRect(rect),
      placesOf: ({ fieldName }) => [{ field: fieldName }],
      effectOf({ widgetId, fieldName, input }, file, earlier) {
        const field = fieldOf(file, fieldName, earlier)
        const index = field.widgets.findIndex((widget) => widget.widgetId === widgetId)
        const name = JSON.stringify(fieldName)
        if (index < 0)
          throw new WrongPlace(
            `${name} has no place ${JSON.stringify(widgetId)}. Pass the "widgetId" that \`read\` gives for this file.`,
          )
        const twin = ofKind(earlier, 'widget').find(
          ({ effect }) => effect.field === fieldName && effect.index === index,
        )
        if (twin)
          throw new WrongPlace(
            `Edit ${twin.edit} already changes this place of ${name}.`,
            twin.edit,
          )
        if (input.remove) {
          const removal: Expected = {
            edit: earlier.length,
            effect: { kind: 'widget', field: fieldName, index, change: 'removal' },
          }
          const filled = ofKind(earlier, 'value').find(({ effect }) => effect.field === fieldName)
          if (filled)
            assertValueStays(field, filled.effect.value, [...earlier, removal], filled.edit)
          return removal.effect
        }
        const { rect, required } = input
        const other = ofKind(earlier, 'widget').find(
          ({ effect: { field, change } }) =>
            field === fieldName && change !== 'removal' && change.required === !required,
        )
        if (required !== undefined && other)
          throw new WrongPlace(`Edit ${other.edit} sets "required" of ${name} already.`, other.edit)
        if (rect) {
          const [left, bottom, right, top] = rect
          assertOnPage(pageOf(file, field.widgets[index]!.place.page), [
            [left, bottom],
            [right, top],
          ])
        }
        return {
          kind: 'widget',
          field: fieldName,
          index,
          change: { ...(rect && { rect }), ...(required !== undefined && { required }) },
        }
      },
      requestOf: ({ widgetId, fieldName, input }) => ({
        formWidgetEdits: [{ widgetId, fieldName, ...input }],
      }),
    },
  ),
}
