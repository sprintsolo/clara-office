import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  decryptOoxml,
  encryptOoxml,
  isEncryptedOoxml,
} from '../../../packages/electron-utils/src/ooxml-encryption'
import {
  changedParts,
  collectDownloads,
  contents,
  drop,
  open,
  openNew,
  runAgentCommand,
  sample,
  save,
  sendMenuCommand,
} from './editor'
import { cell, everythingLoaded, focusGrid, letTestsReadCells, SHEET, typeInto } from './grid'
import { choose } from './menu'

const PASSWORD = 'Aé 한글-7#pass'
const DOCUMENT = 'word/document.xml'
const TYPES = '[Content_Types].xml'
const PRESENT = '서부센터는 4월에 지게차'
const OTHER = '이 계약은 갑이 을의 창고를'
const SAID_BY_WORD = '암호가 올바르지 않습니다. 다시 시도하세요.'
const SAID_BY_EXCEL = SAID_BY_WORD

const locked = (file: Buffer, password = PASSWORD) => Buffer.from(encryptOoxml(file, password))
const madeByOffice = (name: string) =>
  readFileSync(new URL(`../../../apps/docs/tests/encrypted-fixtures/${name}`, import.meta.url))
async function unlock(file: Buffer, password = PASSWORD): Promise<Buffer> {
  expect(isEncryptedOoxml(file)).toBe(true)
  return decryptOoxml(file, password)
}
const refuses = (file: Buffer, password: string) =>
  expect(decryptOoxml(file, password)).rejects.toMatchObject({ reason: 'wrong-password' })
const textOf = (file: Buffer) => strFromU8(unzipSync(file)[DOCUMENT]!).replace(/<[^>]*>/g, '')

function put(name: string, content: Buffer): string {
  const path = test.info().outputPath(name)
  writeFileSync(path, content)
  return path
}
type Give = (page: Page, path: string) => Promise<void>
const pickFrom =
  (label: string): Give =>
  async (page, path) => {
    const picker = page.waitForEvent('filechooser')
    await choose(page, '파일', label)
    await (await picker).setFiles(path)
  }

const question = (page: Page) => page.locator('.co-dialog')
const answer = async (page: Page, name: string) => {
  const button = question(page).getByRole('button', { name, exact: true })
  await button.click()
  await expect(button).toHaveCount(0)
}

const body = (page: Page) => page.locator('.ProseMirror.doc-page')
const prompt = (page: Page) => page.locator('.pwd-dialog')
async function enter(page: Page, password: string) {
  await prompt(page).locator('input').fill(password)
  await prompt(page).getByRole('button', { name: '확인' }).click()
}
async function typeAfter(page: Page, words: string, text: string) {
  await body(page).locator('p', { hasText: words }).first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(text)
}
async function openReport(page: Page, bytes = sample('report.docx')) {
  const problems = await open(page, 'docs', 'report.docx', bytes)
  if (isEncryptedOoxml(bytes)) await enter(page, PASSWORD)
  await expect(body(page)).toContainText(PRESENT, { timeout: 30_000 })
  return problems
}

function recordAllSaidAndKept(page: Page) {
  const heard: string[] = []
  page.on('console', (message) => heard.push(message.text()))
  page.on('request', (request) => heard.push(request.url(), request.postData() ?? ''))
  return async () => {
    const kept = await page.evaluate(async () =>
      JSON.stringify([
        { ...localStorage },
        { ...sessionStorage },
        document.cookie,
        location.href,
        document.body.outerHTML,
        await indexedDB.databases(),
        await caches.keys(),
      ]),
    )
    return [...heard, kept].join('\n')
  }
}

for (const name of ['office-agile-password.docx', 'office-standard-password.docx'])
  test(`Word: ${name} opens with its password only, and is saved with it`, async ({ page }) => {
    const password = 'Password1234_'
    const saidAndKept = recordAllSaidAndKept(page)
    const downloads = collectDownloads(page)
    const file = madeByOffice(name)
    const problems = await open(page, 'docs', name, file)
    await expect(prompt(page)).toContainText(name, { timeout: 30_000 })
    await enter(page, 'password1234_')
    await expect(prompt(page)).toContainText(SAID_BY_WORD)
    await enter(page, password)
    await expect(prompt(page)).toHaveCount(0)
    await expect(body(page)).not.toHaveText('')
    await body(page).locator('p').first().click()
    await page.keyboard.type('typed')
    expect(downloads).toEqual([])

    for (const more of ['', 'again']) {
      await page.keyboard.type(more)
      const saved = await save(page)
      await refuses(saved, 'password1234_')
      const [before, after] = [await unlock(file, password), await unlock(saved, password)]
      expect(textOf(after)).toContain(`typed${more}`)
      const { changed } = changedParts(before, after)
      expect(changed.filter((part) => part !== DOCUMENT && part !== 'docProps/core.xml')).toEqual(
        [],
      )
    }
    expect(downloads.map((file) => file.name)).toEqual([name, name])
    expect(await saidAndKept()).not.toContain(password)
    expect(problems).toEqual([])
  })

