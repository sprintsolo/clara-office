import { readFileSync } from 'node:fs'
import { buffer } from 'node:stream/consumers'
import type { Download, Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'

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
) {
  const problems = watch(page)
  await page.route(
    (url) => url.pathname === `/samples/${name}`,
    (route) => route.fulfill({ body: bytes }),
  )
  const file = encodeURIComponent(`/samples/${name}${query}`)
  await page.goto(`/${editor}.html?lang=ko&file=${file}`)
  return problems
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

export const contents = async (download: Download) => buffer(await download.createReadStream())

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

export const wordWorker = (page: Page) =>
  page.workers().find((worker) => worker.url().includes('/docs.worker'))!
export const sendMenuCommand = (page: Page, ...command: [id: string, payload?: string]) =>
  wordWorker(page).evaluate(
    (args) => postMessage({ type: 'event', channel: 'menu:command', args }),
    command,
  )
