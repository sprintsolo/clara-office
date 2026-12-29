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
  expect(notices.text).toContain('Hunspell, inside hunspell-wasm')
  expect(notices.text).toContain('https://github.com/hunspell/hunspell')
  expect(notices.text).toContain('hunspell-wasm')
  expect(notices.text).toContain('https://github.com/rotemdan/hunspell-wasm')
  expect(notices.text).toContain('dictionary-en')
  expect(notices.text).toContain('MIT AND BSD')
  expect(notices.text).toContain('https://github.com/wooorm/dictionaries/tree/main/dictionaries/en')
  expect(notices.text).toContain('hunspell-dict-ko 0.7.94 (GPL-3.0-or-later)')
  expect(notices.text).toContain('https://github.com/spellcheck-ko/hunspell-dict-ko/tree/0.7.94')
  expect(notices.text).toContain('dictionary-ko 2.0.0 (GPL-3.0-or-later)')
  expect(notices.text).toContain('GNU GENERAL PUBLIC LICENSE')

  const library = await read('RUST-STANDARD-LIBRARY.html')
  expect(library.ok).toBe(true)
  expect(library.text).toContain('The Rust Standard Library')

  const notice = await read('NOTICE')
  expect(notice.ok).toBe(true)
  expect(notice.text).toContain('https://github.com/genspark-ai/genoffice')
  expect(notice.text).toMatch(/Clara name and logo marks.*Apache License, Version 2\.0.*Section 6/s)
})
