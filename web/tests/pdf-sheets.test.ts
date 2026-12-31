import { getUiLang } from '@genoffice/i18n'
import { PDFBool, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { expect, test } from 'vitest'
import { PDF_MENU_LABELS } from '../apps/pdf-menu-labels'
import { withLayers } from '../library/files/tests/pdfs'
import { mergePagesBytes, splitPagesBytes } from '../runtime/stub/pdf-save-pdf'
import { readWith } from './locked-pdfs'

async function withAnswers(...answers: string[]) {
  const document = await PDFDocument.create()
  const form = document.getForm()
  for (const answer of answers) {
    const field = form.createTextField(`answer to ${answer}`)
    field.setText(answer)
    field.addToPage(document.addPage([600, 800]), { x: 50, y: 700, width: 200, height: 20 })
  }
  await document.flush()
  return { document, form }
}
async function wordsOnSheet(document: PDFDocument) {
  const file = await document.save({ updateFieldAppearances: false })
  const sheet = await readWith(
    await mergePagesBytes(file, { perSheet: 2, direction: 'horizontal', separator: false }),
  )
  return typeof sheet === 'string' ? sheet : sheet.text.split(/\s+/).filter(Boolean)
}

test('a sheet shows the value of a field, and not a former one that is still drawn', async () => {
  const { document, form } = await withAnswers('former')
  form.getFields()[0]!.acroField.dict.set(PDFName.of('V'), PDFString.of('present'))
  form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
  expect(await wordsOnSheet(document)).toEqual(['present'])
})

test('pages that share their contents keep their own fields on a sheet', async () => {
  const { document } = await withAnswers('one', 'two')
  const shared = document.context.register(document.context.obj([]))
  for (const { node } of document.getPages()) node.set(PDFName.Contents, shared)
  expect(await wordsOnSheet(document)).toEqual(['one', 'two'])
})

const IN_PAIRS = { perSheet: 2, direction: 'horizontal', separator: false } as const
test.each([
  ['sheets', (file: Uint8Array) => mergePagesBytes(file, IN_PAIRS), 1],
  ['parts', (file: Uint8Array) => splitPagesBytes(file, 2), 2],
])('pages with a hidden layer make no %s, and the reason is said', async (_, make, pages) => {
  await expect(make(withLayers())).rejects.toThrow(PDF_MENU_LABELS[getUiLang()].hiddenLayers)
  const made = await make(withLayers({ shown: '' }))
  expect((await PDFDocument.load(made)).getPageCount()).toBe(pages)
})
