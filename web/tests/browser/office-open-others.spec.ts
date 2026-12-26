import { randomFillSync } from 'node:crypto'
import { closeSync, ftruncateSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { encryptOoxml } from '../../../packages/electron-utils/src/ooxml-encryption'
import {
  changedParts,
  collectDownloads,
  drop,
  open,
  sample,
  save,
  sendSlidesCommand,
} from './editor'
import { choose } from './menu'

const TYPES = '[Content_Types].xml'
const BOOK = 'xl/workbook.xml'
const NEXT_SHEET = '다음장'
const fromRepository = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url))
const PPT = 'packages/file-parse/tests/fixtures/legacy-sample.ppt'
const ENGINE_FILES = 'apps/sheets/native/xlsx-engine/tests/fixtures'

const PPT_WORDS = 'Legacy PPT title'
const ODP_WORDS = '오픈도큐먼트로 쓴 발표'
function openDocumentDeck(kind: 'presentation' | 'presentation-template'): Buffer {
  const names = [
    ['office', 'office'],
    ['text', 'text'],
    ['style', 'style'],
    ['draw', 'drawing'],
    ['fo', 'xsl-fo-compatible'],
    ['svg', 'svg-compatible'],
  ]
    .map(([prefix, name]) => `xmlns:${prefix}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
    .join(' ')
  const frame = `<draw:frame svg:x="2cm" svg:y="2cm" svg:width="20cm" svg:height="3cm"><draw:text-box><text:p>${ODP_WORDS}</text:p></draw:text-box></draw:frame>`
  const content = `<office:document-content ${names} office:version="1.3"><office:body><office:presentation><draw:page draw:name="p">${frame}</draw:page></office:presentation></office:body></office:document-content>`
  const styles = `<office:document-styles ${names} office:version="1.3"><office:automatic-styles><style:page-layout style:name="P"><style:page-layout-properties fo:page-width="25.4cm" fo:page-height="19.05cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="M" style:page-layout-name="P"/></office:master-styles></office:document-styles>`
  return Buffer.from(
    zipSync({
      mimetype: [strToU8(`application/vnd.oasis.opendocument.${kind}`), { level: 0 }],
      'content.xml': strToU8(content),
      'styles.xml': strToU8(styles),
    }),
  )
}
function withText(file: Buffer, part: string, from: string, to: string): Buffer {
  const parts = unzipSync(file)
  const text = strFromU8(parts[part]!)
  expect(text).toContain(from)
  const changed = strToU8(text.replace(from, to))
  return Buffer.from(
    zipSync({ ...parts, [part]: part === 'mimetype' ? [changed, { level: 0 }] : changed }),
  )
}
const nextWorkbook = () =>
  withText(sample('sales.xlsx'), BOOK, 'name="요약"', `name="${NEXT_SHEET}"`)
const workbookWithMacros = () =>
  withText(
    nextWorkbook(),
    TYPES,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
    'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
  )
const openDocumentWorkbook = () => fromRepository(`${ENGINE_FILES}/cross-sheet-references.ods`)

function put(name: string, content: Buffer | number): string {
  const path = test.info().outputPath(name)
  if (typeof content !== 'number') writeFileSync(path, content)
  else {
    const file = openSync(path, 'w')
    ftruncateSync(file, content)
    closeSync(file)
  }
  return path
}

const dialog = (page: Page) => page.locator('.co-dialog')
async function answer(page: Page, name: string) {
  const button = dialog(page).getByRole('button', { name, exact: true })
  await button.click()
  await expect(button).toHaveCount(0)
}

const CELL = { position: { x: 110, y: 97 } }
const grid = (page: Page) => page.locator('canvas[id^=univer-sheet-main-canvas]')
const saveButton = (page: Page) => page.getByRole('button', { name: /^저장 ?\(/ })
const slide = (page: Page) => page.locator('canvas').last()
const whereDropped = async (page: Page) => {
  const box = (await slide(page).boundingBox())!
  return { x: 720 - box.x, y: 450 - box.y }
}
const shown = (page: Page, text: string) => page.getByText(text, { exact: false }).first()
const isOpen = (page: Page, text: string) =>
  expect(shown(page, text)).toBeVisible({ timeout: 30_000 })
const thumbs = (page: Page) => page.locator('.thumb')

const EDITORS = {
  Excel: {
    page: 'sheets',
    present: 'sales.xlsx',
    openLabel: '통합 문서 열기…',
    accept: ['.csv', '.ods', '.ots', '.tsv', '.xls', '.xlsm', '.xlsx'],
    part: 'xl/worksheets/sheet1.xml',
    changedByAnEdit: ['xl/styles.xml', 'xl/worksheets/sheet1.xml'],
    another: nextWorkbook,
    shownFor: (_name: string) => NEXT_SHEET,
    async isReady(page: Page) {
      await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
        timeout: 30_000,
      })
      const gridHasFocus = () =>
        page.evaluate(() => document.activeElement?.closest('#univer-container') != null)
      await expect.poll(gridHasFocus).toBe(true)
    },
    async edit(page: Page, text: string) {
      await grid(page).click(CELL)
      await page.keyboard.type(text)
      await page.keyboard.press('Enter')
      await expect(saveButton(page)).toBeEnabled()
    },
    async leaveTyping(page: Page, text: string) {
      await grid(page).click(CELL)
      await page.keyboard.type(text)
    },
  },
  PowerPoint: {
    page: 'slides',
    present: 'plan.pptx',
    openLabel: '열기…',
    accept: ['.odp', '.otp', '.ppt', '.pptx'],
    part: 'ppt/slides/slide1.xml',
    changedByAnEdit: ['ppt/slides/slide1.xml'],
    another: () => sample('plan.pptx'),
    shownFor: (name: string) => name,
    async isReady(page: Page) {
      await expect(thumbs(page).first()).toBeVisible({ timeout: 30_000 })
    },
    async edit(page: Page, text: string) {
      await this.leaveTyping(page, text)
      await page.keyboard.press('Escape')
      await expect(saveButton(page)).toBeEnabled()
    },
    async leaveTyping(page: Page, text: string) {
      await slide(page).dblclick({ position: { x: 486, y: 300 } })
      await expect(page.locator('.slide-text-editor')).toBeVisible()
      await page.keyboard.type(text)
    },
  },
}
type Editor = (typeof EDITORS)[keyof typeof EDITORS]

