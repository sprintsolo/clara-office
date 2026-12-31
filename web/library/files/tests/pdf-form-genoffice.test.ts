import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test, vi } from 'vitest'
import { savePdfToPath } from '../../../../apps/pdf/src/main/save-pdf'
import {
  buildStamps,
  DEFAULT_HEADER_FOOTER,
  DEFAULT_WATERMARK,
} from '../../../../apps/pdf/src/renderer/stamps'
import type {
  FormFieldInput,
  FormValueInput,
  SavePdfRequest,
  StampInput,
} from '../../../../apps/pdf/src/shared/ipc'
import {
  box,
  dropdown,
  entryOf,
  FIRST_FIELD,
  formOf,
  listBox,
  LOOK,
  lookOf,
  objectsOf,
  radioButtons,
  textField,
  written,
} from './forms'
import { pdfOf } from './pdfs'
import { pngOf, RED } from './pictures'

const folder = mkdtempSync(join(tmpdir(), 'genoffice-forms-'))
afterAll(() => rmSync(folder, { recursive: true }))

let files = 0
async function saved(source: Uint8Array, change: Partial<SavePdfRequest>) {
  const path = join(folder, `${++files}.pdf`)
  writeFileSync(path, source)
  const request = { path, markups: [], drawings: [], formValues: [], stamps: [], ...change }
  const skipped = Object.values(await savePdfToPath(path, path, request)).flat()
  expect(skipped).toEqual([])
  const bytes = new Uint8Array(readFileSync(path))
  const objects = await objectsOf(bytes)
  return { bytes, field: (index = 0) => objects.get(FIRST_FIELD + index)! }
}
const filled = (source: Uint8Array, value: FormValueInput) => saved(source, { formValues: [value] })
const removed = (source: Uint8Array, index: number, fieldName: string) =>
  saved(source, {
    formWidgetEdits: [{ widgetId: `${FIRST_FIELD + index}R`, fieldName, remove: true }],
  })
const newField: FormFieldInput = {
  name: 'new',
  kind: 'text',
  pageIndex: 0,
  rect: [220, 40, 380, 58],
}

const CITIES = '[(S) (Seoul)] [(B) (Busan)]'
const TAKES_ANOTHER_TEXT = 1 << 18
const READ_ONLY = 1

describe('GenOffice fills in a form', () => {
  test('and lets a list of options take any text afterwards', async () => {
    const { field } = await filled(formOf([dropdown('city', CITIES)]), {
      ...{ name: 'city', kind: 'choice', value: 'B' },
    })
    expect(Number(entryOf(field(), 'Ff')) & TAKES_ANOTHER_TEXT).toBeTruthy()
  })

  test('with the name of an option in the place of its value', async () => {
    const { field } = await filled(formOf([dropdown('city', CITIES)]), {
      ...{ name: 'city', kind: 'choice', value: 'Busan' },
    })
    expect(entryOf(field(), 'V')).toBe(written('Busan').toUpperCase())
  })

  test('with a text that is no option', async () => {
    const { field } = await filled(formOf([dropdown('city', CITIES)]), {
      ...{ name: 'city', kind: 'choice', value: 'Tokyo' },
    })
    expect(entryOf(field(), 'V')).toBe(written('Tokyo').toUpperCase())
  })

  test('also where the field is not to be changed', async () => {
    const { field } = await filled(formOf([textField('fixed', `/V (Old) /Ff ${READ_ONLY}`)]), {
      ...{ name: 'fixed', kind: 'text', value: 'New' },
    })
    expect(entryOf(field(), 'V')).toBe(written('New').toUpperCase())
  })

  test('in the first of two fields of one name only', async () => {
    const twins = formOf([textField('name', '/V (Old)'), textField('name', '/V (Old)')])
    const { field } = await filled(twins, { name: 'name', kind: 'text', value: 'New' })
    expect(entryOf(field(0), 'V')).toBe(written('New').toUpperCase())
    expect(entryOf(field(1), 'V')).toBe('(Old)')
  })

  test('and marks the first of the boxes that share a name', async () => {
    const boxes = formOf([
      `/FT /Btn /T (answer) /V /Off /Kids [103 0 R 104 0 R]`,
      ...['Yes', 'No'].map(
        (state) => `/Parent 102 0 R ${box('x', state).replace(/^.*\/V \/Off /, '')}`,
      ),
    ])
    const { field } = await filled(boxes, { name: 'answer', kind: 'checkbox', checked: true })
    expect(entryOf(field(), 'V')).toBe('/Yes')
  })

  test('and keeps the formatted text of before', async () => {
    const RICH = 1 << 25
    const source = formOf([textField('note', `/V (Old) /RV (<p>Old</p>) /Ff ${RICH}`)])
    const { field } = await filled(source, { name: 'note', kind: 'text', value: 'New' })
    expect(entryOf(field(), 'RV')).toBe('(<p>Old</p>)')
  })

  test('without the letters that Helvetica lacks', async () => {
    const source = formOf([textField('name', '/V (Old)')])
    const { field } = await filled(source, { name: 'name', kind: 'text', value: '김하늘' })
    expect(entryOf(field(), 'V')).toBe(written('김하늘').toUpperCase())
    expect(field().has(field().context.obj('AP') as never)).toBe(false)
  })

  test('and draws a field that nobody named', async () => {
    const source = formOf([textField('name'), textField('other', '/V (Same)')])
    const { field } = await filled(source, { name: 'name', kind: 'text', value: 'New' })
    expect(lookOf(field(1)).drawing).toContain('Tj')
  })

  test('and calls a box marked by the name of its look without a mark', async () => {
    const source = formOf([
      `/FT /Btn /T (agree) /V /Off /AS /Off /AP << /N << /#E2#98#90 ${LOOK} /#E2#98#92 ${LOOK} >> >>`,
    ])
    const { field } = await filled(source, { name: 'agree', kind: 'checkbox', checked: true })
    expect(entryOf(field(), 'V')).toBe('/#E2#98#90')
  })

  test('in Helvetica, whatever font the field names', async () => {
    const source = formOf([textField('name', '/DA (/TiRo 12 Tf 0 g)')])
    const { field } = await filled(source, { name: 'name', kind: 'text', value: 'Kim' })
    expect(lookOf(field()).fonts).toEqual(['/Helvetica'])
  })

  test('and marks no line of a list for an option that is wider than it', async () => {
    const wide = 'Seoul Gangnam Teheran-ro 123'
    const source = formOf([listBox('city', `(${wide}) (Busan)`, '/Rect [20 40 90 80]')])
    const { field } = await filled(source, { name: 'city', kind: 'choice', value: wide })
    expect(lookOf(field()).drawing).not.toMatch(/0\.6 0\.75\d+ 0\.85\d+ rg/)
  })

  test('and shows the top of a list when the chosen line is far down', async () => {
    const options = Array.from({ length: 20 }, (_, index) => `(State ${index + 1})`).join(' ')
    const source = formOf([listBox('state', options, '/Rect [20 40 200 100]')])
    const { field } = await filled(source, { name: 'state', kind: 'choice', value: 'State 20' })
    expect(field().toString()).not.toContain('/TI')
  })
})

