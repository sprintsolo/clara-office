import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import {
  PDFBool,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  type PDFForm,
  type PDFPage,
} from 'pdf-lib'
import { beforeAll, describe, expect, test } from 'vitest'
import { fontCoversText } from '../../apps/pdf/src/main/font-cmap'
import { applySaveRequest } from '../../apps/pdf/src/main/save-pdf'
import type { FormFieldInput, FormValueInput, SavePdfRequest } from '../../apps/pdf/src/shared/ipc'
import { drawFieldsWithFonts } from '../pdf/draw-fields'
import { asksForAppearances, contentOfField, linesIn, roomBelowTextInSizes } from './pdf-fields'

const KOREAN = gunzipSync(
  readFileSync(new URL('../pdf/ClaraSansKR-Regular.ttf.gz', import.meta.url)),
)

const LATIN = readFileSync(
  new URL('../../apps/docs/src/renderer/fonts/LiberationSans-Regular.ttf', import.meta.url),
)

const NOTE = { width: 200, height: 80, appearance: '0 g /Helv 10 Tf' }
const LOW_NOTE = { width: 90, height: 15, appearance: '0 g /Helv 11 Tf' }

interface Options {
  asksForAppearances?: boolean
  note?: { width: number; height: number; appearance: string }
  change?: (form: PDFForm, page: PDFPage) => void
}

async function form({
  asksForAppearances = false,
  note = NOTE,
  change,
}: Options = {}): Promise<Uint8Array> {
  const document = await PDFDocument.create()
  const page = document.addPage([400, 400])
  const fields = document.getForm()
  const name = fields.createTextField('name')
  name.setText('Name')
  name.addToPage(page, { x: 20, y: 340, width: 200, height: 20 })
  const city = fields.createDropdown('city')
  city.addOptions(['Seoul', 'Busan', '부산'])
  city.select('Seoul')
  city.addToPage(page, { x: 20, y: 300, width: 200, height: 20 })
  const address = fields.createTextField('note')
  address.enableMultiline()
  const { width, height, appearance } = note
  address.addToPage(page, { x: 20, y: 100, width, height })
  address.acroField.getWidgets()[0]!.setDefaultAppearance(appearance)
  change?.(fields, page)
  if (asksForAppearances) fields.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
  return document.save({ updateFieldAppearances: false })
}

const NO_EDITS: SavePdfRequest = {
  path: '',
  markups: [],
  drawings: [],
  stamps: [],
  formValues: [],
  formFields: [],
}

const save = async (
  bytes: Uint8Array,
  formValues: FormValueInput[],
  formFields: FormFieldInput[] = [],
  protection: Partial<SavePdfRequest> = {},
) => (await applySaveRequest(bytes, { ...NO_EDITS, formValues, formFields, ...protection })).bytes

const text = (name: string, value: string): FormValueInput => ({ name, kind: 'text', value })
const choice = (name: string, value: string): FormValueInput => ({ name, kind: 'choice', value })

const dropdown: FormFieldInput = {
  name: 'town',
  kind: 'choice',
  pageIndex: 0,
  rect: [20, 250, 220, 270],
  options: ['부산', '서울'],
  value: '부산',
}

const memo: FormFieldInput = {
  name: 'memo',
  kind: 'text',
  pageIndex: 0,
  rect: [20, 200, 220, 240],
  multiLine: true,
}

function listOfCountries(fields: PDFForm, page: PDFPage): void {
  fields.removeField(fields.getField('note'))
  const country = fields.createDropdown('note')
  country.addToPage(page, { x: 20, y: 100, width: 200, height: 20 })
  const name = PDFHexString.fromText('South Korea')
  country.acroField.setOptions([{ value: PDFHexString.fromText('KR'), display: name }])
  country.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('KR'))
}

async function appearanceNamedFor(bytes: Uint8Array, name: string) {
  const field = (await PDFDocument.load(bytes)).getForm().getField(name).acroField
  return field.getWidgets()[0]!.getDefaultAppearance() ?? field.getDefaultAppearance()
}

