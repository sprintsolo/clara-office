import { randomBytes } from 'node:crypto'
import { expect, test, type Download, type Locator, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { changedParts, compose, contents, open, openNew, sample, save } from './editor'

const DOCUMENT = 'word/document.xml'
const PROPERTIES = 'docProps/core.xml'
const HEADER = 'word/header1.xml'
const SAVE = /^저장 ?\(/
const paragraphs = (xml: string) => xml.split(/(?=<w:p[ >])/)
type Changes = ReturnType<typeof changedParts>

/** Like Word, GenOffice counts each save in the properties of the document and notes its time. */
function expectOnlySaveNoted({ before, after }: Changes) {
  const rest = (xml: string) =>
    xml.replace(/(<(?:cp:revision|dcterms:modified)\b[^>]*>)[^<]*/g, '$1')
  expect(rest(after(PROPERTIES))).toBe(rest(before(PROPERTIES)))
}
function editedParagraphs({ before, after }: Changes) {
  const [was, is] = [before, after].map((read) => paragraphs(read(DOCUMENT)))
  expect(is).toHaveLength(was!.length)
  return is!.filter((paragraph, index) => paragraph !== was![index])
}

async function openWord(page: Page, name: string, bytes = sample(name)) {
  const mistakes: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') mistakes.push(message.text())
  })
  page.on('response', (response) => {
    if (response.status() >= 400) mistakes.push(`${response.status()} ${response.url()}`)
  })
  const problems = await open(page, 'docs', name, bytes)
  await expect(page.locator('.ProseMirror p').first()).toBeVisible({ timeout: 30_000 })
  return () => [...problems, ...mistakes]
}

const typeHangul = (page: Page) =>
  compose(page, [
    [['ㅎ', '하', '한'], '한'],
    [['ㄱ', '그', '글'], '글'],
  ])

for (const [name, words] of [
  ['report.docx', '서부센터는 4월에 지게차'],
  ['reviewed.docx', '이 계약은 갑이 을의 창고를'],
] as const)
  test(`Word: an edited paragraph is the only difference in ${name}`, async ({ page }) => {
    const problems = await openWord(page, name)
    await page.locator('.ProseMirror p', { hasText: words }).click()
    await page.keyboard.press('End')
    await typeHangul(page)

    const changes = changedParts(sample(name), await save(page))
    expect(changes.changed).toEqual([PROPERTIES, DOCUMENT])
    expectOnlySaveNoted(changes)
    const edited = editedParagraphs(changes)
    expect(edited).toEqual([expect.stringContaining(words)])
    expect(edited[0]).toContain('한글')
    expect(problems()).toEqual([])
  })

test('Word: Hangul arrives whole in the body, a table cell, a header and a text box', async ({
  page,
}) => {
  const problems = await openWord(page, 'report.docx')
  await page.locator('.ProseMirror p', { hasText: '아래 표는 센터마다' }).click()
  await page.keyboard.press('End')
  await typeHangul(page)
  await page.locator('.ProseMirror td', { hasText: '차도윤' }).click()
  await page.keyboard.press('End')
  await typeHangul(page)
  const boxText = page.locator('.doc-textbox').getByText('핵심 지표')
  await boxText.dblclick()
  await expect(page.locator('.doc-content-editing')).toHaveCount(1)
  await boxText.click()
  await expect(page.locator('.doc-textbox-editor')).toBeFocused()
  await page.keyboard.press('End')
  await typeHangul(page)
  await page.locator('.page-hf-header', { hasText: '물류기획팀' }).first().dblclick()
  await expect(page.locator('.page-hf-header .page-hf-editor')).toBeFocused()
  await page.keyboard.press('End')
  await typeHangul(page)
  // The strip hands its text to the document after a pause in typing; the other pages show it then.
  await expect(page.locator('.page-hf-header').last()).toContainText('한글')

  const { changed, before, after } = changedParts(sample('report.docx'), await save(page))
  expect(changed).toEqual([PROPERTIES, DOCUMENT, HEADER])
  const words = (xml: string) =>
    paragraphs(xml).map((paragraph) =>
      [...paragraph.matchAll(/<w:t(?: [^>]*)?>(.*?)<\/w:t>/gs)].map((match) => match[1]).join(''),
    )
  const typed = words(after(DOCUMENT)).filter((text) => text.includes('한글'))
  expect(typed).toContainEqual(expect.stringMatching(/^아래 표는 센터마다.*한글/))
  expect(typed).toContainEqual('차도윤한글')
  expect(typed).toContainEqual(expect.stringMatching(/^핵심 지표 한눈에 보기.*한글/))
  expect(words(after(HEADER)).join('')).toMatch(/^새들녘유통 물류기획팀.*한글/)
  for (const part of [DOCUMENT, HEADER])
    expect(words(after(part)).map((text) => text.replace('한글', ''))).toEqual(words(before(part)))
  expect(problems()).toEqual([])
})