for (const [way, give] of Object.entries({ Open: pickFrom('열기…'), 'a drop': drop }))
  test(`Word: a protected document given by ${way} takes the place only once it is unlocked`, async ({
    page,
  }) => {
    const downloads = collectDownloads(page)
    const problems = await openReport(page)
    await typeAfter(page, PRESENT, 'typed')
    const secret = put('secret.docx', locked(sample('reviewed.docx')))

    await give(page, secret)
    await expect(prompt(page)).toContainText('secret.docx')
    await expect(question(page)).toHaveCount(0)
    await enter(page, 'wrong')
    await expect(prompt(page)).toContainText(SAID_BY_WORD)
    await prompt(page).getByRole('button', { name: '취소' }).click()
    await expect(body(page)).toContainText(PRESENT)
    await expect(body(page)).toContainText('typed')

    await give(page, secret)
    await enter(page, PASSWORD)
    await answer(page, '저장')
    await expect(body(page)).toContainText(OTHER)
    await expect(prompt(page)).toHaveCount(0)
    expect(downloads.map((file) => file.name)).toEqual(['report.docx'])
    expect(textOf(await downloads[0]!.bytes)).toContain('typed')

    await typeAfter(page, OTHER, 'next')
    expect(textOf(await unlock(await save(page)))).toContain('next')
    expect(downloads.map((file) => file.name)).toEqual(['report.docx', 'secret.docx'])
    expect(problems).toEqual([])
  })

test('Word: a page opened with a protected document starts a new one when nobody knows the password', async ({
  page,
}) => {
  await open(page, 'docs', 'secret.docx', locked(sample('reviewed.docx')))
  await prompt(page).getByRole('button', { name: '취소' }).click({ timeout: 30_000 })
  await expect(body(page)).toHaveText('')
})

test('Word: a protected template starts a document once it is unlocked', async ({ page }) => {
  const parts = unzipSync(sample('reviewed.docx'))
  const types = strFromU8(parts[TYPES]!).replace('document.main+xml', 'template.main+xml')
  await openReport(page)
  await drop(
    page,
    put('secret.dotx', locked(Buffer.from(zipSync({ ...parts, [TYPES]: strToU8(types) })))),
  )
  await expect(prompt(page)).toContainText('secret.dotx')
  await enter(page, PASSWORD)
  await expect(body(page)).toContainText(OTHER)
})

const fields = (page: Page) => page.locator('.protect-dialog input[type=password]')
async function setPassword(page: Page, password: string) {
  await sendMenuCommand(page, 'protect-document')
  await fields(page).nth(0).fill(password)
  await fields(page).nth(1).fill(password)
  await page.locator('.protect-dialog').getByRole('button', { name: '확인' }).click()
  await expect(page.locator('.protect-dialog')).toHaveCount(0)
}

test('Word: a password is set, changed and removed, each with the next save', async ({ page }) => {
  const problems = await openReport(page)
  await setPassword(page, 'first')
  const first = await save(page)
  expect(changedParts(sample('report.docx'), await unlock(first, 'first')).changed).toEqual([])
  await setPassword(page, 'second')
  const second = await save(page)
  await refuses(second, 'first')
  expect(textOf(await unlock(second, 'second'))).toBe(textOf(sample('report.docx')))
  await setPassword(page, '')
  expect(changedParts(sample('report.docx'), await save(page)).changed).toEqual([])
  expect(problems).toEqual([])
})

test('Word: a new document is saved with the password it was given', async ({ page }) => {
  await openNew(page, 'docs')
  await expect(body(page)).toBeVisible({ timeout: 30_000 })
  await body(page).click()
  await page.keyboard.type('new words')
  await setPassword(page, PASSWORD)
  expect(textOf(await unlock(await save(page)))).toContain('new words')
})

test('Word: large pictures stay in a document that is given a password', async ({ page }) => {
  const parts = unzipSync(sample('report.docx'))
  const pictures = Object.keys(parts).filter((name) => name.startsWith('word/media/'))
  for (const name of pictures) parts[name] = Buffer.concat([parts[name]!, Buffer.alloc(500_000)])
  const file = Buffer.from(zipSync(parts))
  await openReport(page, file)
  await setPassword(page, PASSWORD)
  for (const text of ['typed', 'again']) {
    await typeAfter(page, PRESENT, text)
    const { changed } = changedParts(file, await unlock(await save(page)))
    expect(changed).toEqual(['docProps/core.xml', DOCUMENT])
  }
})

