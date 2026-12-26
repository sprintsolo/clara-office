import { expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { open, sample, save, sendMenuCommand } from './editor'

const REPORT = 'report.docx'
const DOCUMENT = 'word/document.xml'
const RELATIONSHIPS = 'word/_rels/document.xml.rels'
const WORDS = '서부센터는 4월에 지게차'
const WHOLE_LINE = { clickCount: 3 }

const body = (page: Page) => page.locator('.ProseMirror.doc-page')
const paragraph = (page: Page) => body(page).locator('p', { hasText: WORDS })
const xmlOf = (file: Buffer, part: string) => strFromU8(unzipSync(file)[part]!)
const text = (words: string) => `<w:r><w:t xml:space="preserve">${words}</w:t></w:r>`

function reportWith(added: string, change: (parts: Record<string, Uint8Array>) => void = () => {}) {
  const parts = unzipSync(sample(REPORT))
  parts[DOCUMENT] = strToU8(strFromU8(parts[DOCUMENT]!).replace('<w:body>', `<w:body>${added}`))
  change(parts)
  return Buffer.from(zipSync(parts))
}
const addTo = (parts: Record<string, Uint8Array>, part: string, end: string, xml: string) =>
  void (parts[part] = strToU8(strFromU8(parts[part]!).replace(end, `${xml}${end}`)))

async function openReport(page: Page, file = sample(REPORT)) {
  const problems = await open(page, 'docs', REPORT, file)
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await expect(page.locator('.status-page')).toContainText(/\/\d/, { timeout: 30_000 })
  return problems
}

async function browserMenuOpens(page: Page, target: Locator) {
  const event = await page.evaluateHandle(() => {
    const seen: { opens?: boolean } = {}
    addEventListener('contextmenu', (each) => (seen.opens = !each.defaultPrevented), { once: true })
    return seen
  })
  await target.click({ button: 'right' })
  return event.evaluate(({ opens }) => opens)
}

test('Word: a right-click shows the menu of the editor in the document and of the browser in a field', async ({
  page,
}) => {
  await openReport(page)
  const menu = page.locator('.ctx-menu').first()
  expect(await browserMenuOpens(page, paragraph(page))).toBe(false)
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  await page.locator('.ribbon-tab[data-tab=view]').click()
  expect(await browserMenuOpens(page, page.locator('.page-hf-header').first())).toBe(false)
  await expect(menu).toHaveCount(0)

  await page.locator('.page-hf-header').first().dblclick()
  expect(await browserMenuOpens(page, page.locator('.page-hf-header .page-hf-editor'))).toBe(false)
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  await paragraph(page).click()
  await sendMenuCommand(page, 'insert-link')
  expect(await browserMenuOpens(page, page.locator('input[name=linkAddress]'))).toBe(true)
  await expect(menu).toHaveCount(0)
})

const OPENS = ['http://example.com/plain', 'https://example.com/safe', 'mailto:kim@example.com']
const STAYS_SHUT = [
  'javascript:document.title="run"',
  'data:text/html,run',
  'file:///etc/hosts',
  'ftp://example.com/file',
  'tel:0212345678',
  'ms-word:ofe|u|https://example.com/a.docx',
  'other.docx',
  '//example.com/no-scheme',
]
const reportWithLinks = () =>
  reportWith(
    [...STAYS_SHUT, ...OPENS]
      .map(
        (_, at) =>
          `<w:p><w:hyperlink r:id="rIdLink${at}">${text(`link number ${at}.`)}</w:hyperlink></w:p>`,
      )
      .join(''),
    (parts) =>
      addTo(
        parts,
        RELATIONSHIPS,
        '</Relationships>',
        [...STAYS_SHUT, ...OPENS]
          .map(
            (address, at) =>
              `<Relationship Id="rIdLink${at}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${address.replace(/"/g, '&quot;')}" TargetMode="External"/>`,
          )
          .join(''),
      ),
  )

type Press = Parameters<Locator['click']>[0]
const MIDDLE: Press = { button: 'middle' }
const WAYS: [way: string, press: Press][] = [
  ['a click with the command key', { modifiers: ['ControlOrMeta'] }],
  ['the middle button while reading', MIDDLE],
]
for (const [way, press] of WAYS)
  test(`Word: ${way} opens only web and mail addresses, in tabs with no hold on the page`, async ({
    page,
    context,
  }) => {
    await context.route(/example\.com/, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>outside</title>' }),
    )
    await page.addInitScript(() => {
      const asked: string[] = []
      const openTab = window.open.bind(window)
      window.open = (address, ...rest) => {
        asked.push(String(address))
        return String(address).startsWith('mailto:') ? null : openTab(address, ...rest)
      }
      Object.assign(window, { asked })
    })
    const problems = await openReport(page, reportWithLinks())
    const link = (at: number) => body(page).getByText(`link number ${at}.`, { exact: true })
    if (press === MIDDLE) {
      await link(STAYS_SHUT.length).click(MIDDLE)
      await sendMenuCommand(page, 'read-mode')
      await expect(page.locator('.read-exit')).toBeVisible()
    }
    for (const at of STAYS_SHUT.keys()) await link(at).click(press)
    for (const [at, address] of OPENS.entries()) {
      const opened = address.startsWith('http') ? context.waitForEvent('page') : null
      await link(STAYS_SHUT.length + at).click(press)
      if (!opened) continue
      const tab = await opened
      await expect(tab).toHaveURL(new RegExp(`${new URL(address).pathname}$`))
      expect(await tab.evaluate(() => [window.opener, document.referrer])).toEqual([null, ''])
    }
    expect(await page.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual(
      OPENS,
    )
    expect(context.pages()).toHaveLength(3)
    await expect(page).toHaveURL(/\/docs\.html/)
    expect(problems).toEqual([])
  })

test('Word: a web address without its slashes does not open a page of our own site', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const asked: string[] = []
    window.open = (address) => {
      asked.push(String(address))
      return null
    }
    Object.assign(window, { asked })
  })
  await openReport(page)
  const asked = await page.evaluate(() => {
    window.open(`${location.protocol}/docs.html`)
    return (window as unknown as { asked: string[] }).asked
  })
  expect(asked).toEqual(['http://docs.html/'])
})

