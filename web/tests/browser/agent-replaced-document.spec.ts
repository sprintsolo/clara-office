import { readFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import {
  encryptOoxml,
  isEncryptedOoxml,
} from '../../../packages/electron-utils/src/ooxml-encryption'
import { TAKE_TURN } from '../../apps/docs-page-channels'
import { TYPING_FINISHED } from '../../apps/slides-page-channels'
import { NAMES } from './application'
import { agentDialog, connect, connectedButton, giveCode, startAgent } from './connected-agent'
import { BY_AGENT, EDITORS, expectEnded, openIn, put, read, test } from './connected-editors'
import { collectDownloads, drop, open, sample } from './editor'
import {
  A_FILE_TO_PARSE,
  aCall,
  AN_ANSWER,
  hasPosted,
  holdNext,
  letTestsHoldMessages,
} from './held-back'

const PASSWORD = 'a password'
const locked = (name: string) => Buffer.from(encryptOoxml(sample(name), PASSWORD))
const passwordPrompt = (page: Page) =>
  page.locator('.pwd-dialog, [role=dialog]').filter({ has: page.locator('input[type=password]') })
async function unlock(page: Page, password = PASSWORD) {
  await passwordPrompt(page).locator('input').fill(password, { timeout: 30_000 })
  await page.keyboard.press('Enter')
}

const question = (page: Page) => page.locator('.co-dialog')
async function answer(page: Page, name: string) {
  const button = question(page).getByRole('button', { name, exact: true })
  await button.click()
  await expect(button).toHaveCount(0)
}
const OTHER_DOCUMENT = 'reviewed.docx'
const showsOtherDocument = (page: Page) =>
  page.locator('.doc-page p', { hasText: '창고 이용 계약서' }).first()

for (const name of NAMES) {
  const editor = EDITORS[name]
  const next = `next-${editor.sample}`

  test(`${name}: what waited when the person switched off does not run for the next agent`, async ({
    page,
    agent,
    baseURL,
  }) => {
    await letTestsHoldMessages(page)
    const nextAgent = await startAgent(baseURL!)
    await openIn(page, editor)
    const document = await connect(page, agent)
    const command = await editor.change(agent, document, BY_AGENT)
    const running = await holdNext(page, AN_ANSWER)
    void agent.call(editor.selection, { document })
    await running.untilHeld()
    void agent.call(...command)
    await agent.list()

    await connectedButton(page).click()
    await agentDialog(page).getByRole('button', { name: '연결 끄기' }).click()
    await expectEnded(page, agent, document)
    const again = await connect(page, nextAgent)
    await running.letGo()
    expect(await read(nextAgent, again, editor)).not.toContain(BY_AGENT)
    await nextAgent.close()
  })

  const ASKS_FOR_ITS_TURN = {
    word: TAKE_TURN,
    excel: 'workbook:select',
    powerpoint: TYPING_FINISHED,
  }
  test(`${name}: a dropped file waits for the command that runs, and what waits behind it does not run`, async ({
    page,
    agent,
  }) => {
    await letTestsHoldMessages(page)
    await openIn(page, editor)
    const document = await connect(page, agent)
    const command = await editor.change(agent, document, BY_AGENT)
    const running = await holdNext(page, AN_ANSWER)
    const selection = agent.call(editor.selection, { document })
    await running.untilHeld()
    await drop(page, put(next, sample(editor.sample)))
    await expect
      .poll(() => hasPosted(page, ASKS_FOR_ITS_TURN[name]), { timeout: 30_000 })
      .toBe(true)
    await agent.list()
    void agent.call(...command)
    expect(await agent.list()).toMatchObject([{ name: editor.sample }])

    await running.letGo()
    expect((await selection).refused).toBe(false)
    await expectEnded(page, agent, document)
    await editor.isReady(page)
    const again = await connect(page, agent)
    expect(await agent.list()).toMatchObject([{ name: next }])
    expect(await read(agent, again, editor)).not.toContain(BY_AGENT)
  })

  test(`${name}: the connection stays when the document does`, async ({ page, agent }) => {
    await openIn(page, editor)
    const document = await connect(page, agent)
    const command = await editor.change(agent, document, BY_AGENT)

    await drop(page, put(next, sample(editor.sample).subarray(0, 900)))
    if (name === 'word') await expect(page.getByText('열기 실패').first()).toBeVisible()
    else await question(page).getByRole('button').click()
    await expect(question(page)).toHaveCount(0)
    if (name !== 'powerpoint') {
      await drop(page, put(next, locked(editor.sample)))
      await passwordPrompt(page).getByRole('button', { name: '취소' }).click({ timeout: 30_000 })
      await expect(passwordPrompt(page)).toHaveCount(0)
    }
    await agent.ok(...command)
    await drop(page, put(next, sample(editor.sample)))
    await answer(page, '취소')
    expect(await read(agent, document, editor)).toContain(BY_AGENT)
    await expect(connectedButton(page)).toBeVisible()
  })
}

for (const [name, loadsTheGivenDocument] of [
  ['word', A_FILE_TO_PARSE],
  ['powerpoint', aCall('slides:consume-pending-open')],
] as const)
  test(`${name}: a connection made while the given document loads is for that document`, async ({
    page,
    agent,
  }) => {
    const editor = EDITORS[name]
    const loading = await letTestsHoldMessages(page, loadsTheGivenDocument)
    await open(page, editor.page, editor.sample)
    await loading.untilHeld()
    await giveCode(page, await agent.code())
    await expect(connectedButton(page)).toBeVisible()
    await loading.letGo()
    await editor.isReady(page)
    const { document } = (await agent.list())[0]!
    expect(await read(agent, document, editor)).toContain(editor.firstWords)

    await drop(page, put(`next-${editor.sample}`, sample(editor.sample)))
    await expectEnded(page, agent, document)
  })

test('word: a conversion that the person declines leaves the connection on', async ({
  page,
  agent,
}) => {
  await openIn(page, EDITORS.word)
  const document = await connect(page, agent)
  const old = new URL('../../../packages/doc2docx/tests/fixtures/text-basic.doc', import.meta.url)
  const minutes = put('minutes.doc', readFileSync(old))
  await drop(page, minutes)
  await answer(page, '취소')
  await drop(page, minutes)
  await answer(page, '취소')
  expect(await read(agent, document, EDITORS.word)).toContain(EDITORS.word.firstWords)
  await expect(connectedButton(page)).toBeVisible()
})

test('word: a file that opened second and was read first ends the connection', async ({
  page,
  agent,
}) => {
  const loading = await letTestsHoldMessages(page, A_FILE_TO_PARSE)
  await open(page, 'docs', 'report.docx')
  await loading.untilHeld()
  await giveCode(page, await agent.code())
  await expect(connectedButton(page)).toBeVisible()
  const { document } = (await agent.list())[0]!
  await drop(page, put('next.docx', sample(OTHER_DOCUMENT)))
  await expect(showsOtherDocument(page)).toBeVisible({ timeout: 30_000 })
  await expectEnded(page, agent, document)
})

test('word: a save asked for while the next file is read gives that file neither the name nor the password of the one before', async ({
  page,
  agent,
}) => {
  const downloads = collectDownloads(page)
  await letTestsHoldMessages(page)
  await open(page, 'docs', 'report.docx', locked('report.docx'))
  await unlock(page)
  await EDITORS.word.isReady(page)
  const document = await connect(page, agent)
  await read(agent, document, EDITORS.word)
  const reading = await holdNext(page, A_FILE_TO_PARSE)
  await drop(page, put('next.docx', sample('long.docx')))
  await reading.untilHeld()
  const storing = await holdNext(page, AN_ANSWER)
  const saving = agent.call('save_document', { document })
  await agent.list()
  await reading.letGo()
  await expect(page.locator('.doc-page p', { hasText: '물류센터 업무 편람' }).first()).toBeVisible({
    timeout: 30_000,
  })
  await storing.letGo()
  await saving
  await expectEnded(page, agent, document)

  const again = await connect(page, agent)
  expect(await agent.list()).toMatchObject([{ name: 'next.docx' }])
  const before = downloads.length
  await agent.ok('save_document', { document: again })
  await expect.poll(() => downloads.length).toBe(before + 1)
  expect(downloads.at(-1)!.name).toBe('next.docx')
  expect(isEncryptedOoxml(await downloads.at(-1)!.bytes)).toBe(false)
})

const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'
type HeldPicture = { load?: () => void }

test('word: a picture on its way when a file is dropped does not land in that file', async ({
  page,
  agent,
}) => {
  await letTestsHoldMessages(page)
  await openIn(page, EDITORS.word)
  const document = await connect(page, agent)
  await read(agent, document, EDITORS.word)
  const held = await page.evaluateHandle((picture) => {
    const held: HeldPicture = {}
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      ...src,
      set(this: HTMLImageElement, url: string) {
        const load = () => src.set!.call(this, url)
        if (url === picture && !held.load) held.load = load
        else load()
      },
    })
    return held
  }, PICTURE)
  const inserting = agent.call('insert_picture_at_selection', { document, dataUrl: PICTURE })
  await expect.poll(() => held.evaluate(({ load }) => load !== undefined)).toBe(true)
  await drop(page, put('next.docx', sample(OTHER_DOCUMENT)))
  await expect
    .poll(
      async () =>
        (await hasPosted(page, TAKE_TURN)) || (await showsOtherDocument(page).count()) > 0,
      { timeout: 30_000 },
    )
    .toBe(true)
  await held.evaluate(({ load }) => load!())
  expect((await inserting).refused).toBe(false)
  await expect(showsOtherDocument(page)).toBeVisible({ timeout: 30_000 })
  await expect(page.locator(`.doc-page img[src="${PICTURE}"]`)).toHaveCount(0)
})

