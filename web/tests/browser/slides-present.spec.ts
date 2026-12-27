import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { open, pretendToBeOn, sample } from './editor'

test.describe.configure({ mode: 'serial' })

const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const OFFICE_DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const VIDEO_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/video'

const SLIDE_W = 9144000
const SLIDE_H = 5143500

const POSTER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

const rectBox = (
  id: number,
  name: string,
  text: string,
  fill: string,
  [x, y, cx, cy]: readonly [number, number, number, number],
  link = '',
): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}">${link}</p:cNvPr><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
  `<a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></p:spPr>` +
  `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r></a:p></p:txBody>` +
  '</p:sp>'

const SLIDE_LINK_BOX = [457200, 3200400, 2743200, 914400] as const
const URL_LINK_BOX = [3657600, 3200400, 2743200, 914400] as const
const MAIN_BOX = [457200, 457200, 3657600, 1828800] as const
const VIDEO_BOX = [4572000, 914400, 3657600, 2743200] as const

const MAIN_CENTER: readonly [number, number] = [
  (MAIN_BOX[0] + MAIN_BOX[2] / 2) / SLIDE_W,
  (MAIN_BOX[1] + MAIN_BOX[3] / 2) / SLIDE_H,
]
const SLIDE_LINK_CENTER: readonly [number, number] = [
  (SLIDE_LINK_BOX[0] + SLIDE_LINK_BOX[2] / 2) / SLIDE_W,
  (SLIDE_LINK_BOX[1] + SLIDE_LINK_BOX[3] / 2) / SLIDE_H,
]
const URL_LINK_CENTER: readonly [number, number] = [
  (URL_LINK_BOX[0] + URL_LINK_BOX[2] / 2) / SLIDE_W,
  (URL_LINK_BOX[1] + URL_LINK_BOX[3] / 2) / SLIDE_H,
]
const ANIM_CENTER: readonly [number, number] = [
  (4572000 + 3657600 / 2) / SLIDE_W,
  (457200 + 1828800 / 2) / SLIDE_H,
]

