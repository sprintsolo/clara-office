import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { open, pretendToBeOn, sample, save, sendSlidesCommand } from './editor'

const picture = Object.entries(unzipSync(sample('plan.pptx'))).find(([path]) =>
  path.endsWith('.png'),
)![1]
const EMU_PER_INCH = 914_400

async function openPlan(page: Page, platform: string) {
  await pretendToBeOn(page, platform)
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  return problems
}

for (const [platform, dpi] of [
  ['MacIntel', 144],
  ['Win32', 96],
] as const)
  test(`PowerPoint: a picture inserted on ${platform} has ${dpi} pixels per inch, as in GenOffice`, async ({
    page,
  }) => {
    const problems = await openPlan(page, platform)
    const chooser = page.waitForEvent('filechooser')
    await sendSlidesCommand(page, 'insert-picture')
    await (
      await chooser
    ).setFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(picture) })
    await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeEnabled()
    const slide = strFromU8(unzipSync(await save(page))['ppt/slides/slide1.xml']!)
    const [, width, height] = /<p:pic>.*?<a:ext cx="(\d+)" cy="(\d+)"/s.exec(slide)!
    const size = new DataView(picture.buffer, picture.byteOffset)
    expect([+width!, +height!]).toEqual(
      [size.getUint32(16), size.getUint32(20)].map((pixels) => (pixels / dpi) * EMU_PER_INCH),
    )
    expect(problems).toEqual([])
  })

for (const platform of ['MacIntel', 'Win32']) {
  test(`PowerPoint: sound is recorded into a slide on ${platform}`, async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext()
        const out = audio.createMediaStreamDestination()
        const tone = new OscillatorNode(audio)
        tone.connect(out)
        tone.start()
        await audio.resume()
        Object.assign(window, { keptFromTheGarbageCollector: tone })
        return out.stream
      }
    })
    const problems = await openPlan(page, platform)
    await sendSlidesCommand(page, 'record-audio')
    const dialog = page.locator('.record-audio-dlg')
    await dialog.getByRole('button', { name: '녹화', exact: true }).click()
    await expect(dialog.getByRole('timer')).not.toHaveText(/^0?0:00$/)
    await dialog.getByRole('button', { name: '중지' }).click()
    await dialog.getByRole('button', { name: '삽입' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeEnabled()
    const sounds = Object.keys(unzipSync(await save(page))).filter((name) => name.endsWith('.wav'))
    expect(sounds).toHaveLength(1)
    expect(problems).toEqual([])
  })

  test(`PowerPoint: a symbol is inserted from the dialog on ${platform}`, async ({ page }) => {
    const problems = await openPlan(page, platform)
    await page
      .locator('canvas')
      .last()
      .dblclick({ position: { x: 486, y: 300 } })
    await expect(page.locator('.slide-text-editor')).toBeVisible()
    await sendSlidesCommand(page, 'insert-symbol')
    const symbol = page.getByRole('dialog', { name: '기호' }).locator('.symbol-cell').nth(3)
    const character = (await symbol.textContent())!
    const text = page.locator('.slide-text-editor')
    await expect(text).not.toContainText(character)
    await symbol.dblclick()
    await expect(text).toContainText(character)
    expect(problems).toEqual([])
  })
}
