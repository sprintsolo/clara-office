import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, type FrameLocator, type Page } from '@playwright/test'
import type {
  EditorName,
  EditorSettings,
  embedEditor,
  EmbeddedEditor,
  SavedFile,
  SavedFiles,
} from '../../embed/embed'
import { sample } from './editor'

/** The editors are on `localhost`. For a browser the number of this computer is another site. */
const PAGES: Record<string, [type: string, file: string]> = {
  '/': ['text/html', 'embedding.html'],
  '/embed.js': ['text/javascript', '../../dist/embed.js'],
}
const application = createServer(({ url }, response) => {
  const page = PAGES[url!]
  if (!page) return response.writeHead(404).end()
  const [type, file] = page
  response
    .writeHead(200, { 'Content-Type': type })
    .end(readFileSync(new URL(file, import.meta.url)))
})
export const site = new Promise<string>((resolve) => {
  application.listen(0, '127.0.0.1', () =>
    resolve(`http://127.0.0.1:${(application.address() as AddressInfo).port}`),
  )
  application.unref()
})

declare global {
  interface Window {
    embedEditor: typeof embedEditor
    editor: EmbeddedEditor
    outcome: Promise<string>
    received: { kind: string; name: string; bytes: number[] }[]
    receivedSets: { name: string; files: { name: string; bytes: number[] }[] }[]
    atOnce: number
    mostAtOnce: number
    unsaved: boolean[]
    answer: (saved: SavedFile | SavedFiles) => void | Promise<void>
    finishStoring: () => void
  }
}

export async function visit(page: Page, sites?: unknown) {
  const address = await site
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('request', (request) => {
    const { protocol, hostname } = new URL(request.url())
    if (/^(https?|wss?):$/.test(protocol) && !['localhost', '127.0.0.1'].includes(hostname))
      problems.push(request.url())
  })
  await page.route('**/embed-sites.json', (route) =>
    route.fulfill({ json: sites ?? { sites: [address] } }),
  )
  await page.goto(address)
  await page.evaluate(async () => {
    const script = '/embed.js'
    Object.assign(window, await import(script))
    window.received = []
    window.unsaved = []
    window.receivedSets = []
    window.atOnce = window.mostAtOnce = 0
    window.answer = () => {}
  })
  return problems
}

export async function embed(
  page: Page,
  baseURL: string,
  editor: EditorName,
  document: { name: string; bytes: Buffer } | 'new',
  settings?: Partial<EditorSettings>,
): Promise<FrameLocator> {
  const given = document === 'new' ? document : { ...document, bytes: [...document.bytes] }
  await page.evaluate(
    ([from, editor, given, settings]) => {
      window.editor = window.embedEditor(window.document.querySelector('#editor')!, {
        from,
        editor,
        document: given === 'new' ? given : { ...given, bytes: new Uint8Array(given.bytes) },
        settings,
        onUnsavedChange: (unsaved) => void window.unsaved.push(unsaved),
        async onSave(saved) {
          window.mostAtOnce = Math.max(window.mostAtOnce, ++window.atOnce)
          try {
            await window.answer(saved)
          } finally {
            window.atOnce--
          }
          if ('files' in saved) {
            const files = saved.files.map(({ name, bytes }) => ({ name, bytes: [...bytes] }))
            window.receivedSets.push({ name: saved.name, files })
          } else window.received.push({ ...saved, bytes: [...saved.bytes] })
        },
      })
      window.outcome = window.editor.opened.then(
        () => 'opened',
        (error) => `${error.code}: ${error.message}`,
      )
    },
    [baseURL, editor, given, settings] as const,
  )
  return page.frameLocator('iframe')
}
export const outcome = (page: Page) => page.evaluate(() => window.outcome)
export const received = async (page: Page) =>
  (await page.evaluate(() => window.received)).map((file) => ({
    ...file,
    bytes: Buffer.from(file.bytes),
  }))
export const refuseWith = (page: Page, reason: string) =>
  page.evaluate((reason) => {
    window.answer = () => {
      throw new Error(reason)
    }
  }, reason)
export const accept = (page: Page) =>
  page.evaluate(() => {
    window.answer = () => {}
  })
export const untilAskedToStoreWithoutAnswering = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((asked) => {
        window.answer = ({ kind }) => {
          if (kind === 'export') return
          asked()
          return new Promise((stored) => (window.finishStoring = stored))
        }
      }),
  )
export const press = (page: Page, key: string) => page.keyboard.press(`ControlOrMeta+${key}`)
export const innerFrame = (page: Page) =>
  page.frames().find((each) => each.url().includes('embed='))!
/** GenOffice also saves at once when its window loses the focus. */
export async function leaveEditor(page: Page) {
  await page.evaluate(() => {
    document.querySelector('iframe')!.focus()
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    button.remove()
  })
}
export const asksBeforeLeaving = (page: Page) =>
  innerFrame(page).evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))

