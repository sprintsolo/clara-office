import { writeFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  changedParts,
  collectDownloads,
  drop,
  open,
  openNew,
  pretendToBeOn,
  sample,
  save,
  sendMenuCommand,
} from './editor'
import { choose } from './menu'

test.describe.configure({ mode: 'serial' })

const DOCUMENT = 'word/document.xml'
const REVIEWED = 'reviewed.docx'
const WORDS = '이 계약은 갑이 을의 창고를 이용하는 데'
const NEW_WORDS = '이 계약은 갑이 을의 냉장 창고를 이용하는 데'
const REPORT_WORDS = '서부센터는 4월에 지게차'
const LARGE = 6 * 1024 * 1024
const OPENED = '비교 결과를 새 문서로 열었습니다'
const NOT_SAVED = '저장 전에 쓴 글'

const body = (page: Page) => page.locator('.ProseMirror.doc-page')
const status = (page: Page) => page.locator('.status-msg')
const dialog = (page: Page) => page.locator('.co-dialog')
const saveButton = (page: Page) => page.getByRole('button', { name: /^저장 ?\(/ })
const xmlOf = (file: Buffer) => strFromU8(unzipSync(file)[DOCUMENT]!)
const textOf = (xml: string) => xml.replace(/<[^>]*>/g, '')

const picturesIn = (parts: object) =>
  Object.keys(parts).filter((name) => name.startsWith('word/media/'))

function secondVersion(): Buffer {
  const parts = unzipSync(sample(REVIEWED))
  const xml = strFromU8(parts[DOCUMENT]!)
  expect(xml).toContain(WORDS)
  parts[DOCUMENT] = strToU8(xml.replace(WORDS, NEW_WORDS))
  return Buffer.from(zipSync(parts))
}

async function openReviewed(page: Page) {
  const problems = await open(page, 'docs', REVIEWED)
  await expect(body(page)).toContainText(WORDS, { timeout: 30_000 })
  return problems
}

async function pickRevised(
  page: Page,
  command: 'compare-documents' | 'tools-combine-documents',
  buffer: Buffer,
) {
  await sendMenuCommand(page, command)
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.cmp-dialog button[name="browse-revised"]').click()
  await (await chooser).setFiles({ name: 'second.docx', mimeType: '', buffer })
  await expect(page.locator('select[name="compare-revised"] option:checked')).toHaveText(
    'second.docx',
  )
  await page.locator('.cmp-dialog button[name="compare-options"]').click()
  await page.locator('input[name="compare-target"][value="new"]').check()
}
async function run(page: Page) {
  await page.locator('.cmp-dialog').getByRole('button', { name: '확인', exact: true }).click()
}
async function acceptTrackedFirst(page: Page) {
  await page.locator('.cmp-ask button.primary').click()
}

type Blocker = Window & { blocksNextTab?: boolean }
/** Whatever Playwright does in a page counts as a click there, so the blocker of the browser never steps in. */
test.beforeEach(({ context }) =>
  context.addInitScript(() => {
    const openTab = window.open.bind(window)
    window.open = (...address) => {
      const blocks = (window as Blocker).blocksNextTab
      ;(window as Blocker).blocksNextTab = false
      return blocks ? null : openTab(...address)
    }
  }),
)
const blockNextTab = (page: Page) =>
  page.evaluate(() => void ((window as Blocker).blocksNextTab = true))
async function saveAnEdit(page: Page) {
  await body(page).locator('p').first().click()
  await page.keyboard.type('고침')
  await save(page)
}
const editorTabs = (context: BrowserContext) =>
  context.pages().filter((page) => page.url().includes('/docs.html'))

for (const [command, title] of [
  ['compare-documents', 'comparison'],
  ['tools-combine-documents', 'combination'],
] as const)
  test(`Word: a ${title} opens in a new tab as an unsaved document`, async ({ page, context }) => {
    const problems = await openReviewed(page)
    const before = await body(page).innerHTML()
    const handedByFirst = collectDownloads(page)
    await pickRevised(page, command, secondVersion())
    const opened = context.waitForEvent('page')
    await run(page)
    if (command === 'compare-documents') await acceptTrackedFirst(page)
    const result = await opened
    const handed = collectDownloads(result)

    await expect(body(result).locator('.doc-ins', { hasText: '냉장' })).toHaveCount(1, {
      timeout: 30_000,
    })
    await expect(status(page)).toContainText(OPENED)
    expect(await body(page).innerHTML()).toBe(before)
    await expect(saveButton(page)).toBeDisabled()

    await expect(saveButton(result)).toBeEnabled()
    const xml = xmlOf(await save(result))
    await expect(saveButton(result)).toBeDisabled()
    expect(handed.map(({ name }) => name)).toEqual(['제1조 (목적).docx'])
    expect(xml).toMatch(/<w:ins [^>]*>(?:(?!<\/w:ins>).)*냉장/)
    expect(handedByFirst).toEqual([])
    expect(editorTabs(context)).toHaveLength(2)
    expect(problems).toEqual([])
  })

test('Word: a result keeps pictures so large that the editor leaves them in the file', async ({
  page,
  context,
}) => {
  const version = (words: string) => {
    const parts = unzipSync(sample('report.docx'))
    const xml = strFromU8(parts[DOCUMENT]!)
    expect(xml).toContain(REPORT_WORDS)
    parts[DOCUMENT] = strToU8(xml.replace(REPORT_WORDS, words))
    for (const name of picturesIn(parts))
      parts[name] = Buffer.concat([parts[name]!, Buffer.alloc(LARGE)])
    return Buffer.from(zipSync(parts, { level: 0 }))
  }
  const original = version(REPORT_WORDS)
  await open(page, 'docs', 'large.docx', original)
  await expect(body(page)).toContainText(REPORT_WORDS, { timeout: 30_000 })
  await pickRevised(page, 'compare-documents', version('서부센터는 5월에 지게차'))
  await page.locator('.cmp-dialog button[name="compare-swap"]').click()
  await expect(page.locator('select[name="compare-revised"]')).toHaveValue('current')
  const opened = context.waitForEvent('page')
  await run(page)
  const result = await opened
  await expect(body(result).locator('.doc-ins', { hasText: '4' }).first()).toBeVisible({
    timeout: 30_000,
  })
  const [before, after] = [original, await save(result)].map((file) => unzipSync(file))
  const pictures = picturesIn(before!)
  expect(pictures.length).toBeGreaterThan(0)
  for (const name of pictures) expect(Buffer.from(before![name]!).equals(after![name]!)).toBe(true)
})

test('Word: a blocked result opens from the question about it', async ({ page, context }) => {
  await openReviewed(page)
  await pickRevised(page, 'compare-documents', secondVersion())
  await run(page)
  await blockNextTab(page)
  await acceptTrackedFirst(page)
  await expect(dialog(page)).toContainText('문서가 새 탭에서 열리지 않았습니다')
  await expect(status(page)).not.toContainText(OPENED)
  expect(editorTabs(context)).toHaveLength(1)

  const opened = context.waitForEvent('page')
  await dialog(page).getByRole('button', { name: '새 탭에서 열기' }).click()
  await expect(body(await opened)).toContainText('냉장', { timeout: 30_000 })
  await expect(status(page)).toContainText(OPENED)
  await expect(dialog(page)).toHaveCount(0)
})

for (const [answer, give] of [
  ['Download', (page: Page) => dialog(page).getByRole('button', { name: '내려받기' }).click()],
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
] as const)
  test(`Word: a blocked result is handed over as a file, once, on ${answer}`, async ({
    page,
    context,
  }) => {
    await openReviewed(page)
    const handed = collectDownloads(page)
    await pickRevised(page, 'compare-documents', secondVersion())
    await run(page)
    await blockNextTab(page)
    await acceptTrackedFirst(page)
    await expect(dialog(page)).toBeVisible()
    await give(page)
    await expect.poll(() => handed.length).toBe(1)
    await expect(dialog(page)).toHaveCount(0)
    await saveAnEdit(page)
    expect(handed.map(({ name }) => name)).toEqual(['비교 결과.docx', REVIEWED])
    expect(textOf(xmlOf(await handed[0]!.bytes))).toContain('냉장')
    await expect(status(page)).not.toContainText(OPENED)
    expect(editorTabs(context)).toHaveLength(1)
  })

const BREAKS: Record<string, (context: BrowserContext) => Promise<unknown>> = {
  'is cut off': (context) => context.route(/\/docs\.html/, (route) => route.abort()),
  'shows another page': (context) =>
    context.route(/\/docs\.html/, (route) => route.fulfill({ status: 404, body: 'Not found' })),
  'starts the editor but cannot finish': (context) =>
    context.route(/\/assets\/docs-renderer.*\.js/, (route) => route.abort()),
}
for (const [breaks, breakTabs] of Object.entries(BREAKS))
  test(`Word: a result whose tab ${breaks} is offered again`, async ({ page, context }) => {
    await openReviewed(page)
    await pickRevised(page, 'compare-documents', secondVersion())
    await run(page)
    await breakTabs(context)
    await acceptTrackedFirst(page)
    await expect(dialog(page)).toContainText('문서가 새 탭에서 열리지 않았습니다')
    await expect(status(page)).not.toContainText(OPENED)
    await context.unrouteAll()
    const opened = context.waitForEvent('page')
    await dialog(page).getByRole('button', { name: '새 탭에서 열기' }).click()
    await expect(body(await opened)).toContainText('냉장', { timeout: 30_000 })
    await expect(status(page)).toContainText(OPENED)
  })

test('Word: a tab that is loaded again while it opens still gets the result', async ({
  page,
  context,
}) => {
  await openReviewed(page)
  await pickRevised(page, 'compare-documents', secondVersion())
  await run(page)
  const renderer = /\/assets\/docs-renderer.*\.js/
  const asked = new Promise((resolve) => void context.route(renderer, resolve))
  const opened = context.waitForEvent('page')
  await acceptTrackedFirst(page)
  const result = await opened
  await asked
  await context.unroute(renderer)
  await expect(status(page)).not.toContainText(OPENED)
  await result.reload()
  await expect(body(result)).toContainText('냉장', { timeout: 30_000 })
  await expect(status(page)).toContainText(OPENED)

  result.on('dialog', (question) => void question.accept())
  await result.reload()
  await expect(dialog(result)).toContainText('문서가 이 탭에 남아 있지 않습니다')
})

const newWindowOnRibbon = async (page: Page) => {
  await page.locator('.ribbon-tab[data-tab=view]').click()
  await page.getByRole('button', { name: '새 탭', exact: true }).click()
}

test('Word: New Window on the View tab opens the file of the document in another tab', async ({
  page,
  context,
}) => {
  const problems = await openReviewed(page)
  await body(page).locator('p', { hasText: WORDS }).click()
  await page.keyboard.type(NOT_SAVED)
  const opened = context.waitForEvent('page')
  await newWindowOnRibbon(page)
  const second = await opened
  const handed = collectDownloads(second)
  await expect(body(second)).toContainText(WORDS, { timeout: 30_000 })
  await expect(body(second)).not.toContainText(NOT_SAVED)
  await expect(body(page)).toContainText(NOT_SAVED)
  await expect(saveButton(second)).toBeDisabled()

  await body(second).locator('p', { hasText: WORDS }).click()
  await second.keyboard.type('둘째 탭')
  await saveButton(second).click()
  await expect.poll(() => handed.length).toBe(1)
  expect(handed[0]!.name).toBe(REVIEWED)
  const { changed, before, after } = changedParts(sample(REVIEWED), await handed[0]!.bytes)
  expect(changed).toEqual(['docProps/core.xml', DOCUMENT])
  const [was, is] = [before, after].map((read) => read(DOCUMENT).split(/(?=<w:p[ >])/))
  expect(is!.filter((paragraph, index) => paragraph !== was![index])).toEqual([
    expect.stringContaining('둘째 탭'),
  ])
  await expect(body(page)).not.toContainText('둘째 탭')
  expect(editorTabs(context)).toHaveLength(2)
  expect(problems).toEqual([])
})

test('Word: New Window still opens the document after a dropped one was declined', async ({
  page,
  context,
}) => {
  await openReviewed(page)
  await body(page).locator('p', { hasText: WORDS }).click()
  await page.keyboard.type(NOT_SAVED)
  const other = test.info().outputPath('other.docx')
  writeFileSync(other, sample('report.docx'))
  await drop(page, other)
  await dialog(page).getByRole('button', { name: '취소' }).click()
  await expect(dialog(page)).toHaveCount(0)
  const opened = context.waitForEvent('page')
  await newWindowOnRibbon(page)
  await expect(body(await opened)).toContainText(WORDS, { timeout: 30_000 })
})

for (const [entry, press] of [
  ['the View tab', newWindowOnRibbon],
  ['the Window menu', (page: Page) => choose(page, '창', '새 창')],
] as const)
  test(`Word: New Window on ${entry} opens a blank document beside a new one`, async ({
    page,
    context,
  }) => {
    await openNew(page, 'docs')
    await expect(body(page)).toBeVisible({ timeout: 30_000 })
    await body(page).click()
    await page.keyboard.type(NOT_SAVED)
    const opened = context.waitForEvent('page')
    await press(page)
    const second = await opened
    await expect(body(second)).toBeVisible({ timeout: 30_000 })
    await expect(body(second)).toHaveText('')
    await expect(dialog(second)).toHaveCount(0)
    expect(editorTabs(context)).toHaveLength(2)
  })

test('Word: a blocked New Window says so, and opens from the question', async ({
  page,
  context,
}) => {
  await openReviewed(page)
  await page.locator('.ribbon-tab[data-tab=view]').click()
  await blockNextTab(page)
  await page.getByRole('button', { name: '새 탭', exact: true }).click()
  await expect(dialog(page).getByRole('button')).toHaveText(['취소', '새 탭에서 열기'])
  const opened = context.waitForEvent('page')
  await dialog(page).getByRole('button', { name: '새 탭에서 열기' }).click()
  await expect(body(await opened)).toContainText(WORDS, { timeout: 30_000 })
})

test('Word: a tab says so when the one that opened it is gone', async ({ page }) => {
  await page.goto('/docs.html?lang=ko&handed=1')
  await expect(dialog(page)).toContainText('문서가 이 탭에 남아 있지 않습니다')
  await dialog(page).getByRole('button').click()
  await expect(body(page)).toBeVisible({ timeout: 30_000 })
})

const EXPORTS = {
  html: {
    arrivesAs: 'html',
    command: 'export-html',
    done: 'HTML를 내보냈습니다: ',
    failed: 'HTML 내보내기 실패: ',
  },
  md: {
    arrivesAs: 'zip',
    command: 'export-markdown',
    done: 'Markdown를 내보냈습니다: ',
    failed: 'Markdown 내보내기 실패: ',
  },
} as const
async function openReport(page: Page) {
  const problems = await open(page, 'docs', 'report.docx')
  await expect(body(page)).toContainText(REPORT_WORDS, { timeout: 30_000 })
  return problems
}
const confirmName = (page: Page) => dialog(page).getByRole('button', { name: '저장' }).click()

for (const [extension, { arrivesAs, command, done, failed }] of Object.entries(EXPORTS)) {
  test(`Word: exporting to .${extension} hands over one file and says so`, async ({ page }) => {
    const problems = await openReport(page)
    const handed = collectDownloads(page)
    await sendMenuCommand(page, command)
    await confirmName(page)
    await expect(status(page)).toContainText(new RegExp(`${done}report\\.${arrivesAs}$`))
    await saveAnEdit(page)
    expect(handed.map(({ name }) => name)).toEqual([`report.${arrivesAs}`, 'report.docx'])
    const bytes = await handed[0]!.bytes
    const text = arrivesAs === 'zip' ? strFromU8(unzipSync(bytes)['report.md']!) : String(bytes)
    expect(textOf(text)).toContain(REPORT_WORDS)
    expect(problems).toEqual([])
  })

  test(`Word: Save As .${extension} hands over one file and says so`, async ({ page }) => {
    await openReport(page)
    const handed = collectDownloads(page)
    await sendMenuCommand(page, 'save-as')
    await dialog(page).getByRole('textbox').fill('copy')
    await dialog(page).getByRole('combobox').selectOption(extension)
    await confirmName(page)
    await expect(status(page)).toContainText(`${done}copy.${arrivesAs}`)
    await saveAnEdit(page)
    expect(handed.map(({ name }) => name)).toEqual([`copy.${arrivesAs}`, 'report.docx'])
  })

  test(`Word: a failed export to .${extension} is reported as one`, async ({ page }) => {
    await openReport(page)
    const handed = collectDownloads(page)
    await page.workers()[0]!.evaluate(() => {
      const { postMessage } = self
      Object.assign(self, {
        postMessage(message: { type: string }, ...rest: []) {
          if (message.type === 'saved') throw new RangeError('Array buffer allocation failed')
          postMessage(message, ...rest)
        },
      })
    })
    await sendMenuCommand(page, command)
    await confirmName(page)
    await expect(status(page)).toContainText(`${failed}RangeError`)
    expect(handed).toEqual([])
  })
}

test('Word: saving a template as a file hands it over without showing the memory folder', async ({
  page,
}) => {
  const problems = await openReport(page)
  const handed = collectDownloads(page)
  await sendMenuCommand(page, 'file-save-as-template')
  await dialog(page).getByRole('button', { name: '파일로 저장' }).click()
  await expect(status(page)).toContainText('report.dotx')
  await expect(status(page)).not.toContainText('/work/')
  await expect.poll(() => handed.length).toBe(1)
  expect(handed[0]!.name).toBe('report.dotx')
  expect(problems).toEqual([])
})

test('Word: desktop-only window controls and Export as Images are omitted from the ribbon', async ({
  page,
}) => {
  await pretendToBeOn(page, 'Win32')
  const problems = await openReport(page)
  await page.locator('.ribbon-tab[data-tab=view]').click()
  await expect(page.getByRole('button', { name: '새 탭', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '분할', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '모두 정렬' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '모든 윈도우 병합' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '탭 전환' })).toHaveCount(0)

  await page.locator('.ribbon-tab-file').click()
  const fileMenu = page.locator('.file-menu')
  await expect(fileMenu).toBeVisible()
  await expect(fileMenu.getByRole('button', { name: /HTML/ })).toBeVisible()
  await expect(fileMenu.getByRole('button', { name: /Markdown/ })).toBeVisible()
  await expect(fileMenu.getByRole('button', { name: /이미지로|Images/ })).toHaveCount(0)
  expect(problems).toEqual([])
})