test('Word: a long document with late-loading pictures opens to its last page', async ({
  page,
}) => {
  const problems = await openWord(page, 'long.docx')
  const counter = page.locator('.status-page')
  await expect
    .poll(async () => Number(/\/(\d+)/.exec(await counter.innerText())?.[1]), { timeout: 30_000 })
    .toBeGreaterThan(100)
  const last = page.locator('.ProseMirror p', { hasText: '편람의 마지막 문단이다.' })
  await last.scrollIntoViewIfNeeded()
  await last.click()
  await page.keyboard.press('End')
  await typeHangul(page)
  await expect
    .poll(() =>
      page
        .locator('.ProseMirror img')
        .last()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)

  const changes = changedParts(sample('long.docx'), await save(page))
  expect(changes.changed).toEqual([PROPERTIES, DOCUMENT])
  expectOnlySaveNoted(changes)
  const edited = editedParagraphs(changes)
  expect(edited).toEqual([expect.stringContaining('편람의 마지막 문단이다.')])
  expect(edited[0]).toContain('한글')
  expect(problems()).toEqual([])
})

test('Word: the page asks before it closes with unsaved edits, and not after a save', async ({
  page,
}) => {
  await openWord(page, 'report.docx')
  const asked: string[] = []
  page.on('dialog', async (dialog) => {
    asked.push(dialog.type())
    await dialog.dismiss()
  })
  await page.locator('.ProseMirror p', { hasText: '서부센터는 4월에 지게차' }).click()
  await page.keyboard.type('new')
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => asked).toEqual(['beforeunload'])

  await save(page)
  await expect(page.getByRole('button', { name: SAVE })).toBeDisabled()
  const closed = page.waitForEvent('close')
  await page.close({ runBeforeUnload: true })
  await closed
  expect(asked).toEqual(['beforeunload'])
})

async function mainProcessBackingStorage(page: Page): Promise<number> {
  const cdp = await page.context().newCDPSession(page)
  const attached = new Promise<string>((resolve) =>
    cdp.on('Target.attachedToTarget', ({ sessionId, targetInfo }) => {
      if (targetInfo.url.includes('/docs.worker')) resolve(sessionId)
    }),
  )
  await cdp.send('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: false,
  })
  const sessionId = await attached
  let id = 0
  const ask = (method: string) =>
    new Promise<Record<string, number>>((resolve) => {
      const message = JSON.stringify({ id: ++id, method })
      const asked = id
      cdp.on('Target.receivedMessageFromTarget', (event) => {
        const answer = JSON.parse(event.message)
        if (answer.id === asked) resolve(answer.result)
      })
      void cdp.send('Target.sendMessageToTarget', { sessionId, message })
    })
  await ask('HeapProfiler.collectGarbage')
  const { backingStorageSize } = await ask('Runtime.getHeapUsage')
  await cdp.detach()
  return backingStorageSize!
}

test('Word: the worker keeps one copy of an opened file', async ({ page }) => {
  const padding = 12_000_000
  const random = Buffer.concat(Array.from({ length: padding / 60_000 }, () => randomBytes(60_000)))
  const parts = unzipSync(sample('report.docx'))
  const large = Buffer.from(zipSync({ ...parts, 'customXml/padding.bin': [random, { level: 0 }] }))
  await openWord(page, 'large.docx', large)
  await expect(page.getByText('서부센터는 4월에 지게차')).toBeVisible()
  const held = () => mainProcessBackingStorage(page)
  await expect.poll(held).toBeLessThan(padding * 1.9)
  expect(await held()).toBeGreaterThan(padding)
})

