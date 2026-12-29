import { expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

export async function read(bytes: Buffer) {
  const sizes = (await PDFDocument.load(bytes)).getPages().map((each) => each.getSize())
  const { promise } = getDocument({ data: new Uint8Array(bytes) })
  const pdf = await promise
  const texts: string[] = []
  const pictures: number[] = []
  const letterHeights: Record<string, number>[] = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number)
    const { items } = await page.getTextContent()
    const written = items.flatMap((item) => ('str' in item ? [item] : []))
    texts.push(written.map(({ str }) => str).join(''))
    letterHeights.push(Object.fromEntries(written.map(({ str, height }) => [str, height])))
    const { fnArray } = await page.getOperatorList()
    pictures.push(fnArray.filter((name) => name === OPS.paintImageXObject).length)
  }
  return { sizes, texts, pictures, letterHeights }
}

declare global {
  interface Window {
    framePrinted?: { html: string; title: string; close(): void }
  }
}

/** Without a window Chrome prints nothing for `print()` and never reports the end of it. */
export const holdFramePrinting = (page: Page) =>
  page.addInitScript(() => {
    const { get } = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')!
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      get(this: HTMLIFrameElement) {
        const view = get!.call(this) as Window | null
        if (view)
          view.print = () => {
            window.framePrinted = {
              html: this.contentDocument!.documentElement.outerHTML,
              title: document.title,
              close: () => view.dispatchEvent(new Event('afterprint')),
            }
          }
        return view
      },
    })
  })

export async function printedFrame(page: Page) {
  await page.waitForFunction(() => window.framePrinted, null, { timeout: 60_000 })
  const { html, title } = await page.evaluate(() => {
    const { html, title } = window.framePrinted!
    return { html, title }
  })
  const paper = await page.context().newPage()
  await paper.goto('/NOTICE')
  await paper.setContent(html)
  const bytes = await paper.pdf({ preferCSSPageSize: true })
  await paper.close()
  await page.evaluate(() => {
    window.framePrinted!.close()
    delete window.framePrinted
  })
  await expect(page.locator('body > iframe')).toHaveCount(0)
  return { title, ...(await read(bytes)) }
}
