import { test } from '@playwright/test'
import { steadyChrome } from './chrome'
import { expectInstalledFontsAtScale } from './docs-fonts'

test.use({ launchOptions: { ...steadyChrome, args: ['--force-device-scale-factor=4'] } })

test('Word: with no permission and 4 pixels to the point, an installed font measures as its file says', async ({
  page,
}) => {
  await expectInstalledFontsAtScale(page)
})
