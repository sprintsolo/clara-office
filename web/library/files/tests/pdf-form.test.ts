import { afterEach, describe, expect, test } from 'vitest'
import type { Edit } from '../contract'
import {
  addField,
  box,
  changePlace,
  dropdown,
  entryOf,
  fieldOf,
  fill,
  FIRST_FIELD,
  formOf,
  listBox,
  LOOK,
  lookOf,
  objectsOf,
  radioButtons,
  textField,
  valuesOf,
  written,
} from './forms'
import { editingProcesses, edits } from './library'
import { done, read } from './pdf-edits'
import { withXfa } from './pdfs'

const READ_ONLY = 1
const CITIES = '[(S) (Seoul)] [(B) (Busan)] [(J) (Jeju)]'

afterEach(() => expect(editingProcesses()).toEqual([]))

const filled = async (source: Uint8Array, ...list: Edit[]) => {
  const answer = done(await edits(source, ...list))
  return { answer, content: await read(answer.bytes), objects: await objectsOf(answer.bytes) }
}

describe('a form is filled in', () => {
  test('with text, choices and marks, and the other fields are as they were', async () => {
    const source = formOf([
      ...radioButtons('size', ['Small', 'Large']),
      textField('name', '/V (Old)'),
      textField('other', '/V (Kept)'),
      box('agree', 'Yes'),
      dropdown('city', CITIES),
      listBox('fruit', '(Apple) (Pear)'),
    ])
    const { answer, content, objects } = await filled(
      source,
      fill('name', 'text', '홍길동'),
      fill('agree', 'checkbox', true),
      fill('size', 'radio', 'Large'),
      fill('city', 'choice', 'Busan'),
      fill('fruit', 'choice', 'Pear'),
    )
    expect(valuesOf(content)).toEqual({
      ...{ size: 'Large', name: '홍길동', other: 'Kept' },
      ...{ agree: true, city: 'Busan', fruit: 'Pear' },
    })
    expect(answer.changes[0]).toEqual({
      edit: 0,
      before: { field: 'name' },
      after: { field: 'name' },
    })
    expect(answer.lost).toBeUndefined()
    expect(lookOf(objects.get(FIRST_FIELD + 3)!).fonts[0]).toMatch(/\+ClaraSansKR$/)
    expect(entryOf(objects.get(FIRST_FIELD + 4), 'AP')).toBeUndefined()
    expect(entryOf(objects.get(FIRST_FIELD + 6), 'V')).toBe('<FEFF0042>')
    expect(entryOf(objects.get(FIRST_FIELD + 6), 'Ff')).toBe(String(1 << 17))
  })

  describe('that leaves it to each program to draw the fields', () => {
    const ASKS = '/NeedAppearances true'
    const PUSHED = 1 << 16
    const printButton = `/FT /Btn /Ff ${PUSHED} /T (print)`

    test('and has a look of its own then', async () => {
      const source = formOf(
        [textField('name'), textField('other', `/V ${written('그대로')}`), printButton],
        ASKS,
      )
      const { objects } = await filled(source, fill('name', 'text', '김하늘'))
      const form = [...objects.values()].find((object) => entryOf(object, 'Fields'))
      expect(entryOf(form, 'NeedAppearances')).toBeUndefined()
      for (const index of [0, 1])
        expect(lookOf(objects.get(FIRST_FIELD + index)!).fonts[0]).toMatch(/\+ClaraSansKR$/)
      expect(entryOf(objects.get(FIRST_FIELD + 2), 'AP')).toBeDefined()
    })

    test('and is refused when one of them can not be drawn', async () => {
      const source = formOf([box('agree', 'Yes'), textField('other', `/V ${written('😀')}`)], ASKS)
      expect(await edits(source, fill('agree', 'checkbox', true))).toMatchObject({
        ...{ status: 'failed', step: 'apply', edit: 0 },
        reason: expect.stringContaining('"other"'),
      })
      const buttons = [
        `/FT /Btn /Ff ${1 << 15} /T (size) /V /Small /Kids [103 0 R]`,
        '/Parent 102 0 R /AS /Small',
      ]
      const withoutLooks = formOf([...buttons, textField('name')], ASKS)
      expect(await edits(withoutLooks, fill('name', 'text', 'Kim'))).toMatchObject({
        ...{ status: 'failed', step: 'apply', edit: 0 },
        reason: expect.stringContaining('"size"'),
      })
    })
  })

  test('and a value has the font of its field, and the line ends of any system', async () => {
    const SEVERAL_LINES = 1 << 12
    const source = formOf([
      textField('name', '/DA (/TiRo 12 Tf 0 g)'),
      textField('address', `/Ff ${SEVERAL_LINES} /Rect [20 64 200 110]`),
    ])
    const lookWith = async (address: string) => {
      const { objects } = await filled(
        source,
        fill('name', 'text', 'Hong Gildong'),
        fill('address', 'text', address),
      )
      return [0, 1].map((index) => lookOf(objects.get(FIRST_FIELD + index)!))
    }
    const [name, address] = await lookWith('12 Teheran-ro\r\nGangnam-gu\r\nSeoul')
    expect(name!.fonts).toEqual(['/Times-Roman'])
    expect(address).toEqual((await lookWith('12 Teheran-ro\nGangnam-gu\nSeoul'))[1])
  })

  test('and a box shows its mark when the look without one has a name of its own', async () => {
    const source = formOf([
      `/FT /Btn /T (agree) /V /Off /AS /Off /AP << /N << /#E2#98#90 ${LOOK} /#E2#98#92 ${LOOK} >> >>`,
    ])
    const { content, answer, objects } = await filled(source, fill('agree', 'checkbox', true))
    expect(valuesOf(content)).toEqual({ agree: true })
    const without = await filled(answer.bytes, fill('agree', 'checkbox', false))
    const lines = (all: typeof objects) =>
      lookOf(all.get(FIRST_FIELD)!).drawing.match(/ l$/gm)!.length
    expect(lines(objects)).toBeGreaterThan(lines(without.objects))
  })

  test('and a button that is called in other letters', async () => {
    const source = formOf(radioButtons('size', ['#EC#9E#91', 'b']))
    const [option] = fieldOf(await read(source), 'size').options!
    const { content } = await filled(source, fill('size', 'radio', option!))
    expect(fieldOf(content, 'size').value).toBe(option)
  })

  test('and emptied', async () => {
    const source = formOf([
      ...radioButtons('size', ['Small', 'Large'], { chosen: 'Small' }),
      textField('name', '/V (Old)'),
      box('agree', 'Yes', 'Yes'),
      dropdown('city', CITIES, '/V (S) /DV (S)'),
    ])
    const before = { size: 'Small', name: 'Old', agree: true, city: 'Seoul' }
    expect(valuesOf(await read(source))).toEqual(before)
    const { content } = await filled(
      source,
      fill('name', 'text', ''),
      fill('agree', 'checkbox', false),
      fill('size', 'radio', ''),
      fill('city', 'choice', ''),
    )
    expect(valuesOf(content)).toEqual({ size: null, name: '', agree: false, city: null })
  })

  test('in every place of its name', async () => {
    const twins = formOf([
      textField('date', '/V (Old)'),
      textField('date', '/V (Old)'),
      box('agree', 'One'),
      box('agree', 'Two'),
    ])
    const { objects } = await filled(
      twins,
      fill('date', 'text', '2027-01-01'),
      fill('agree', 'checkbox', 'Two'),
    )
    const [first, second, one, two] = [0, 1, 2, 3].map((index) => objects.get(FIRST_FIELD + index)!)
    for (const field of [first!, second!]) {
      expect(entryOf(field, 'V')).toBe(entryOf(first, 'V'))
      expect(lookOf(field).drawing).toContain('Tj')
    }
    expect([entryOf(one, 'AS'), entryOf(two, 'AS')]).toEqual(['/Off', '/Two'])
  })

  test('with the buttons that their group calls otherwise', async () => {
    const more = `/Opt [${written('작게')} ${written('크게')}]`
    const source = formOf(radioButtons('size', ['b', 'a'], { more }))
    expect(fieldOf(await read(source), 'size').options).toEqual(['작게', '크게'])
    const { content, objects } = await filled(source, fill('size', 'radio', '크게'))
    expect(fieldOf(content, 'size').value).toBe('크게')
    expect(entryOf(objects.get(FIRST_FIELD), 'V')).toBe('/a')
  })

  test('without the formatted text of before', async () => {
    const RICH = 1 << 25
    const source = formOf([textField('note', `/V (Old) /RV (<p>Old</p>) /Ff ${RICH}`)])
    const { objects } = await filled(source, fill('note', 'text', 'New'))
    expect(entryOf(objects.get(FIRST_FIELD), 'RV')).toBeUndefined()
  })

  test('with an option that is far down in a list', async () => {
    const options = Array.from({ length: 40 }, (_, index) => `(Option ${index})`).join(' ')
    const source = formOf([listBox('long', options, '/Rect [20 40 200 100]')])
    const { objects } = await filled(source, fill('long', 'choice', 'Option 30'))
    const { drawing } = lookOf(objects.get(FIRST_FIELD)!)
    const chosen = Buffer.from('Option 30').toString('hex').toUpperCase()
    const linesBefore = drawing.split('Tj').findIndex((line) => line.includes(chosen))
    expect(linesBefore).toBeGreaterThanOrEqual(0)
    expect(linesBefore).toBeLessThan(4)
  })

  test.each([
    ['of a list that sorts them', 'pear'],
    ['that is wider than its list', 'Seoul Gangnam Teheran-ro 123'],
  ])('with an option %s, which is marked', async (_, option) => {
    const SORTS = 1 << 19
    const list = listBox(
      'fruit',
      `(Zebra) (Apple) (${option}) (kiwi) (Fig)`,
      `/Ff ${SORTS} /Rect [20 40 90 70]`,
    )
    const { objects } = await filled(formOf([list]), fill('fruit', 'choice', option))
    const { drawing } = lookOf(objects.get(FIRST_FIELD)!)
    const MARK = /0\.6 0\.75\d+ 0\.85\d+ rg/
    expect(drawing).toMatch(MARK)
    const [, firstLine] = /<([0-9A-F]+)> Tj/.exec(drawing)!
    expect(Buffer.from(firstLine!, 'hex').toString()).toBe(option)
  })

  test('and the answer names what a script would work out from it', async () => {
    const CALCULATES = '/AA << /C << /S /JavaScript /JS (AFSimple_Calculate\\("SUM", "a"\\);) >> >>'
    const source = formOf([
      textField('a', '/V (1)'),
      textField('total', `/V (1) /Ff ${READ_ONLY} ${CALCULATES}`),
    ])
    expect(fieldOf(await read(source), 'total').isCalculated).toBe(true)
    const { answer, content } = await filled(source, fill('a', 'text', '2'))
    expect(answer.lost).toEqual([
      { what: 'calculation', reason: expect.any(String), places: [{ field: 'total' }] },
    ])
    expect(valuesOf(content)).toEqual({ a: '2', total: '1' })
    const whole = await filled(source, fill('a', 'text', '2'), fill('total', 'text', '2'))
    expect(whole.answer.lost).toBeUndefined()
    expect(valuesOf(whole.content)).toEqual({ a: '2', total: '2' })
  })
})

