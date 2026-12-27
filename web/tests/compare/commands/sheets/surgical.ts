import { readFileSync } from 'node:fs'
import { differentParts } from '../../differences.ts'
import { useOpenSheetsDialog } from './dialogs.ts'
import { selectSheetAndRange, type SheetsParitySession } from './harness.ts'
import type { SheetsParityFixtures } from './fixtures.ts'
import type { SurgicalEditResult } from './types.ts'

interface SurgicalCase {
  id: SurgicalEditResult['id']
  description: string
  mustStayUntouched: string[]
  expectedPartPattern: RegExp
  perform(session: SheetsParitySession): Promise<void>
}

const SURGICAL_CASES: readonly SurgicalCase[] = [
  {
    id: 'value',
    description: 'Change one cell value (Data!A15 = BetaUpdated)',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/charts/chart1.xml',
      'xl/drawings/drawing1.xml',
      'xl/media/image1.png',
      'xl/pivotTables/pivotTable1.xml',
      'xl/comments1.xml',
      'xl/threadedComments/threadedComment1.xml',
      'xl/workbook.xml',
    ],
    expectedPartPattern: /^xl\/worksheets\/sheet1\.xml$/,
    async perform(session) {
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
  },
  {
    id: 'formula',
    description: 'Change one formula cell (Data!G2 = =10+25)',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/charts/chart1.xml',
      'xl/drawings/drawing1.xml',
      'xl/media/image1.png',
      'xl/pivotTables/pivotTable1.xml',
      'xl/comments1.xml',
      'xl/threadedComments/threadedComment1.xml',
      'xl/workbook.xml',
    ],
    expectedPartPattern: /^xl\/worksheets\/sheet1\.xml$/,
    async perform(session) {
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
  },
  {
    id: 'format',
    description: 'Toggle Bold formatting on one cell (Data!A2)',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/charts/chart1.xml',
      'xl/drawings/drawing1.xml',
      'xl/media/image1.png',
      'xl/pivotTables/pivotTable1.xml',
      'xl/comments1.xml',
      'xl/threadedComments/threadedComment1.xml',
      'xl/workbook.xml',
    ],
    expectedPartPattern: /^xl\/(worksheets\/sheet1|styles)\.xml$/,
    async perform(session) {
      await selectSheetAndRange(session.page, 'Data', 'A2')
      await session.runShellCommand('bold')
      await session.page.waitForTimeout(300)
    },
  },
  {
    id: 'row',
    description: 'Insert one row before row 3 on Summary',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/charts/chart1.xml',
      'xl/media/image1.png',
      'xl/pivotTables/pivotTable1.xml',
      'xl/comments1.xml',
      'xl/threadedComments/threadedComment1.xml',
    ],
    expectedPartPattern: /^xl\/worksheets\/sheet2\.xml$/,
    async perform(session) {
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
  },
  {
    id: 'chart',
    description: 'Update chart title on Summary Chart 1',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/media/image1.png',
      'xl/pivotTables/pivotTable1.xml',
      'xl/comments1.xml',
      'xl/threadedComments/threadedComment1.xml',
      'xl/workbook.xml',
    ],
    expectedPartPattern: /^xl\/charts\/chart1\.xml$/,
    async perform(session) {
      await selectSheetAndRange(session.page, 'Summary', 'A1')
      await session.page.waitForTimeout(250)
      const chart = session.page.locator('.chart-svg, .xlsx-chart').first()
      await chart.click({ position: { x: 10, y: 10 } })
      await session.page.waitForTimeout(200)
      await session.runShellCommand('chart-title:Surgical Chart Title')
      await session.page.waitForTimeout(250)
      await selectSheetAndRange(session.page, 'Data', 'A1')
    },
  },
  {
    id: 'pivot',
    description: 'Edit PivotTable layout on Pivot sheet',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/worksheets/sheet4.xml',
      'xl/charts/chart1.xml',
      'xl/drawings/drawing1.xml',
      'xl/media/image1.png',
      'xl/comments1.xml',
      'xl/threadedComments/threadedComment1.xml',
    ],
    expectedPartPattern: /^xl\/(pivotTables\/pivotTable1|worksheets\/sheet3)\.xml$/,
    async perform(session) {
      await selectSheetAndRange(session.page, 'Pivot', 'A2')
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
  },
  {
    id: 'comment',
    description: 'Resolve threaded comment on Data!C2',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/charts/chart1.xml',
      'xl/drawings/drawing1.xml',
      'xl/media/image1.png',
      'xl/pivotTables/pivotTable1.xml',
      'xl/workbook.xml',
    ],
    expectedPartPattern: /^xl\/(threadedComments\/threadedComment1|comments1)\.xml$/,
    async perform(session) {
      await selectSheetAndRange(session.page, 'Data', 'C2')
      await session.runShellCommand('comment-resolve')
      await session.page.waitForTimeout(300)
    },
  },
  {
    id: 'name',
    description: 'Add defined name ParityName via Name Manager',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/charts/chart1.xml',
      'xl/drawings/drawing1.xml',
      'xl/media/image1.png',
      'xl/pivotTables/pivotTable1.xml',
      'xl/comments1.xml',
      'xl/threadedComments/threadedComment1.xml',
    ],
    expectedPartPattern: /^xl\/workbook\.xml$/,
    async perform(session) {
      await selectSheetAndRange(session.page, 'Data', 'B2')
      await session.runShellCommand('name-manager-open')
      await useOpenSheetsDialog({
        page: session.page,
        kind: 'name-manager',
        isBrowser: session.side === 'browser',
      })
      await session.page.waitForTimeout(300)
    },
  },
  {
    id: 'picture',
    description: 'Edit picture alt text on Summary Picture 1',
    mustStayUntouched: [
      'customXml/item1.xml',
      'xl/theme/theme1.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet3.xml',
      'xl/worksheets/sheet4.xml',
      'xl/charts/chart1.xml',
      'xl/media/image1.png',
      'xl/pivotTables/pivotTable1.xml',
      'xl/comments1.xml',
      'xl/threadedComments/threadedComment1.xml',
      'xl/workbook.xml',
    ],
    expectedPartPattern: /^xl\/drawings\/drawing1\.xml$/,
    async perform(session) {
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
  },
]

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

      const desktopChangedParts = differentParts(originalBytes, desktopSaved).map((d) => d.part)
      const browserChangedParts = differentParts(originalBytes, browserSaved).map((d) => d.part)
      const desktopVsBrowser = differentParts(desktopSaved, browserSaved).map(
        (d) => `${d.part} (${d.at})`,
      )

      const violatedDesktop = item.mustStayUntouched.filter((p) => desktopChangedParts.includes(p))
      const violatedBrowser = item.mustStayUntouched.filter((p) => browserChangedParts.includes(p))
      const untouchedPartsVerified = item.mustStayUntouched.filter(
        (p) => !desktopChangedParts.includes(p) && !browserChangedParts.includes(p),
      )

      const reasons: string[] = []
      if (!desktopChangedParts.some((p) => item.expectedPartPattern.test(p))) {
        reasons.push(
          `desktop did not modify expected part (changed=[${desktopChangedParts.join(',')}])`,
        )
      }
      if (!browserChangedParts.some((p) => item.expectedPartPattern.test(p))) {
        reasons.push(
          `browser did not modify expected part (changed=[${browserChangedParts.join(',')}])`,
        )
      }
      if (violatedDesktop.length > 0) {
        reasons.push(`desktop unexpectedly modified: ${violatedDesktop.join(', ')}`)
      }
      if (violatedBrowser.length > 0) {
        reasons.push(`browser unexpectedly modified: ${violatedBrowser.join(', ')}`)
      }
      if (desktopVsBrowser.length > 0) {
        reasons.push(
          `desktop vs browser saved parts differ: ${desktopVsBrowser.slice(0, 3).join('; ')}`,
        )
      }

      const verdict = reasons.length === 0 ? 'same' : 'different'
      results.push({
        id: item.id,
        description: item.description,
        verdict,
        desktopChangedParts,
        browserChangedParts,
        untouchedPartsVerified,
        desktopVsBrowserDiffs: desktopVsBrowser,
        reason:
          verdict === 'same'
            ? `only [${browserChangedParts.join(', ')}] changed; ${untouchedPartsVerified.length} unrelated parts byte-identical`
            : reasons.join('; '),
      })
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