/** The report with more than 1 MB of pictures, the first of them on a line with text. */
function reportWithLargePictures() {
  const parts = unzipSync(sample('report.docx'))
  for (const name of Object.keys(parts).filter((part) => part.startsWith('word/media/')))
    parts[name] = Buffer.concat([parts[name]!, Buffer.alloc(500_000)])
  const text = '<w:r><w:t xml:space="preserve">그림 앞의 글 </w:t></w:r>'
  const document = strFromU8(parts[DOCUMENT]!).replace(/(?=<w:r><w:drawing><wp:inline)/, text)
  return Buffer.from(zipSync({ ...parts, [DOCUMENT]: strToU8(document) }))
}

test('Word: a picture that loads late stays on the screen when it is resized', async ({ page }) => {
  const problems = await openWord(page, 'pictures.docx', reportWithLargePictures())
  const picture = page.locator('.ProseMirror p', { hasText: '그림 앞의 글' }).locator('img[style]')
  await picture.scrollIntoViewIfNeeded()
  const width = () => picture.evaluate((img: HTMLImageElement) => img.width)
  const pixels = () => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)
  await expect.poll(pixels).toBeGreaterThan(0)
  const before = await width()
  await picture.click()
  const handle = (await page.locator('.img-resize-handle:visible').last().boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x - 40, handle.y - 40, { steps: 4 })
  await page.mouse.up()
  await expect.poll(width).not.toBe(before)
  expect(await pixels()).toBeGreaterThan(0)
  expect(problems()).toEqual([])
})

test('Word: a file it cannot read leaves a document whose first save arrives', async ({ page }) => {
  await openWord(page, 'damaged.docx', Buffer.from('not a document'))
  await page.locator('.ProseMirror p').first().click()
  await typeHangul(page)
  const saved = unzipSync(await save(page))
  expect(strFromU8(saved[DOCUMENT]!)).toContain('한글')
})

const body = (page: Page) => page.locator('.ProseMirror.doc-page')

async function openBlank(page: Page) {
  const problems = await openNew(page, 'docs')
  await expect(body(page).locator('p')).toHaveCount(1, { timeout: 30_000 })
  await expect(body(page)).toHaveText('')
  await body(page).click()
  return problems
}
function collectDownloads(page: Page) {
  const downloads: Download[] = []
  page.on('download', (download) => downloads.push(download))
  return downloads
}
const asksToClose = (page: Page) =>
  new Promise<boolean>((resolve) => {
    page.once('dialog', (dialog) => void dialog.dismiss().then(() => resolve(true)))
    page.once('close', () => resolve(false))
    void page.close({ runBeforeUnload: true })
  })
const wordWorker = (page: Page) =>
  page.workers().find((worker) => worker.url().includes('/docs.worker'))!
const chooseInMenu = (page: Page, command: string) =>
  wordWorker(page).evaluate(
    (id) => postMessage({ type: 'event', channel: 'menu:command', args: [id] }),
    command,
  )
async function answerUnsaved(page: Page, answer: '저장' | '저장 안 함' | '취소') {
  await page.locator('.co-dialog').getByRole('button', { name: answer, exact: true }).click()
  await expect(page.locator('.co-dialog')).toHaveCount(0)
}

test('Word: a new document is unsaved until it is saved, and then it is a file', async ({
  page,
  context,
}) => {
  const untouched = await context.newPage()
  await openBlank(untouched)
  expect(await asksToClose(untouched)).toBe(false)

  const expectToOpenWith = async (file: Buffer, paragraphs: string[]) => {
    const reopened = await context.newPage()
    await open(reopened, 'docs', 'saved.docx', Buffer.from(file))
    await expect(body(reopened).locator('p')).toHaveText(paragraphs, { timeout: 30_000 })
  }

  await page.clock.install()
  const downloads = collectDownloads(page)
  const problems = await openBlank(page)
  const saveButton = page.getByRole('button', { name: SAVE })
  await typeHangul(page)
  await page.clock.runFor(35_000)
  await expect(saveButton).toBeEnabled()
  expect(await asksToClose(page)).toBe(true)
  await page.keyboard.press('Enter')
  await page.keyboard.type('second')

  const first = await save(page)
  await expect(saveButton).toBeDisabled()
  expect(downloads.map((download) => download.suggestedFilename())).toEqual([
    expect.stringMatching(/\.docx$/),
  ])
  await expectToOpenWith(first, ['한글', 'second'])

  await page.keyboard.press('ControlOrMeta+z')
  await expect(body(page)).not.toContainText('second')
  expect(await asksToClose(page)).toBe(true)
  await page.keyboard.type('third')
  await expect(body(page)).toContainText('third')
  const text = await body(page).locator('p').allInnerTexts()
  await expectToOpenWith(await save(page), text)
  await expect(saveButton).toBeDisabled()
  expect(problems).toEqual([])
  expect(await asksToClose(page)).toBe(false)
  expect(downloads).toHaveLength(2)
})

