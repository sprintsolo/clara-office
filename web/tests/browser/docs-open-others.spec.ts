import { closeSync, openSync, readFileSync, ftruncateSync, writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { encryptOoxml } from '../../../packages/electron-utils/src/ooxml-encryption'
import { changedParts, collectDownloads, open, sample, save } from './editor'
import { choose } from './menu'

const DOCUMENT = 'word/document.xml'
const TYPES = '[Content_Types].xml'
const PRESENT = '서부센터는 4월에 지게차'
const OTHER = '이 계약은 갑이 을의 창고를'
const body = (page: Page) => page.locator('.ProseMirror.doc-page')
const present = (page: Page) => body(page).locator('p', { hasText: PRESENT })
const dialog = (page: Page) => page.locator('.co-dialog')
const textOf = (file: Buffer) => strFromU8(unzipSync(file)[DOCUMENT]!).replace(/<[^>]*>/g, '')

const legacy = (name: string) =>
  readFileSync(new URL(`../../../packages/doc2docx/tests/fixtures/${name}`, import.meta.url))
const LEGACY_WORDS = legacy('text-basic.txt').toString().split('\n')[0]!.trim()

function template(): Buffer {
  const parts = unzipSync(sample('reviewed.docx'))
  const types = strFromU8(parts[TYPES]!)
  const main = 'wordprocessingml.document.main+xml'
  expect(types).toContain(main)
  parts[TYPES] = strToU8(types.replace(main, 'wordprocessingml.template.main+xml'))
  return Buffer.from(zipSync(parts))
}

const ODF_WORDS = '오픈도큐먼트로 쓴 회의록'
function openDocument(kind: 'text' | 'text-template', manifestEntry = '', content?: Uint8Array) {
  const type = `application/vnd.oasis.opendocument.${kind}`
  const names = ['office', 'text', 'manifest']
    .map((name) => `xmlns:${name}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
    .join(' ')
  const xml = `<office:document-content ${names} office:version="1.3"><office:body><office:text><text:p>${ODF_WORDS}</text:p></office:text></office:body></office:document-content>`
  const parts: Zippable = {
    mimetype: [strToU8(type), { level: 0 }],
    'content.xml': content ?? strToU8(xml),
    'META-INF/manifest.xml': strToU8(
      `<manifest:manifest ${names}><manifest:file-entry manifest:full-path="/" manifest:media-type="${type}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml">${manifestEntry}</manifest:file-entry></manifest:manifest>`,
    ),
  }
  return Buffer.from(zipSync(parts))
}
const protectedOpenDocument = () =>
  openDocument(
    'text',
    '<manifest:encryption-data manifest:checksum="c2FsdA=="/>',
    strToU8('x'.repeat(200)),
  )

function protectedLegacy(): Buffer {
  const file = Buffer.from(legacy('text-basic.doc'))
  const header = file.indexOf(Buffer.from([0xec, 0xa5]), 512)
  file[header + 11]! |= 0x01
  return file
}

function documentOfCells(rows: number): Buffer {
  const parts = unzipSync(sample('reviewed.docx'))
  const cell = '<w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr><w:p/></w:tc>'
  const table = `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${'<w:gridCol w:w="900"/>'.repeat(10)}</w:tblGrid>${`<w:tr>${cell.repeat(10)}</w:tr>`.repeat(rows)}</w:tbl>`
  const xml = strFromU8(parts[DOCUMENT]!).replace(/<w:body>/, `<w:body>${table}`)
  return Buffer.from(zipSync({ ...parts, [DOCUMENT]: strToU8(xml) }))
}

function documentWithBrokenText(): Buffer {
  const file = Buffer.from(zipSync(unzipSync(sample('reviewed.docx'))))
  const at = file.indexOf(DOCUMENT) + DOCUMENT.length
  return file.fill(0xff, at + 100, at + 140)
}
const MOST_PARTS = 10_000
function documentOfManyParts(): Buffer {
  const parts: Zippable = { ...unzipSync(sample('reviewed.docx')) }
  for (let i = 0; i < MOST_PARTS; i++) parts[`customXml/${i}.xml`] = new Uint8Array()
  return Buffer.from(zipSync(parts))
}

type Give = (page: Page, path: string) => Promise<void>
const pick: Give = async (page, path) => {
  const picker = page.waitForEvent('filechooser')
  await choose(page, '파일', '열기…')
  await (await picker).setFiles(path)
}
const drop: Give = async (page, path) => {
  const cdp = await page.context().newCDPSession(page)
  const box = (await body(page).boundingBox())!
  const data = { items: [], files: [path], dragOperationsMask: 1 }
  const at = { x: box.x + box.width / 2, y: 400, data }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
    await cdp.send('Input.dispatchDragEvent', { type, ...at })
  await cdp.detach()
}
const WAYS = { Open: pick, 'a drop': drop }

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
async function openReport(page: Page) {
  const problems = await open(page, 'docs', 'report.docx')
  await expect(present(page)).toBeVisible({ timeout: 30_000 })
  return problems
}
async function typeAfter(page: Page, words: string, text: string) {
  await body(page).locator('p', { hasText: words }).first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(text)
}
const answer = async (page: Page, name: string) => {
  const button = dialog(page).getByRole('button', { name, exact: true })
  await button.click()
  await expect(button).toHaveCount(0)
}

for (const [way, give] of Object.entries(WAYS))
  test(`Word: ${way} asks about unsaved edits before another document takes the place`, async ({
    page,
  }) => {
    const downloads = collectDownloads(page)
    const problems = await openReport(page)
    const other = put('other.docx', sample('reviewed.docx'))
    await typeAfter(page, PRESENT, 'typed')

    await give(page, other)
    await answer(page, '취소')
    await expect(present(page)).toContainText('typed')
    expect(downloads).toEqual([])

    await give(page, other)
    await answer(page, '저장')
    await expect(body(page)).toContainText(OTHER)
    await expect(present(page)).toHaveCount(0)
    expect(downloads.map(({ name }) => name)).toEqual(['report.docx'])
    expect(textOf(await downloads[0]!.bytes)).toContain('typed')

    await typeAfter(page, OTHER, 'next')
    const saved = await save(page)
    expect(downloads.map(({ name }) => name)).toEqual(['report.docx', 'other.docx'])
    expect(textOf(saved)).toContain('next')
    const { changed, before, after } = changedParts(sample('reviewed.docx'), saved)
    expect(changed).toEqual(['docProps/core.xml', DOCUMENT])
    const [was, is] = [before, after].map((read) => read(DOCUMENT).split(/(?=<w:p[ >])/))
    expect(is!.filter((paragraph, index) => paragraph !== was![index])).toEqual([
      expect.stringContaining('next'),
    ])
    expect(problems).toEqual([])
  })

test('Word: a document that replaces one while it is being saved keeps its own name', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await open(page, 'docs', 'long.docx')
  await expect(body(page)).toContainText('편람', { timeout: 30_000 })
  await body(page).locator('p').first().click()
  await page.keyboard.type('typed')
  const other = put('other.docx', sample('reviewed.docx'))
  await page.keyboard.press('ControlOrMeta+s')
  await drop(page, other)
  await answer(page, '저장 안 함')
  await expect(body(page)).toContainText(OTHER)
  await typeAfter(page, OTHER, 'next')
  await save(page)
  expect(downloads.map(({ name }) => name)).toEqual(['long.docx', 'other.docx'])
})

test('Word: nothing can be dropped on the page while it asks for a file name', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openReport(page)
  await typeAfter(page, PRESENT, 'typed')
  await choose(page, '파일', '다른 이름으로 저장…')
  await expect(dialog(page)).toContainText('다른 이름으로 저장')
  await drop(page, put('other.docx', sample('reviewed.docx')))
  await expect(dialog(page)).toHaveCount(1)
  await answer(page, '저장')
  await expect.poll(() => downloads.length).toBe(1)
  await expect(present(page)).toContainText('typed')
  expect(textOf(await downloads[0]!.bytes)).toContain('typed')
})

test('Word: text that is being typed in a table inside a table counts as an edit', async ({
  page,
}) => {
  const parts = unzipSync(sample('reviewed.docx'))
  const table = (content: string) =>
    `<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="6000" w:type="dxa"/></w:tcPr>${content}<w:p/></w:tc></w:tr></w:tbl>`
  const inner = table('<w:p><w:r><w:t>안쪽 칸</w:t></w:r></w:p>')
  const xml = strFromU8(parts[DOCUMENT]!).replace('<w:body>', `<w:body>${table(inner)}`)
  const nested = Buffer.from(zipSync({ ...parts, [DOCUMENT]: strToU8(xml) }))
  await open(page, 'docs', 'nested.docx', nested)
  await body(page).getByText('안쪽 칸').dblclick()
  await page.keyboard.press('End')
  await page.keyboard.type('typed')
  await drop(page, put('report.docx', sample('report.docx')))
  await answer(page, '취소')
  await expect(body(page)).toContainText('안쪽 칸typed')
})

for (const [name, content, words, converts] of [
  ['minutes.doc', () => legacy('text-basic.doc'), LEGACY_WORDS, true],
  ['minutes.dot', () => legacy('text-basic.doc'), LEGACY_WORDS, true],
  ['minutes.odt', () => openDocument('text'), ODF_WORDS, true],
  ['minutes.ott', () => openDocument('text-template'), ODF_WORDS, true],
  ['letter.dotx', template, OTHER, false],
] as const)
  for (const [way, give] of Object.entries(WAYS))
    test(`Word: ${way} shows ${name}, and its first save gives the only file`, async ({ page }) => {
      const downloads = collectDownloads(page)
      const problems = await openReport(page)
      await give(page, put(name, content()))
      if (converts) await answer(page, '변환 후 열기')
      await expect(body(page)).toContainText(words)
      await expect(dialog(page)).toHaveCount(0)
      if (converts) await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeEnabled()
      await typeAfter(page, words, 'typed')
      expect(downloads).toEqual([])

      const saved = await save(page)
      expect(textOf(saved)).toContain('typed')
      expect(strFromU8(unzipSync(saved)[TYPES]!)).toContain('document.main+xml')
      expect(downloads.map((file) => file.name)).toEqual([
        converts ? 'minutes.docx' : expect.stringMatching(/\.docx$/),
      ])
      expect(problems).toEqual([])
    })

const HANCOM = '한컴 문서'
const PROTECTED = '암호로 보호된 문서'
const DAMAGED = '손상되었거나'
const OTHER_KIND = '종류의 파일이 아닙니다'
const TOO_LARGE = '너무 큽니다'
const GIGABYTE = 1024 ** 3
const REFUSED: [name: string, content: () => Buffer | number, says: string, converts?: true][] = [
  ['damaged.docx', () => sample('reviewed.docx').subarray(0, 4000), DAMAGED],
  ['broken-text.docx', documentWithBrokenText, DAMAGED],
  ['many-parts.docx', documentOfManyParts, TOO_LARGE],
  ['damaged.doc', () => legacy('text-basic.doc').subarray(0, 4000), DAMAGED, true],
  ['damaged.odt', () => openDocument('text').subarray(0, 300), DAMAGED, true],
  ['damaged.dotx', () => template().subarray(0, 4000), DAMAGED],
  ['secret.docx', () => encryptOoxml(sample('reviewed.docx'), 'pass'), PROTECTED],
  ['secret.dotx', () => encryptOoxml(template(), 'pass'), PROTECTED],
  ['secret.doc', protectedLegacy, PROTECTED, true],
  ['secret.odt', protectedOpenDocument, PROTECTED, true],
  ['notes.rtf', () => Buffer.from('{\\rtf1 notes}'), OTHER_KIND],
  ['letter.hwp', () => Buffer.from('HWP Document File'), HANCOM],
  ['letter.hwpx', () => openDocument('text'), HANCOM],
  ['large.docx', () => GIGABYTE / 2 + 1, '512MB 제한을 초과'],
  ['large.odt', () => GIGABYTE / 2 + 1, TOO_LARGE, true],
  ['larger.docx', () => 3 * GIGABYTE, TOO_LARGE],
  ['cells.docx', () => documentOfCells(3000), '너무 커서 열 수 없습니다'],
]
for (const [way, give] of Object.entries(WAYS))
  test(`Word: a file refused after ${way} says why and leaves the present document as it was`, async ({
    page,
  }) => {
    test.setTimeout(180_000)
    const downloads = collectDownloads(page)
    const problems = await openReport(page)
    let typed = ''
    for (const [name, content, says, converts] of REFUSED)
      await test.step(name, async () => {
        await typeAfter(page, PRESENT, '+')
        typed += '+'
        await give(page, put(name, content()))
        if (converts) await answer(page, '변환 후 열기')
        const readByThePage = /^(damaged|broken-text|many-parts|cells)\.do[ct]x$/.test(name)
        if (readByThePage) {
          await answer(page, '저장 안 함')
          await expect(page.getByText(says).first()).toBeVisible({ timeout: 30_000 })
        } else {
          await expect(dialog(page)).toContainText(name)
          await expect(dialog(page)).toContainText(says)
          await page.keyboard.press('Enter')
          await expect(dialog(page)).toHaveCount(0)
        }
        await expect(present(page)).toContainText(typed)
      })
    expect(downloads).toEqual([])
    expect(textOf(await save(page))).toContain(typed)
    expect(downloads.map(({ name }) => name)).toEqual(['report.docx'])
    expect(problems).toEqual([])
  })

test('Word: the file dialog offers the documents that can be opened, and no Hancom document', async ({
  page,
}) => {
  await openReport(page)
  const picker = page.waitForEvent('filechooser')
  await choose(page, '파일', '열기…')
  const accept = await (await picker).element().getAttribute('accept')
  expect(accept!.split(',').sort()).toEqual(['.doc', '.docx', '.dot', '.dotx', '.odt', '.ott'])
})

test('Word: a conversion that is declined changes nothing', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openReport(page)
  await pick(page, put('minutes.doc', legacy('text-basic.doc')))
  await answer(page, '취소')
  await typeAfter(page, PRESENT, 'typed')
  expect(textOf(await save(page))).toContain('typed')
  expect(downloads.map(({ name }) => name)).toEqual(['report.docx'])
})

test('Word: a page opened with a protected document says so and starts a new one', async ({
  page,
}) => {
  const secret = Buffer.from(encryptOoxml(sample('reviewed.docx'), 'pass'))
  await open(page, 'docs', 'secret.docx', secret)
  await expect(dialog(page)).toContainText(PROTECTED, { timeout: 30_000 })
  await page.keyboard.press('Enter')
  await expect(body(page)).toHaveText('')
})

test('Word: a very large document opens read-only and says so', async ({ page }) => {
  test.setTimeout(180_000)
  await openReport(page)
  await pick(page, put('cells.docx', documentOfCells(1500)))
  await expect(page.getByText('읽기 모드로 열었습니다').first()).toBeVisible({ timeout: 120_000 })
  await expect(body(page)).toHaveAttribute('contenteditable', 'false')
})
