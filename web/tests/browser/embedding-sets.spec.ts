import { writeFileSync } from 'node:fs'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { EDITORS, embed, outcome, refuseWith, visit } from './application'
import { collectDownloads, open, sendMenuCommand, sendSlidesCommand } from './editor'

type Place = Page | FrameLocator
interface Received {
  name: string
  files: { name: string; bytes: Uint8Array }[]
}
const status = (at: Place) => at.locator('.status-msg')
const isPng = (bytes: Uint8Array) => strFromU8(bytes.slice(1, 4)) === 'PNG'
const documentIn = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']!)

async function exportMarkdown(page: Page, at: Place) {
  await sendMenuCommand(page, 'export-markdown')
  await at.locator('.co-dialog button.primary').click()
}
async function mergePerRecord(page: Page, at: Place, recipients: string) {
  await at.locator('.ribbon-tab', { hasText: /^Mailings$/ }).click()
  const command = (name: string) =>
    at.locator('[data-ribbon-body] button:is(.rb-big, .rb-small)', { hasText: name })
  const chooser = page.waitForEvent('filechooser')
  await command('Select Recipients').click()
  await (await chooser).setFiles(recipients)
  await expect(at.locator('[data-testid="mailings-record-status"]')).toHaveText('Record 1 of 3')
  await at.locator('.ProseMirror.doc-page p').first().click()
  await command('Insert Merge Field').click()
  await at.locator('.rb-field-item', { hasText: /^Name$/ }).click()
  await command('Finish & Merge').click()
  const panel = at.locator('.modal-mailmerge')
  await panel.locator('input[name="mailmerge-output"]').first().check()
  await panel.locator('button.btn-primary').click()
  await expect(panel.locator('.mailmerge-done')).toBeVisible({ timeout: 30_000 })
}

const SETS = {
  'the text and the pictures of a Markdown export': {
    editor: 'word',
    make: exportMarkdown,
    async check({ name, files }: Received) {
      expect(name).toBe('report')
      const names = files.map((file) => file.name)
      expect(names).toEqual([
        'report_files/image1.png',
        'report_files/image2.png',
        'report_files/image3.png',
        'report.md',
      ])
      expect(files.slice(0, 3).every(({ bytes }) => isPng(bytes))).toBe(true)
      const text = strFromU8(files[3]!.bytes)
      for (const picture of names.slice(0, 3)) expect(text).toContain(`](${picture})`)
    },
  },
  'the documents of a mail merge': {
    editor: 'word',
    make: mergePerRecord,
    async check({ name, files }: Received) {
      expect(name).toBe('report')
      expect(files).toHaveLength(3)
      expect(new Set(files.map((file) => file.name)).size).toBe(3)
      for (const [index, person] of ['Ada', 'Grace', 'Alan'].entries()) {
        expect(files[index]!.name).toMatch(/^[^/]+\.docx$/)
        expect(documentIn(files[index]!.bytes)).toContain(person)
      }
    },
  },
  'the pictures of all slides': {
    editor: 'powerpoint',
    make: (page: Page) => sendSlidesCommand(page, 'export-images'),
    async check({ name, files }: Received) {
      expect(name).toBe('plan')
      expect(files.map((file) => file.name)).toEqual(['plan-01.png', 'plan-02.png', 'plan-03.png'])
      expect(files.every(({ bytes }) => isPng(bytes))).toBe(true)
    },
  },
} as const

const list = (path: string) => {
  writeFileSync(path, 'Name\nAda\nGrace\nAlan\n')
  return path
}
const receivedSets = (page: Page) => page.evaluate(() => window.receivedSets)

for (const [what, { editor, make, check }] of Object.entries(SETS)) {
  const { name, file, ready } = EDITORS[editor]

  test(`${what} reach the application as one set`, async ({ page, baseURL }, info) => {
    const problems = await visit(page)
    const downloads = collectDownloads(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await make(page, frame, list(info.outputPath('people.csv')))
    await expect.poll(async () => (await receivedSets(page)).length, { timeout: 30_000 }).toBe(1)
    const [set] = await receivedSets(page)
    const files = set!.files.map((each) => ({ ...each, bytes: new Uint8Array(each.bytes) }))
    await check({ name: set!.name, files })
    expect(await page.evaluate(() => window.received)).toEqual([])
    expect(downloads).toEqual([])
    expect(problems).toEqual([])
  })

  test(`${what} are one download of the stand-alone page`, async ({ page }, info) => {
    const downloads = collectDownloads(page)
    await open(page, editor === 'word' ? 'docs' : 'slides', name, undefined, '', 'en')
    await expect(ready(page as never)).toBeVisible({ timeout: 30_000 })
    await make(page, page, list(info.outputPath('people.csv')))
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(1)
    const [zip] = downloads
    const files = Object.entries(unzipSync(await zip!.bytes)).map(([name, bytes]) => ({
      name,
      bytes,
    }))
    expect(zip!.name).toMatch(/\.zip$/)
    await check({ name: zip!.name.replace(/\.zip$/, ''), files })
  })
}

test('a Markdown export refers to its pictures by their names in the set', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { file } = EDITORS.word
  const frame = await embed(page, baseURL!, 'word', { name: '상반기 보고서.docx', bytes: file })
  expect(await outcome(page)).toBe('opened')
  await exportMarkdown(page, frame)
  await expect.poll(async () => (await receivedSets(page)).length).toBe(1)
  const { files } = (await receivedSets(page))[0]!
  const text = Buffer.from(files.at(-1)!.bytes).toString()
  expect(files[0]!.name).toBe('상반기 보고서_files/image1.png')
  expect(text).toContain(`](${encodeURI(files[0]!.name)})`)
})

test('a set that the application refuses is a failed export', async ({ page, baseURL }) => {
  await visit(page)
  const { name, file } = EDITORS.word
  const frame = await embed(page, baseURL!, 'word', { name, bytes: file })
  expect(await outcome(page)).toBe('opened')
  await refuseWith(page, 'The shelf is full')
  await exportMarkdown(page, frame)
  await expect(status(frame)).toContainText('The shelf is full')
  expect(await receivedSets(page)).toEqual([])
})

test('powerpoint: the message about the pictures names the application and not a folder', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file } = EDITORS.powerpoint
  const frame = await embed(page, baseURL!, 'powerpoint', { name, bytes: file })
  expect(await outcome(page)).toBe('opened')
  await sendSlidesCommand(page, 'export-images')
  await expect(frame.getByText('Exported 3 images to the application')).toBeVisible({
    timeout: 30_000,
  })
})