export async function tryEveryKeyAndButton(page: Page, frame: FrameLocator) {
  const inner = innerFrame(page)
  await inner.evaluate(() => {
    window.print = () => {}
    Element.prototype.requestFullscreen = async () => {}
  })
  const middle = async () => {
    const { x, y, width, height } = (await page.locator('iframe').boundingBox())!
    return [x + width / 2, y + height / 2] as const
  }
  const keys = [
    'x',
    'Delete',
    'Backspace',
    'Enter',
    'Escape',
    'F2',
    ...[
      'b',
      'i',
      'u',
      'z',
      'y',
      'x',
      'v',
      'd',
      'e',
      'k',
      ';',
      '1',
      'Shift+z',
      'Shift+e',
      'Alt+v',
    ].map((key) => `ControlOrMeta+${key}`),
    'Shift+F11',
    'Escape',
  ]
  const [x, y] = await middle()
  await page.mouse.click(x, y)
  for (const key of keys) await page.keyboard.press(key)
  await page.mouse.dblclick(x, y)
  await page.keyboard.type('intruder')
  await page.keyboard.press('Escape')
  await inner.evaluate(() => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'intruder')
    clipboardData.setData('text/html', '<p>intruder</p>')
    const event = { bubbles: true, cancelable: true }
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { ...event, clipboardData }))
    document.activeElement!.dispatchEvent(
      new DragEvent('drop', { ...event, dataTransfer: clipboardData }),
    )
  })
  const buttons = frame.locator(
    'button:visible:enabled, [role=button]:visible, [role=radio]:visible',
  )
  const names = await buttons.evaluateAll((all) =>
    all.map((each) => each.getAttribute('aria-label') ?? each.textContent ?? ''),
  )
  let pressed = 0
  for (let index = 0; index < names.length; index++) {
    const button = buttons.nth(index)
    if (/^(Save|Save As|Menu)/.test(names[index]!) || !(await button.isVisible())) continue
    const isCovered = await button.click({ timeout: 1_000 }).then(
      () => false,
      () => true,
    )
    if (!isCovered) pressed++
    await page.keyboard.type('intruder')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
  }
  expect(pressed).toBeGreaterThan(3)
}

export const SHEET = 'xl/worksheets/sheet1.xml'
export const EDITORS = {
  word: {
    name: 'report.docx',
    file: sample('report.docx'),
    part: 'word/document.xml',
    changed: /^word\/|^docProps\//,
    ready: (frame: FrameLocator) => frame.locator('.ProseMirror.doc-page').first(),
    async type(page: Page, frame: FrameLocator, text: string) {
      await frame.locator('.ProseMirror.doc-page p').first().click()
      await page.keyboard.type(text)
    },
  },
  excel: {
    name: 'sales.xlsx',
    file: sample('sales.xlsx'),
    part: SHEET,
    changed: /^xl\/(styles|worksheets\/sheet1)\.xml$/,
    ready: (frame: FrameLocator) => frame.locator('canvas[id^=univer-sheet-main-canvas]'),
    async type(page: Page, frame: FrameLocator, text: string) {
      const grid = frame.locator('canvas[id^=univer-sheet-main-canvas]')
      await grid.click({ position: { x: 130, y: 97 } })
      await page.keyboard.type(text)
      await page.keyboard.press('Enter')
    },
  },
  powerpoint: {
    name: 'plan.pptx',
    file: sample('plan.pptx'),
    part: 'ppt/slides/slide1.xml',
    changed: /^ppt\/slides\/slide1\.xml$/,
    ready: (frame: FrameLocator) => frame.locator('.thumb').first(),
    async type(page: Page, frame: FrameLocator, text: string) {
      const slide = frame.locator('.stage-wrap canvas').last()
      const { width, height } = (await slide.boundingBox())!
      await expect(async () => {
        await slide.dblclick({ position: { x: width / 2, y: height * 0.38 } })
        await expect(frame.locator('.slide-text-editor')).toBeVisible({ timeout: 1_000 })
      }).toPass()
      await page.keyboard.type(text)
    },
  },
}
export type OfficeEditor = keyof typeof EDITORS
export const NAMES = Object.keys(EDITORS) as OfficeEditor[]

export async function drawTextBox(page: Page, frame: FrameLocator) {
  await frame.locator('button', { hasText: /^Text Box$/ }).click()
  const { x, y, width, height } = (await frame.locator('.stage-wrap canvas').last().boundingBox())!
  await page.mouse.move(x + width * 0.3, y + height * 0.3)
  await page.mouse.down()
  await page.mouse.move(x + width * 0.7, y + height * 0.5, { steps: 4 })
  await page.mouse.up()
  await expect(frame.locator('.slide-text-editor')).toBeVisible()
}
