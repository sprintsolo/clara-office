import { test } from '@playwright/test'
import { steadyChrome } from './chrome'
import { expectPaperSizeByLocale } from './docs-paper'

// Playwright's own locale setting reaches the page but not its workers.
test.use({ launchOptions: { ...steadyChrome, args: ['--accept-lang=ko-KR'] } })

test('Word: a new document has the paper of a ko-KR computer when the interface is in "en"', async ({
  page,
}) => {
  await expectPaperSizeByLocale(page, 'en', '<w:pgSz w:w="11906" w:h="16838"/>')
})
