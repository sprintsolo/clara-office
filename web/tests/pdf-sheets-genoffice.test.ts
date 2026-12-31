import { PDFDocument } from 'pdf-lib'
import { expect, test } from 'vitest'
import { imposePrintPdf } from '../../apps/pdf/src/main/print-imposition'
import { mergePagesBytes } from '../../apps/pdf/src/main/save-pdf'
import { DEFAULT_PRINT_LAYOUT } from '../../apps/pdf/src/shared/print-layout'
import { readWith, sample } from './locked-pdfs'

const onSheets = (file: Uint8Array) =>
  mergePagesBytes(file, { perSheet: 2, direction: 'horizontal', separator: false })

async function filledIn(value: string) {
  const document = await PDFDocument.load(sample('form.pdf'))
  const [field] = document.getForm().getFields()
  document.getForm().getTextField(field!.getName()).setText(value)
  return document.save()
}

test('GenOffice leaves the form fields out of the sheets, unless they are drawn as for printing', async () => {
  const file = await filledIn('Hong Gildong')
  expect(await readWith(await onSheets(file))).toMatchObject({
    text: expect.not.stringContaining('Hong Gildong'),
    values: [],
  })
  const drawn = await imposePrintPdf(file, undefined, DEFAULT_PRINT_LAYOUT)
  expect(await readWith(await onSheets(drawn))).toMatchObject({
    text: expect.stringContaining('Hong Gildong'),
  })
})
