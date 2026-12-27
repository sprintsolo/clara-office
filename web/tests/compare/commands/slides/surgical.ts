import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { differentParts } from '../../differences.ts'
import { useOpenSlidesDialog } from './dialogs.ts'
import {
  clickNodeOnStage,
  ensureRibbonTab,
  selectSlideAndElement,
  type SlidesParitySession,
} from './harness.ts'
import type { SlidesParityFixtures } from './fixtures.ts'
import type { SlidesSurgicalEditId, SlidesSurgicalEditResult } from './types.ts'

export interface SlidesSurgicalVerificationSpec {
  id: SlidesSurgicalEditId
  description: string
  allowedPartPattern: RegExp
  expectedContent: Array<{ part: string; pattern: RegExp; label: string }>
}

interface SurgicalCase extends SlidesSurgicalVerificationSpec {
  perform(session: SlidesParitySession): Promise<void>
}

export const SLIDES_SURGICAL_SPECS: readonly SlidesSurgicalVerificationSpec[] = [
  {
    id: 'text',
    description: 'Edit slide 1 title text to Surgical Title Updated',
    allowedPartPattern: /^ppt\/slides\/slide1\.xml$/,
    expectedContent: [
      {
        part: 'ppt/slides/slide1.xml',
        pattern: /Surgical Title Updated/,
        label: 'Surgical Title Updated',
      },
    ],
  },
  {
    id: 'shape',
    description: 'Rotate Shape Alpha on slide 1 by 90 degrees',
    allowedPartPattern: /^ppt\/slides\/slide1\.xml$/,
    expectedContent: [
      {
        part: 'ppt/slides/slide1.xml',
        pattern: /rot="5400000"/,
        label: '90-degree rotation (rot=5400000)',
      },
    ],
  },
  {
    id: 'picture',
    description: 'Update picture alt text on slide 2',
    allowedPartPattern: /^ppt\/slides\/slide2\.xml$/,
    expectedContent: [
      {
        part: 'ppt/slides/slide2.xml',
        pattern: /Updated Picture Alt Text/,
        label: 'Updated Picture Alt Text',
      },
    ],
  },
  {
    id: 'table',
    description: 'Insert a row below in slide 2 Metrics Table',
    allowedPartPattern: /^ppt\/slides\/slide2\.xml$/,
    expectedContent: [
      {
        part: 'ppt/slides/slide2.xml',
        pattern: /<a:tr\b.*<a:tr\b.*<a:tr\b.*<a:tr\b/s,
        label: '4 table rows',
      },
    ],
  },
  {
    id: 'chart',
    description: 'Edit chart data category on slide 3 Chart 2',
    allowedPartPattern: /^ppt\/(charts\/chart1\.xml|slides\/slide3\.xml|embeddings\/.+\.xlsx)$/,
    expectedContent: [
      {
        part: 'ppt/charts/chart1.xml',
        pattern: /SurgicalCategory/,
        label: 'SurgicalCategory in chart1.xml',
      },
    ],
  },
  {
    id: 'animation',
    description: 'Add entrance animation to Shape Alpha on slide 1',
    allowedPartPattern: /^ppt\/slides\/slide1\.xml$/,
    expectedContent: [
      {
        part: 'ppt/slides/slide1.xml',
        pattern: /<p:spTgt spid="10"\/>/,
        label: 'animation targeting spid 10',
      },
    ],
  },
  {
    id: 'transition',
    description: 'Set Push transition on slide 1',
    allowedPartPattern: /^ppt\/slides\/slide1\.xml$/,
    expectedContent: [
      {
        part: 'ppt/slides/slide1.xml',
        pattern: /<p:transition\b[\s\S]*?<p:push\b/,
        label: 'Push transition element',
      },
    ],
  },
  {
    id: 'notes',
    description: 'Edit speaker notes on slide 1',
    allowedPartPattern: /^ppt\/notesSlides\/notesSlide1\.xml$/,
    expectedContent: [
      {
        part: 'ppt/notesSlides/notesSlide1.xml',
        pattern: /Surgical speaker note edit/,
        label: 'Surgical speaker note edit',
      },
    ],
  },
  {
    id: 'layout',
    description: 'Change slide 1 layout to Title and Content',
    allowedPartPattern: /^ppt\/slides\/(_rels\/slide1\.xml\.rels|slide1\.xml)$/,
    expectedContent: [
      {
        part: 'ppt/slides/_rels/slide1.xml.rels',
        pattern: /slideLayout2\.xml/,
        label: 'slideLayout2.xml target',
      },
    ],
  },
  {
    id: 'master',
    description: 'Add a text box to Slide Master in Master View',
    allowedPartPattern: /^ppt\/slideMasters\/slideMaster1\.xml$/,
    expectedContent: [
      {
        part: 'ppt/slideMasters/slideMaster1.xml',
        pattern: /Surgical Master Note/,
        label: 'Surgical Master Note text box in slideMaster1.xml',
      },
    ],
  },
]