function buildPresentationDeck(withClickAnimation = true): Buffer<ArrayBuffer> {
  const clip = sample('clip.webm')
  const slide1Anim = withClickAnimation
    ? '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>' +
      '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>' +
      '<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>' +
      '<p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>' +
      '<p:par><p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect">' +
      '<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>' +
      '<p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>' +
      '<p:tgtEl><p:spTgt spid="7"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>' +
      '<p:to><p:strVal val="visible"/></p:to></p:set>' +
      '<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="7" dur="250"/>' +
      '<p:tgtEl><p:spTgt spid="7"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par>' +
      '</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn>' +
      '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>' +
      '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>' +
      '</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'
    : ''

  const slide1Xml =
    `<?xml version="1.0"?><p:sld ${P} ${R} ${A}><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>` +
    rectBox(4, 'MainOne', 'Slide One', '2266CC', MAIN_BOX) +
    rectBox(
      5,
      'JumpToThree',
      'Go to Slide 3',
      'DDDDDD',
      SLIDE_LINK_BOX,
      '<a:hlinkClick r:id="rId1" action="ppaction://hlinksldjump"/>',
    ) +
    rectBox(
      6,
      'ExternalLink',
      'Open Web Link',
      'EEEEEE',
      URL_LINK_BOX,
      '<a:hlinkClick r:id="rId2"/>',
    ) +
    rectBox(7, 'AnimatedBox', 'Revealed on click', 'F59E0B', [4572000, 457200, 3657600, 1828800]) +
    `</p:spTree></p:cSld>${slide1Anim}</p:sld>`

  const videoPic =
    `<p:pic><p:nvPicPr><p:cNvPr id="8" name="Clip"/><p:cNvPicPr/>` +
    `<p:nvPr><a:videoFile r:link="rIdVid"/></p:nvPr></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="rIdPoster"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${VIDEO_BOX[0]}" y="${VIDEO_BOX[1]}"/><a:ext cx="${VIDEO_BOX[2]}" cy="${VIDEO_BOX[3]}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"/></p:spPr></p:pic>`

  const slide2Xml =
    `<?xml version="1.0"?><p:sld ${P} ${R} ${A}><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>` +
    rectBox(4, 'MainTwo', 'Slide Two', '16A34A', MAIN_BOX) +
    videoPic +
    '</p:spTree></p:cSld><p:transition spd="med"><p:fade/></p:transition></p:sld>'

  const slide3Xml =
    `<?xml version="1.0"?><p:sld ${P} ${R} ${A}><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>` +
    rectBox(4, 'MainThree', 'Slide Three', 'DC2626', MAIN_BOX) +
    '</p:spTree></p:cSld></p:sld>'

  const notes = ['Notes for slide one', 'Notes for slide two', 'Notes for slide three']

  const entries: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="png" ContentType="image/png"/>' +
        '<Default Extension="webm" ContentType="video/webm"/>' +
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
        '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
        '<Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
        '<Override PartName="/ppt/slides/slide3.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0"?><Relationships xmlns="${RELS}">` +
        `<Relationship Id="rId1" Type="${OFFICE_DOC}/officeDocument" Target="ppt/presentation.xml"/>` +
        '</Relationships>',
    ),
    'ppt/presentation.xml': strToU8(
      `<?xml version="1.0"?><p:presentation ${P} ${R} ${A}><p:sldIdLst>` +
        '<p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/><p:sldId id="258" r:id="rId3"/>' +
        `</p:sldIdLst><p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    ),
    'ppt/_rels/presentation.xml.rels': strToU8(
      `<?xml version="1.0"?><Relationships xmlns="${RELS}">` +
        `<Relationship Id="rId1" Type="${OFFICE_DOC}/slide" Target="slides/slide1.xml"/>` +
        `<Relationship Id="rId2" Type="${OFFICE_DOC}/slide" Target="slides/slide2.xml"/>` +
        `<Relationship Id="rId3" Type="${OFFICE_DOC}/slide" Target="slides/slide3.xml"/>` +
        '</Relationships>',
    ),
    'ppt/slides/slide1.xml': strToU8(slide1Xml),
    'ppt/slides/_rels/slide1.xml.rels': strToU8(
      `<?xml version="1.0"?><Relationships xmlns="${RELS}">` +
        `<Relationship Id="rId1" Type="${OFFICE_DOC}/slide" Target="slide3.xml"/>` +
        `<Relationship Id="rId2" Type="${OFFICE_DOC}/hyperlink" Target="https://example.com/clara-slide-link" TargetMode="External"/>` +
        `<Relationship Id="rId3" Type="${OFFICE_DOC}/notesSlide" Target="../notesSlides/notesSlide1.xml"/>` +
        '</Relationships>',
    ),
    'ppt/slides/slide2.xml': strToU8(slide2Xml),
    'ppt/slides/_rels/slide2.xml.rels': strToU8(
      `<?xml version="1.0"?><Relationships xmlns="${RELS}">` +
        `<Relationship Id="rIdPoster" Type="${OFFICE_DOC}/image" Target="../media/poster.png"/>` +
        `<Relationship Id="rIdVid" Type="${VIDEO_REL}" Target="../media/clip.webm"/>` +
        `<Relationship Id="rIdN" Type="${OFFICE_DOC}/notesSlide" Target="../notesSlides/notesSlide2.xml"/>` +
        '</Relationships>',
    ),
    'ppt/slides/slide3.xml': strToU8(slide3Xml),
    'ppt/slides/_rels/slide3.xml.rels': strToU8(
      `<?xml version="1.0"?><Relationships xmlns="${RELS}">` +
        `<Relationship Id="rIdN" Type="${OFFICE_DOC}/notesSlide" Target="../notesSlides/notesSlide3.xml"/>` +
        '</Relationships>',
    ),
    'ppt/media/poster.png': POSTER_PNG,
    'ppt/media/clip.webm': clip,
  }

  notes.forEach((note, i) => {
    entries[`ppt/notesSlides/notesSlide${i + 1}.xml`] = strToU8(
      `<?xml version="1.0"?><p:notes ${P} ${R} ${A}><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>` +
        '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>' +
        `<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${note}</a:t></a:r></a:p></p:txBody>` +
        '</p:sp></p:spTree></p:cSld></p:notes>',
    )
  })

  return Buffer.from(new Uint8Array(zipSync(entries)).buffer)
}

async function openDeck(page: Page, bytes: Buffer<ArrayBuffer>, language = 'en') {
  const problems = await open(page, 'slides', 'show.pptx', bytes, '', language)
  await expect(page.locator('.stage-wrap canvas').first()).toBeVisible({ timeout: 30_000 })
  return problems
}

async function canvasHexAt(page: Page, selector: string, [fx, fy]: readonly [number, number]) {
  return page.evaluate(
    ([sel, x, y]) => {
      const canvases = [...document.querySelectorAll<HTMLCanvasElement>(sel)].reverse()
      for (const canvas of canvases) {
        if (canvas.closest('.ink-layer')) continue
        const px = canvas
          .getContext('2d')!
          .getImageData(Math.round(canvas.width * x), Math.round(canvas.height * y), 1, 1).data
        if (px[3]! > 0) {
          return [px[0]!, px[1]!, px[2]!].map((v) => v.toString(16).padStart(2, '0')).join('')
        }
      }
      return ''
    },
    [selector, fx, fy] as const,
  )
}

async function hasInkPixels(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const canvas = document.querySelector<HTMLCanvasElement>(sel)
    if (!canvas) return false
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 50) return true
    return false
  }, selector)
}

async function startFromRibbon(page: Page, label: string) {
  await page.getByRole('button', { name: 'Slide Show' }).click()
  await page.getByRole('button', { name: label }).click()
}

for (const [name, platform] of [
  ['Mac', 'MacIntel'],
  ['Linux', 'Linux x86_64'],
] as const) {
  test(`slide show starts from first or current slide, requests fullscreen on ${name}, and ends like GenOffice`, async ({
    page,
  }) => {
    await pretendToBeOn(page, platform)
    await page.addInitScript(() => {
      const log: string[] = []
      ;(window as unknown as { __fsLog: string[] }).__fsLog = log
      const originalReq = Element.prototype.requestFullscreen
      Element.prototype.requestFullscreen = function (...args) {
        log.push('enter')
        return originalReq.apply(this, args)
      }
      const originalExit = Document.prototype.exitFullscreen
      Document.prototype.exitFullscreen = function (...args) {
        log.push('exit')
        return originalExit.apply(this, args)
      }
    })
    const problems = await openDeck(page, buildPresentationDeck(false))

    // Start from first slide via Slide Show ribbon
    await startFromRibbon(page, 'Play from Start')
    const counter = page.locator('.slideshow .ss-counter')
    await expect(counter).toHaveText('1 / 3')
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)
    expect(
      await page.evaluate(() => (window as unknown as { __fsLog: string[] }).__fsLog),
    ).toContain('enter')

    // Advance through all slides to GenOffice's end-of-show screen, then exit
    await page.keyboard.press('ArrowRight')
    await expect(counter).toHaveText('2 / 3')
    await page.keyboard.press('ArrowRight')
    await expect(counter).toHaveText('3 / 3')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.slideshow .ss-end')).toHaveText('End of slide show, click to exit.')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.slideshow')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false)

    // Select slide 2 and start from current slide
    await page.locator('.thumb').nth(1).click()
    await page.getByRole('button', { name: 'Play from Current Slide' }).click()
    await expect(counter).toHaveText('2 / 3')
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)

    // Leaving fullscreen / pressing Escape ends the show cleanly
    await page.keyboard.press('Escape')
    await expect(page.locator('.slideshow')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false)
    expect(problems).toEqual([])
  })
}

test('transitions, animations, videos and links play during a slide show', async ({ page }) => {
  await page.addInitScript(() => {
    const openedUrls: string[] = []
    ;(window as unknown as { __openedUrls: string[] }).__openedUrls = openedUrls
    const originalOpen = window.open.bind(window)
    window.open = ((url?: string | URL, target?: string, features?: string) => {
      const href = url === undefined ? '' : String(url)
      if (/^https?:/.test(href) && !href.startsWith(location.origin)) {
        openedUrls.push(href)
        return null
      }
      return originalOpen(url, target, features)
    }) as typeof window.open
  })
  const problems = await openDeck(page, buildPresentationDeck(true))

  await startFromRibbon(page, 'Play from Start')
  const counter = page.locator('.slideshow .ss-counter')
  await expect(counter).toHaveText('1 / 3')

  // Wait for the show's prefetched links to become interactive, then click the external URL link
  const stage = page.locator('.slideshow .ss-frame > div').first()
  await expect(stage).toBeVisible()
  const box = (await stage.boundingBox())!
  const urlX = box.x + box.width * URL_LINK_CENTER[0]
  const urlY = box.y + box.height * URL_LINK_CENTER[1]
  await expect
    .poll(async () => {
      await page.mouse.move(urlX + 1, urlY)
      await page.mouse.move(urlX, urlY)
      return stage.evaluate((el) => (el as HTMLElement).style.cursor)
    })
    .toBe('pointer')
  await page.mouse.click(urlX, urlY)
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __openedUrls: string[] }).__openedUrls))
    .toEqual(['https://example.com/clara-slide-link'])

  // Internal slide link jumps from slide 1 to slide 3
  await page.mouse.click(
    box.x + box.width * SLIDE_LINK_CENTER[0],
    box.y + box.height * SLIDE_LINK_CENTER[1],
  )
  await expect(counter).toHaveText('3 / 3')

  // Go back to slide 1 (Home), then verify click-triggered animation plays before advancing
  await page.keyboard.press('Home')
  await expect(counter).toHaveText('1 / 3')
  // Restart fresh on slide 1 by jumping via menu/re-entering so the entrance step is pending
  await page.keyboard.press('Escape')
  await expect(page.locator('.slideshow')).toHaveCount(0)
  await page.locator('.thumb').first().click()
  await page.getByRole('button', { name: 'Play from Start' }).click()
  await expect(counter).toHaveText('1 / 3')

  // Before the click animation, the animated box is hidden; first ArrowRight reveals it on slide 1
  await expect
    .poll(() => canvasHexAt(page, '.slideshow .ss-frame canvas', ANIM_CENTER))
    .not.toBe('f59e0b')
  await page.keyboard.press('ArrowRight')
  await expect
    .poll(() => canvasHexAt(page, '.slideshow .ss-frame canvas', ANIM_CENTER))
    .toBe('f59e0b')
  await expect(counter).toHaveText('1 / 3')

  // Next ArrowRight advances into slide 2 with its fade transition
  await page.keyboard.press('ArrowRight')
  await expect(counter).toHaveText('2 / 3')
  await expect(page.locator('.slideshow .ss-frame')).toHaveAttribute('data-transition', 'fade')

  // Video on slide 2 loads and plays when clicked
  const video = page.locator('.slideshow video')
  await expect(video).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState))
    .toBeGreaterThan(0)
  await video.click()
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => !el.paused)).toBe(true)

  await page.keyboard.press('Escape')
  await expect(page.locator('.slideshow')).toHaveCount(0)
  expect(problems).toEqual([])
})

test('presenter view shows slide, next slide, notes and timer while audience window shows only the slide and receives pointer, pen and black screen', async ({
  page,
  context,
}) => {
  const problems = await openDeck(page, buildPresentationDeck(false))

  const audiencePromise = context.waitForEvent('page')
  await startFromRibbon(page, 'Presenter View')
  const audience = await audiencePromise

  await expect(page.locator('.presenter .pv-stagebox')).toBeVisible({ timeout: 20_000 })
  await expect(audience.locator('.slideshow .ss-stagebox')).toBeVisible({ timeout: 20_000 })

  // Presenter shows present slide, next slide, notes and ticking timer + clock
  await expect(page.locator('.pv-nav-label')).toHaveText('Slide 1 of 3')
  await expect(page.locator('.pv-next canvas')).toBeVisible()
  await expect(page.locator('.pv-notes')).toHaveText('Notes for slide one')
  await expect(page.locator('.pv-clock')).not.toHaveText('')
  const t0 = await page.locator('.pv-timer').textContent()
  await expect.poll(() => page.locator('.pv-timer').textContent(), { timeout: 5_000 }).not.toBe(t0)

  // Audience window shows only the slide, never presenter chrome or notes
  await expect(audience.locator('.pv-notes')).toHaveCount(0)
  await expect(audience.locator('.pv-timer')).toHaveCount(0)
  await expect(audience.locator('.ribbon')).toHaveCount(0)
  await expect
    .poll(() => canvasHexAt(audience, '.ss-stagebox .ss-frame canvas', MAIN_CENTER))
    .toBe('2266cc')

  // Laser pointer reaches the audience window
  await page.locator('.pv-tool-btn[aria-label*="Laser"]').click()
  const pvStage = (await page.locator('.pv-stagebox').boundingBox())!
  await page.mouse.move(pvStage.x + pvStage.width * 0.5, pvStage.y + pvStage.height * 0.5)
  await expect(audience.locator('.ink-layer .ink-laser')).toBeVisible()

  // Pen stroke drawn in presenter view reaches the audience window
  await page.locator('.pv-tool-btn[aria-label*="Pen"]').click()
  await page.mouse.move(pvStage.x + pvStage.width * 0.25, pvStage.y + pvStage.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(pvStage.x + pvStage.width * 0.75, pvStage.y + pvStage.height * 0.5, {
    steps: 6,
  })
  await page.mouse.up()
  await expect.poll(() => hasInkPixels(audience, '.ink-layer canvas')).toBe(true)

  // Black screen reaches the audience window and clears again
  await page.keyboard.press('b')
  await expect(page.locator('.pv-black')).toBeVisible()
  await expect(audience.locator('.ss-black')).toBeVisible()
  await page.keyboard.press('b')
  await expect(page.locator('.pv-black')).toHaveCount(0)
  await expect(audience.locator('.ss-black')).toHaveCount(0)

  // Advancing in presenter view updates notes and moves the audience window to slide 2
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.pv-nav-label')).toHaveText('Slide 2 of 3')
  await expect(page.locator('.pv-notes')).toHaveText('Notes for slide two')
  await expect
    .poll(() => canvasHexAt(audience, '.ss-stagebox .ss-frame canvas', MAIN_CENTER))
    .toBe('16a34a')

  // Clicking in the audience window advances both windows to slide 3 (deselect pen first)
  await page.locator('.pv-tool-btn[aria-label*="Pen"]').click()
  await audience.locator('.slideshow').click({ position: { x: 40, y: 40 } })
  await expect(page.locator('.pv-nav-label')).toHaveText('Slide 3 of 3')
  await expect(page.locator('.pv-notes')).toHaveText('Notes for slide three')
  await expect
    .poll(() => canvasHexAt(audience, '.ss-stagebox .ss-frame canvas', MAIN_CENTER))
    .toBe('dc2626')

  // Ending Presenter View closes the audience window too (discarding the test ink)
  const audienceClosed = audience.waitForEvent('close')
  await page.locator('.pv-top-exit').click()
  await page.locator('.keep-ink-dlg').getByRole('button', { name: 'Discard' }).click()
  await expect(page.locator('.presenter')).toHaveCount(0)
  await audienceClosed
  expect(problems).toEqual([])
})

test('when the browser blocks the audience window, the presenter is told, can go on, and can open it later', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    const nativeOpen = window.open.bind(window)
    ;(window as unknown as { __blockPopup: boolean }).__blockPopup = true
    window.open = ((...args: Parameters<typeof window.open>) => {
      if ((window as unknown as { __blockPopup: boolean }).__blockPopup) return null
      return nativeOpen(...args)
    }) as typeof window.open
  })
  const problems = await openDeck(page, buildPresentationDeck(false))

  await startFromRibbon(page, 'Presenter View')
  await expect(page.locator('.presenter .pv-stagebox')).toBeVisible({ timeout: 20_000 })

  const notice = page.locator('.presenter .co-audience-notice[role="status"]')
  await expect(notice).toBeVisible()
  await expect(notice).toHaveAttribute('data-state', 'blocked')
  await expect(notice).toContainText('blocked')

  // Presenter can go on without the audience window
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.pv-nav-label')).toHaveText('Slide 2 of 3')
  await expect(page.locator('.pv-notes')).toHaveText('Notes for slide two')

  // Allow pop-ups and click "Open Audience Window" -> audience opens and catches up to slide 2
  await page.evaluate(() => {
    ;(window as unknown as { __blockPopup: boolean }).__blockPopup = false
  })
  const reopenedPromise = context.waitForEvent('page')
  await notice.locator('.co-audience-reopen').click()
  const audience = await reopenedPromise
  await expect(audience.locator('.slideshow .ss-stagebox')).toBeVisible({ timeout: 20_000 })
  await expect(notice).toHaveCount(0)
  await expect
    .poll(() => canvasHexAt(audience, '.ss-stagebox .ss-frame canvas', MAIN_CENTER))
    .toBe('16a34a')

  const audienceClosed = audience.waitForEvent('close')
  await page.locator('.pv-top-exit').click()
  await expect(page.locator('.presenter')).toHaveCount(0)
  await audienceClosed
  expect(problems).toEqual([])
})

test('when the audience window is closed, the presenter is told, can go on, and can reopen it', async ({
  page,
  context,
}) => {
  const problems = await openDeck(page, buildPresentationDeck(false))

  const audiencePromise = context.waitForEvent('page')
  await startFromRibbon(page, 'Presenter View')
  const audience = await audiencePromise
  await expect(page.locator('.presenter .pv-stagebox')).toBeVisible({ timeout: 20_000 })
  await expect(audience.locator('.slideshow .ss-stagebox')).toBeVisible({ timeout: 20_000 })

  // Draw a pen stroke on slide 1, then close the audience window unexpectedly
  await page.locator('.pv-tool-btn[aria-label*="Pen"]').click()
  const pvStage = (await page.locator('.pv-stagebox').boundingBox())!
  await page.mouse.move(pvStage.x + pvStage.width * 0.25, pvStage.y + pvStage.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(pvStage.x + pvStage.width * 0.75, pvStage.y + pvStage.height * 0.5, {
    steps: 4,
  })
  await page.mouse.up()
  await expect.poll(() => hasInkPixels(audience, '.ink-layer canvas')).toBe(true)

  await audience.close()

  const notice = page.locator('.presenter .co-audience-notice[role="status"]')
  await expect(notice).toBeVisible({ timeout: 10_000 })
  await expect(notice).toHaveAttribute('data-state', 'closed')
  await expect(notice).toContainText('closed')

  // Reopen right away on slide 1 -> catches up with both slide 1 and its ink
  const reopenedPromise = context.waitForEvent('page')
  await notice.locator('.co-audience-reopen').click()
  const reopened = await reopenedPromise
  await expect(reopened.locator('.slideshow .ss-stagebox')).toBeVisible({ timeout: 20_000 })
  await expect(notice).toHaveCount(0)
  await expect
    .poll(() => canvasHexAt(reopened, '.ss-stagebox .ss-frame canvas', MAIN_CENTER))
    .toBe('2266cc')
  await expect.poll(() => hasInkPixels(reopened, '.ink-layer canvas')).toBe(true)

  // Close again and verify presenter can continue advancing slides without reopening
  await reopened.close()
  await expect(notice).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.pv-nav-label')).toHaveText('Slide 2 of 3')
  await expect(page.locator('.pv-notes')).toHaveText('Notes for slide two')

  await page.locator('.pv-top-exit').click()
  await page.locator('.keep-ink-dlg').getByRole('button', { name: 'Discard' }).click()
  await expect(page.locator('.presenter')).toHaveCount(0)
  expect(problems).toEqual([])
})