test('Word: a right-click on a link in Read Mode does not offer to open it', async ({ page }) => {
  await openReport(page, reportWithLinks())
  await sendMenuCommand(page, 'read-mode')
  await expect(page.locator('.read-exit')).toBeVisible()
  await paragraph(page).first().click(WHOLE_LINE)
  expect(await page.evaluate(() => String(getSelection()))).toContain(WORDS)
  expect(await browserMenuOpens(page, body(page).getByText('link number 0.'))).toBe(false)
})

test('Word: a link in a copy of the document does not take the editor away', async ({
  page,
  context,
}) => {
  await openReport(page, reportWithLinks())
  await sendMenuCommand(page, 'split-view')
  const links = page.locator('.split-pane a[href]')
  await expect(links).toHaveCount(STAYS_SHUT.length + OPENS.length)
  for (const link of await links.all()) {
    await link.focus()
    await page.keyboard.press('Enter')
  }
  await paragraph(page).first().click()
  await page.keyboard.type('still here')
  await expect(paragraph(page).first()).toContainText('still here')
  expect(context.pages()).toHaveLength(1)
})

const picture = Buffer.from(unzipSync(sample(REPORT))['word/media/image1.png']!)
const dialog = (page: Page) => page.locator('.modal-backdrop')
const confirm = (page: Page) =>
  dialog(page).getByRole('button', { name: '확인', exact: true }).click()

