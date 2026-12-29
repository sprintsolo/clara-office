import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { contents, open, sample, sendSlidesCommand } from './editor'
import { focusGrid } from './grid'

const escapeXml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function buildSpellingXlsx(rows: Record<string, string>): Buffer<ArrayBuffer> {
  const files = unzipSync(sample('sales.xlsx'))
  const sheetRows = Object.entries(rows)
    .map(([address, text], index) => {
      const row = /\d+$/.exec(address)?.[0] ?? String(index + 1)
      return `<row r="${row}"><c r="${address}" t="inlineStr"><is><t>${escapeXml(text)}</t></is></c></row>`
    })
    .join('')
  const sheetXml = strFromU8(files['xl/worksheets/sheet1.xml']!).replace(
    /<sheetData>.*?<\/sheetData>/s,
    `<sheetData>${sheetRows}</sheetData>`,
  )
  files['xl/worksheets/sheet1.xml'] = strToU8(sheetXml)
  const zipped = zipSync(files)
  return Buffer.from(zipped.buffer as ArrayBuffer, zipped.byteOffset, zipped.byteLength)
}

function buildSpellingPptx(slide1Title: string, slide1Sub = 'Clean subtitle'): Buffer<ArrayBuffer> {
  const files = unzipSync(sample('plan.pptx'))
  const slideXml = strFromU8(files['ppt/slides/slide1.xml']!)
    .replace('<a:t>사업 계획</a:t>', `<a:t>${escapeXml(slide1Title)}</a:t>`)
    .replace('<a:t>기획팀</a:t>', `<a:t>${escapeXml(slide1Sub)}</a:t>`)
  files['ppt/slides/slide1.xml'] = strToU8(slideXml)
  const zipped = zipSync(files)
  return Buffer.from(zipped.buffer as ArrayBuffer, zipped.byteOffset, zipped.byteLength)
}

function buildSimpleDocx(paragraph: string): Buffer<ArrayBuffer> {
  const files = unzipSync(sample('report.docx'))
  const xml = strFromU8(files['word/document.xml']!)
  const updated = xml.replace(
    /<w:body>.*<\/w:body>/s,
    `<w:body><w:p><w:r><w:t xml:space="preserve">${escapeXml(paragraph)}</w:t></w:r></w:p></w:body>`,
  )
  files['word/document.xml'] = strToU8(updated)
  const zipped = zipSync(files)
  return Buffer.from(zipped.buffer as ArrayBuffer, zipped.byteOffset, zipped.byteLength)
}

const highlightedWords = (page: Page, name = 'clara-spelling') =>
  page.evaluate((highlightName) => {
    const highlight = (CSS as unknown as { highlights?: Map<string, Set<Range>> }).highlights?.get(
      highlightName,
    )
    return [...(highlight ?? [])]
      .sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b))
      .map((range) => range.toString())
      .filter(Boolean)
  }, name)

const mirrorMarkedWords = (page: Page) =>
  page.locator('.clara-spell-mirror .clara-spell-mark').allTextContents()

const waitSheetsReady = (page: Page) =>
  expect(page.getByText('Workbook fully loaded').first()).toBeVisible({
    timeout: 30_000,
  })

const waitSlidesReady = (page: Page) =>
  expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })

