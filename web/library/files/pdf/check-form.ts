import type { Change, Loss, PdfField, PdfRect } from '../contract'
import { differ, same } from './difference'
import { ofKind, type EffectOf, type Expected } from './effect'
import type { Widget } from './fields'

const NOT_WORKED_OUT =
  'A script of the file works this value out from other fields. No script runs here, so it is what it was. Fill it in as well, when it depends on what these edits change.'

const POINTS_THAT_A_FIELD_CAN_BE_OFF = 0.1
const isClose = (a: PdfRect, b: PdfRect) =>
  a.every((side, index) => Math.abs(side - b[index]!) < POINTS_THAT_A_FIELD_CAN_BE_OFF)

type Pressed = { value: PdfField['value']; isChosen?: boolean }

function filled(widget: Widget, value: PdfField['value']): Pressed {
  if (widget.isChosen === undefined) return { value }
  const { option } = widget.widget
  if (typeof value === 'boolean') return { value: value ? option! : null, isChosen: value }
  return { value, isChosen: value !== null && option === value }
}

function withNewField(all: readonly Widget[], field: PdfField): Widget[] {
  const { options = [], widgets, ...rest } = field
  const isButton = field.kind === 'checkbox' || field.kind === 'radio'
  const others = all.filter(({ place }) => place.field === field.place.field)
  const [group] = others
  const isChosen = !!field.value
  const required = field.required || !!group?.required
  const unfilled: Widget = {
    ...rest,
    required,
    options: [...options],
    ...(isButton && { isChosen }),
    widget: widgets[0]!,
  }
  const own = { ...unfilled, ...filled(unfilled, isChosen || !group ? field.value : group.value) }
  const kept = all.map((widget) => {
    if (!others.includes(widget)) return widget
    return { ...widget, required, ...(isChosen && filled(widget, field.value)) }
  })
  return [...kept, own]
}

function withChangedPlace(
  all: readonly Widget[],
  { field, change }: EffectOf<'widget'>,
  target: Widget,
): Widget[] {
  if (change !== 'removal')
    return all.map((widget) => ({
      ...widget,
      ...(widget.place.field === field &&
        change.required !== undefined && { required: change.required }),
      ...(widget === target &&
        change.rect && {
          widget: { ...widget.widget, place: { ...widget.widget.place, rect: change.rect } },
        }),
    }))
  const left = all.filter((widget) => widget !== target)
  const isOfField = ({ place }: Widget) => place.field === field
  const isStillChosen = left.some((widget) => isOfField(widget) && widget.isChosen)
  if (!target.isChosen || isStillChosen) return left
  return left.map((widget) => (isOfField(widget) ? { ...widget, value: null } : widget))
}

/** What the form has to be, from what it was. */
function due(before: readonly Widget[], expected: readonly Expected[]): Widget[] {
  let all = [...before]
  for (const { effect } of expected) {
    if (effect.kind === 'value')
      all = all.map((widget) =>
        widget.place.field === effect.field
          ? { ...widget, ...filled(widget, effect.value) }
          : widget,
      )
    if (effect.kind === 'newField') all = withNewField(all, effect.field)
    if (effect.kind === 'widget') {
      const ofField = before.filter(({ place }) => place.field === effect.field)
      const { widgetId } = ofField[effect.index]!.widget
      const target = all.find(
        ({ place, widget }) => place.field === effect.field && widget.widgetId === widgetId,
      )!
      all = withChangedPlace(all, effect, target)
    }
  }
  return all
}

function isAsDue(due: Widget, found: Widget | undefined): boolean {
  if (!found) return false
  const [
    {
      widget: { place: duePlace, option: dueOption },
      ...dueRest
    },
    {
      widget: { place, option },
      ...rest
    },
  ] = [due, found]
  const names = new Set([...Object.keys(dueRest), ...Object.keys(rest)]) as Set<keyof typeof rest>
  return (
    place.page === duePlace.page &&
    isClose(place.rect, duePlace.rect) &&
    option === dueOption &&
    [...names].every((name) => same(dueRest[name], rest[name]))
  )
}

export function compareForm(
  before: readonly Widget[],
  after: readonly Widget[],
  expected: readonly Expected[],
): { changes: Change[]; lost: Loss[] } {
  const fieldOf = ({ effect }: Expected) => {
    if (effect.kind === 'newField') return effect.field.place.field
    return effect.kind === 'value' || effect.kind === 'widget' ? effect.field : undefined
  }
  const editOf = (field: string) =>
    expected.findLast((each) => fieldOf(each) === field)?.edit ?? null

  const expectedOn = Map.groupBy(due(before, expected), ({ widget }) => widget.place.page)
  const foundOn = Map.groupBy(after, ({ widget }) => widget.place.page)
  for (const [page, widgets] of expectedOn) {
    const found = foundOn.get(page) ?? []
    for (const [index, widget] of widgets.entries())
      if (!isAsDue(widget, found[index])) {
        const { field } = widget.place
        const problem = `The new file does not have the field ${JSON.stringify(field)} as it should be.`
        differ(problem, editOf(field), widget.widget.place)
      }
  }
  const surplus = [...foundOn].find(
    ([page, widgets]) => widgets.length > (expectedOn.get(page)?.length ?? 0),
  )
  if (surplus)
    differ('The new file has a field that should not be there.', null, { page: surplus[0] })

  const values = ofKind(expected, 'value')
  const changes = [
    ...values.map(({ edit, effect: { field } }): Change => ({
      edit,
      before: { field },
      after: { field },
    })),
    ...ofKind(expected, 'newField').map(({ edit, effect }): Change => ({
      edit,
      before: null,
      after: effect.field.place,
    })),
    ...ofKind(expected, 'widget').map(({ edit, effect: { field, index, change } }): Change => {
      const { place } = before.filter((widget) => widget.place.field === field)[index]!.widget
      if (change === 'removal') return { edit, before: place, after: null }
      if (!change.rect) return { edit, before: { field }, after: { field } }
      return { edit, before: place, after: { ...place, rect: change.rect } }
    }),
  ]
  const filledIn = new Set(values.map(({ effect }) => effect.field))
  const calculated = new Set(
    after.flatMap(({ isCalculated, place: { field } }) =>
      isCalculated && !filledIn.has(field) ? field : [],
    ),
  )
  const lost: Loss[] =
    values.length && calculated.size
      ? [
          {
            what: 'calculation',
            reason: NOT_WORKED_OUT,
            places: [...calculated].map((field) => ({ field })),
          },
        ]
      : []
  return { changes, lost }
}
