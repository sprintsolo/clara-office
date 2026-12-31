import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { PDFBool, PDFDocument, PDFName } from 'pdf-lib'
import { beforeAll, describe, expect, test } from 'vitest'
import { fontCoversText } from '../../apps/pdf/src/main/font-cmap'
import { applySaveRequest } from '../../apps/pdf/src/main/save-pdf'
import type { FormFieldInput, FormValueInput } from '../../apps/pdf/src/shared/ipc'
import { drawFieldsWithFonts } from '../pdf/draw-fields'
import { asksForAppearances, linesIn, roomBelowText } from './pdf-fields'

const KOREAN = gunzipSync(
  readFileSync(new URL('../pdf/ClaraSansKR-Regular.ttf.gz', import.meta.url)),
)

const NOTE = { width: 200, height: 80, appearance: '0 g /Helv 10 Tf' }

interface Options {
  asksForAppearances?: boolean
  note?: { width: number; height: number; appearance: string }
}

async function form({
  asksForAppearances = false,
  note = NOTE,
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
  if (asksForAppearances) fields.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
  return document.save({ updateFieldAppearances: false })
}

const save = async (
  bytes: Uint8Array,
  formValues: FormValueInput[],
  formFields: FormFieldInput[] = [],
) =>
  (
    await applySaveRequest(bytes, {
      path: '',
      markups: [],
      drawings: [],
      stamps: [],
      formValues,
      formFields,
    })
  ).bytes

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

/** docs/upstream.md says what to remove when one of these fails. */
describe('GenOffice alone', () => {
  test('leaves a field without its Korean value, and asks other programs to draw it', async () => {
    const saved = await save(await form(), [text('name', '홍길동')])
    expect(await linesIn(saved, 'name')).toEqual(['Name'])
    expect(await asksForAppearances(saved)).toBe(true)
  })

  test('saves a value that no font can draw, and does not say so', async () => {
    const saved = await save(await form(), [text('name', '😀')])
    expect((await PDFDocument.load(saved)).getForm().getTextField('name').getText()).toBe('😀')
    expect(await linesIn(saved, 'name')).toEqual(['Name'])
  })

  test('cannot add a list that has a Korean value chosen', async () => {
    await expect(save(await form(), [], [dropdown])).rejects.toThrow('WinAnsi cannot encode')
  })
})

describe('with fonts for the fields', () => {
  let stopWriting: Error | undefined
  beforeAll(() => {
    drawFieldsWithFonts(
      (letters) => (fontCoversText(KOREAN, letters.replace(/\s+/g, ' ')) ? KOREAN : null),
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

  test('a list with a Korean value chosen can be added', async () => {
    const saved = await save(await form(), [], [dropdown])
    expect(await linesIn(saved, 'town')).toEqual(['부산'])
  })

  test.each(['서울', 'Seoul'])(
    'a field with %s keeps the font that another program edits it with',
    async (value) => {
      const saved = await save(await form(), [text('note', value)])
      const field = (await PDFDocument.load(saved)).getForm().getTextField('note')
      expect(field.acroField.getWidgets()[0]!.getDefaultAppearance()).toBe(NOTE.appearance)
    },
  )

  test('a new field is edited with a font that every program has', async () => {
    const saved = await save(await form(), [], [dropdown])
    const field = (await PDFDocument.load(saved)).getForm().getDropdown('town')
    expect(field.acroField.getDefaultAppearance()).toMatch(/\/Helvetica 0 Tf/)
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
      const note = { width: 90, height: 15, appearance: `0 g /Helv ${size} Tf` }
      const saved = await save(await form({ note }), [text('note', '김철수')])
      expect(await linesIn(saved, 'note')).toEqual(['김철수'])
      expect(await roomBelowText(saved, 'note')).toBeGreaterThan(0.1)
    },
  )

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