test('Word: a protected document stays protected when an agent saves it', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openReport(page, locked(sample('report.docx')))
  await runAgentCommand(page, 'insert_content', { html: '<p>에이전트가 넣은 문단</p>' })
  await runAgentCommand(page, 'save_document', { path: 'copy.docx' })
  await runAgentCommand(page, 'save_document', { path: 'report.docx', overwrite: true })
  await typeAfter(page, PRESENT, 'typed')
  await save(page)
  expect(downloads.map((file) => file.name)).toEqual(['copy.docx', 'report.docx', 'report.docx'])
  for (const { bytes } of downloads)
    expect(textOf(await unlock(await bytes))).toContain('에이전트가 넣은 문단')
})

test('Word: an agent save that waits for the first save of a protected document is protected too', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openNew(page, 'docs')
  await expect(body(page)).toBeVisible({ timeout: 30_000 })
  await body(page).click()
  await page.keyboard.type('new words')
  await setPassword(page, PASSWORD)
  await choose(page, '파일', '다른 이름으로 저장…')
  await expect(question(page).getByRole('textbox')).toBeVisible()
  const agentSave = runAgentCommand(page, 'save_document', { path: 'by-agent.docx' })
  await question(page).getByRole('textbox').fill('by-person')
  await answer(page, '저장')
  await agentSave
  await expect
    .poll(() => downloads.map((file) => file.name))
    .toEqual(['by-person.docx', 'by-agent.docx'])
  for (const { bytes } of downloads)
    expect(textOf(await unlock(await bytes))).toContain('new words')
})

test('Word: an agent save right after Save As has the password of the document', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openReport(page, locked(sample('report.docx'), PASSWORD))
  await setPassword(page, 'second')
  await choose(page, '파일', '다른 이름으로 저장…')
  await question(page).getByRole('textbox').fill('by-person')
  const received = page.waitForEvent('download')
  await answer(page, '저장')
  await received
  await runAgentCommand(page, 'save_document', { path: 'by-agent.docx' })
  await typeAfter(page, PRESENT, 'typed')
  await save(page)
  expect(downloads.map((file) => file.name)).toEqual([
    'by-person.docx',
    'by-agent.docx',
    'by-agent.docx',
  ])
  for (const { bytes } of downloads) await unlock(await bytes, 'second')
})

test('Word: a password confirmed while a save ends belongs to the saved document', async ({
  page,
}) => {
  await openReport(page)
  await sendMenuCommand(page, 'protect-document')
  await fields(page).nth(0).fill(PASSWORD)
  await fields(page).nth(1).fill(PASSWORD)
  const received = page.waitForEvent('download')
  const agentSave = runAgentCommand(page, 'save_document', { path: 'copy.docx' })
  await received
  await page.locator('.protect-dialog').getByRole('button', { name: '확인' }).click()
  await agentSave
  await expect(page.getByText('저장 후 적용됩니다')).toBeVisible()
  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeEnabled()
  expect(textOf(await unlock(await save(page)))).toContain(PRESENT)
})