const withPadding = (file: Buffer) =>
  Buffer.from(
    zipSync({
      ...unzipSync(file),
      'customXml/padding.bin': [randomFillSync(Buffer.alloc(8_000_000)), { level: 0 }],
    }),
  )
async function openPresent(page: Page, editor: Editor, bytes = sample(editor.present)) {
  const problems = await open(page, editor.page, editor.present, bytes)
  await editor.isReady(page)
  return problems
}
type Give = (page: Page, path: string, editor: Editor) => Promise<void>
const pick: Give = async (page, path, { openLabel }) => {
  const picker = page.waitForEvent('filechooser')
  await choose(page, '파일', openLabel)
  await (await picker).setFiles(path)
}
const WAYS: Record<string, Give> = { Open: pick, 'a drop': (page, path) => drop(page, path) }
const partOf = (file: Buffer, name: string) => strFromU8(unzipSync(file)[name]!)

for (const [name, editor] of Object.entries(EDITORS)) {
  test(`${name}: a dropped file opens after the question about unsaved edits`, async ({ page }) => {
    const downloads = collectDownloads(page)
    const problems = await openPresent(page, editor)
    const next = put(`next-${editor.present}`, editor.another())
    await editor.leaveTyping(page, 'typed')

    await drop(page, next)
    await answer(page, '취소')

    await drop(page, next)
    await answer(page, '저장')
    await isOpen(page, editor.shownFor(`next-${editor.present}`))
    expect(downloads.map((file) => file.name)).toEqual([editor.present])
    expect(partOf(await downloads[0]!.bytes, editor.part)).toContain('typed')

    await editor.edit(page, 'later')
    const saved = await save(page)
    expect(downloads.map((file) => file.name)).toEqual([editor.present, `next-${editor.present}`])
    expect(partOf(saved, editor.part)).toContain('later')
    expect(partOf(saved, editor.part)).not.toContain('typed')
    expect(changedParts(editor.another(), saved).changed).toEqual(editor.changedByAnEdit)
    expect(problems).toEqual([])
  })

  test(`${name}: a file dropped while the present one is saved keeps its own name`, async ({
    page,
  }) => {
    const downloads = collectDownloads(page)
    await openPresent(page, editor, withPadding(sample(editor.present)))
    const next = put(`next-${editor.present}`, editor.another())
    await editor.edit(page, 'typed')
    await page.keyboard.press('ControlOrMeta+s')
    await drop(page, next)
    const asked = dialog(page).getByRole('button', { name: '저장 안 함', exact: true })
    const opened = shown(page, editor.shownFor(`next-${editor.present}`))
    await expect(asked.or(opened).first()).toBeVisible({ timeout: 30_000 })
    if (await asked.isVisible()) await asked.click()
    await expect(opened).toBeVisible({ timeout: 30_000 })
    await editor.edit(page, 'later')
    const saved = await save(page)
    expect(downloads.map((file) => file.name)).toEqual([editor.present, `next-${editor.present}`])
    expect(partOf(saved, editor.part)).not.toContain('typed')
  })

  test(`${name}: of several dropped files the last one opens, and the page names the others`, async ({
    page,
  }) => {
    await openPresent(page, editor)
    const first = put(`first-${editor.present}`, sample(editor.present))
    const last = put(`last-${editor.present}`, editor.another())
    await drop(page, first, last, put('letter.docx', sample('report.docx')))
    await expect(dialog(page)).toContainText('열지 않은 파일이 있습니다')
    await expect(dialog(page)).toContainText(`first-${editor.present}, letter.docx`)
    await answer(page, 'OK')
    await isOpen(page, editor.shownFor(`last-${editor.present}`))
  })

  test(`${name}: the file dialog offers GenOffice's formats and no Hancom document`, async ({
    page,
  }) => {
    await openPresent(page, editor)
    const picker = page.waitForEvent('filechooser')
    await choose(page, '파일', editor.openLabel)
    const accept = await (await picker).element().getAttribute('accept')
    expect(accept!.split(',').sort()).toEqual(editor.accept)
  })
}