describe('a value that the field does not take is refused', () => {
  const DATE = '/AA << /F << /S /JavaScript /JS (AFDate_FormatEx\\("yyyy-mm-dd"\\);) >> >>'
  const source = formOf([
    textField('name', '/MaxLen 5'),
    textField('locked', `/Ff ${READ_ONLY} /V (Kept)`),
    box('agree', 'Yes'),
    dropdown('city', CITIES),
    dropdown('twice', '[(1) (Same)] [(2) (Same)]'),
    dropdown('open', '(Seoul)', '', 1 << 18),
    listBox('odd', '(\\360) (Pear)'),
    textField('day', DATE),
  ])
  test.each<[string, Edit, string]>([
    ['a name that is not there', fill('nmae', 'text', 'x'), 'no field "nmae"'],
    ['another kind', fill('name', 'choice', 'x'), 'of the kind text'],
    ['a longer text', fill('name', 'text', '123456'), 'takes 5 letters at most'],
    ['a second line', fill('name', 'text', 'a\nb'), 'takes one line'],
    ['a field that is read-only', fill('locked', 'text', 'x'), 'read-only'],
    ['another option', fill('city', 'choice', 'Paris'), 'takes one of "Seoul", "Busan", "Jeju"'],
    ['the code of an option', fill('city', 'choice', 'S'), 'takes one of "Seoul"'],
    ['an option that is there twice', fill('twice', 'choice', 'Same'), 'Two options'],
    ['a mark as a text', fill('agree', 'checkbox', 'Yes'), 'takes "checked"'],
    [
      'a letter that no font has',
      fill('name', 'text', '\u{12000}'),
      'No font here can write \u{12000}',
    ],
    ['text from the right', fill('name', 'text', 'שלום'), 'written from the right'],
    ['a date of another form', fill('day', 'text', '1 Jan 2027'), 'written as yyyy-mm-dd'],
  ])('%s', async (_, edit, reason) => {
    const good = fill('name', 'text', 'Kim')
    const list = JSON.stringify(edit).includes('"name":"name"') ? [edit] : [good, edit]
    expect(await edits(source, ...list)).toEqual({
      status: 'failed',
      edit: list.length - 1,
      earlierEdit: null,
      step: expect.stringMatching(/^(address|apply)$/),
      reason: expect.stringContaining(reason),
      places: expect.any(Array),
    })
  })

  test('but a choice that takes another text gets it', async () => {
    const { content } = await filled(
      source,
      fill('open', 'choice', '대전'),
      fill('day', 'text', '2027-01-01'),
    )
    expect(valuesOf(content)).toMatchObject({ open: '대전', day: '2027-01-01' })
  })

  test('and a field is filled in once', async () => {
    const [one, two] = [fill('name', 'text', 'Kim'), fill('name', 'text', 'Lee')]
    expect(await edits(source, one, two)).toMatchObject({ edit: 1, earlierEdit: 0 })
  })
})