for (const [computer, language, paper] of [
  ['ko-KR', 'en', '<w:pgSz w:w="11906" w:h="16838"/>'],
  ['en-US', 'ko', '<w:pgSz w:w="12240" w:h="15840"/>'],
] as const)
  test(`Word: a new document has the paper of a ${computer} computer when the interface is in "${language}"`, async ({
    playwright,
    channel,
    baseURL,
  }) => {
    // Playwright's own locale setting reaches the page but not its workers.
    const args = [`--accept-lang=${computer}`]
    const browser = await playwright.chromium.launch({ channel, args })
    try {
      const page = await browser.newPage({ baseURL })
      await page.goto(`/docs.html?lang=${language}`)
      await expect(body(page)).toHaveText('', { timeout: 30_000 })
      await body(page).click()
      await page.keyboard.type('text')
      const download = page.waitForEvent('download')
      await page.getByRole('button', { name: /^(저장|Save) ?\(/ }).click()
      const saved = unzipSync(await contents(await download))
      expect(strFromU8(saved[DOCUMENT]!)).toContain(paper)
    } finally {
      await browser.close()
    }
  })

test('Word: New asks about unsaved edits and does what the answer says', async ({ page }) => {
  const downloads = collectDownloads(page)
  const problems = await openWord(page, 'report.docx')
  const edited = body(page).locator('p', { hasText: '서부센터는 4월에 지게차' })
  await edited.click()
  await page.keyboard.press('End')
  await typeHangul(page)

  await chooseInMenu(page, 'new')
  await answerUnsaved(page, '취소')
  await expect(edited).toContainText('한글')
  expect(await asksToClose(page)).toBe(true)

  await chooseInMenu(page, 'new')
  await answerUnsaved(page, '저장 안 함')
  await expect(body(page)).toHaveText('')
  await body(page).click()
  await page.keyboard.type('first')

  await chooseInMenu(page, 'new')
  await answerUnsaved(page, '저장')
  await expect(body(page)).toHaveText('')
  await body(page).click()
  await page.keyboard.type('second')
  await save(page)

  expect(downloads).toHaveLength(2)
  expect(new Set(downloads.map((download) => download.suggestedFilename())).size).toBe(2)
  const texts = await Promise.all(
    downloads.map(async (download) =>
      strFromU8(unzipSync(await contents(download))[DOCUMENT]!)
        .replace(/<[^>]*>/g, '')
        .trim(),
    ),
  )
  expect(texts).toEqual(['first', 'second'])
  expect(problems()).toEqual([])
})

test('Word: a document made from a template is a new document', async ({ page }) => {
  const TYPES = '[Content_Types].xml'
  const parts = unzipSync(sample('report.docx'))
  const types = strFromU8(parts[TYPES]!)
  const main = 'wordprocessingml.document.main+xml'
  const templateMain = 'wordprocessingml.template.main+xml'
  parts[TYPES] = strToU8(types.replace(main, templateMain))
  const template = {
    name: 'letter.dotx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipSync(parts)),
  }

  const downloads = collectDownloads(page)
  const problems = await openBlank(page)
  await page.keyboard.type('unsaved')
  await chooseInMenu(page, 'file-new-from-template')
  const picker = page.waitForEvent('filechooser')
  await page.locator('button[name=browse]').click()
  await (await picker).setFiles(template)
  await answerUnsaved(page, '저장 안 함')

  const paragraph = body(page).locator('p', { hasText: '서부센터는 4월에 지게차' })
  await paragraph.click()
  await page.keyboard.press('End')
  await typeHangul(page)
  const saved = unzipSync(await save(page))
  expect(downloads.map((download) => download.suggestedFilename())).toEqual([
    expect.stringMatching(/\.docx$/),
  ])
  expect(strFromU8(saved[TYPES]!)).toContain(main)
  expect(strFromU8(saved[TYPES]!)).not.toContain(templateMain)
  const text = strFromU8(saved[DOCUMENT]!)
  expect(text).toContain('한글')
  expect(text).not.toContain('unsaved')
  expect(problems).toEqual([])
})

for (const query of ['&file=/samples/contract', '&file=/samples/contract.doc'])
  test(`Word: a page opened with "${query}" says that it needs a .docx file`, async ({ page }) => {
    await page.route(
      (url) => url.pathname.startsWith('/samples/'),
      (route) => route.fulfill({ body: sample('report.docx') }),
    )
    const refused = page.waitForEvent('pageerror')
    await page.goto(`/docs.html?lang=ko${query}`)
    expect((await refused).message).toContain('.docx')
    await expect(page.locator('.ProseMirror')).toHaveCount(0)
  })

const BUILT_IN_AI = /AI|번역|동의어|문법 검사|Genspark/
const HIDE_FROM_AI = '선택한 부분을 AI에서 숨기기'
const SHOW_TO_AI = '선택 영역을 AI에 다시 표시'

/** Reads what the page says and shows, and finds no built-in AI and no hole where it was. */
async function expectNoBuiltInAi(page: Page, place: string) {
  const { said, holes } = await page.evaluate(() => {
    const shown = (element: Element) => element.getClientRects().length > 0
    const all = (selector: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].filter(shown)
    const attributes = ['data-tip', 'title', 'aria-label', 'placeholder']
    const said = attributes.flatMap((name) => all(`[${name}]`).map((e) => e.getAttribute(name)!))
    const emptyGroups = all('.ribbon-group').filter(
      (e) => !e.querySelector('button, input, select'),
    )
    const idleSeparators = ['.ribbon-sep', '.ctx-sep'].flatMap((separator) =>
      all(separator).filter((e) => {
        const row = [...e.parentElement!.children].filter(shown)
        const at = row.indexOf(e)
        return [row[at - 1], row[at + 1]].some((beside) => !beside || beside.matches(separator))
      }),
    )
    return {
      said: [...document.body.innerText.split('\n'), ...said],
      holes: [...emptyGroups, ...idleSeparators].map((e) => e.outerHTML),
    }
  })
  const about = said.filter(
    (text) => BUILT_IN_AI.test(text) && text !== HIDE_FROM_AI && text !== SHOW_TO_AI,
  )
  expect.soft({ about, holes }, place).toEqual({ about: [], holes: [] })
}

async function openContextMenu(page: Page, at: Locator) {
  await at.click({ button: 'right' })
  await expect(page.locator('.ctx-menu')).toBeVisible()
}
const selectWhole = (paragraph: Locator) => paragraph.click({ clickCount: 3 })

test('Word: no ribbon tab, right-click menu or message offers a built-in AI', async ({ page }) => {
  const problems = await openWord(page, 'report.docx')
  const walked: string[] = []
  const walkNewTabs = async () => {
    const tabs = page.locator('.ribbon-tab[data-tab]')
    const names = await tabs.evaluateAll((all) =>
      all.map((tab) => (tab as HTMLElement).dataset.tab!),
    )
    for (const name of names.filter((each) => !walked.includes(each))) {
      const tab = page.locator(`.ribbon-tab[data-tab=${name}]`)
      if (!/\bactive\b/.test((await tab.getAttribute('class'))!)) await tab.click()
      await expect(tab).toHaveClass(/\bactive\b/)
      await expectNoBuiltInAi(page, `the tab ${name}`)
      walked.push(name)
    }
  }
  const readMenu = async (at: Locator, place: string) => {
    await openContextMenu(page, at)
    await expectNoBuiltInAi(page, `the right-click menu on ${place}`)
    await page.keyboard.press('Escape')
    await expect(page.locator('.ctx-menu')).toHaveCount(0)
  }

  const paragraph = body(page).locator('p', { hasText: '서부센터는 4월에 지게차' })
  await paragraph.click()
  await walkNewTabs()
  await readMenu(paragraph, 'a caret')
  await selectWhole(paragraph)
  await expectNoBuiltInAi(page, 'beside a selection')
  await readMenu(paragraph, 'a selection')

  const cell = body(page).locator('td', { hasText: '차도윤' })
  const picture = body(page).locator('img').first()
  const box = page.locator('.doc-textbox').getByText('핵심 지표')
  for (const [at, tab] of [
    [cell, 'tableLayout'],
    [picture, 'pictureFormat'],
    [box, 'shapeFormat'],
  ] as const) {
    await at.click()
    await expect(page.locator(`.ribbon-tab[data-tab=${tab}]`)).toBeVisible()
    await walkNewTabs()
    await readMenu(at, tab)
  }
  await page.locator('.page-hf-header', { hasText: '물류기획팀' }).first().dblclick()
  await expect(page.locator('.ribbon-tab[data-tab=headerFooter]')).toBeVisible()
  await walkNewTabs()
  expect(walked.join(' ')).toBe(
    'home insert draw design layout references mailings review view ' +
      'tableDesign tableLayout pictureFormat shapeFormat headerFooter',
  )

  await chooseInMenu(page, 'new')
  await expect(page.locator('.status-msg')).toHaveText('— 빈 문서를 만들었습니다.')
  await expectNoBuiltInAi(page, 'a new document')
  expect(problems()).toEqual([])
})

for (const platform of ['MacIntel', 'Win32'])
  test(`Word: F7 checks the spelling on ${platform}, and no list offers a built-in AI`, async ({
    page,
  }) => {
    await page.addInitScript((value) => {
      Object.defineProperty(navigator, 'platform', { get: () => value })
    }, platform)
    const problems = await openWord(page, 'report.docx')
    await body(page).locator('p', { hasText: '서부센터는 4월에 지게차' }).click()
    await page.keyboard.press('F7')
    const spelling = page.getByRole('dialog', { name: '맞춤법 및 문법' })
    await expect(spelling).toBeVisible()
    await expectNoBuiltInAi(page, 'the spelling dialog')
    await page.keyboard.press('Escape')
    await expect(spelling).toHaveCount(0)

    await chooseInMenu(page, 'shortcuts')
    await expect(page.locator('.sc-row', { hasText: '맞춤법 및 문법' })).toContainText('F7')
    await expectNoBuiltInAi(page, 'the list of shortcuts')
    await page.keyboard.press('Escape')
    if (platform === 'Win32') {
      await page.locator('.ribbon-tab-file').click()
      await expect(page.locator('.file-menu')).toBeVisible()
      await expectNoBuiltInAi(page, 'the File menu')
    }
    expect(problems()).toEqual([])
  })

/** What an agent outside the page gets when it asks GenOffice for the document. */
const readAsAgent = (page: Page) =>
  wordWorker(page).evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        addEventListener('message', function answered({ data }) {
          if (data.channel !== 'docs:mcp-result') return
          removeEventListener('message', answered)
          const [{ ok, result, error }] = data.args
          if (ok) resolve(result.text)
          else reject(new Error(error))
        })
        const question = { requestId: 'read', command: 'read_document' }
        postMessage({ type: 'event', channel: 'docs:mcp-command', args: [question] })
      }),
  )