test('Word: what is chosen from disk goes into the document, never its address', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const problems = await openReport(page)
  for (const [command, name, buffer] of [
    ['insert-image', 'chosen.png', picture],
    ['insert-file', 'chosen.docx', reportWith(`<w:p>${text('words from the file')}</w:p>`)],
  ] as const) {
    await paragraph(page).click()
    const chooser = page.waitForEvent('filechooser')
    await sendMenuCommand(page, command)
    await (await chooser).setFiles({ name, mimeType: '', buffer })
    await expect(dialog(page)).toContainText(name)
    await expect(dialog(page).getByRole('checkbox')).toHaveCount(0)
    await confirm(page)
    await expect(dialog(page)).toHaveCount(0)
  }
  await expect(body(page)).toContainText('words from the file')

  await sendMenuCommand(page, 'insert-link')
  await expect(page.locator('input[name=linkAddress]')).toBeVisible()
  await expect(page.locator('.link-address-row').getByRole('button')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await sendMenuCommand(page, 'edit-links')
  await paragraph(page).first().click(WHOLE_LINE)
  await page.keyboard.press('ControlOrMeta+c')
  await sendMenuCommand(page, 'edit-paste-special')
  await expect(dialog(page)).toHaveCount(1)
  const ways = dialog(page).locator('input[name=paste-special-mode]')
  await expect(dialog(page).locator('option')).not.toHaveCount(0)
  await expect(ways.first()).toBeEnabled()
  await expect(ways.last()).toBeDisabled()
  await page.keyboard.press('Escape')

  const saved = unzipSync(await save(page))
  const pictures = (parts: object) => Object.keys(parts).filter((name) => /\/media\//.test(name))
  expect(pictures(saved).length).toBeGreaterThan(pictures(unzipSync(sample(REPORT))).length)
  for (const [name, bytes] of Object.entries(saved))
    if (/\.(xml|rels)$/.test(name)) expect(strFromU8(bytes)).not.toMatch(/\/work\/|file:|blob:/)
  expect(problems).toEqual([])
})

test('Word: the unit chosen in the preferences changes the ruler and the dialogs', async ({
  page,
}) => {
  const problems = await openReport(page)
  await paragraph(page).click()
  const choose = async (unit: string) => {
    await sendMenuCommand(page, 'preferences')
    await dialog(page).getByRole('combobox').selectOption(unit)
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
  }
  const numbers = page.locator('.ruler-num')
  if (!(await page.locator('.ruler').isVisible())) await sendMenuCommand(page, 'toggle-ruler')
  await expect(numbers.last()).toBeVisible()
  const inCentimetres = await numbers.count()
  await choose('in')
  await expect.poll(() => numbers.count()).toBeLessThan(inCentimetres / 2)
  await sendMenuCommand(page, 'paragraph-dialog')
  await expect(dialog(page).locator("input[value$='\"']").first()).toBeVisible()
  await page.keyboard.press('Escape')
  await choose('cm')
  await expect(numbers).toHaveCount(inCentimetres)
  await sendMenuCommand(page, 'paragraph-dialog')
  await expect(dialog(page).locator('input[value$=" cm"]').first()).toBeVisible()
  expect(problems).toEqual([])
})

test('Word: the keys of letter formats do nothing to the document from a comment', async ({
  page,
}) => {
  await openReport(page)
  await paragraph(page).click(WHOLE_LINE)
  const before = await body(page).textContent()
  await sendMenuCommand(page, 'insert-comment')
  const comment = page.locator('.comment-compose textarea')
  await expect(comment).toBeFocused()
  await comment.pressSequentially('확인')
  for (const key of ['b', 'i', 'u', 'd']) await page.keyboard.press(`ControlOrMeta+${key}`)
  await page.keyboard.press('ControlOrMeta+Equal')
  await expect(page.locator('.zoom-value')).toHaveText('110%')
  await expect(comment).toBeFocused()
  await page.keyboard.type('했습니다')
  await expect(comment).toHaveValue('확인했습니다')
  await expect(dialog(page)).toHaveCount(0)
  expect(await body(page).textContent()).toBe(before)
  await expect(page.getByRole('button', { name: /^실행 취소/ })).toBeDisabled()

  await page.keyboard.press('ControlOrMeta+0')
  await page.keyboard.press('Escape')
  await paragraph(page).click(WHOLE_LINE)
  await page.keyboard.press('ControlOrMeta+b')
  await expect(paragraph(page).locator('strong')).not.toHaveCount(0)
})

const CODE = 'ADDIN ZOTERO_ITEM CSL_CITATION {"citationID":"a1","citationItems":[]}'
const field = (code: string, result: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${text(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`

test('Word: a field with the path of the document gets its name, not the folder in memory', async ({
  page,
}) => {
  const path = field('FILENAME \\p', 'C:\\Reports\\old.docx')
  await openReport(page, reportWith(`<w:p>${text('path: ')}${path}</w:p>`))
  const line = body(page).locator('p', { hasText: 'path: ' })
  await expect(line).toHaveText('path: C:\\Reports\\old.docx')
  await paragraph(page).click()
  await page.keyboard.press('F9')
  await expect(line).toHaveText(`path: ${REPORT}`)
})

const CUSTOM = 'docProps/custom.xml'
const reportWithZotero = () =>
  reportWith(`<w:p>${text('cited ')}${field(CODE, '(Kim 2026)')}</w:p>`, (parts) => {
    parts[CUSTOM] = strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="ZOTERO_PREF_1"><vt:lpwstr>&lt;data data-version="3"&gt;&lt;/data&gt;</vt:lpwstr></property></Properties>',
    )
    addTo(
      parts,
      '[Content_Types].xml',
      '</Types>',
      `<Override PartName="/${CUSTOM}" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>`,
    )
    addTo(
      parts,
      '_rels/.rels',
      '</Relationships>',
      `<Relationship Id="rIdCustom" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="${CUSTOM}"/>`,
    )
  })

test('Word: a document with Zotero fields keeps them and offers no tab for them', async ({
  page,
}) => {
  const original = reportWithZotero()
  const problems = await openReport(page, original)
  await expect(body(page)).toContainText('(Kim 2026)')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await paragraph(page).click()
  await page.keyboard.type('고침')
  await expect(page.locator('.ribbon-tab[data-tab=view]')).toBeVisible()
  await expect(page.locator('.ribbon-tab', { hasText: 'Zotero' })).toHaveCount(0)
  const saved = await save(page)
  expect(xmlOf(saved, DOCUMENT)).toContain(field(CODE, '(Kim 2026)'))
  expect(xmlOf(saved, CUSTOM)).toBe(xmlOf(original, CUSTOM))
  expect(problems).toEqual([])
})
