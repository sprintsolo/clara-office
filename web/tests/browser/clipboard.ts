import { expect, type BrowserContext, type Page } from '@playwright/test'

export const permit = (context: BrowserContext) =>
  context.grantPermissions(['clipboard-read', 'clipboard-write'])
export const press = (page: Page, key: string) => page.keyboard.press(`ControlOrMeta+${key}`)

const drawnPicture = () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 20 })
  const context = canvas.getContext('2d')!
  context.fillStyle = '#ff0000'
  context.fillRect(0, 0, 20, 20)
  context.fillStyle = '#0000ff'
  context.fillRect(20, 0, 20, 20)
  return new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)))
}

export async function anotherApplication(page: Page) {
  const context = await page.context().browser()!.newContext()
  let closed = false
  const close = () => {
    if (closed) return Promise.resolve()
    closed = true
    return context.close().catch(() => {})
  }
  page.context().once('close', () => void close())
  await permit(context)
  const other = await context.newPage()
  const address = new URL('/another-application', page.url()).href
  await other.route(address, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }),
  )
  await other.goto(address)
  const show = (html: string) =>
    other.evaluate((html) => {
      document.body.innerHTML = '<div contenteditable="true"></div>'
      const field = document.body.firstElementChild as HTMLElement
      field.innerHTML = html
      field.focus()
    }, html)
  return {
    async copy(html: string) {
      await other.bringToFront()
      await show(html)
      await press(other, 'a')
      await press(other, 'c')
      await page.bringToFront()
    },
    async copyRange() {
      await other.bringToFront()
      await show('')
      await other.evaluate(
        ([html, text]) => {
          const write = (event: ClipboardEvent) => {
            event.clipboardData!.setData('text/html', html)
            event.clipboardData!.setData('text/plain', text)
            event.preventDefault()
          }
          document.addEventListener('copy', write, { once: true })
          document.execCommand('copy')
        },
        [RANGE, '분기\t매출\n1분기\t1,200\n\t1,350\n합계\t'] as const,
      )
      await page.bringToFront()
    },
    async copyPicture(address?: string) {
      await other.bringToFront()
      await other.evaluate(
        async ([draw, address]) => {
          const png = await (0, eval)(`(${draw})()`)
          const html = new Blob([`<img src="${address}">`], { type: 'text/html' })
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': png, ...(address ? { 'text/html': html } : {}) }),
          ])
        },
        [String(drawnPicture), address] as const,
      )
      await page.bringToFront()
    },
    /** Microsoft Excel puts a picture of the cells beside them. */
    async copyRangeWithPicture() {
      await other.bringToFront()
      await other.evaluate(
        async ([draw, html]) => {
          const png = await (0, eval)(`(${draw})()`)
          await navigator.clipboard.write([
            new ClipboardItem({
              'image/png': png,
              'text/html': new Blob([html], { type: 'text/html' }),
            }),
          ])
        },
        [String(drawnPicture), RANGE] as const,
      )
      await page.bringToFront()
    },
    async pasted() {
      await other.bringToFront()
      await show('')
      await press(other, 'v')
      const field = other.locator('body > div')
      await expect.poll(() => field.innerHTML()).not.toBe('')
      const html = await field.innerHTML()
      await page.bringToFront()
      return html
    },
    async types() {
      await other.bringToFront()
      const types = await other.evaluate(async () =>
        (await navigator.clipboard.read()).flatMap((item) => item.types),
      )
      await page.bringToFront()
      return types
    },
    async bitmap() {
      await other.bringToFront()
      const size = await other.evaluate(async () => {
        const items = await navigator.clipboard.read()
        const item = items.find(({ types }) => types.includes('image/png'))
        if (!item) return null
        // The other page may write in the meantime.
        const png = await item.getType('image/png').catch(() => null)
        if (!png) return null
        const { width, height } = await createImageBitmap(png)
        return { width, height }
      })
      await page.bringToFront()
      return size
    },
    close,
  }
}

export const message = (page: Page) => page.locator('dialog.co-dialog')
export async function dismiss(page: Page, text: string) {
  await expect(message(page)).toContainText(text)
  await message(page).getByRole('button', { name: '확인' }).click()
  await expect(message(page)).toHaveCount(0)
}
export const REFUSED = '클립보드를 읽지 못했습니다'
export const LEFT_OUT = '그림을 빼고 붙여 넣었습니다'

/** A copied range as Microsoft Excel writes it, with its formats in a style sheet. */
const RANGE =
  '<html><head><style><!-- .xl1 {font-weight:700; background:#ffff00;} --></style></head><body>' +
  '<table style="border-collapse:collapse"><colgroup><col width="120"><col width="60"></colgroup>' +
  '<tr style="height:30px"><td class="xl1">분기</td><td>매출</td></tr>' +
  '<tr><td rowspan="2">1분기</td><td style="text-align:right;color:#ff0000">1,200</td></tr>' +
  '<tr><td>1,350</td></tr><tr><td colspan="2">합계</td></tr></table></body></html>'
