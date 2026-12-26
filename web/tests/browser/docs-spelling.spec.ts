import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { contents, open, pretendToBeOn, sendMenuCommand } from './editor'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const WP = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
const WPS = 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'

const para = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`

const textboxPara = (text: string) =>
  `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
  `<wp:simplePos x="0" y="0"/>` +
  `<wp:positionH relativeFrom="margin"><wp:posOffset>2400000</wp:posOffset></wp:positionH>` +
  `<wp:positionV relativeFrom="paragraph"><wp:posOffset>100000</wp:posOffset></wp:positionV>` +
  `<wp:extent cx="2200000" cy="600000"/>` +
  `<wp:wrapNone/><wp:docPr id="1" name="TextBox 1"/><wp:cNvGraphicFramePr/>` +
  `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
  `<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2200000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>` +
  `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:txbxContent></wps:txbx>` +
  `<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`

const tableXml = (cells: string[]) =>
  `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2500"/><w:gridCol w:w="2500"/></w:tblGrid>` +
  `<w:tr>${cells.map((cell) => `<w:tc><w:tcPr><w:tcW w:w="2500" w:type="dxa"/></w:tcPr>${para(cell)}</w:tc>`).join('')}</w:tr></w:tbl>`

function buildSpellingDocx({
  body,
  tableCells,
  header,
  footer,
  textbox,
}: {
  body: string[]
  tableCells: string[]
  header: string
  footer: string
  textbox: string
}): Buffer<ArrayBuffer> {
  const sect =
    `<w:sectPr>` +
    `<w:headerReference w:type="default" r:id="rIdHeader"/>` +
    `<w:footerReference w:type="default" r:id="rIdFooter"/>` +
    `<w:pgSz w:w="12240" w:h="15840"/>` +
    `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>` +
    `</w:sectPr>`
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/word/document.xml" ContentType="${TYPE}.document.main+xml"/>` +
        `<Override PartName="/word/header1.xml" ContentType="${TYPE}.header+xml"/>` +
        `<Override PartName="/word/footer1.xml" ContentType="${TYPE}.footer+xml"/>` +
        `</Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/>` +
        `</Relationships>`,
    ),
    'word/_rels/document.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rIdHeader" Type="${REL}/header" Target="header1.xml"/>` +
        `<Relationship Id="rIdFooter" Type="${REL}/footer" Target="footer1.xml"/>` +
        `</Relationships>`,
    ),
    'word/header1.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:hdr ${W}>${para(header)}</w:hdr>`,
    ),
    'word/footer1.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:ftr ${W}>${para(footer)}</w:ftr>`,
    ),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<w:document ${W} ${R} ${WP} ${A} ${WPS} ${MC}>` +
        `<w:body>${body.map(para).join('')}${tableXml(tableCells)}${textboxPara(textbox)}${sect}</w:body>` +
        `</w:document>`,
    ),
  }
  const zipped = zipSync(files)
  return Buffer.from(zipped.buffer as ArrayBuffer, zipped.byteOffset, zipped.byteLength)
}

const highlightedIn = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const root = document.querySelector(sel)
    const highlight = (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get(
      'docs-spelling',
    )
    return [...(highlight ?? [])]
      .filter((range) => Boolean(root?.contains(range.startContainer)))
      .sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b))
      .map((range) => range.toString())
      .filter(Boolean)
  }, selector)

const wordPoint = (page: Page, word: string, nth = 0) =>
  page.evaluate(
    ({ needle, index }) => {
      const root = document.querySelector('.doc-page') ?? document.body
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let seen = 0
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? ''
        for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
          if (seen++ !== index) continue
          const range = document.createRange()
          range.setStart(node, at)
          range.setEnd(node, at + needle.length)
          const box = range.getBoundingClientRect()
          if (box.width > 0) return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
        }
      }
      return null
    },
    { needle: word, index: nth },
  )

async function rightClickWord(page: Page, word: string, nth = 0) {
  const point = await wordPoint(page, word, nth)
  expect(point, `position of "${word}" #${nth}`).not.toBeNull()
  await page.mouse.click(point!.x, point!.y, { button: 'right' })
  const menu = page.locator('.ctx-menu')
  await expect(menu).toBeVisible()
  return menu
}