const SURGICAL_ACTIONS: Record<
  SlidesSurgicalEditId,
  (session: SlidesParitySession) => Promise<void>
> = {
  async text(session) {
    await selectSlideAndElement(session.page, 0, { name: 'Title 1' })
    await session.page.waitForTimeout(150)
    await clickNodeOnStage(session.page, 0, { name: 'Title 1' }, { dblclick: true })
    await session.page.waitForSelector('.slide-text-editor', { timeout: 3000 })
    await session.page.keyboard.press('ControlOrMeta+a')
    await session.page.keyboard.type('Surgical Title Updated')
    await session.page.keyboard.press('Escape')
    await session.page.waitForTimeout(250)
  },
  async shape(session) {
    await selectSlideAndElement(session.page, 0, { name: 'Shape Alpha' })
    await session.page.waitForTimeout(150)
    await session.sendCommand('rotate-right')
    await session.page.waitForTimeout(250)
  },
  async picture(session) {
    await selectSlideAndElement(session.page, 1, { type: 'picture' })
    await session.page.waitForTimeout(250)
    await ensureRibbonTab(session.page, /^Picture Format$/i)
    await session.page
      .locator('.ribbon-body button')
      .filter({ hasText: /Alt Text/i })
      .first()
      .click()
    const obs = await useOpenSlidesDialog({
      page: session.page,
      kind: 'alt-text',
      isBrowser: session.side === 'browser',
    })
    if (obs.cancelled || !obs.opened) {
      throw new Error(`alt-text dialog failed on ${session.side}: ${JSON.stringify(obs)}`)
    }
    await session.page.waitForTimeout(350)
  },
  async table(session) {
    await selectSlideAndElement(session.page, 1, { type: 'table' })
    await session.page.waitForTimeout(150)
    await clickNodeOnStage(session.page, 1, { type: 'table' })
    await session.page.waitForTimeout(150)
    await session.sendCommand('table-insert-row-below')
    await session.page.waitForTimeout(250)
  },
  async chart(session) {
    await selectSlideAndElement(session.page, 2, { type: 'chart' })
    await session.page.waitForTimeout(250)
    await ensureRibbonTab(session.page, /^Chart Design$/i)
    await session.page
      .locator('.ribbon-body button')
      .filter({ hasText: /Edit Data/i })
      .first()
      .click()
    const obs = await useOpenSlidesDialog({
      page: session.page,
      kind: 'chart-data',
      isBrowser: session.side === 'browser',
    })
    if (obs.cancelled || !obs.opened) {
      throw new Error(`chart-data dialog failed on ${session.side}: ${JSON.stringify(obs)}`)
    }
    await session.page.waitForTimeout(350)
  },
  async animation(session) {
    await selectSlideAndElement(session.page, 0, { name: 'Shape Alpha' })
    await session.page.waitForTimeout(200)
    await ensureRibbonTab(session.page, /^Animations$/i)
    await session.page
      .locator('.ribbon-body button')
      .filter({ hasText: /^Fade|Fly In|Appear$/i })
      .first()
      .click()
    await session.page.waitForTimeout(250)
  },
  async transition(session) {
    await selectSlideAndElement(session.page, 0)
    await session.page.waitForTimeout(150)
    await ensureRibbonTab(session.page, /^Transitions$/i)
    await session.page
      .locator('.ribbon-body button')
      .filter({ hasText: /^Push$/i })
      .first()
      .click()
    await session.page.waitForTimeout(250)
  },
  async notes(session) {
    await selectSlideAndElement(session.page, 0)
    await session.page.waitForTimeout(150)
    if (!(await session.page.locator('.notes-pane').isVisible())) {
      await session.page.locator('.status-notes-btn').first().click()
      await session.page.waitForTimeout(150)
    }
    const ta = session.page.locator('.notes-pane textarea').first()
    await ta.fill('Surgical speaker note edit.')
    await ta.blur()
    await session.page.waitForTimeout(300)
  },
  async layout(session) {
    await selectSlideAndElement(session.page, 0)
    await session.page.waitForTimeout(150)
    await ensureRibbonTab(session.page, /^Home$/i)
    await session.page
      .locator('.ribbon-body button')
      .filter({ hasText: /^Layout$/i })
      .first()
      .click()
    await session.page.waitForTimeout(150)
    await session.page.locator('.rb-drop button, .layout-card').nth(1).click()
    await session.page.waitForTimeout(250)
  },
  async master(session) {
    await selectSlideAndElement(session.page, 0)
    await session.sendCommand('slide-master')
    await session.page.waitForSelector('.master-view, .master-close-btn', { timeout: 5000 })
    await session.page.waitForTimeout(200)
    const textBoxTool = session.page.locator('.master-tools button.master-tool').first()
    await textBoxTool.click()
    await session.page.waitForTimeout(120)
    const stageBox = await session.page.locator('.master-stage .stage-rel').first().boundingBox()
    if (!stageBox) throw new Error('MasterView stage not visible')
    await session.page.mouse.move(stageBox.x + 120, stageBox.y + 120)
    await session.page.mouse.down()
    await session.page.mouse.move(stageBox.x + 320, stageBox.y + 200, { steps: 4 })
    await session.page.mouse.up()
    await session.page.waitForSelector('.slide-text-editor', { timeout: 3000 })
    await session.page.keyboard.type('Surgical Master Note')
    await session.page.keyboard.press('Escape')
    await session.page.waitForTimeout(250)
    await session.page.locator('.master-close-btn').first().click()
    await session.page.waitForTimeout(250)
  },
}