describe('GenOffice changes the fields of a form', () => {
  const group = (more = '') =>
    formOf(radioButtons('size', ['Small', 'Large'], { chosen: 'Small', more }))

  test('and leaves out one on a page that is not there', async () => {
    const { bytes } = await saved(formOf([textField('name')]), {
      formFields: [{ ...newField, pageIndex: 9 }],
    })
    const kinds = [...(await objectsOf(bytes)).values()].map((object) => entryOf(object, 'FT'))
    expect(kinds.filter((kind) => kind === '/Tx')).toHaveLength(1)
  })

  test('and leaves out a first value that is no option', async () => {
    const { bytes } = await saved(formOf([textField('name')]), {
      formFields: [{ ...newField, kind: 'choice', options: ['A', 'B'], value: 'C' }],
    })
    const added = [...(await objectsOf(bytes)).values()].find(
      (object) => entryOf(object, 'FT') === '/Ch',
    )
    expect(added).toBeDefined()
    expect(entryOf(added, 'V')).toBeUndefined()
  })

  test('and can not remove one that was never drawn', async () => {
    await expect(removed(formOf([textField('name')]), 0, 'name')).rejects.toThrow()
  })

  test('and lets a group say a button that is gone', async () => {
    const { field } = await removed(group(), 1, 'size')
    expect(entryOf(field(), 'V')).toBe('/Small')
  })

  test('and calls the buttons after one that is gone by the wrong name', async () => {
    const { field } = await removed(group('/Opt [(S) (L)]'), 1, 'size')
    expect(entryOf(field(), 'Opt')).toBe('[ (S) (L) ]')
  })
})

describe('GenOffice draws a watermark or a header', () => {
  const drawnTexts: { text: string; width: number; canvas: { width: number } }[] = []
  class Canvas {
    [state: string]: unknown
    width = 0
    height = 0
    font = ''
    getContext = () => this
    translate = () => {}
    rotate = () => {}
    scale = () => {}
    measureText = (text: string) => ({
      width: text.length * 0.6 * Number(/([\d.]+)px/.exec(this.font)![1]),
    })
    fillText = (text: string) =>
      drawnTexts.push({ text, width: this.measureText(text).width, canvas: this })
    toDataURL = () => 'data:image/png;base64,AA=='
  }
  const drawn = (...given: Parameters<typeof buildStamps>): StampInput[] => {
    drawnTexts.length = 0
    vi.stubGlobal('document', { createElement: () => new Canvas() })
    try {
      return buildStamps(...given)
    } finally {
      vi.unstubAllGlobals()
    }
  }
  const page = { origIdx: 0, pw: 595, ph: 842, displayNo: 1 }

  test('that is wider than the page', () => {
    const long = { ...DEFAULT_WATERMARK, text: 'Not to be copied by anybody', angle: 0 }
    drawn([page], long, null)
    const [{ width, canvas }] = drawnTexts as [(typeof drawnTexts)[number]]
    expect(width).toBeGreaterThan(canvas.width)
  })

  test('from the corner of the paper, also when the page starts elsewhere', () => {
    const [header] = drawn([page], null, { ...DEFAULT_HEADER_FOOTER, headerLeft: 'Top' })
    expect(header!.rect[0]).toBe(0)
  })

  test('into the file again for each page', async () => {
    const image = Buffer.from(pngOf([[RED]], { opacity: 0.5 })).toString('base64')
    const { bytes } = await saved(pdfOf([{}, {}, {}]), {
      stamps: [0, 1, 2].map((pageIndex) => ({ pageIndex, image, rect: [0, 0, 400, 300] })),
    })
    const pictures = Buffer.from(bytes)
      .toString('latin1')
      .match(/\/SMask /g)
    expect(pictures).toHaveLength(3)
  })
})