for (const what of ['change', 'save'] as const)
  test(`powerpoint: a ${what} on its way when a deck is dropped is for the deck before`, async ({
    page,
    agent,
  }) => {
    const { powerpoint } = EDITORS
    const downloads = collectDownloads(page)
    await letTestsHoldMessages(page)
    await openIn(page, powerpoint)
    const document = await connect(page, agent)
    const command = await powerpoint.change(agent, document, BY_AGENT)
    const onItsWay = await holdNext(page, AN_ANSWER)
    const answered =
      what === 'save' ? agent.call('save_deck', { document }) : agent.call(...command)
    await onItsWay.untilHeld()
    await drop(page, put('next.pptx', sample('plan.pptx')))
    await expect.poll(() => hasPosted(page, TYPING_FINISHED), { timeout: 30_000 }).toBe(true)
    await agent.list()
    await onItsWay.letGo()
    expect((await answered).refused).toBe(false)
    if (what === 'save')
      await expect.poll(() => downloads.map((file) => file.name)).toEqual(['plan.pptx'])
    else await answer(page, '저장 안 함')
    await expectEnded(page, agent, document)
    const again = await connect(page, agent)
    expect(await agent.list()).toMatchObject([{ name: 'next.pptx' }])
    expect(await read(agent, again, powerpoint)).not.toContain(BY_AGENT)
  })