const CONVERT = '변환 후 열기'
for (const [format, content, words] of [
  ['old.ppt', () => fromRepository(PPT), PPT_WORDS],
  ['old.odp', () => openDocumentDeck('presentation'), ODP_WORDS],
  ['old.otp', () => openDocumentDeck('presentation-template'), ODP_WORDS],
] as const)
  for (const [way, give] of Object.entries(WAYS))
    test(`PowerPoint: ${way} shows ${format}, and its first save gives the only file`, async ({
      page,
    }) => {
      const editor = EDITORS.PowerPoint
      const downloads = collectDownloads(page)
      const problems = await openPresent(page, editor)
      await give(page, put(format, content()), editor)
      await answer(page, CONVERT)
      await isOpen(page, 'old.pptx')
      await expect(dialog(page)).toHaveCount(0)
      await expect(saveButton(page)).toBeEnabled()
      expect(downloads).toEqual([])
      const saved = await save(page)
      expect(partOf(saved, TYPES)).toContain('presentationml.presentation.main+xml')
      expect(partOf(saved, editor.part)).toContain(words)
      await expect(saveButton(page)).toBeDisabled()
      expect(downloads.map((file) => file.name)).toEqual(['old.pptx'])
      expect(problems).toEqual([])
    })

for (const [format, content, asks, sheet, givenAs] of [
  ['old.xls', () => fromRepository(`${ENGINE_FILES}/cell-styles.xls`), null, 'Quote', 'old.xlsx'],
  ['old.ods', openDocumentWorkbook, CONVERT, 'My Sheet', 'old.xlsx'],
  [
    'old.ots',
    () => withText(openDocumentWorkbook(), 'mimetype', '.spreadsheet', '.spreadsheet-template'),
    CONVERT,
    'My Sheet',
    'old.xlsx',
  ],
  ['list.tsv', () => Buffer.from('이름\t값\n가\t1\n'), null, 'Sheet1', 'list.xlsx'],
  ['macro.xlsm', workbookWithMacros, null, NEXT_SHEET, 'macro.xlsm'],
] as const)
  for (const [way, give] of Object.entries(WAYS))
    test(`Excel: ${way} shows ${format}, and its first save gives the only file`, async ({
      page,
    }) => {
      const editor = EDITORS.Excel
      const downloads = collectDownloads(page)
      const problems = await openPresent(page, editor)
      await give(page, put(format, content()), editor)
      if (asks) await answer(page, asks)
      await isOpen(page, sheet)
      await editor.edit(page, 'typed')
      expect(downloads).toEqual([])
      await page.keyboard.press('ControlOrMeta+s')
      if (givenAs !== format) await answer(page, '저장')
      await expect.poll(() => downloads.map((file) => file.name)).toEqual([givenAs])
      const saved = await downloads[0]!.bytes
      expect(partOf(saved, TYPES)).toContain('sheet.')
      const texts = Object.entries(unzipSync(saved)).map(([, bytes]) => strFromU8(bytes))
      expect(texts.some((text) => text.includes('typed'))).toBe(true)
      expect(problems).toEqual([])
    })

