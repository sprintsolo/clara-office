import { expect, type Page } from '@playwright/test'
import { NAMES } from './application'
import { agentDialog, askToConnectInAnyLanguage, connect, connectedButton } from './connected-agent'
import { EDITORS, expectEnded, openIn, test } from './connected-editors'
import { open, sample, sendMenuCommand, sendSlidesCommand } from './editor'
import { choose } from './menu'

const isUncovered = (page: Page) =>
  connectedButton(page).evaluate((button) => {
    const { left, top, width, height } = button.getBoundingClientRect()
    return button.contains(document.elementFromPoint(left + width / 2, top + height / 2))
  })
const expectUncovered = (page: Page) => expect.poll(() => isUncovered(page)).toBe(true)

async function expectBesideControls(page: Page, view: string) {
  const sign = (await connectedButton(page).boundingBox())!
  for (const control of await page.locator(view).locator('button, input, select').all()) {
    const box = await control.boundingBox()
    if (!box || (await control.evaluate((each) => !!each.closest('[data-agent-connected]'))))
      continue
    const isApart =
      box.x + box.width <= sign.x ||
      sign.x + sign.width <= box.x ||
      box.y + box.height <= sign.y ||
      sign.y + sign.height <= box.y
    expect(isApart, await control.evaluate((each) => each.outerHTML)).toBe(true)
  }
}

const slides = (command: string) => (page: Page) => sendSlidesCommand(page, command)
const chooseInViewTab = (label: string) => async (page: Page) => {
  await page.locator('.ribbon').getByText('보기', { exact: true }).click()
  await page.locator('.ribbon').getByText(label, { exact: true }).click()
}
for (const [view, editor, enter, root] of [
  ['the slide show', 'powerpoint', slides('play-from-start'), '.slideshow'],
  ['the presenter view', 'powerpoint', slides('presenter-view'), '.presenter'],
  ['the slide master', 'powerpoint', slides('slide-master'), '.master-view'],
  ['the handout master', 'powerpoint', slides('handout-master'), '.master-view'],
  ['the notes master', 'powerpoint', slides('notes-master'), '.master-view'],
  ['the reading view', 'powerpoint', slides('view-reading'), '.reading-view'],
  [
    'the print preview',
    'word',
    (page) => sendMenuCommand(page, 'page-preview'),
    '.pagination-preview',
  ],
  ['Focus', 'word', (page) => choose(page, '보기', '포커스'), '.app.focus-mode'],
  ['Read Mode', 'word', chooseInViewTab('읽기 모드'), '.app.read-mode'],
] as [string, 'word' | 'powerpoint', (page: Page) => Promise<unknown>, string][])
  test(`${editor}: ${view} shows the connection, beside its own controls, and not on paper`, async ({
    page,
    agent,
  }) => {
    await openIn(page, EDITORS[editor])
    await connect(page, agent)
    await enter(page)
    await expect(page.locator(root)).toBeVisible()
    await expectUncovered(page)
    await expectBesideControls(page, root)
    await connectedButton(page).click()
    await expect(agentDialog(page)).toContainText('에이전트가 연결되어 있습니다')
    await agentDialog(page).getByRole('button', { name: '닫기' }).click()
    await expect(page.locator(root)).toBeVisible()
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('body > [data-agent-connected]')).not.toBeVisible()
  })

test('powerpoint: the person switches the connection off from the slide show, which goes on', async ({
  page,
  agent,
}) => {
  await openIn(page, EDITORS.powerpoint)
  const document = await connect(page, agent)
  await sendSlidesCommand(page, 'play-from-start')
  await expectUncovered(page)
  await connectedButton(page).click()
  await agentDialog(page).getByRole('button', { name: '연결 끄기' }).click()
  await expectEnded(page, agent, document)
  await expect(page.locator('.slideshow')).toContainText('1 / 3')
})

test('powerpoint: the second sign goes with the view that covered the first', async ({
  page,
  agent,
}) => {
  const signs = page.getByRole('button', { name: '에이전트 연결됨' })
  await openIn(page, EDITORS.powerpoint)
  await connect(page, agent)
  await sendSlidesCommand(page, 'slide-master')
  await expect(signs).toHaveCount(2)
  await page.locator('.master-close-btn').click()
  await expect(signs).toHaveCount(1)
  await expectUncovered(page)
})

test('in a right-to-left language the sign is on the other side, beside the controls', async ({
  page,
  agent,
}) => {
  await open(page, 'slides', 'plan.pptx', sample('plan.pptx'), '', 'ar')
  await EDITORS.powerpoint.isReady(page)
  await askToConnectInAnyLanguage(page, 'slides')
  await agentDialog(page)
    .getByRole('textbox')
    .fill(await agent.code())
  await page.keyboard.press('Enter')
  await expect(agentDialog(page)).toHaveCount(0)
  await sendSlidesCommand(page, 'handout-master')
  const sign = page.getByRole('button', { name: 'Agent connected' }).last()
  await expect.poll(async () => (await sign.boundingBox())!.x).toBeLessThan(40)
  await expect(page.locator('.master-view')).toBeVisible()
  const close = (await page.locator('.master-close-btn').boundingBox())!
  await expect
    .poll(async () => (await sign.boundingBox())!.y)
    .toBeGreaterThanOrEqual(close.y + close.height)
})

for (const name of NAMES) {
  const editor = EDITORS[name]
  test(`${name}: the connection shows, and can be ended, when the interface of the editor is lost`, async ({
    page,
    agent,
  }) => {
    await openIn(page, editor)
    const document = await connect(page, agent)
    const tab = page.getByRole('button', { name: '보기', exact: true }).first()
    await tab.evaluate((shown: HTMLElement) => {
      let hasFailed = false
      for (const name of ['removeChild', 'insertBefore', 'appendChild'] as const) {
        const change = Node.prototype[name] as (...nodes: unknown[]) => unknown
        Object.assign(Node.prototype, {
          [name](this: Node, ...nodes: unknown[]) {
            if (hasFailed || !(this instanceof Element && this.closest('#root')))
              return change.apply(this, nodes)
            hasFailed = true
            throw new DOMException('an extension moved this node', 'NotFoundError')
          },
        })
      }
      shown.click()
    })
    await expect(page.locator('#root > *')).toHaveCount(0)
    await expectUncovered(page)
    expect(await agent.list()).toMatchObject([{ document }])
    await connectedButton(page).click()
    await agentDialog(page).getByRole('button', { name: '연결 끄기' }).click()
    await expectEnded(page, agent, document)
  })
}