test('Word: words hidden from AI stay in the document and do not reach an agent', async ({
  page,
}) => {
  const problems = await openWord(page, 'report.docx')
  const words = '서부센터는 4월에 지게차'
  const paragraph = body(page).locator('p', { hasText: words })
  const chooseForParagraph = async (name: string) => {
    await selectWhole(paragraph)
    await openContextMenu(page, paragraph)
    await page.locator('.ctx-menu').getByRole('button', { name }).click()
  }
  const hide = async () => {
    await chooseForParagraph(HIDE_FROM_AI)
    const dialog = page.getByRole('dialog', { name: HIDE_FROM_AI })
    await expectNoBuiltInAi(page, 'the dialog that hides a selection')
    await dialog.getByRole('textbox').fill('센터 소식')
    await dialog.getByRole('button', { name: '숨기기' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(paragraph).toBeVisible()
  }

  await hide()
  const read = await readAsAgent(page)
  expect(read).toContain('{{센터 소식}}')
  expect(read).not.toContain(words)

  await chooseForParagraph(SHOW_TO_AI)
  const readAgain = await readAsAgent(page)
  expect(readAgain).toContain(words)
  expect(readAgain).not.toContain('센터 소식')
  expect(editedParagraphs(changedParts(sample('report.docx'), await save(page)))).toEqual([])

  await hide()
  const changes = changedParts(sample('report.docx'), await save(page))
  expect(changes.changed).toEqual([PROPERTIES, DOCUMENT])
  const [declaration, ...marked] = editedParagraphs(changes)
  expect(declaration).toContain('mc:PreserveElements="go:redact"')
  expect(marked).toEqual([
    expect.stringMatching(new RegExp(`<go:redact w:label="센터 소식"/>.*${words}`)),
  ])
  expect(problems()).toEqual([])
})
