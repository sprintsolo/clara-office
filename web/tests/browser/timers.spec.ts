import { expect, test, type Page } from '@playwright/test'
import { open } from './editor'

async function openWorker(page: Page) {
  await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  return page.workers()[0]!
}

const order = () =>
  new Promise<string[]>((resolve) => {
    const log: string[] = []
    const say = (...words: string[]): void => void log.push(words.join(' '))
    setImmediate(() => {
      say('first')
      process.nextTick(say, 'tick', 'of first')
      void Promise.resolve('promise of first').then(say)
      setImmediate(() => {
        say('queued by first')
        clearImmediate(late)
        setImmediate(() => resolve(log))
      })
      const late = setImmediate(say, 'cancelled by an earlier one')
    })
    setImmediate(say, 'second', 'with arguments')
    clearImmediate(setImmediate(say, 'cancelled at once'))
    setImmediate(say, 'third')
    say('now')
  })

test('the worker runs its steps in the order that Node.js does', async ({ page }) => {
  const worker = await openWorker(page)
  const expected = [
    'now',
    'first',
    'tick of first',
    'promise of first',
    'second with arguments',
    'third',
    'queued by first',
  ]
  expect(await order()).toEqual(expected)
  expect(await worker.evaluate(order)).toEqual(expected)
})

test('small steps do not wait for the timer of the browser', async ({ page }) => {
  const worker = await openWorker(page)
  const winner = await worker.evaluate(() => {
    const run = (next: (step: () => void) => void, name: string) =>
      new Promise<string>((resolve) => {
        let left = 100
        const step = () => (left-- ? next(step) : resolve(name))
        step()
      })
    return Promise.race([
      run((step) => setTimeout(step, 0), 'timers'),
      run((step) => setImmediate(step), 'immediates'),
    ])
  })
  expect(winner).toBe('immediates')
})

test('the worker answers the page and runs timers between the steps of long work', async ({
  page,
}) => {
  const worker = await openWorker(page)
  await worker.evaluate(() => {
    const step = () => {
      const end = performance.now() + 2
      while (performance.now() < end);
      setImmediate(step)
    }
    step()
  })
  await page.evaluate(() =>
    (
      window as unknown as { slidesApi: { clipboardProbe(): Promise<boolean> } }
    ).slidesApi.clipboardProbe(),
  )
  await worker.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)))
})
