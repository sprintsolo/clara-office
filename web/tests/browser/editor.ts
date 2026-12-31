import { readFileSync } from 'node:fs'
import { buffer } from 'node:stream/consumers'
import { expect, type Download, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { SET } from '../../runtime/protocol'

export const sample = (name: string) => readFileSync(new URL(`../samples/${name}`, import.meta.url))

/** Collects page errors and every request that leaves the site. */
function watch(page: Page): string[] {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`))
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== 'localhost')
      problems.push(url.href)
  })
  return problems
}
export async function openNew(page: Page, editor: string) {
  const problems = watch(page)
  await page.goto(`/${editor}.html?lang=ko`)
  return problems
}
export async function open(
  page: Page,
  editor: string,
  name: string,
  bytes = sample(name),
  query = '',
  language = 'ko',
) {
  const problems = watch(page)
  await page.route(
    (url) => url.pathname === `/samples/${name}`,
    (route) => route.fulfill({ body: bytes }),
  )
  const file = encodeURIComponent(`/samples/${name}${query}`)
  await page.goto(`/${editor}.html?lang=${language}&file=${file}`)
  return problems
}

export const pretendToBeOn = (page: Page, platform: string) =>
  page.addInitScript((value) => {
    Object.defineProperty(navigator, 'platform', { get: () => value })
  }, platform)

const MODIFIER = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }
export async function press(
  page: Page,
  held: (keyof typeof MODIFIER)[],
  key: string,
  code: string,
) {
  const keyboard = await page.context().newCDPSession(page)
  const modifiers = held.reduce((sum, name) => sum + MODIFIER[name], 0)
  for (const type of ['rawKeyDown', 'keyUp'] as const)
    await keyboard.send('Input.dispatchKeyEvent', { type, modifiers, key, code })
  await keyboard.detach()
}

/** Types Hangul the way an input method does: compose, then commit. */
export async function compose(page: Page, syllables: [steps: string[], done: string][]) {
  const cdp = await page.context().newCDPSession(page)
  for (const [steps, done] of syllables) {
    for (const text of steps) {
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Process',
        windowsVirtualKeyCode: 229,
      })
      await cdp.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
    }
    await cdp.send('Input.insertText', { text: done })
  }
}

/** Drags files over the page. Call what it returns to let them go there. */
export async function drag(page: Page, ...files: string[]) {
  const cdp = await page.context().newCDPSession(page)
  const at = { x: 720, y: 450, data: { items: [], files, dragOperationsMask: 1 } }
  await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', ...at })
  await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', ...at })
  // Chrome opens the file in a tab of its own when the page was too busy to take the drag.
  await page.evaluate(() => {})
  await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', ...at })
  return async () => {
    await cdp.send('Input.dispatchDragEvent', { type: 'drop', ...at })
    await cdp.detach()
  }
}

export async function drop(page: Page, ...files: string[]) {
  const letGo = await drag(page, ...files)
  await letGo()
}

export const contents = async (download: Download) => buffer(await download.createReadStream())

export function collectDownloads(page: Page) {
  const files: { name: string; readonly bytes: Promise<Buffer> }[] = []
  page.on('download', (download) => {
    let reading: Promise<Buffer> | undefined
    files.push({
      name: download.suggestedFilename(),
      get bytes() {
        return (reading ??= contents(download))
      },
    })
  })
  return files
}

export async function save(page: Page): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^저장 ?\(/ }).click(),
  ])
  return contents(download)
}

export function changedParts(before: Buffer, after: Buffer) {
  const [a, b] = [unzipSync(before), unzipSync(after)]
  const names = new Set([...Object.keys(a), ...Object.keys(b)].filter((n) => !n.endsWith('/')))
  const same = (n: string) => a[n] && b[n] && Buffer.from(a[n]).equals(b[n])
  return {
    changed: [...names].filter((n) => !same(n)).sort(),
    before: (n: string) => strFromU8(a[n]!),
    after: (n: string) => strFromU8(b[n]!),
  }
}

export const workerOf = (page: Page, editor: string) =>
  page.workers().find((worker) => worker.url().includes(`/${editor}.worker`))!
export async function mainProcessBackingStorage(page: Page, editor: string): Promise<number> {
  const cdp = await page.context().newCDPSession(page)
  const attached = new Promise<string>((resolve) =>
    cdp.on('Target.attachedToTarget', ({ sessionId, targetInfo }) => {
      if (targetInfo.url.includes(`/${editor}.worker`)) resolve(sessionId)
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

export const sendMenuCommand = (page: Page, ...command: [id: string, payload?: string]) =>
  workerOf(page, 'docs').evaluate(
    (args) => postMessage({ type: 'event', channel: 'menu:command', args }),
    command,
  )

export const sendSlidesCommand = (page: Page, ...command: [id: string, payload?: string]) =>
  workerOf(page, 'slides').evaluate(
    (args) => postMessage({ type: 'event', channel: 'slides:menu', args }),
    command,
  )

export const HIDE_FROM_AI = '선택한 부분을 AI에서 숨기기'
export const SHOW_TO_AI = '선택 영역을 AI에 다시 표시'

export async function expectNoTraceOf(words: RegExp, page: Page, place: string) {
  const { said, holes } = await page.evaluate(() => {
    const shown = (element: Element) => element.getClientRects().length > 0
    const all = (selector: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].filter(shown)
    const attributes = ['data-tip', 'title', 'aria-label', 'placeholder']
    const said = attributes.flatMap((name) => all(`[${name}]`).map((e) => e.getAttribute(name)!))
    const emptyGroups = all('.ribbon-group').filter(
      (e) =>
        !(e.querySelector('.ribbon-group-content') ?? e).querySelector('button, input, select'),
    )
    const idleSeparators = [
      '.ribbon-sep',
      '.ctx-sep',
      '.thumb-menu-sep',
      '.pdf-sel-popup-sep',
    ].flatMap((separator) =>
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
    (text) => words.test(text) && text !== HIDE_FROM_AI && text !== SHOW_TO_AI,
  )
  expect.soft({ about, holes }, place).toEqual({ about: [], holes: [] })
}

export async function confirmHiding(page: Page, placeholder: string) {
  const dialog = page.getByRole('dialog', { name: HIDE_FROM_AI })
  await expect(dialog).not.toContainText('이 앱의 AI')
  await expect(dialog).toContainText('CLI, MCP 도구')
  await dialog.getByRole('textbox').fill(placeholder)
  await dialog.getByRole('button', { name: '숨기기' }).click()
  await expect(dialog).toHaveCount(0)
}

export function askAsAgent(page: Page, editor: string, command: string, payload?: object) {
  return workerOf(page, editor).evaluate(
    ([editor, question]) =>
      new Promise<unknown>((resolve, reject) => {
        addEventListener('message', function answered({ data }) {
          if (data.channel !== `${editor}:mcp-result`) return
          removeEventListener('message', answered)
          const [{ ok, result, error }] = data.args
          if (ok) resolve(result)
          else reject(new Error(error))
        })
        postMessage({ type: 'event', channel: `${editor}:mcp-command`, args: [question] })
      }),
    [editor, { requestId: 'asked', command, payload }] as const,
  )
}

export const runAgentCommand = (page: Page, command: string, input?: object) =>
  workerOf(page, 'docs').evaluate(
    ([command, input, allow]) =>
      new Promise<unknown>((resolve, reject) => {
        const worker = globalThis as unknown as {
          postMessage(message: Record<string, unknown>, transfer?: Transferable[]): void
        }
        const toPage = worker.postMessage.bind(worker)
        const id = Math.random()
        worker.postMessage = (message, transfer) => {
          if (message.type === 'agent-result' && message.id === id) {
            if (message.error === undefined) resolve(message.value)
            else reject(new Error(String(message.error)))
          }
          toPage(message, transfer)
        }
        const receive = (data: object) => dispatchEvent(new MessageEvent('message', { data }))
        receive(allow)
        receive({ type: 'agent', id, command, input })
      }),
    [command, input, { type: 'invoke', id: -1, channel: SET, args: [{ agents: true }] }] as const,
  )