test('Excel: a dropped .csv is saved as a .csv', async ({ page }) => {
  const editor = EDITORS.Excel
  const downloads = collectDownloads(page)
  await openPresent(page, editor)
  await drop(page, put('list.csv', Buffer.from('이름,값\n가,1\n')))
  await isOpen(page, 'Sheet1')
  await editor.edit(page, 'typed')
  expect(downloads).toEqual([])
  await page.keyboard.press('ControlOrMeta+s')
  await answer(page, 'CSV로 계속 저장')
  await expect.poll(() => downloads.map((file) => file.name)).toEqual(['list.csv'])
  expect((await downloads[0]!.bytes).toString()).toContain('typed')
})

function toneOfOneSecond(): Buffer {
  const rate = 8_000
  const file = Buffer.alloc(44 + rate, 128)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + rate, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(rate, 24)
  file.writeUInt32LE(rate, 28)
  file.writeUInt16LE(1, 32)
  file.writeUInt16LE(8, 34)
  file.write('data', 36)
  file.writeUInt32LE(rate, 40)
  for (let i = 0; i < rate; i++) file[44 + i] = 128 + 60 * Math.sin((i * 440 * 2 * Math.PI) / rate)
  return file
}
for (const [kind, name, content] of [
  ['video', 'clip.webm', () => sample('clip.webm')],
  ['audio', 'tone.wav', toneOfOneSecond],
] as const)
  test(`PowerPoint: a dropped ${kind} file lands on the slide, plays, and is in the saved file`, async ({
    page,
  }) => {
    const problems = await openPresent(page, EDITORS.PowerPoint)
    await drop(page, put(name, content()))
    await expect(page.getByText(kind === 'video' ? '비디오를 삽입' : '오디오를 삽입')).toBeVisible()
    await slide(page).dblclick({ position: await whereDropped(page) })
    const player = page.locator(`${kind}[autoplay]`)
    await expect(player).toBeVisible()
    await expect
      .poll(() => player.evaluate((element: HTMLMediaElement) => element.currentTime))
      .toBeGreaterThan(0)
    const parts = unzipSync(await save(page))
    const media = Object.entries(parts).filter(([part]) => part.startsWith('ppt/media/'))
    const { changed } = changedParts(sample('plan.pptx'), Buffer.from(zipSync(parts)))
    const added = media.filter(([, bytes]) => content().equals(bytes)).map(([part]) => part)
    expect(changed.filter((part) => !part.startsWith('ppt/media/')).sort()).toEqual(
      [TYPES, 'ppt/slides/_rels/slide1.xml.rels', EDITORS.PowerPoint.part].sort(),
    )
    expect(added).toHaveLength(1)
    expect(problems).toEqual([])
  })