for (const [reply, isReplaced] of [
  ['취소', false],
  ['저장 안 함', true],
] as const)
  test(`excel: a change that arrives while the person is asked about unsaved edits waits for the answer: ${reply}`, async ({
    page,
    agent,
  }) => {
    const { excel } = EDITORS
    await openIn(page, excel)
    const document = await connect(page, agent)
    await agent.ok(...(await excel.change(agent, document, 'BEFORE THE QUESTION')))
    await drop(page, put('next.xlsx', sample(excel.sample)))
    await expect(question(page)).toBeVisible({ timeout: 30_000 })
    const change = agent.call(...(await excel.change(agent, document, BY_AGENT)))
    await agent.list()

    await answer(page, reply)
    expect((await change).refused).toBe(isReplaced)
    if (isReplaced) await expectEnded(page, agent, document)
    const present = isReplaced ? await connect(page, agent) : document
    const text = await read(agent, present, excel)
    expect(text.includes(BY_AGENT)).toBe(!isReplaced)
    expect(text).not.toContain('BEFORE THE QUESTION')
  })

test('excel: a protected workbook ends the connection when the person unlocks it', async ({
  page,
  agent,
}) => {
  await openIn(page, EDITORS.excel)
  const document = await connect(page, agent)
  await drop(page, put('protected.xlsx', locked('sales.xlsx')))
  await expect(passwordPrompt(page)).toBeVisible({ timeout: 30_000 })
  expect(await read(agent, document, EDITORS.excel)).toContain(EDITORS.excel.firstWords)
  await unlock(page, 'another password')
  await expect(passwordPrompt(page).getByRole('alert')).toBeVisible({ timeout: 30_000 })
  expect(await read(agent, document, EDITORS.excel)).toContain(EDITORS.excel.firstWords)
  await expect(connectedButton(page)).toBeVisible()
  await unlock(page)
  await expectEnded(page, agent, document)
  await connect(page, agent)
  expect(await agent.list()).toMatchObject([{ name: 'protected.xlsx' }])
})

test('powerpoint: a new deck in the place of a given one that cannot be read ends the connection', async ({
  page,
  agent,
}) => {
  const makingNew = await letTestsHoldMessages(page, aCall('slides:new-blank'))
  await open(page, 'slides', 'plan.pptx', sample('plan.pptx').subarray(0, 900))
  await makingNew.untilHeld()
  await question(page).getByRole('button').click()
  await giveCode(page, await agent.code())
  await expect(connectedButton(page)).toBeVisible()
  const { document } = (await agent.list())[0]!
  await makingNew.letGo()
  await expectEnded(page, agent, document)
})
