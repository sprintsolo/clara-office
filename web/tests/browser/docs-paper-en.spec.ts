import { test } from '@playwright/test'
import { steadyChrome } from './chrome'
import { expectPaperSizeByLocale } from './docs-paper'

// Playwright's own locale setting reaches the page but not its workers.
test.use({ launchOptions: { ...steadyChrome, args: ['--accept-lang=en-US'] } })

test('Word: a new document has the paper of a en-US computer when the interface is in "ko"', async ({
  page,
}) => {
  await expectPaperSizeByLocale(page, 'ko', '<w:pgSz w:w="12240" w:h="15840"/>')
})