describe('fields', () => {
  const source = formOf([textField('name', '/V (Kim)'), textField('other', '/V (Lee)')])

  test('of every kind are added', async () => {
    const { answer, content } = await filled(
      source,
      addField({ name: '이름', kind: 'text', value: '홍길동', required: true, maxLen: 9 }),
      addField({ name: 'day', kind: 'text', dateFormat: 'yyyy-mm-dd', rect: [220, 60, 380, 78] }),
      addField({ name: 'agree', kind: 'checkbox', checked: true, rect: [220, 80, 232, 92] }),
      addField({ name: 'size', kind: 'radio', exportValue: '작게', rect: [240, 80, 252, 92] }),
      addField({
        ...{ name: 'size', kind: 'radio', exportValue: '크게', checked: true },
        rect: [260, 80, 272, 92],
      }),
      addField({
        ...{ name: 'city', kind: 'choice', options: ['서울', 'Busan'], value: '서울' },
        rect: [220, 20, 380, 38],
      }),
      addField({ name: 'sign', kind: 'signature', rect: [280, 80, 380, 98] }),
    )
    expect(valuesOf(content)).toEqual({
      ...{ name: 'Kim', other: 'Lee', 이름: '홍길동', day: '', agree: true },
      ...{ size: '크게', city: '서울', sign: null },
    })
    expect(fieldOf(content, '이름')).toMatchObject({ required: true, readOnly: false })
    expect(fieldOf(content, 'day').dateFormat).toBe('yyyy-mm-dd')
    expect(answer.changes[0]).toEqual({ edit: 0, before: null, after: { field: '이름' } })
  })

  test('are added with a size of their letters', async () => {
    const { objects } = await filled(
      source,
      addField({ name: 'phone', kind: 'text', value: '02-123', fontSize: 14 }),
    )
    const looks = [...objects.values()].filter((object) => entryOf(object, 'AP')).map(lookOf)
    expect(looks.map(({ drawing }) => drawing)).toEqual([expect.stringMatching(/ 14 Tf/)])
    const field = [...objects.values()].find((object) => entryOf(object, 'DA')?.includes('14'))
    expect(entryOf(field, 'DA')).toMatch(/^\( ?\/Helv 14 Tf +0 g\)$/)
  })

  test('are added to a group, also after a button is gone', async () => {
    const group = formOf(radioButtons('size', ['Small', 'Large'], { chosen: 'Small' }))
    const rect = [220, 80, 232, 92]
    const button = (exportValue: string, more: object = {}) =>
      addField({ name: 'size', kind: 'radio', exportValue, rect, ...more })
    const added = await filled(group, button('Huge', { checked: true }))
    expect(fieldOf(added.content, 'size')).toMatchObject({
      value: 'Huge',
      options: ['Small', 'Large', 'Huge'],
    })
    expect(await edits(group, button('아주 큼'))).toMatchObject({ status: 'failed', step: 'apply' })
    const calledByNumber = { chosen: '2', more: '/Opt [(A) (B) (C)]' }
    const named = formOf(radioButtons('size', ['0', '1', '2'], calledByNumber))
    const without = await filled(named, changePlace(await read(named), 'size', { remove: true }))
    const more = await filled(without.answer.bytes, button('D'))
    expect(fieldOf(more.content, 'size')).toMatchObject({ value: 'C', options: ['B', 'C', 'D'] })
  })

  test('are moved, resized and made required', async () => {
    const content = await read(source)
    const {
      answer,
      content: after,
      objects,
    } = await filled(
      source,
      changePlace(content, 'name', { rect: [220, 100, 390, 130], required: true }),
    )
    expect(fieldOf(after, 'name')).toMatchObject({
      required: true,
      widgets: [{ place: { page: 0, rect: [220, 100, 390, 130] } }],
    })
    expect(lookOf(objects.get(FIRST_FIELD)!).drawing).toContain('Tj')
    expect(answer.changes).toEqual([
      {
        edit: 0,
        before: fieldOf(content, 'name').widgets[0]!.place,
        after: { page: 0, rect: [220, 100, 390, 130] },
      },
    ])
  })

  test('are removed with what they said', async () => {
    const { answer, content } = await filled(
      source,
      changePlace(await read(source), 'name', { remove: true }),
    )
    expect(valuesOf(content)).toEqual({ other: 'Lee' })
    expect(Buffer.from(answer.bytes).includes('(Kim)')).toBe(false)
  })

  test('go one place after the other, and a group forgets the button that is gone', async () => {
    const group = formOf(radioButtons('size', ['Small', 'Large'], { chosen: 'Small' }))
    const before = await read(group)
    expect(fieldOf(before, 'size').value).toBe('Small')
    const one = await filled(group, changePlace(before, 'size', { remove: true }))
    expect(fieldOf(one.content, 'size')).toMatchObject({ value: null, options: ['Large'] })
    const [first, second] = [0, 1].map((index) =>
      changePlace(before, 'size', { remove: true }, index),
    )
    expect(valuesOf((await filled(group, first!, second!)).content)).toEqual({})
  })

  test('are not made required and not required at once', async () => {
    const group = formOf(radioButtons('size', ['Small', 'Large']))
    const content = await read(group)
    const [on, off] = [true, false].map((required, index) =>
      changePlace(content, 'size', { required }, index),
    )
    expect(await edits(group, on!, off!)).toMatchObject({
      ...{ status: 'failed', step: 'address', edit: 1, earlierEdit: 0 },
    })
  })

  test.each<[string, object, string]>([
    ['a name that is taken', { name: 'name', kind: 'text' }, 'has a field "name" already'],
    ['a name with a dot', { name: 'a.b', kind: 'text' }, '"field.name" must be'],
    ['a radio button without its value', { name: 'x', kind: 'radio' }, 'takes "exportValue"'],
    ['a choice of nothing', { name: 'x', kind: 'choice' }, 'takes "options"'],
    [
      'an option that no font can write',
      { name: 'x', kind: 'choice', options: ['A', '\u{12000}'] },
      'No font here can write \u{12000}',
    ],
    [
      'a place outside of the page',
      { name: 'x', kind: 'text', rect: [900, 9, 990, 30] },
      'outside',
    ],
    ['a page that is not there', { name: 'x', kind: 'text', pageIndex: 7 }, 'no page 7'],
    [
      'a date in brackets',
      { name: 'x', kind: 'text', dateFormat: 'd) mmm yyyy' },
      '"field.dateFormat" must be',
    ],
    ['a value longer than allowed', { name: 'x', kind: 'text', maxLen: 1, value: 'ab' }, 'longer'],
  ])('are not added with %s', async (_, field, reason) => {
    expect(await edits(source, addField(field))).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining(reason),
    })
  })
})

test('a form that is there in XFA as well is not changed', async () => {
  const source = withXfa()
  for (const edit of [fill('name', 'text', 'Lee'), addField({ name: 'x', kind: 'text' })])
    expect(await edits(source, edit)).toEqual({
      status: 'unsupported',
      edit: 0,
      reason: expect.stringContaining('XFA'),
    })
})