test('Word: a password confirmed right after Save waits for the next save', async ({ page }) => {
  await openReport(page, locked(sample('report.docx')))
  await typeAfter(page, PRESENT, 'typed')
  await sendMenuCommand(page, 'protect-document')
  await fields(page).nth(0).fill('second')
  await fields(page).nth(1).fill('second')
  const received = page.waitForEvent('download')
  await page.evaluate(() => {
    const named = (name: RegExp) =>
      [...document.querySelectorAll('button')].find((button) =>
        name.test(button.ariaLabel ?? button.textContent ?? ''),
      )!
    named(/^저장 ?\(/).click()
    document.querySelector<HTMLElement>('.protect-dialog .btn-primary')!.click()
  })
  const first = await contents(await received)
  expect(textOf(await unlock(first))).toContain('typed')
  await expect(page.getByText('저장 후 적용됩니다')).toBeVisible()
  expect(textOf(await unlock(await save(page), 'second'))).toContain('typed')
})

test('Word: a new document does not take the password from an agent save in progress', async ({
  page,
}) => {
  await openReport(page, locked(sample('report.docx')))
  const received = page.waitForEvent('download')
  const agentSave = runAgentCommand(page, 'save_document', { path: 'copy.docx' })
  await sendMenuCommand(page, 'new')
  await agentSave
  expect(textOf(await unlock(await contents(await received)))).toContain(PRESENT)
})

const passwordOfWorkbook = (page: Page) =>
  page.getByRole('dialog', { name: '암호로 보호된 통합 문서 열기' })
async function enterInExcel(page: Page, password: string) {
  await passwordOfWorkbook(page).locator('input').fill(password)
  await passwordOfWorkbook(page).locator('.primary').click()
}

async function typeAndSaveTwice(page: Page): Promise<Buffer[]> {
  await everythingLoaded(page)
  await focusGrid(page)
  const saved: Buffer[] = []
  for (const text of ['typed', 'again']) {
    await typeInto(page, 'J3', text)
    saved.push(await save(page))
    await expect.poll(async () => (await cell(page, 'J3')).value).toBe(text)
  }
  return saved
}

test('Excel: a protected workbook opens with its password only, and is saved with it', async ({
  page,
}) => {
  await letTestsReadCells(page)
  await open(page, 'sheets', 'open.xlsx', sample('sales.xlsx'))
  const withoutPassword = await typeAndSaveTwice(page)

  const saidAndKept = recordAllSaidAndKept(page)
  const downloads = collectDownloads(page)
  const problems = await open(page, 'sheets', 'sales.xlsx', locked(sample('sales.xlsx')))
  await expect(passwordOfWorkbook(page)).toBeVisible({ timeout: 30_000 })
  await enterInExcel(page, 'wrong')
  await expect(passwordOfWorkbook(page)).toContainText(SAID_BY_EXCEL)
  await enterInExcel(page, PASSWORD)
  await everythingLoaded(page)
  expect(downloads).toEqual([])

  const withPassword = await typeAndSaveTwice(page)
  for (const [index, text] of ['typed', 'again'].entries()) {
    await refuses(withPassword[index]!, 'wrong')
    const unlocked = await unlock(withPassword[index]!)
    const sheetXml = strFromU8(unzipSync(unlocked)[SHEET]!)
    expect(sheetXml).toContain(text)
    if (index === 0) {
      expect(changedParts(withoutPassword[index]!, unlocked).changed).toEqual([])
    } else {
      // Unencrypted plain saves keep the session while encrypted saves reopen between saves.
      expect(sheetXml).not.toContain('typed')
      expect(changedParts(sample('sales.xlsx'), unlocked).changed).toEqual(['xl/styles.xml', SHEET])
    }
  }

  await typeInto(page, 'J4', 'elsewhere')
  await choose(page, '파일', '다른 이름으로 저장…')
  await question(page).getByRole('textbox').fill('copy')
  await answer(page, '저장')
  await expect
    .poll(() => downloads.map((file) => file.name))
    .toEqual(['sales.xlsx', 'sales.xlsx', 'copy.xlsx'])
  const copy = await unlock(await downloads[2]!.bytes)
  expect(strFromU8(unzipSync(copy)[SHEET]!)).toContain('elsewhere')
  expect(await saidAndKept()).not.toContain(PASSWORD)
  expect(problems).toEqual([])
})

for (const [way, give] of Object.entries({ Open: pickFrom('통합 문서 열기…'), 'a drop': drop }))
  test(`Excel: the present workbook stays when a protected one given by ${way} is not unlocked`, async ({
    page,
  }) => {
    const downloads = collectDownloads(page)
    await letTestsReadCells(page)
    const problems = await open(page, 'sheets', 'sales.xlsx')
    await everythingLoaded(page)
    await focusGrid(page)
    await typeInto(page, 'J3', 'typed')
    const secret = put('secret.xlsx', locked(sample('sales.xlsx')))

    await give(page, secret)
    await answer(page, '저장 안 함')
    await enterInExcel(page, 'wrong')
    await expect(passwordOfWorkbook(page)).toContainText(SAID_BY_EXCEL)
    await passwordOfWorkbook(page).getByRole('button', { name: '취소' }).click()
    await expect(passwordOfWorkbook(page)).toHaveCount(0)
    expect((await cell(page, 'J3')).value).toBe('typed')
    const saved = await save(page)
    expect(strFromU8(unzipSync(saved)[SHEET]!)).toContain('typed')

    await give(page, secret)
    await enterInExcel(page, PASSWORD)
    await expect.poll(async () => (await cell(page, 'J3')).value).not.toBe('typed')
    await everythingLoaded(page)
    await focusGrid(page)
    await typeInto(page, 'J3', 'next')
    expect(strFromU8(unzipSync(await unlock(await save(page)))[SHEET]!)).toContain('next')
    expect(downloads.map((file) => file.name)).toEqual(['sales.xlsx', 'secret.xlsx'])
    expect(problems).toEqual([])
  })