test('Excel: F7 checks English and Korean by Word rules, loads dictionaries after first paint once, applies every action and saves', async ({
  page,
}) => {
  const dictionaryRequests: string[] = []
  let sheetVisibleAtFirstRequest = false
  page.on('request', async (request) => {
    if (!/\/spelling\/(en|ko)\.(aff|dic)\.gz$/.test(request.url())) return
    if (dictionaryRequests.length === 0) {
      sheetVisibleAtFirstRequest = await page
        .evaluate(() => {
          const canvas = document.querySelector('canvas[id^=univer-sheet-main-canvas]')
          if (!canvas) return false
          const rect = canvas.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 && !document.querySelector('[aria-busy="true"]')
        })
        .catch(() => false)
    }
    dictionaryRequests.push(request.url())
  })

  const bytes = buildSpellingXlsx({
    A1: 'We will recieve the report.',
    A2: '갑은 을에게 3개월간 5백만원을 30일이내에 API를 통해 漢字 시ㆍ도지사에게 낸다.',
    A3: '손헤배상 책임은 근로계약서에 따른다.',
    A4: '계약를 해지한다',
    A5: 'First wrnog value',
    A6: 'Second wrnog value',
    A7: 'Ignore qzxvw here and qzxvw there',
    A8: 'Remember clarasheetsuniq forever',
    A9: 'Once plmokn only',
  })

  const problems = await open(page, 'sheets', 'spelling-excel.xlsx', bytes, '', 'en')
  await waitSheetsReady(page)

  await expect.poll(() => dictionaryRequests.length, { timeout: 20_000 }).toBe(4)
  expect(sheetVisibleAtFirstRequest).toBe(true)

  await focusGrid(page)
  await page.keyboard.press('F7')
  const dialog = page.getByRole('dialog', { name: 'Spelling' })
  await expect(dialog).toBeVisible()
  const rows = dialog.locator('.fr-results tbody tr')
  await expect(rows).toHaveCount(8, { timeout: 20_000 })

  const suspects = await dialog.locator('.fr-results tbody tr td:nth-child(3)').allTextContents()
  expect(suspects).toEqual([
    'recieve',
    '손헤배상',
    '계약를',
    'wrnog',
    'wrnog',
    'qzxvw',
    'clarasheetsuniq',
    'plmokn',
  ])

  await rows.filter({ hasText: 'recieve' }).click()
  await dialog.getByRole('option', { name: 'receive', exact: true }).click()
  await dialog.getByRole('button', { name: 'Change', exact: true }).click()

  await rows.filter({ hasText: '손헤배상' }).click()
  await dialog.getByRole('option', { name: '손해배상', exact: true }).click()
  await dialog.getByRole('button', { name: 'Change', exact: true }).click()

  await rows.filter({ hasText: '계약를' }).click()
  await dialog.getByRole('option', { name: '계약을', exact: true }).click()
  await dialog.getByRole('button', { name: 'Change', exact: true }).click()

  await rows.filter({ hasText: 'wrnog' }).first().click()
  await dialog.getByRole('option', { name: 'wrong', exact: true }).click()
  await dialog.getByRole('button', { name: 'Change All', exact: true }).click()

  await rows.filter({ hasText: 'qzxvw' }).click()
  await dialog.getByRole('button', { name: 'Ignore All', exact: true }).click()

  await rows.filter({ hasText: 'clarasheetsuniq' }).click()
  await dialog.getByRole('button', { name: 'Add to Dictionary', exact: true }).click()

  await rows.filter({ hasText: 'plmokn' }).click()
  await dialog.getByRole('button', { name: 'Ignore', exact: true }).click()

  await expect(dialog.locator('.fr-status')).toContainText('No suspected misspellings found.')

  await dialog.getByRole('button', { name: 'Recheck', exact: true }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('plmokn')
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(dialog).toHaveCount(0)

  expect(dictionaryRequests).toHaveLength(4)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Save ?\(/ }).click(),
  ])
  const saved = unzipSync(await contents(download))
  const sheetXml = strFromU8(saved['xl/worksheets/sheet1.xml']!)
  expect(sheetXml).toContain('We will receive the report.')
  expect(sheetXml).toContain('손해배상 책임은 근로계약서에 따른다.')
  expect(sheetXml).toContain('계약을 해지한다')
  expect(sheetXml).toContain('First wrong value')
  expect(sheetXml).toContain('Second wrong value')
  expect(sheetXml).toContain('3개월간 5백만원을 30일이내에 API를 통해 漢字 시ㆍ도지사에게')
  expect(problems).toEqual([])
})

