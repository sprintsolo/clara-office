import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { differentParts } from '../../differences.ts'
import { useOpenSheetsDialog } from './dialogs.ts'
import { selectSheetAndRange, type SheetsParitySession } from './harness.ts'
import type { SheetsParityFixtures } from './fixtures.ts'
import type { SurgicalEditResult } from './types.ts'

export interface SurgicalVerificationSpec {
  id: SurgicalEditResult['id']
  description: string
  allowedPartPattern: RegExp
  expectedContent: Array<{ part: string; pattern: RegExp; label: string }>
}

interface SurgicalCase extends SurgicalVerificationSpec {
  perform(session: SheetsParitySession): Promise<void>
}

export const SURGICAL_VERIFICATION_SPECS: readonly SurgicalVerificationSpec[] = [
  {
    id: 'value',
    description: 'Change one cell value (Data!A15 = BetaUpdated)',
    allowedPartPattern: /^xl\/worksheets\/sheet1\.xml$/,
    expectedContent: [
      { part: 'xl/worksheets/sheet1.xml', pattern: /BetaUpdated/, label: 'BetaUpdated' },
    ],
  },
  {
    id: 'formula',
    description: 'Change one formula cell (Data!G2 = =10+25)',
    allowedPartPattern: /^xl\/worksheets\/sheet1\.xml$/,
    expectedContent: [
      { part: 'xl/worksheets/sheet1.xml', pattern: /<f[^>]*>10\+25<\/f>/, label: 'formula 10+25' },
    ],
  },
  {
    id: 'format',
    description: 'Toggle Bold formatting on one cell (Data!A2)',
    allowedPartPattern: /^xl\/(worksheets\/sheet1|styles)\.xml$/,
    expectedContent: [{ part: 'xl/styles.xml', pattern: /<b\/>/, label: 'bold font style' }],
  },
  {
    id: 'row',
    description: 'Insert one row before row 3 on Summary',
    allowedPartPattern: /^xl\/(worksheets\/sheet2|drawings\/drawing1)\.xml$/,
    expectedContent: [
      {
        part: 'xl/worksheets/sheet2.xml',
        pattern: /r="4"[^>]*>.*Grand Total/,
        label: 'shifted row 4',
      },
    ],
  },
  {
    id: 'chart',
    description: 'Update chart title on Summary Chart 1',
    allowedPartPattern: /^xl\/charts\/chart1\.xml$/,
    expectedContent: [
      {
        part: 'xl/charts/chart1.xml',
        pattern: /Surgical Chart Title/,
        label: 'Surgical Chart Title',
      },
    ],
  },
  {
    id: 'pivot',
    description: 'Edit PivotTable layout on Pivot sheet',
    allowedPartPattern:
      /^xl\/(pivotTables\/pivotTable1|pivotCache\/pivotCacheDefinition1|pivotCache\/pivotCacheRecords1|worksheets\/sheet3)\.xml$/,
    expectedContent: [
      {
        part: 'xl/pivotTables/pivotTable1.xml',
        pattern: /pivotTableDefinition/,
        label: 'updated pivotTableDefinition',
      },
    ],
  },
  {
    id: 'comment',
    description: 'Resolve threaded comment on Data!C2',
    allowedPartPattern:
      /^xl\/(threadedComments\/threadedComment1\.xml|comments1\.xml|drawings\/vmlDrawing1\.vml)$/,
    expectedContent: [
      {
        part: 'xl/threadedComments/threadedComment1.xml',
        pattern: /ref="C2"[^>]*done="1"/,
        label: 'C2 comment done="1"',
      },
    ],
  },
  {
    id: 'name',
    description: 'Add defined name ParityName via Name Manager',
    allowedPartPattern: /^xl\/workbook\.xml$/,
    expectedContent: [
      { part: 'xl/workbook.xml', pattern: /name="ParityName"/, label: 'defined name ParityName' },
    ],
  },
  {
    id: 'picture',
    description: 'Edit picture alt text on Summary Picture 1',
    allowedPartPattern: /^xl\/drawings\/drawing1\.xml$/,
    expectedContent: [
      {
        part: 'xl/drawings/drawing1.xml',
        pattern: /descr="Updated Alt Text"/,
        label: 'Updated Alt Text',
      },
    ],
  },
]

const SURGICAL_ACTIONS: Record<
  SurgicalEditResult['id'],
  (session: SheetsParitySession) => Promise<void>