const SURGICAL_CASES: readonly SurgicalCase[] = SLIDES_SURGICAL_SPECS.map((spec) => ({
  ...spec,
  perform: SURGICAL_ACTIONS[spec.id],
}))

function readZipXml(bytes: Uint8Array, part: string): string {
  const entry = unzipSync(bytes)[part]
  return entry ? Buffer.from(entry).toString('utf8') : ''
}

export function evaluateSlidesSurgicalSave(
  spec: SlidesSurgicalVerificationSpec,
  originalBytes: Uint8Array,
  desktopSaved: Uint8Array,
  browserSaved: Uint8Array,
): SlidesSurgicalEditResult {
  const allParts = Object.keys(unzipSync(originalBytes))
    .filter((p) => !p.endsWith('/'))
    .sort()
  const desktopChangedParts = differentParts(originalBytes, desktopSaved).map((d) => d.part)
  const browserChangedParts = differentParts(originalBytes, browserSaved).map((d) => d.part)
  const desktopVsBrowser = differentParts(desktopSaved, browserSaved).map(
    (d) => `${d.part} (${d.at})`,
  )

  const disallowedDesktop = desktopChangedParts.filter((p) => !spec.allowedPartPattern.test(p))
  const disallowedBrowser = browserChangedParts.filter((p) => !spec.allowedPartPattern.test(p))
  const untouchedPartsVerified = allParts.filter(
    (p) => !desktopChangedParts.includes(p) && !browserChangedParts.includes(p),
  )

  const reasons: string[] = []
  if (desktopChangedParts.length === 0) reasons.push('desktop did not modify any part')
  if (browserChangedParts.length === 0) reasons.push('browser did not modify any part')
  if (disallowedDesktop.length > 0) {
    reasons.push(`desktop unexpectedly modified: ${disallowedDesktop.join(', ')}`)
  }
  if (disallowedBrowser.length > 0) {
    reasons.push(`browser unexpectedly modified: ${disallowedBrowser.join(', ')}`)
  }
  for (const check of spec.expectedContent) {
    const dXml = readZipXml(desktopSaved, check.part)
    const bXml = readZipXml(browserSaved, check.part)
    if (!check.pattern.test(dXml)) {
      reasons.push(`desktop ${check.part} missing expected edit (${check.label})`)
    }
    if (!check.pattern.test(bXml)) {
      reasons.push(`browser ${check.part} missing expected edit (${check.label})`)
    }
  }
  if (desktopVsBrowser.length > 0) {
    reasons.push(
      `desktop vs browser saved parts differ: ${desktopVsBrowser.slice(0, 3).join('; ')}`,
    )
  }

  const verdict = reasons.length === 0 ? 'same' : 'different'
  return {
    id: spec.id,
    description: spec.description,
    verdict,
    desktopChangedParts,
    browserChangedParts,
    untouchedPartsVerified,
    desktopVsBrowserDiffs: desktopVsBrowser,
    reason:
      verdict === 'same'
        ? `only [${browserChangedParts.join(', ')}] changed; all ${untouchedPartsVerified.length} other ZIP parts byte-identical`
        : reasons.join('; '),
  }
}

export async function runSlidesSurgicalSaveChecks(
  desktop: SlidesParitySession,
  browser: SlidesParitySession,
  fixtures: SlidesParityFixtures,
): Promise<SlidesSurgicalEditResult[]> {
  const originalBytes = readFileSync(fixtures.surgicalPptx)
  const results: SlidesSurgicalEditResult[] = []

  for (const item of SURGICAL_CASES) {
    console.log(`  -> surgical:${item.id} (${item.description})...`)
    try {
      await desktop.resetTo('surgical')
      await item.perform(desktop)
      const desktopSaved = await desktop.saveDeckBytes()

      await browser.resetTo('surgical')
      await item.perform(browser)
      const browserSaved = await browser.saveDeckBytes()

      results.push(evaluateSlidesSurgicalSave(item, originalBytes, desktopSaved, browserSaved))
    } catch (err) {
      results.push({
        id: item.id,
        description: item.description,
        verdict: 'different',
        desktopChangedParts: [],
        browserChangedParts: [],
        untouchedPartsVerified: [],
        desktopVsBrowserDiffs: [],
        reason: `error: ${(err as Error).message}`,
      })
    }
  }

  return results
}
