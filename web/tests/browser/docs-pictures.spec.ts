import { expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { contents, open, sample, save } from './editor'

const DOCUMENT = 'word/document.xml'
const RELATIONSHIPS = 'word/_rels/document.xml.rels'
type Parts = ReturnType<typeof unzipSync>
const pictureParts = (parts: Parts) =>
  Object.keys(parts)
    .filter((name) => name.startsWith('word/media/'))
    .sort()

/** The report with 1.8 MB of pictures: the first on a line with text, the second also filling a text box. */
function largePictures(): Buffer {
  const parts = unzipSync(sample('report.docx'))
  for (const name of pictureParts(parts))
    parts[name] = Buffer.concat([parts[name]!, Buffer.alloc(500_000)])
  const document = strFromU8(parts[DOCUMENT]!)
    .replace(
      /(?=<w:r><w:drawing><wp:inline)/,
      '<w:r><w:t xml:space="preserve">그림 앞의 글 </w:t></w:r>',
    )
    .replace(
      '<a:solidFill><a:srgbClr val="FFF8E1"/></a:solidFill>',
      '<a:blipFill><a:blip r:embed="rIdImage2"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>',
    )
  return Buffer.from(zipSync({ ...parts, [DOCUMENT]: strToU8(document) }))
}

/** The pictures the document shows in reading order, each as the original part with the same bytes. */
function picturesIn(file: Buffer, original: Buffer): (string | undefined)[] {
  const [parts, originals] = [unzipSync(file), unzipSync(original)]
  const targets = new Map(
    [...strFromU8(parts[RELATIONSHIPS]!).matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [
      /\bId="([^"]*)"/.exec(tag)![1],
      /\bTarget="([^"]*)"/.exec(tag)![1],
    ]),
  )
  const embeds = strFromU8(parts[DOCUMENT]!).matchAll(/<pic:pic[ >].*?r:embed="([^"]*)"/gs)
  return [...embeds].map(([, id]) => {
    const bytes = Buffer.from(parts[`word/${targets.get(id)}`] ?? [])
    return pictureParts(originals).find((name) => bytes.equals(originals[name]!))
  })
}

async function openWord(page: Page, bytes: Buffer) {
  const problems = await open(page, 'docs', 'pictures.docx', bytes)
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await expect(page.getByText('서부센터는 4월에 지게차')).toBeVisible({ timeout: 30_000 })
  await expectDrawn(page, 3)
  return problems
}

const pictures = (page: Page) => page.locator('.ProseMirror img:not(.ProseMirror-separator)')
const expectDrawn = (page: Page, count: number) =>
  expect
    .poll(() =>
      pictures(page).evaluateAll((all) =>
        (all as HTMLImageElement[]).map((picture) => picture.naturalWidth > 1),
      ),
    )
    .toEqual(Array(count).fill(true))
const press = (page: Page, keys: string) => page.keyboard.press(`ControlOrMeta+${keys}`)

async function pasteAtEnd(page: Page) {
  await page.locator('.ProseMirror > p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await press(page, 'v')
}

test('Word: a copied passage arrives with its large pictures', async ({ page }) => {
  const file = largePictures()
  const problems = await openWord(page, file)
  await page.locator('.ProseMirror > p').first().click()
  await press(page, 'a')
  await press(page, 'c')
  await pasteAtEnd(page)
  await expectDrawn(page, 6)

  const [first, second, third] = pictureParts(unzipSync(file))
  expect(picturesIn(await save(page), file)).toEqual([first, second, third, first, second, third])
  expect(problems).toEqual([])
})

for (const [where, index] of [
  ['on a line with text', 0],
  ['in a paragraph of its own', 1],
] as const)
  test(`Word: a large picture ${where} moves when it is cut and pasted`, async ({ page }) => {
    const file = largePictures()
    const problems = await openWord(page, file)
    await pictures(page).nth(index).click()
    await press(page, 'x')
    await expectDrawn(page, 2)
    await press(page, 'z')
    await expectDrawn(page, 3)

    await pictures(page).nth(index).click()
    await press(page, 'x')
    await expectDrawn(page, 2)
    const all = pictureParts(unzipSync(file))
    const rest = all.filter((_, at) => at !== index)
    expect(picturesIn(await save(page), file)).toEqual(rest)

    await pasteAtEnd(page)
    await expectDrawn(page, 3)
    expect(picturesIn(await save(page), file)).toEqual([...rest, all[index]])
    expect(problems).toEqual([])
  })

async function choosePictureSaveAs(page: Page, picture: Locator) {
  await picture.click()
  await picture.click({ button: 'right' })
  await page.getByText('이미지를 다른 이름으로 저장').click()
}

for (const [size, file] of [
  ['small', sample('report.docx')],
  ['large', largePictures()],
] as const)
  test(`Word: a ${size} picture is saved as a file`, async ({ page }) => {
    await openWord(page, file)
    await choosePictureSaveAs(page, pictures(page).nth(1))
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('dialog').getByRole('button', { name: '저장' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/\.png$/)
    const parts = unzipSync(file)
    const original = Buffer.from(parts[pictureParts(parts)[1]!]!)
    expect((await contents(download)).equals(original)).toBe(true)
  })

test('Word: a picture that cannot be read says that it was not saved', async ({ page }) => {
  const file = largePictures()
  const name = Buffer.from('word/media/image2.png')
  const packed = file.indexOf(name) + name.length
  file.fill(0xff, packed, packed + 64)
  await open(page, 'docs', 'pictures.docx', file)
  await expect(page.getByText('서부센터는 4월에 지게차')).toBeVisible({ timeout: 30_000 })
  await choosePictureSaveAs(page, pictures(page).nth(1))
  await expect(page.getByRole('dialog')).toContainText('그림을 저장하지 못했습니다')
})

test('Word: a large picture that fills a text box is drawn', async ({ page }) => {
  const problems = await openWord(page, largePictures())
  const box = page.locator('.doc-textbox')
  await expect
    .poll(() => box.evaluate((el) => getComputedStyle(el).backgroundImage))
    .not.toBe('none')
  expect(problems).toEqual([])
})
