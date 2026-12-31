import { PDFDocument } from 'pdf-lib'
import { expect, test } from 'vitest'
import { mergePagesBytes } from '../../apps/pdf/src/main/save-pdf'
import { readWith, sample } from './locked-pdfs'

test('GenOffice leaves the form fields out of the sheets', async () => {
  const document = await PDFDocument.load(sample('form.pdf'))
  const [field] = document.getForm().getFields()
  document.getForm().getTextField(field!.getName()).setText('Hong Gildong')
  const sheets = await mergePagesBytes(await document.save(), {
    perSheet: 2,
    direction: 'horizontal',
    separator: false,
  })
  expect(await readWith(sheets)).toMatchObject({
    text: expect.not.stringContaining('Hong Gildong'),
    values: [],
  })
})
