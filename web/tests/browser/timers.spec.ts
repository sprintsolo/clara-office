import { expect, test } from '@playwright/test'
import { open } from './editor'

/** Self-contained, because it runs in Node and in the worker. */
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
  await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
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
  expect(await page.workers()[0]!.evaluate(order)).toEqual(expected)
})

test('small steps do not wait for the timer of the browser', async ({ page }) => {
  await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  const winner = await page.workers()[0]!.evaluate(() => {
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
  await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  const worker = page.workers()[0]!
  await worker.evaluate(() => {
    const work = { steps: 0, timers: 0, stop: false }
    Object.assign(globalThis, { work })
    const step = () => {
      for (const end = performance.now() + 2; performance.now() < end;);
      work.steps++
      if (!work.stop) setImmediate(step)
    }
    const tick = () => {
      work.timers++
      if (!work.stop) setTimeout(tick, 0)
    }
    step()
    tick()
  })
  const progress = () =>
    worker.evaluate(() => ({
      ...(globalThis as unknown as { work: { steps: number; timers: number } }).work,
    }))
  const before = await progress()
  await page.evaluate(() =>
    (
      window as unknown as { slidesApi: { clipboardProbe(): Promise<boolean> } }
    ).slidesApi.clipboardProbe(),
  )
  await expect.poll(async () => (await progress()).timers).toBeGreaterThan(before.timers + 5)
  expect((await progress()).steps).toBeGreaterThan(before.steps)
  await worker.evaluate(() => {
    ;(globalThis as unknown as { work: { stop: boolean } }).work.stop = true
  })
})