describe('GenOffice alone (docs/upstream.md says what to remove when it fails)', () => {
  test('leaves a field without its Korean value, and asks other programs to draw it', async () => {
    const saved = await save(await form(), [text('name', '홍길동')])
    expect(await linesIn(saved, 'name')).toEqual(['Name'])
    expect(await asksForAppearances(saved)).toBe(true)
  })

  test('saves a value that no font can draw, and does not say so', async () => {
    const request = { ...NO_EDITS, formValues: [text('name', '😀')] }
    const { bytes: saved, ...reported } = await applySaveRequest(await form(), request)
    expect(Object.values(reported).flat()).toEqual([])
    expect((await PDFDocument.load(saved)).getForm().getTextField('name').getText()).toBe('😀')
    expect(await linesIn(saved, 'name')).toEqual(['Name'])
  })

  test('draws the code of a choice instead of its name', async () => {
    const saved = await save(await form({ change: listOfCountries }), [choice('note', 'KR')])
    expect(await linesIn(saved, 'note')).toEqual(['KR'])
  })

  test('cannot add a list that has a Korean value chosen', async () => {
    await expect(save(await form(), [], [dropdown])).rejects.toThrow('WinAnsi cannot encode')
  })

  test('still asks others to draw a form whose values it drew', async () => {
    const saved = await save(await form({ asksForAppearances: true }), [choice('city', 'Busan')])
    expect(await linesIn(saved, 'city')).toEqual(['Busan'])
    expect(await asksForAppearances(saved)).toBe(true)
  })

  test('replaces the font that a form names for a field', async () => {
    const saved = await save(await form(), [text('note', 'Seoul')])
    expect(await appearanceNamedFor(saved, 'note')).not.toBe(NOTE.appearance)
  })

  test('draws a new value of a new field in the size that fitted the first one', async () => {
    const saved = await save(await form(), [], [memo])
    expect(await appearanceNamedFor(saved, 'memo')).toMatch(/\/Helvetica [1-9]\d+ Tf/)
  })

  test('cuts the letters off in a field of several lines with room for one', async () => {
    const saved = await save(await form({ note: LOW_NOTE }), [text('note', 'Seoul')])
    expect(await roomBelowTextInSizes(saved, 'note')).toBeLessThan(0)
  })
})