test('Excel: comments mark English and Korean mistakes, offer right-click suggestions, and honor Enable Spelling toggle', async ({
  page,
}) => {
  const problems = await open(page, 'sheets', 'sales.xlsx', sample('sales.xlsx'), '', 'en')
  await waitSheetsReady(page)

  await focusGrid(page)
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await page.getByRole('button', { name: /New Comment/ }).click()
  const textarea = page.locator('.threaded-comments-pane textarea').first()
  await expect(textarea).toBeVisible()
  await textarea.fill('We recieve 손헤배상 now.')

  await expect
    .poll(() => mirrorMarkedWords(page), { timeout: 20_000 })
    .toEqual(['recieve', '손헤배상'])

  const mark = page.locator('.clara-spell-mirror .clara-spell-mark', { hasText: 'recieve' })
  const box = (await mark.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  const menu = page.locator('.clara-spell-menu')
  await expect(menu).toBeVisible()
  await menu.locator('[data-spell-suggestion="receive"]').click()
  await expect(textarea).toHaveValue('We receive 손헤배상 now.')
  await expect.poll(() => mirrorMarkedWords(page)).toEqual(['손헤배상'])

  const koMark = page.locator('.clara-spell-mirror .clara-spell-mark', { hasText: '손헤배상' })
  const koBox = (await koMark.boundingBox())!
  await page.mouse.click(koBox.x + koBox.width / 2, koBox.y + koBox.height / 2, { button: 'right' })
  await expect(menu).toBeVisible()
  await menu.locator('[data-spell-suggestion="손해배상"]').click()
  await expect(textarea).toHaveValue('We receive 손해배상 now.')
  await expect.poll(() => mirrorMarkedWords(page)).toEqual([])

  await textarea.fill('Still wrnog here.')
  await expect.poll(() => mirrorMarkedWords(page)).toEqual(['wrnog'])
  await page.getByRole('button', { name: /Enable Spelling/ }).click()
  await expect.poll(() => mirrorMarkedWords(page)).toEqual([])
  await focusGrid(page)
  await page.keyboard.press('F7')
  await expect(page.getByRole('dialog', { name: 'Spelling' })).toHaveCount(0)
  expect(problems).toEqual([])
})

test('PowerPoint: slide text and notes check English and Korean after first slide once, respect noProof, and replace via suggestions', async ({
  page,
}) => {
  const dictionaryRequests: string[] = []
  let slideVisibleAtFirstRequest = false
  page.on('request', async (request) => {
    if (!/\/spelling\/(en|ko)\.(aff|dic)\.gz$/.test(request.url())) return
    if (dictionaryRequests.length === 0) {
      slideVisibleAtFirstRequest = await page
        .evaluate(() => {
          const canvas = document.querySelector('.stage-wrap canvas')
          if (!canvas) return false
          const rect = canvas.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 && document.querySelectorAll('.thumb').length > 0
        })
        .catch(() => false)
    }
    dictionaryRequests.push(request.url())
  })

  const bytes = buildSpellingPptx('We recieve 3개월간 API를 漢字 시ㆍ도지사에게 손헤배상 계약를')
  const problems = await open(page, 'slides', 'spelling-slides.pptx', bytes, '', 'en')
  await waitSlidesReady(page)

  await expect.poll(() => dictionaryRequests.length, { timeout: 20_000 }).toBe(4)
  expect(slideVisibleAtFirstRequest).toBe(true)

  const stage = page.locator('canvas').last()
  await stage.dblclick({ position: { x: 486, y: 300 } })
  const editor = page.locator('.slide-text-editor')
  await expect(editor).toBeVisible()

  await expect
    .poll(() => highlightedWords(page), { timeout: 20_000 })
    .toEqual(['recieve', '손헤배상', '계약를'])

  await page.keyboard.press('ControlOrMeta+a')
  await sendSlidesCommand(page, 'proofing-language')
  const langDialog = page.locator('.modal')
  await expect(langDialog).toBeVisible()
  await langDialog.locator('input[name="no-proof"]').check()
  await langDialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(langDialog).toHaveCount(0)
  await expect.poll(() => highlightedWords(page)).toEqual([])

  await page.keyboard.press('ControlOrMeta+a')
  await sendSlidesCommand(page, 'proofing-language')
  await expect(langDialog).toBeVisible()
  await langDialog.locator('input[name="no-proof"]').uncheck()
  await langDialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect.poll(() => highlightedWords(page)).toEqual(['recieve', '손헤배상', '계약를'])

  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect.poll(() => highlightedWords(page)).toEqual([])

  const notes = page.locator('.notes-pane textarea')
  if (!(await notes.isVisible())) {
    await page.getByRole('button', { name: /Notes/ }).first().click()
  }
  await expect(notes).toBeVisible()
  await notes.fill('Speaker recieve 손헤배상 notes.')
  await expect
    .poll(() => mirrorMarkedWords(page), { timeout: 20_000 })
    .toEqual(['recieve', '손헤배상'])

  const enMark = page.locator('.clara-spell-mirror .clara-spell-mark', { hasText: 'recieve' })
  const enBox = (await enMark.boundingBox())!
  await page.mouse.click(enBox.x + enBox.width / 2, enBox.y + enBox.height / 2, { button: 'right' })
  const menu = page.locator('.clara-spell-menu')
  await expect(menu).toBeVisible()
  await menu.locator('[data-spell-suggestion="receive"]').click()
  await expect(notes).toHaveValue('Speaker receive 손헤배상 notes.')
  await expect.poll(() => mirrorMarkedWords(page)).toEqual(['손헤배상'])

  const koMark = page.locator('.clara-spell-mirror .clara-spell-mark', { hasText: '손헤배상' })
  const koBox = (await koMark.boundingBox())!
  await page.mouse.click(koBox.x + koBox.width / 2, koBox.y + koBox.height / 2, { button: 'right' })
  await expect(menu).toBeVisible()
  await menu.locator('[data-spell-suggestion="손해배상"]').click()
  await expect(notes).toHaveValue('Speaker receive 손해배상 notes.')
  await expect.poll(() => mirrorMarkedWords(page)).toEqual([])
  await notes.blur()

  expect(dictionaryRequests).toHaveLength(4)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    sendSlidesCommand(page, 'save'),
  ])
  const saved = unzipSync(await contents(download))
  const notesXml = strFromU8(saved['ppt/notesSlides/notesSlide1.xml']!)
  expect(notesXml).toContain('Speaker receive 손해배상 notes.')
  expect(problems).toEqual([])
})