const menuItem = (page: Page, label: string) =>
  page.locator('.ctx-menu .ctx-item', {
    has: page.locator('.ctx-label', { hasText: new RegExp(`^${label}$`) }),
  })

test('Word: delayed dictionary marks body, table, header, footer and text box; right-click and learned word survive reload', async ({
  page,
}) => {
  const bytes = buildSpellingDocx({
    body: [
      'We will recieve the parcel.',
      'Once plmokn here and plmokn there.',
      'Ignore qzxvw here and qzxvw again.',
      'Remember clarauniqword forever.',
    ],
    tableCells: ['Table mispeled cell', 'Clean cell'],
    header: 'Header hedder line',
    footer: 'Footer foter line',
    textbox: 'Box wrnog text',
  })

  let releaseDictionary!: () => void
  const gate = new Promise<void>((resolve) => {
    releaseDictionary = resolve
  })
  let holdNextDictionary = true
  await page.route('**/spelling/en.dic.gz', async (route) => {
    if (holdNextDictionary) await gate
    await route.continue()
  })

  const problems = await open(page, 'docs', 'spelling-all.docx', bytes, '', 'en')
  await expect(page.locator('.doc-page p', { hasText: 'recieve' })).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.page-wrap > .page-hf-header')).toContainText('hedder')
  await expect(page.locator('.page-wrap > .page-hf-footer')).toContainText('foter')
  await expect(page.locator('.doc-page .doc-textbox')).toContainText('wrnog')

  expect(await highlightedIn(page, 'body')).toEqual([])

  holdNextDictionary = false
  releaseDictionary()
  await expect.poll(() => highlightedIn(page, '.doc-page table')).toEqual(['mispeled'])
  await expect.poll(() => highlightedIn(page, '.page-wrap > .page-hf-header')).toEqual(['hedder'])
  await expect.poll(() => highlightedIn(page, '.page-wrap > .page-hf-footer')).toEqual(['foter'])
  await expect.poll(() => highlightedIn(page, '.doc-page .doc-textbox')).toEqual(['wrnog'])
  await expect
    .poll(() => highlightedIn(page, '.doc-page'))
    .toEqual([
      'recieve',
      'plmokn',
      'plmokn',
      'qzxvw',
      'qzxvw',
      'clarauniqword',
      'mispeled',
      'wrnog',
    ])

  const menu = await rightClickWord(page, 'recieve')
  await expect(menu.locator('[data-ctx="spell-suggestion"]', { hasText: 'receive' })).toBeVisible()
  await expect(menuItem(page, 'Ignore Once')).toBeVisible()
  await expect(menuItem(page, 'Ignore All')).toBeVisible()
  await expect(menuItem(page, 'Add to Dictionary')).toBeVisible()
  await menu.locator('[data-ctx="spell-suggestion"]', { hasText: 'receive' }).click()
  await expect(
    page.locator('.doc-page p', { hasText: 'We will receive the parcel.' }),
  ).toBeVisible()

  await rightClickWord(page, 'plmokn', 0)
  await menuItem(page, 'Ignore Once').click()
  await expect
    .poll(() => highlightedIn(page, '.doc-page').then((w) => w.filter((x) => x === 'plmokn')))
    .toEqual(['plmokn'])

  await rightClickWord(page, 'qzxvw', 0)
  await menuItem(page, 'Ignore All').click()
  await expect
    .poll(() => highlightedIn(page, '.doc-page').then((w) => w.filter((x) => x === 'qzxvw')))
    .toEqual([])

  await rightClickWord(page, 'clarauniqword')
  await menuItem(page, 'Add to Dictionary').click()
  await expect
    .poll(() =>
      highlightedIn(page, '.doc-page').then((w) => w.filter((x) => x === 'clarauniqword')),
    )
    .toEqual([])

  await page.reload()
  await expect(page.locator('.doc-page p', { hasText: 'clarauniqword' })).toBeVisible({
    timeout: 30_000,
  })
  await expect.poll(() => highlightedIn(page, '.doc-page table')).toEqual(['mispeled'])
  const afterReload = await highlightedIn(page, '.doc-page')
  expect(afterReload).not.toContain('clarauniqword')
  expect(afterReload).toContain('qzxvw')
  expect(problems).toEqual([])
})