describe('with fonts for the fields', () => {
  let stopWriting: Error | undefined
  beforeAll(() => {
    drawFieldsWithFonts(
      (letters) =>
        [KOREAN, LATIN].find((font) => fontCoversText(font, letters.replace(/\s+/g, ' '))) ?? null,
      () => {
        if (stopWriting) throw stopWriting
      },
    )
  })

  test('the file shows Korean values, also after a second save', async () => {
    const first = await save(await form(), [text('name', '홍길동 A㎡'), choice('city', '부산')])
    const second = await save(first, [text('note', '뷁 漢字')])
    for (const saved of [first, second]) {
      expect(await linesIn(saved, 'name')).toEqual(['홍길동 A㎡'])
      expect(await linesIn(saved, 'city')).toEqual(['부산'])
      expect(await asksForAppearances(saved)).toBe(false)
    }
    expect(await linesIn(second, 'note')).toEqual(['뷁 漢字'])
  })

  test('the file no longer asks others to draw values that it shows itself', async () => {
    const saved = await save(await form({ asksForAppearances: true }), [choice('city', 'Busan')])
    expect(await linesIn(saved, 'city')).toEqual(['Busan'])
    expect(await linesIn(saved, 'name')).toEqual(['Name'])
    expect(await asksForAppearances(saved)).toBe(false)
  })

  test('a file goes on asking when a value of it could not be drawn', async () => {
    const change = (fields: PDFForm) =>
      fields.getTextField('note').acroField.setValue(PDFHexString.fromText('😀'))
    const saved = await save(await form({ asksForAppearances: true, change }), [
      text('name', '홍길동'),
    ])
    expect(await linesIn(saved, 'name')).toEqual(['홍길동'])
    expect(await asksForAppearances(saved)).toBe(true)
  })

  test.each<[string, string, (fields: PDFForm, page: PDFPage) => void]>([
    [
      'the characters of a password',
      '****',
      (fields) => {
        fields.getTextField('note').disableMultiline()
        fields.getTextField('note').enablePassword()
        fields.getTextField('note').acroField.setValue(PDFString.of('1234'))
      },
    ],
    ['the name of a choice', 'South Korea', listOfCountries],
    [
      'the value of a field with a script, when the program that set it left the drawing to others',
      '1234000',
      (fields) => {
        const amount = fields.getTextField('note')
        amount.setText('900,000 won')
        fields.updateFieldAppearances()
        amount.acroField.setValue(PDFString.of('1234000'))
        const format = { F: { S: 'JavaScript', JS: PDFString.of('AFNumber_Format(0)') } }
        amount.acroField.dict.set(PDFName.of('AA'), amount.doc.context.obj(format))
      },
    ],
  ])('a form that is drawn again shows %s', async (_, shown, change) => {
    const saved = await save(await form({ asksForAppearances: true, change }), [
      text('name', '홍길동'),
    ])
    expect(await linesIn(saved, 'note')).toEqual([shown])
    expect(await asksForAppearances(saved)).toBe(false)
  })

  test('a field without an appearance of its own has the one of the form', async () => {
    const change = (fields: PDFForm) => {
      const { dict } = fields.getTextField('note').acroField.getWidgets()[0]!
      for (const each of [dict, fields.getTextField('note').acroField.dict])
        each.delete(PDFName.of('DA'))
      fields.acroForm.dict.set(PDFName.of('DA'), PDFString.of('0 0 1 rg /Helv 9 Tf'))
    }
    const saved = await save(await form({ change }), [text('note', '서울')])
    expect(await appearanceNamedFor(saved, 'note')).toBeUndefined()
    expect(await contentOfField(saved, 'note')).toMatch(/0 0 1 rg\n\/ClaraSansKR 9 Tf/)
  })

  test.each([11, 0])('a font of size %s that is named with an escape is kept', async (size) => {
    const appearance = `0 g \\057Helv ${size} Tf`
    const saved = await save(await form({ note: { ...NOTE, appearance } }), [
      text('note', '서울\n부산'),
    ])
    expect(await appearanceNamedFor(saved, 'note')).toBe(appearance)
    expect(await contentOfField(saved, 'note')).toMatch(/\/ClaraSansKR 1[12] Tf/)
    expect(await linesIn(saved, 'note')).toEqual(['서울', '부산'])
  })

  test.each(['\u00a0', '\u2005', '\u202f', '\u3000'])(
    'a value with the space %j is drawn',
    async (space) => {
      for (const [first, last] of [
        ['홍길동', '3:00'],
        ['Kim', 'Lee'],
      ]) {
        const saved = await save(await form(), [text('name', `${first}${space}${last}`)])
        expect(await linesIn(saved, 'name')).toEqual([`${first} ${last}`])
      }
    },
  )

  test('a value with letters in parts or without a shape is drawn in whole letters', async () => {
    const saved = await save(await form(), [
      text('name', `\ufeff${'홍길동'.normalize('NFD')}\u200b`),
    ])
    expect(await linesIn(saved, 'name')).toEqual(['홍길동'])
  })

  test('a list with a Korean value chosen can be added', async () => {
    const saved = await save(await form(), [], [dropdown])
    expect(await linesIn(saved, 'town')).toEqual(['부산'])
  })

  test.each(['서울', 'Seoul'])(
    'a field with %s keeps the font that another program edits it with',
    async (value) => {
      const saved = await save(await form(), [text('note', value)])
      expect(await appearanceNamedFor(saved, 'note')).toBe(NOTE.appearance)
    },
  )

  test('a new field has a font that every program has, and a size for each value', async () => {
    const saved = await save(await form(), [], [dropdown, memo])
    for (const name of ['town', 'memo'])
      expect(await appearanceNamedFor(saved, name)).toMatch(/\/Helvetica 0 Tf/)
  })

  test.each([
    ['of a given size', '0 g /Helv 10 Tf'],
    ['of an automatic size', '0 g /Helv 0 Tf'],
  ])('all of a long value %s fits its field without spaces', async (_, appearance) => {
    const value = '서울특별시강남구테헤란로일이삼번길사십오번지'
    const saved = await save(await form({ note: { width: 90, height: 60, appearance } }), [
      text('note', `${value}\n끝`),
    ])
    const lines = await linesIn(saved, 'note')
    expect(lines.length).toBeGreaterThan(2)
    expect(lines.at(-1)).toBe('끝')
    expect(lines.slice(0, -1).join('')).toBe(value)
    for (const line of lines) expect(line.length * 9).toBeLessThanOrEqual(90)
  })

  test.each([11, 0])(
    'a field with room for one line shows whole letters of size %i',
    async (size) => {
      const note = { ...LOW_NOTE, appearance: `0 g /Helv ${size} Tf` }
      const saved = await save(await form({ note }), [text('note', '김철수')])
      expect(await linesIn(saved, 'note')).toEqual(['김철수'])
      expect(await roomBelowTextInSizes(saved, 'note')).toBeGreaterThan(0.1)
    },
  )

  test('two lines of a given size are shown in a field with room for two', async () => {
    const note = { width: 200, height: 29, appearance: '0 g /Helv 11 Tf' }
    const saved = await save(await form({ note }), [
      text('note', '서울특별시 강남구\n테헤란로 123'),
    ])
    expect(await linesIn(saved, 'note')).toEqual(['서울특별시 강남구', '테헤란로 123'])
    expect(await roomBelowTextInSizes(saved, 'note')).toBeGreaterThan(0.1)
  })

  test('a protected form whose value could not be drawn opens again', async () => {
    const change = (fields: PDFForm) => {
      fields.getTextField('name').setText('')
      fields.getTextField('note').acroField.setValue(PDFHexString.fromText('😀'))
    }
    const rights = { printing: true, modifying: true, annotating: true, copying: true }
    const encryption = { userPassword: 'pw', ownerPassword: '', permissions: rights }
    const saved = await save(
      await form({ asksForAppearances: true, change }),
      [choice('city', '부산')],
      [],
      { encryption, protectionDirty: true },
    )
    const again = await save(saved, [text('name', '홍길동')], [], {
      encryption,
      protectionDirty: false,
    })
    expect(again.length).toBeGreaterThan(saved.length / 2)
  })

  test('letters that are written from the right are left to the next program', async () => {
    const saved = await save(await form(), [text('name', 'שלום')])
    expect(await linesIn(saved, 'name')).toEqual(['Name'])
    expect(await asksForAppearances(saved)).toBe(true)
  })

  test('a letter that no font has is never drawn as an empty box', async () => {
    const saved = await save(await form(), [text('name', '홍길동 😀')])
    expect(await linesIn(saved, 'name')).toEqual(['Name'])
    expect(await asksForAppearances(saved)).toBe(true)
  })

  test('a font that did not arrive stops the save', async () => {
    const bytes = await form()
    stopWriting = new Error('no font')
    await expect(save(bytes, [text('name', '홍길동')])).rejects.toThrow('no font')
    stopWriting = undefined
  })
})
