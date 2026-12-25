import { expect, test } from '@playwright/test'

test('the notices are next to the page', async ({ page }) => {
  await page.goto('/sheets.html')
  const read = (name: string) =>
    page.evaluate(async (path) => {
      const response = await fetch(new URL(path, location.href))
      return { ok: response.ok, text: await response.text() }
    }, name)

  const notices = await read('THIRD-PARTY-NOTICES.txt')
  expect(notices.ok).toBe(true)
  expect(notices.text).toContain('libeot, the MicroType Express decoder (MPL-2.0)')
  expect(notices.text).toContain('packages/pptx-engine/src/vendor/mtx/')

  const library = await read('RUST-STANDARD-LIBRARY.html')
  expect(library.ok).toBe(true)
  expect(library.text).toContain('The Rust Standard Library')
})