const DAMAGED = '손상되었거나'
const OTHER_KIND = '종류의 파일이 아닙니다'
const TOO_LARGE = '너무 큽니다'
const THREE_GIGABYTES = 3 * 1024 ** 3
type Refused = [name: string, content: () => Buffer | number, says: string, converts?: true]
const REFUSED: Record<keyof typeof EDITORS, Refused[]> = {
  Excel: [
    ['damaged.xlsx', () => sample('sales.xlsx').subarray(0, 4000), DAMAGED],
    [
      'damaged.xls',
      () => fromRepository(`${ENGINE_FILES}/cell-styles.xls`).subarray(0, 1500),
      DAMAGED,
    ],
    ['damaged.ods', () => openDocumentWorkbook().subarray(0, 1500), DAMAGED, true],
    ['letter.docx', () => sample('report.docx'), OTHER_KIND],
    ['notes.xlsb', () => Buffer.from('notes'), OTHER_KIND],
    ['larger.xlsx', () => THREE_GIGABYTES, TOO_LARGE],
  ],
  PowerPoint: [
    ['damaged.pptx', () => sample('plan.pptx').subarray(0, 4000), DAMAGED],
    ['damaged.ppt', () => fromRepository(PPT).subarray(0, 1500), DAMAGED, true],
    ['damaged.odp', () => openDocumentDeck('presentation').subarray(0, 300), DAMAGED, true],
    ['secret.pptx', () => encryptOoxml(sample('plan.pptx'), 'pass'), '암호'],
    ['letter.docx', () => sample('report.docx'), OTHER_KIND],
    ['show.pps', () => Buffer.from('show'), OTHER_KIND],
    ['larger.pptx', () => THREE_GIGABYTES, TOO_LARGE],
    ['larger.mp4', () => THREE_GIGABYTES, TOO_LARGE],
  ],
}
for (const [name, editor] of Object.entries(EDITORS)) {
  const files = REFUSED[name as keyof typeof EDITORS]
  for (const [way, give] of Object.entries(WAYS))
    test(`${name}: a file refused after ${way} says why and leaves the present one as it was`, async ({
      page,
    }) => {
      test.setTimeout(120_000)
      const downloads = collectDownloads(page)
      const problems = await openPresent(page, editor)
      await editor.edit(page, 'typed')
      for (const [file, content, says, converts] of files) {
        if (give === pick && file.endsWith('.mp4')) continue
        await test.step(file, async () => {
          await give(page, put(file, content()), editor)
          if (name === 'Excel' && says === DAMAGED) await answer(page, '저장 안 함')
          if (converts) await answer(page, CONVERT)
          await expect(dialog(page)).toContainText(file)
          await expect(dialog(page)).toContainText(says)
          await answer(page, 'OK')
        })
      }
      expect(downloads).toEqual([])
      expect(partOf(await save(page), editor.part)).toContain('typed')
      expect(downloads.map((file) => file.name)).toEqual([editor.present])
      expect(problems).toEqual([])
    })

  test(`${name}: a page opened with a damaged file says so`, async ({ page }) => {
    const damaged = Buffer.from(editor.another().subarray(0, 4000))
    await open(page, editor.page, `damaged${editor.present}`, damaged)
    await expect(dialog(page)).toContainText(`damaged${editor.present}`, { timeout: 30_000 })
    await expect(dialog(page)).toContainText(DAMAGED)
  })
}

test('PowerPoint: a deck saved under the name of one that was not converted arrives', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  const damaged = Buffer.from(fromRepository(PPT).subarray(0, 1500))
  await open(page, 'slides', 'damaged.ppt', damaged)
  await answer(page, CONVERT)
  await answer(page, 'OK')
  await EDITORS.PowerPoint.isReady(page)
  await choose(page, '파일', '다른 이름으로 저장…')
  await dialog(page).getByRole('textbox').fill('damaged')
  await answer(page, '저장')
  await expect.poll(() => downloads.map((file) => file.name)).toEqual(['damaged.pptx'])
})

test('PowerPoint: a film dropped while text is typed keeps the text', async ({ page }) => {
  await openPresent(page, EDITORS.PowerPoint)
  await EDITORS.PowerPoint.leaveTyping(page, 'typed')
  await drop(page, put('clip.webm', sample('clip.webm')))
  await expect(page.getByText('비디오를 삽입')).toBeVisible()
  expect(partOf(await save(page), EDITORS.PowerPoint.part)).toContain('typed')
})

test('PowerPoint: a dropped deck closes the master view of the one before', async ({ page }) => {
  await openPresent(page, EDITORS.PowerPoint)
  await page.getByText('보기', { exact: true }).first().click()
  await page
    .getByRole('button', { name: /슬라이드 마스터/ })
    .first()
    .click()
  await expect(page.locator('.master-view')).toBeVisible()
  await drop(page, put('next-plan.pptx', sample('plan.pptx')))
  await isOpen(page, 'next-plan.pptx')
  await expect(page.locator('.master-view')).toHaveCount(0)
  await expect(thumbs(page)).toHaveCount(3)
})
