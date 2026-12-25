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

const PADDING = 500_000
const putTextBeforeFirstPicture = (document: string) =>
  document.replace(
    /(?=<w:r><w:drawing><wp:inline)/,
    '<w:r><w:t xml:space="preserve">그림 앞의 글 </w:t></w:r>',
  )
const fillTextBoxWithSecondPicture = (document: string) =>
  document.replace(
    '<a:solidFill><a:srgbClr val="FFF8E1"/></a:solidFill>',
    '<a:blipFill><a:blip r:embed="rIdImage2"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>',
  )
function reportWithLargePictures() {
  const parts = unzipSync(sample('report.docx'))
  for (const name of pictureParts(parts))
    parts[name] = Buffer.concat([parts[name]!, Buffer.alloc(PADDING)])
  const document = fillTextBoxWithSecondPicture(
    putTextBeforeFirstPicture(strFromU8(parts[DOCUMENT]!)),
  )
  return Buffer.from(zipSync({ ...parts, [DOCUMENT]: strToU8(document) }))
}

function originalPartsInReadingOrder(file: Buffer, original: Buffer): (string | undefined)[] {
  const [parts, originals] = [unzipSync(file), unzipSync(original)]
  const targets = new Map(
    [...strFromU8(parts[RELATIONSHIPS]!).matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [
      /\bId="([^"]*)"/.exec(tag)![1],
      /\bTarget="([^"]*)"/.exec(tag)![1],
    ]),
  )
  const embeds = strFromU8(parts[DOCUMENT]!).matchAll(/<pic:pic[ >].*?r:embed="([^"]*)"/gs)
  const partWithSameBytes = (bytes: Buffer) =>
    pictureParts(originals).find((name) => bytes.equals(originals[name]!))
  return [...embeds].map(([, id]) =>
    partWithSameBytes(Buffer.from(parts[`word/${targets.get(id)}`] ?? [])),
  )
}

async function openWord(page: Page, bytes: ReturnType<typeof sample>) {
  const mistakes: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') mistakes.push(message.text())
  })
  const problems = await open(page, 'docs', 'pictures.docx', bytes)
  await expect(page.getByText('서부센터는 4월에 지게차')).toBeVisible({ timeout: 30_000 })
  await expectDrawn(page, 3)
  return () => [...problems, ...mistakes]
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
  const file = reportWithLargePictures()
  const problems = await openWord(page, file)
  await page.locator('.ProseMirror > p').first().click()
  await press(page, 'a')
  await press(page, 'c')
  await pasteAtEnd(page)
  await expectDrawn(page, 6)

  const [first, second, third] = pictureParts(unzipSync(file))
  expect(originalPartsInReadingOrder(await save(page), file)).toEqual([
    first,
    second,
    third,
    first,
    second,
    third,
  ])
  expect(problems()).toEqual([])
})

for (const [where, index] of [
  ['on a line with text', 0],
  ['in a paragraph of its own', 1],
] as const)
  test(`Word: a large picture ${where} moves when it is cut and pasted`, async ({ page }) => {
    const file = reportWithLargePictures()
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
    expect(originalPartsInReadingOrder(await save(page), file)).toEqual(rest)

    await pasteAtEnd(page)
    await expectDrawn(page, 3)
    expect(originalPartsInReadingOrder(await save(page), file)).toEqual([...rest, all[index]])
    expect(problems()).toEqual([])
  })

test('Word: a large picture that is cut and pasted at once stays', async ({ page }) => {
  const file = reportWithLargePictures()
  await openWord(page, file)
  await pictures(page).nth(1).click()
  await press(page, 'x')
  await press(page, 'v')
  await expectDrawn(page, 3)
  const saved = originalPartsInReadingOrder(await save(page), file)
  expect(saved.sort()).toEqual(pictureParts(unzipSync(file)))
})

async function choosePictureSaveAs(page: Page, picture: Locator) {
  await picture.click()
  await picture.click({ button: 'right' })
  await page.getByText('이미지를 다른 이름으로 저장').click()
}

for (const [size, file] of [
  ['small', sample('report.docx')],
  ['large', reportWithLargePictures()],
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
  const file = reportWithLargePictures()
  const name = Buffer.from('word/media/image2.png')
  const packed = file.indexOf(name) + name.length
  file.fill(0xff, packed, packed + 64)
  await open(page, 'docs', 'pictures.docx', file)
  await expect(page.getByText('서부센터는 4월에 지게차')).toBeVisible({ timeout: 30_000 })
  await choosePictureSaveAs(page, pictures(page).nth(1))
  await expect(page.getByRole('dialog')).toContainText('그림을 저장하지 못했습니다')
})

test('Word: a large picture that fills a text box is drawn', async ({ page }) => {
  const problems = await openWord(page, reportWithLargePictures())
  const widthOfFill = () =>
    page.locator('.doc-textbox').evaluate(async (box) => {
      const address = /url\("(blob:.*?)"\)/.exec(getComputedStyle(box).backgroundImage)?.[1]
      return address ? (await createImageBitmap(await (await fetch(address)).blob())).width : 0
    })
  await expect.poll(widthOfFill).toBeGreaterThan(1)
  expect(problems()).toEqual([])
})