test('Word: spelling dialog waits for the dictionary, opens with F7, and walks through every story', async ({
  page,
}) => {
  const bytes = buildSpellingDocx({
    body: ['Body recieve word.'],
    tableCells: ['Table mispeled cell', 'Fine'],
    header: 'Header hedder text',
    footer: 'Footer foter text',
    textbox: 'Box wrnog text',
  })

  let releaseDictionary!: () => void
  const gate = new Promise<void>((resolve) => {
    releaseDictionary = resolve
  })
  await page.route('**/spelling/en.dic.gz', async (route) => {
    await gate
    await route.continue()
  })

  const problems = await open(page, 'docs', 'spelling-dialog.docx', bytes, '', 'en')
  await expect(page.locator('.doc-page p', { hasText: 'recieve' })).toBeVisible({ timeout: 30_000 })
  await page.locator('.doc-page p', { hasText: 'recieve' }).click()
  await page.keyboard.press('Home')

  await page.keyboard.press('F7')
  const dialog = page.locator('.spelling-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.spelling-loading')).toBeVisible()
  await expect(dialog.locator('.spelling-done')).toHaveCount(0)

  releaseDictionary()
  const seen: string[] = []
  for (const [expected, pick] of [
    ['recieve', 'receive'],
    ['mispeled', 'misspelled'],
    ['hedder', 'header'],
    ['foter', null],
    ['wrnog', 'wrong'],
  ] as const) {
    await expect(dialog.locator('.spelling-context b')).toHaveText(expected, { timeout: 20_000 })
    seen.push(expected)
    if (pick) {
      await dialog.getByRole('option', { name: pick, exact: true }).click()
      await dialog.getByRole('button', { name: 'Change', exact: true }).click()
    } else {
      await dialog.getByRole('button', { name: 'Ignore Once', exact: true }).click()
    }
  }
  expect(seen).toEqual(['recieve', 'mispeled', 'hedder', 'foter', 'wrnog'])
  await expect(dialog.locator('.spelling-done')).toBeVisible()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    sendMenuCommand(page, 'save'),
  ])
  const saved = unzipSync(await contents(download))
  const bodyXml = strFromU8(saved['word/document.xml']!)
  const headerXml = strFromU8(saved['word/header1.xml']!)
  expect(bodyXml).toContain('Body receive word.')
  expect(bodyXml).toContain('Table misspelled cell')
  expect(bodyXml).toContain('Box wrong text')
  expect(headerXml).toContain('Header header text')
  expect(problems).toEqual([])
})

for (const platform of ['MacIntel', 'Win32', 'Linux x86_64'])
  test(`Word: F7 opens the spelling dialog on ${platform}`, async ({ page }) => {
    await pretendToBeOn(page, platform)
    const bytes = buildSpellingDocx({
      body: ['We will recieve this soon.'],
      tableCells: ['Clean', 'Text'],
      header: 'Clean header',
      footer: 'Clean footer',
      textbox: 'Clean box',
    })
    const fileName = `f7-${platform.replace(/\s+/g, '-')}.docx`
    const problems = await open(page, 'docs', fileName, bytes, '', 'en')
    await expect(page.locator('.doc-page p', { hasText: 'recieve' })).toBeVisible({
      timeout: 30_000,
    })
    await page.locator('.doc-page p', { hasText: 'recieve' }).click()
    await page.keyboard.press('F7')
    const dialog = page.locator('.spelling-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.spelling-context b')).toHaveText('recieve', { timeout: 20_000 })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(problems).toEqual([])
  })