> = {
  async value(session) {
    await selectSheetAndRange(session.page, 'Data', 'A15')
    await session.page.evaluate(() => {
      const api = (
        window as {
          __genofficeDebug?: {
            univerAPI?: {
              getActiveWorkbook(): {
                getActiveSheet(): {
                  getRange(a1: string): { setValue(v: string): void }
                } | null
              } | null
            }
          }
        }
      ).__genofficeDebug?.univerAPI
      api?.getActiveWorkbook()?.getActiveSheet()?.getRange('A15').setValue('BetaUpdated')
    })
    await session.page.waitForTimeout(400)
  },
  async formula(session) {
    await selectSheetAndRange(session.page, 'Data', 'G2')
    await session.page.evaluate(() => {
      const api = (
        window as {
          __genofficeDebug?: {
            univerAPI?: {
              getActiveWorkbook(): {
                getActiveSheet(): {
                  getRange(a1: string): { setValue(v: string): void }
                } | null
              } | null
            }
          }
        }
      ).__genofficeDebug?.univerAPI
      api?.getActiveWorkbook()?.getActiveSheet()?.getRange('G2').setValue('=10+25')
    })
    await session.page
      .waitForFunction(
        () => {
          const api = (
            window as {
              __genofficeDebug?: {
                univerAPI?: {
                  getActiveWorkbook(): {
                    getActiveSheet(): {
                      getRange(a1: string): { getValue(): unknown }
                    } | null
                  } | null
                }
              }
            }
          ).__genofficeDebug?.univerAPI
          return api?.getActiveWorkbook()?.getActiveSheet()?.getRange('G2').getValue() === 35
        },
        undefined,
        { timeout: 5000 },
      )
      .catch(() => {})
    await session.page.waitForTimeout(400)
  },
  async format(session) {
    await selectSheetAndRange(session.page, 'Data', 'A2')
    await session.runShellCommand('bold')
    await session.page.waitForTimeout(300)
  },
  async row(session) {
    await selectSheetAndRange(session.page, 'Summary', 'A3')
    await session.runShellCommand('insert-row-here')
    await session.page
      .waitForSelector('.ribbon-tabs button.qa-btn:first-child:not([disabled])', {
        timeout: 5000,
      })
      .catch(() => {})
    await session.page.waitForTimeout(300)
    await selectSheetAndRange(session.page, 'Data', 'A1')
  },
  async chart(session) {
    await selectSheetAndRange(session.page, 'Summary', 'A1')
    await session.page.waitForTimeout(250)
    const chart = session.page.locator('.chart-svg, .xlsx-chart').first()
    await chart.click({ position: { x: 10, y: 10 } })
    await session.page.waitForTimeout(200)
    await session.runShellCommand('chart-title:Surgical Chart Title')
    await session.page.waitForTimeout(250)
    await selectSheetAndRange(session.page, 'Data', 'A1')
  },
  async pivot(session) {
    await selectSheetAndRange(session.page, 'Pivot', 'A4')
    await session.page.waitForTimeout(350)
    const pane = session.page.locator('.pivot-fields-pane')
    if ((await pane.count()) === 0) {
      await session.runShellCommand('pivot-edit')
      await session.page.waitForTimeout(250)
    }
    const fieldCheckbox = pane.locator('.pivot-field-list input[type="checkbox"]').nth(2)
    if ((await fieldCheckbox.count()) > 0) {
      await fieldCheckbox.click()
    } else {
      const anyCheckbox = pane.locator('input[type="checkbox"]').last()
      if ((await anyCheckbox.count()) > 0) await anyCheckbox.click()
    }
    await session.page
      .waitForSelector('.ribbon-tabs button.qa-btn:first-child:not([disabled])', {
        timeout: 5000,
      })
      .catch(() => {})
    await session.page.waitForTimeout(300)
    await selectSheetAndRange(session.page, 'Data', 'A1')
  },
  async comment(session) {
    await selectSheetAndRange(session.page, 'Data', 'C2')
    await session.runShellCommand('comment-resolve')
    await session.page.waitForTimeout(300)
  },
  async name(session) {
    await selectSheetAndRange(session.page, 'Data', 'B2')
    await session.runShellCommand('name-manager-open')
    await useOpenSheetsDialog({
      page: session.page,
      kind: 'name-manager',
      isBrowser: session.side === 'browser',
    })
    await session.page.waitForTimeout(300)
  },
  async picture(session) {
    await selectSheetAndRange(session.page, 'Summary', 'A1')
    await session.page.waitForTimeout(250)
    const img = session.page.locator('img.xlsx-image').first()
    await img.click()
    await session.page.waitForTimeout(200)
    await session.runShellCommand('visual:alt-text')
    await useOpenSheetsDialog({
      page: session.page,
      kind: 'visual-alt-text',
      isBrowser: session.side === 'browser',
    })
    await session.page.waitForTimeout(250)
    await selectSheetAndRange(session.page, 'Data', 'A1')
  },
}

const SURGICAL_CASES: readonly SurgicalCase[] = SURGICAL_VERIFICATION_SPECS.map((spec) => ({
  ...spec,
  perform: SURGICAL_ACTIONS[spec.id],
}))

function readZipXml(bytes: Uint8Array, part: string): string {
  const entry = unzipSync(bytes)[part]
  return entry ? Buffer.from(entry).toString('utf8') : ''
}

export function evaluateSurgicalSave(
  spec: SurgicalVerificationSpec,
  originalBytes: Uint8Array,
  desktopSaved: Uint8Array,
  browserSaved: Uint8Array,
): SurgicalEditResult {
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
    (p) =>
      !spec.allowedPartPattern.test(p) &&
      !desktopChangedParts.includes(p) &&
      !browserChangedParts.includes(p),
  )

  const reasons: string[] = []
  if (desktopChangedParts.length === 0) {
    reasons.push('desktop did not modify any part')
  }
  if (browserChangedParts.length === 0) {
    reasons.push('browser did not modify any part')
  }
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

export async function runSurgicalSaveChecks(
  desktop: SheetsParitySession,
  browser: SheetsParitySession,
  fixtures: SheetsParityFixtures,
): Promise<SurgicalEditResult[]> {
  const originalBytes = readFileSync(fixtures.surgicalXlsx)
  const results: SurgicalEditResult[] = []

  for (const item of SURGICAL_CASES) {
    console.log(`  -> surgical:${item.id} (${item.description})...`)
    try {
      await desktop.resetTo('surgical')
      await item.perform(desktop)
      await desktop.page
        .waitForSelector('.ribbon-tabs button.qa-btn:first-child:not([disabled])', {
          timeout: 5000,
        })
        .catch(() => {})
      const desktopSaved = await desktop.saveWorkbookBytes()

      await browser.resetTo('surgical')
      await item.perform(browser)
      await browser.page
        .waitForSelector('.ribbon-tabs button.qa-btn:first-child:not([disabled])', {
          timeout: 5000,
        })
        .catch(() => {})
      const browserSaved = await browser.saveWorkbookBytes()

      results.push(evaluateSurgicalSave(item, originalBytes, desktopSaved, browserSaved))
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
