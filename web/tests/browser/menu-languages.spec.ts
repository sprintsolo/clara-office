import { expect, test } from '@playwright/test'
import { open, pretendToBeOn, sample } from './editor'
import { readMenu } from './menu'

const READY = {
  docs: ['report.docx', '.ProseMirror.doc-page'],
  sheets: ['sales.xlsx', 'canvas[id^=univer-sheet-main-canvas]'],
  slides: ['plan.pptx', '.thumb'],
  pdf: ['guide.pdf', '.pdf-page-content canvas'],
} as const
for (const [editor, [file, ready]] of Object.entries(READY))
  test(`${editor}: the menu has the same entries in every language`, async ({ context }) => {
    const entries: Awaited<ReturnType<typeof readMenu>>[] = []
    for (const language of ['en', 'de', 'vi']) {
      const page = await context.newPage()
      try {
        await pretendToBeOn(page, 'MacIntel')
        await open(page, editor, file, sample(file), '', language)
        await expect(page.locator(ready).first()).toBeVisible({ timeout: 30_000 })
        entries.push(await readMenu(page))
      } finally {
        await page.close()
      }
    }
    const shape = entries.map((all) => all.map(({ path }) => path.join('.')))
    expect(shape[1]).toEqual(shape[0])
    expect(shape[2]).toEqual(shape[0])
  })