test('Word: when the dictionary cannot be loaded, the user is told and never told there are no mistakes', async ({
  page,
}) => {
  const bytes = buildSpellingDocx({
    body: ['This has a recieve mistake.'],
    tableCells: ['Clean', 'Text'],
    header: 'Clean header',
    footer: 'Clean footer',
    textbox: 'Clean box',
  })
  await page.route('**/spelling/en.dic.gz', (route) => route.abort('failed'))

  const problems = await open(page, 'docs', 'spelling-failed.docx', bytes, '', 'en')
  await expect(page.locator('.doc-page p', { hasText: 'recieve' })).toBeVisible({ timeout: 30_000 })

  const notice = page.locator('.clara-spell-unavailable')
  await expect(notice).toBeVisible({ timeout: 15_000 })
  await expect(notice).toContainText(/cannot be checked/i)

  await page.locator('.doc-page p', { hasText: 'recieve' }).click()
  await page.keyboard.press('F7')
  const dialog = page.locator('.spelling-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.spelling-error')).toContainText(/cannot be checked/i)
  await expect(dialog.locator('.spelling-done')).toHaveCount(0)
  await expect(dialog).not.toContainText(/complete/i)
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  await sendMenuCommand(page, 'spell-next')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.spelling-error')).toContainText(/cannot be checked/i)
  await expect(dialog.locator('.spelling-done')).toHaveCount(0)
  await expect(page.locator('.status-msg')).not.toContainText(/complete/i)
  expect(problems).toEqual([])
})

test('Word: a dialog waiting for the dictionary switches to the error if loading fails', async ({
  page,
}) => {
  const bytes = buildSpellingDocx({
    body: ['Waiting for recieve check.'],
    tableCells: ['Clean', 'Text'],
    header: 'Clean header',
    footer: 'Clean footer',
    textbox: 'Clean box',
  })
  let failDictionary!: () => void
  const gate = new Promise<void>((resolve) => {
    failDictionary = resolve
  })
  await page.route('**/spelling/en.dic.gz', async (route) => {
    await gate
    await route.abort('failed')
  })

  const problems = await open(page, 'docs', 'spelling-wait-fail.docx', bytes, '', 'en')
  await expect(page.locator('.doc-page p', { hasText: 'recieve' })).toBeVisible({ timeout: 30_000 })
  await page.locator('.doc-page p', { hasText: 'recieve' }).click()
  await page.keyboard.press('F7')
  const dialog = page.locator('.spelling-dialog')
  await expect(dialog.locator('.spelling-loading')).toBeVisible()
  await expect(dialog.locator('.spelling-done')).toHaveCount(0)

  failDictionary()
  await expect(dialog.locator('.spelling-error')).toContainText(/cannot be checked/i, {
    timeout: 15_000,
  })
  await expect(dialog.locator('.spelling-done')).toHaveCount(0)
  expect(problems).toEqual([])
})

const spellLanguage = async (page: Page, word: string, language: RegExp) => {
  const menu = await rightClickWord(page, word)
  await menuItem(page, 'Language').hover()
  await menu.locator('.ctx-submenu .ctx-item', { hasText: language }).click()
}

