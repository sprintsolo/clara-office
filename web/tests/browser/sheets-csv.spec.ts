import { expect, test } from '@playwright/test'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { contents, open, sample } from './editor'
import { everythingLoaded, SHEET } from './grid'
import { choose } from './menu'

test('Excel: TRUE and FALSE are exported to CSV as the grid shows them', async ({ page }) => {
  const rows = [
    '<c r="A1" t="b"><v>1</v></c><c r="B1"><v>1</v></c><c r="C1" t="b"><v>0</v></c>',
    '<c r="A2"><f>B1&gt;B2</f></c><c r="B2"><v>0</v></c><c r="C2" t="b"><f>B1&lt;B2</f><v>0</v></c>',
    '<c r="A3" t="b"><f t="array" ref="A3:A4">B1:B2&gt;0</f><v>1</v></c>',
    '<c r="A4" t="b"><v>0</v></c>',
  ].map((cells, index) => `<row r="${index + 1}">${cells}</row>`)
  const bytes = Buffer.from(
    zipSync({
      ...unzipSync(sample('sales.xlsx')),
      [SHEET]: strToU8(
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="3" max="3" width="2" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData></worksheet>`,
      ),
    }),
  )
  const problems = await open(page, 'sheets', 'sales.xlsx', bytes)
  await everythingLoaded(page)
  const downloaded = page.waitForEvent('download')
  await choose(page, '파일', 'CSV 내보내기…')
  await page.getByRole('button', { name: 'CSV로 계속 저장' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '저장', exact: true }).click()
  const csv = (await contents(await downloaded)).toString()
  expect(csv.replace('\uFEFF', '').split('\r\n')).toEqual([
    'TRUE,1,FALSE',
    'TRUE,0,FALSE',
    'TRUE,,',
    'FALSE,,',
    '',
  ])
  expect(problems).toEqual([])
})