test('PowerPoint: speaker-notes spelling underlines stay below Presenter View', async ({
  page,
}) => {
  const bytes = buildSpellingPptx('Clean title')
  const problems = await open(page, 'slides', 'presenter-spelling.pptx', bytes, '', 'en')
  await waitSlidesReady(page)

  const notes = page.locator('.notes-pane textarea')
  if (!(await notes.isVisible())) {
    await page.getByRole('button', { name: /Notes/ }).first().click()
  }
  await expect(notes).toBeVisible()
  await expect
    .poll(
      async () => {
        if ((await notes.inputValue()) !== 'Speaker recieve wrnog notes.') {
          await notes.fill('Speaker recieve wrnog notes.')
        }
        return mirrorMarkedWords(page)
      },
      { timeout: 20_000 },
    )
    .toEqual(['recieve', 'wrnog'])

  const markBox = (await page
    .locator('.clara-spell-mirror .clara-spell-mark', { hasText: 'recieve' })
    .boundingBox())!
  expect(markBox).not.toBeNull()

  await sendSlidesCommand(page, 'presenter-view')
  const presenter = page.locator('.presenter')
  await expect(presenter).toBeVisible({ timeout: 15_000 })

  const stacking = await page.evaluate(() => {
    const mirror = document.querySelector<HTMLElement>('.clara-spell-mirror')
    const pv = document.querySelector<HTMLElement>('.presenter')
    const mirrorZ = mirror ? Number.parseInt(getComputedStyle(mirror).zIndex, 10) : -1
    const pvZ = pv ? Number.parseInt(getComputedStyle(pv).zIndex, 10) : -1
    return { mirrorZ, pvZ }
  })

  expect(stacking.mirrorZ).toBeGreaterThanOrEqual(0)
  expect(stacking.pvZ).toBeGreaterThan(stacking.mirrorZ)

  const shot = await presenter.screenshot()
  const redBleed = await page.evaluate(
    async ({ pngBase64, rx, ry, rw, rh }) => {
      const img = new Image()
      img.src = `data:image/png;base64,${pngBase64}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const dpr = window.devicePixelRatio || 1
      const x0 = Math.max(0, Math.floor(rx * dpr))
      const y0 = Math.max(0, Math.floor(ry * dpr))
      const w = Math.min(img.width - x0, Math.max(1, Math.ceil(rw * dpr)))
      const h = Math.min(img.height - y0, Math.max(1, Math.ceil(rh * dpr)))
      const data = ctx.getImageData(x0, y0, w, h).data
      let redPixels = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i]! > 180 && data[i + 1]! < 90 && data[i + 2]! < 90) redPixels++
      }
      return redPixels
    },
    {
      pngBase64: shot.toString('base64'),
      rx: markBox.x,
      ry: markBox.y,
      rw: markBox.width,
      rh: markBox.height,
    },
  )
  expect(redBleed).toBe(0)

  await page.keyboard.press('Escape')
  await expect(presenter).toHaveCount(0, { timeout: 10_000 })
  await expect.poll(() => mirrorMarkedWords(page)).toEqual(['recieve', 'wrnog'])
  expect(problems).toEqual([])
})

test('Shared dictionary: a word added in Excel or Word is known across Word, Excel, and PowerPoint', async ({
  page,
}) => {
  const sheetsBytes = buildSpellingXlsx({ A1: 'Check clarasharedalpha and 클라라공유어 now.' })
  await open(page, 'sheets', 'shared-dict.xlsx', sheetsBytes, '', 'en')
  await waitSheetsReady(page)

  await focusGrid(page)
  await page.keyboard.press('F7')
  const dialog = page.getByRole('dialog', { name: 'Spelling' })
  const rows = dialog.locator('.fr-results tbody tr')
  await expect(rows).toHaveCount(2, { timeout: 20_000 })
  await rows
    .filter({ has: page.locator('td:nth-child(3)', { hasText: 'clarasharedalpha' }) })
    .click()
  await dialog.getByRole('button', { name: 'Add to Dictionary', exact: true }).click()
  await rows.filter({ has: page.locator('td:nth-child(3)', { hasText: '클라라공유어' }) }).click()
  await dialog.getByRole('button', { name: 'Add to Dictionary', exact: true }).click()
  await expect(dialog.locator('.fr-status')).toContainText('No suspected misspellings found.')

  const pptxBytes = buildSpellingPptx('Check clarasharedalpha 클라라공유어 recieve')
  await open(page, 'slides', 'shared-dict.pptx', pptxBytes, '', 'en')
  await waitSlidesReady(page)
  await page
    .locator('canvas')
    .last()
    .dblclick({ position: { x: 486, y: 300 } })
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await expect.poll(() => highlightedWords(page), { timeout: 20_000 }).toEqual(['recieve'])

  const docxBytes = buildSimpleDocx('Check clarasharedalpha 클라라공유어 clarawordbeta recieve.')
  await open(page, 'docs', 'shared-dict.docx', docxBytes, '', 'en')
  await expect(page.locator('.doc-page p', { hasText: 'clarawordbeta' })).toBeVisible({
    timeout: 30_000,
  })
  await expect
    .poll(() => highlightedWords(page, 'docs-spelling'), { timeout: 20_000 })
    .toEqual(['clarawordbeta', 'recieve'])

  const point = await page.evaluate(() => {
    const walker = document.createTreeWalker(
      document.querySelector('.doc-page')!,
      NodeFilter.SHOW_TEXT,
    )
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? ''
      const at = text.indexOf('clarawordbeta')
      if (at === -1) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + 'clarawordbeta'.length)
      const box = range.getBoundingClientRect()
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    }
    return null
  })
  expect(point).not.toBeNull()
  await page.mouse.click(point!.x, point!.y, { button: 'right' })
  await page
    .locator('.ctx-menu .ctx-item', {
      has: page.locator('.ctx-label', { hasText: /^Add to Dictionary$/ }),
    })
    .click()
  await expect.poll(() => highlightedWords(page, 'docs-spelling')).toEqual(['recieve'])

  const sheetsCheck = buildSpellingXlsx({ A1: 'Check clarawordbeta and recieve.' })
  await open(page, 'sheets', 'shared-dict-2.xlsx', sheetsCheck, '', 'en')
  await waitSheetsReady(page)
  await focusGrid(page)
  await page.keyboard.press('F7')
  const dialog2 = page.getByRole('dialog', { name: 'Spelling' })
  await expect(dialog2.locator('.fr-results tbody tr')).toHaveCount(1, { timeout: 20_000 })
  await expect(dialog2.locator('.fr-results tbody tr td:nth-child(3)')).toHaveText(['recieve'])

  const pptxCheck = buildSpellingPptx('Check clarawordbeta recieve')
  await open(page, 'slides', 'shared-dict-2.pptx', pptxCheck, '', 'en')
  await waitSlidesReady(page)
  await page
    .locator('canvas')
    .last()
    .dblclick({ position: { x: 486, y: 300 } })
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await expect.poll(() => highlightedWords(page), { timeout: 20_000 }).toEqual(['recieve'])
})

test('Excel: when dictionaries fail to load, the user is told and never shown no mistakes', async ({
  page,
}) => {
  let failDictionary!: () => void
  const gate = new Promise<void>((resolve) => {
    failDictionary = resolve
  })
  await page.route('**/spelling/en.dic.gz', async (route) => {
    await gate
    await route.abort('failed')
  })

  const bytes = buildSpellingXlsx({ A1: 'This has a recieve mistake.' })
  const problems = await open(page, 'sheets', 'spelling-fail.xlsx', bytes, '', 'en')
  await waitSheetsReady(page)

  await focusGrid(page)
  await page.keyboard.press('F7')
  const dialog = page.getByRole('dialog', { name: 'Spelling' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.spelling-loading')).toBeVisible()
  await expect(dialog).not.toContainText(/No suspected misspellings/i)

  failDictionary()
  await expect(dialog.locator('.spelling-error')).toContainText(/cannot be checked/i, {
    timeout: 15_000,
  })
  await expect(dialog).not.toContainText(/No suspected misspellings/i)
  await expect(page.locator('.clara-spell-unavailable')).toBeVisible()
  expect(problems).toEqual([])
})

test('PowerPoint: when dictionaries fail to load, the user is told', async ({ page }) => {
  await page.route('**/spelling/ko.dic.gz', (route) => route.abort('failed'))

  const bytes = buildSpellingPptx('We recieve 손헤배상 here')
  const problems = await open(page, 'slides', 'spelling-fail.pptx', bytes, '', 'en')
  await waitSlidesReady(page)

  const notice = page.locator('.clara-spell-unavailable')
  await expect(notice).toBeVisible({ timeout: 15_000 })
  await expect(notice).toContainText(/cannot be checked/i)
  expect(problems).toEqual([])
})

test('Word: still works after shared spell runtime update', async ({ page }) => {
  const docxBytes = buildSimpleDocx('We will recieve 손헤배상 soon.')
  const problems = await open(page, 'docs', 'shared-smoke.docx', docxBytes, '', 'en')
  await expect
    .poll(() => highlightedWords(page, 'docs-spelling'), { timeout: 20_000 })
    .toEqual(['recieve', '손헤배상'])
  expect(problems).toEqual([])
})