test('Word: a Korean contract is checked, corrected and saved, and each language can be switched off', async ({
  page,
}) => {
  const bytes = buildSpellingDocx({
    body: [
      '갑은 을에게 선급금을 지급하고, 을은 비밀유지의무를 진다.',
      '을은 API를 통해 자료를 제공하며 漢字 표기는 따로 정한다.',
      '계약은 3개월간 유효하고, 갑은 5백만원을 30일이내에 시ㆍ도지사에게 낸다.',
      '손헤배상 책임은 을의 역활에 따른다.',
      'The parties will recieve a copy.',
    ],
    tableCells: ['계약를 해지한다', '근로계약서에 따른다'],
    header: '용역 게약서',
    footer: '전항의 기명날인',
    textbox: '수탁자에게 알린다',
  })
  const problems = await open(page, 'docs', 'spelling-korean.docx', bytes, '', 'en')
  const inBody = () => highlightedIn(page, '.doc-page')
  await expect
    .poll(inBody, { timeout: 30_000 })
    .toEqual(['손헤배상', '역활에', 'recieve', '계약를'])
  await expect.poll(() => highlightedIn(page, '.page-wrap > .page-hf-header')).toEqual(['게약서'])
  expect(await highlightedIn(page, '.page-wrap > .page-hf-footer')).toEqual([])

  await spellLanguage(page, 'recieve', /Korean/)
  await expect.poll(inBody).toEqual(['recieve'])
  await expect.poll(() => highlightedIn(page, '.page-wrap > .page-hf-header')).toEqual([])
  await page.reload()
  await expect.poll(inBody, { timeout: 30_000 }).toEqual(['recieve'])
  await spellLanguage(page, 'recieve', /Korean/)
  await expect.poll(inBody).toEqual(['손헤배상', '역활에', 'recieve', '계약를'])
  await spellLanguage(page, '손헤배상', /English/)
  await expect.poll(inBody).toEqual(['손헤배상', '역활에', '계약를'])
  await spellLanguage(page, '손헤배상', /English/)
  await expect.poll(inBody).toEqual(['손헤배상', '역활에', 'recieve', '계약를'])

  const menu = await rightClickWord(page, '손헤배상')
  await menu.locator('[data-ctx="spell-suggestion"]', { hasText: '손해배상' }).click()
  await expect.poll(inBody).toEqual(['역활에', 'recieve', '계약를'])

  await page.locator('.doc-page p').first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('F7')
  const dialog = page.locator('.spelling-dialog')
  for (const [wrong, right] of [
    ['역활에', '역할에'],
    ['recieve', 'receive'],
    ['계약를', '계약을'],
    ['게약서', '계약서'],
  ] as const) {
    await expect(dialog.locator('.spelling-context b')).toHaveText(wrong)
    await dialog.getByRole('option', { name: right, exact: true }).click()
    await dialog.getByRole('button', { name: 'Change', exact: true }).click()
  }
  await expect(dialog.locator('.spelling-done')).toBeVisible()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    sendMenuCommand(page, 'save'),
  ])
  const saved = unzipSync(await contents(download))
  const bodyXml = strFromU8(saved['word/document.xml']!)
  expect(bodyXml).toContain('손해배상 책임은 을의 역할에 따른다.')
  expect(bodyXml).toContain('계약을 해지한다')
  expect(bodyXml).toContain('을은 API를 통해 자료를 제공하며 漢字 표기는 따로 정한다.')
  expect(strFromU8(saved['word/header1.xml']!)).toContain('용역 계약서')
  expect(strFromU8(saved['word/footer1.xml']!)).toContain('전항의 기명날인')
  expect(problems).toEqual([])
})

test('Word: automatic correction changes an English word and never a Korean one', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('aidocs.autocorrect', JSON.stringify({ spellSuggest: true })),
  )
  const bytes = buildSpellingDocx({
    body: ['시작', '손헤배상'],
    tableCells: ['Clean', 'Text'],
    header: 'Clean',
    footer: 'Clean',
    textbox: 'Clean',
  })
  const problems = await open(page, 'docs', 'spelling-autocorrect.docx', bytes, '', 'en')
  await expect
    .poll(() => highlightedIn(page, '.doc-page'), { timeout: 30_000 })
    .toEqual(['손헤배상'])
  await page.locator('.doc-page p', { hasText: '시작' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' goverment 손헤배상 api를 역활 ')
  await expect(page.locator('.doc-page p').first()).toHaveText(
    '시작 government 손헤배상 api를 역활 ',
  )
  await rightClickWord(page, '손헤배상')
  await expect(page.locator('[data-ctx="spell-suggestion"]')).toHaveText(['손해배상'])
  expect(problems).toEqual([])
})

test('Word: English is checked while the Korean dictionary is on its way, and also when it does not arrive', async ({
  page,
}) => {
  let failDictionary!: () => void
  const gate = new Promise<void>((resolve) => {
    failDictionary = resolve
  })
  await page.route('**/spelling/ko.dic.gz', async (route) => {
    await gate
    await route.abort('failed')
  })
  const bytes = buildSpellingDocx({
    body: ['We will recieve it.', '계약를 해지한다'],
    tableCells: ['Clean', 'Text'],
    header: 'Clean',
    footer: 'Clean',
    textbox: 'Clean',
  })
  const problems = await open(page, 'docs', 'spelling-one-language.docx', bytes, '', 'en')
  const inBody = () => highlightedIn(page, '.doc-page')
  await expect.poll(inBody, { timeout: 30_000 }).toEqual(['recieve'])
  await page.locator('.doc-page p').first().click()
  await page.keyboard.press('F7')
  const dialog = page.locator('.spelling-dialog')
  await expect(dialog.locator('.spelling-loading')).toBeVisible()

  failDictionary()
  await expect(dialog.locator('.spelling-error')).toBeVisible()
  await expect(page.locator('.clara-spell-unavailable')).toBeVisible()
  expect(await inBody()).toEqual(['recieve'])
  expect(problems).toEqual([])
})
