import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { SHEETS_EXTRA_CONTROLS } from './compare/commands/sheets/extras.ts'
import { createSheetsFixtures } from './compare/commands/sheets/fixtures.ts'
import {
  allCanonicalExcelCommands,
  extractGenOfficeExcelInventory,
} from './compare/commands/sheets/inventory.ts'
import {
  diffSheetsUi,
  judgeSheetsRow,
  sanitizeSheetsText,
  summarizeWorkbookDiff,
} from './compare/commands/sheets/judge.ts'
import { renderSheetsMarkdown } from './compare/commands/sheets/report.ts'
import { validateSheetsCommandSpecs } from './compare/commands/sheets/specs.ts'
import {
  evaluateSurgicalSave,
  SURGICAL_VERIFICATION_SPECS,
} from './compare/commands/sheets/surgical.ts'
import type {
  SheetsParityReport,
  SheetsSideObservation,
  SheetsStateSnapshot,
} from './compare/commands/sheets/types.ts'

const emptyObs = (
  side: 'desktop' | 'browser',
  overrides: Partial<SheetsSideObservation> = {},
): SheetsSideObservation => ({
  side,
  dialog: {
    opened: false,
    kind: 'none',
    title: '',
    buttons: [],
    usedAction: '',
    closedAfterUse: true,
  },
  messages: [],
  docChanged: false,
  docDiffSummary: 'unchanged',
  uiDiff: {},
  sideEffects: [],
  errors: [],
  durationMs: 10,
  ...overrides,
})

describe('Excel command parity harness', () => {
  it('covers every extracted GenOffice Excel command with zero missing or duplicate entries', () => {
    const inv = extractGenOfficeExcelInventory()
    for (const [bucket, items] of Object.entries(inv)) {
      expect(items.length, `inventory bucket ${bucket} must be non-empty`).toBeGreaterThan(0)
    }
    expect(inv.shortcutCommands).toContain('genoffice.command.move-selection-excel-jump')
    expect(inv.shortcutCommands).toContain('genoffice.command.expand-selection-excel-jump')
    const specs = validateSheetsCommandSpecs()
    const canonical = allCanonicalExcelCommands()
    expect(specs.length).toBeGreaterThanOrEqual(canonical.length)
    expect(specs.length).toBeGreaterThanOrEqual(250)
  })

  it('covers extra UI controls across QAT, ribbon, context menus, status bar, side panes, and app menu', () => {
    const surfaces = new Set(SHEETS_EXTRA_CONTROLS.map((c) => c.surface))
    expect([...surfaces].sort()).toEqual([
      'app-menu',
      'context-menu',
      'qat',
      'ribbon',
      'side-pane',
      'status-bar',
    ])
    const ids = SHEETS_EXTRA_CONTROLS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('requires every expectedAbsent entry to declare a #28 Out of scope bucket', () => {
    for (const spec of validateSheetsCommandSpecs()) {
      if (spec.expectedAbsent) {
        expect(spec.outOfScope, `${spec.id} must cite #28 out-of-scope reason`).toBeDefined()
      }
    }
    for (const extra of SHEETS_EXTRA_CONTROLS) {
      if (extra.expectedAbsent) {
        expect(extra.outOfScope, `${extra.id} must cite #28 out-of-scope reason`).toBeDefined()
      }
    }
  })

  it('rejects vacuous no-op matches so untested commands cannot be marked same', () => {
    const row = judgeSheetsRow(
      { id: 'bold', surface: 'command', category: 'Font', label: 'bold', spec: {} },
      emptyObs('desktop'),
      emptyObs('browser'),
    )
    expect(row.verdict).toBe('different')
    expect(row.reason).toContain('vacuous no-op')
  })

  it('rejects cancelled dialogs and saved-part mismatches', () => {
    const cancelled = judgeSheetsRow(
      {
        id: 'format-cells',
        surface: 'command',
        category: 'Format',
        label: 'format-cells',
        spec: {},
      },
      emptyObs('desktop', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Format Cells',
          buttons: ['Cancel', 'OK'],
          usedAction: 'missing OK',
          closedAfterUse: true,
          cancelled: true,
        },
      }),
      emptyObs('browser', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Format Cells',
          buttons: ['Cancel', 'OK'],
          usedAction: 'missing OK',
          closedAfterUse: true,
          cancelled: true,
        },
      }),
    )
    expect(cancelled.verdict).toBe('different')
    expect(cancelled.reason).toContain('cancelled')

    const savedDiff = judgeSheetsRow(
      { id: 'menu:save', surface: 'command', category: 'File', label: 'menu:save', spec: {} },
      emptyObs('desktop', {
        docChanged: true,
        docDiffSummary: 'workbook model changed (+5 chars)',
        normalizedDocAfter: { ok: 1 },
        savedPartsDiff: ['xl/worksheets/sheet1.xml: byte 12'],
      }),
      emptyObs('browser', {
        docChanged: true,
        docDiffSummary: 'workbook model changed (+5 chars)',
        normalizedDocAfter: { ok: 1 },
      }),
    )
    expect(savedDiff.verdict).toBe('different')
    expect(savedDiff.reason).toContain('saved .xlsx parts differ')

    const actionMismatch = judgeSheetsRow(
      { id: 'goto-open', surface: 'command', category: 'Nav', label: 'goto-open', spec: {} },
      emptyObs('desktop', {
        docChanged: true,
        docDiffSummary: 'workbook model changed (+1 chars)',
        normalizedDocAfter: { ok: 1 },
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Go To',
          buttons: ['OK'],
          usedAction: 'entered D4 & clicked OK',
          closedAfterUse: true,
        },
      }),
      emptyObs('browser', {
        docChanged: true,
        docDiffSummary: 'workbook model changed (+1 chars)',
        normalizedDocAfter: { ok: 1 },
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Go To',
          buttons: ['OK'],
          usedAction: 'clicked Close',
          closedAfterUse: true,
        },
      }),
    )
    expect(actionMismatch.verdict).toBe('different')
    expect(actionMismatch.reason).toContain('dialog action')

    const unclosedModal = judgeSheetsRow(
      { id: 'pivot-open', surface: 'command', category: 'Insert', label: 'pivot-open', spec: {} },
      emptyObs('desktop', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Create PivotTable',
          buttons: ['Create'],
          usedAction: 'clicked Create',
          closedAfterUse: false,
        },
      }),
      emptyObs('browser', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Create PivotTable',
          buttons: ['Create'],
          usedAction: 'clicked Create',
          closedAfterUse: false,
        },
      }),
    )
    expect(unclosedModal.verdict).toBe('different')
    expect(unclosedModal.reason).toContain('remained open')

    const rejectionOnly = judgeSheetsRow(
      { id: 'flash-fill', surface: 'command', category: 'Data', label: 'flash-fill', spec: {} },
      emptyObs('desktop', { messages: ['Fill in 1-2 examples next to the source column first.'] }),
      emptyObs('browser', { messages: ['Fill in 1-2 examples next to the source column first.'] }),
    )
    expect(rejectionOnly.verdict).toBe('different')
    expect(rejectionOnly.reason).toContain('precondition rejection')
  })

  it('rejects unexpected modified ZIP parts and missing edit content in surgical save checks', () => {
    expect(SURGICAL_VERIFICATION_SPECS).toHaveLength(9)
    const valueSpec = SURGICAL_VERIFICATION_SPECS.find((s) => s.id === 'value')!
    const baseZip = zipSync(
      {
        'xl/worksheets/sheet1.xml': strToU8('<worksheet><c r="A15"><v>Beta</v></c></worksheet>'),
        'xl/tables/table1.xml': strToU8('<table name="SalesTable"/>'),
        'xl/styles.xml': strToU8('<styleSheet/>'),
      },
      { level: 0 },
    )
    const cleanEdit = zipSync(
      {
        'xl/worksheets/sheet1.xml': strToU8(
          '<worksheet><c r="A15"><v>BetaUpdated</v></c></worksheet>',
        ),
        'xl/tables/table1.xml': strToU8('<table name="SalesTable"/>'),
        'xl/styles.xml': strToU8('<styleSheet/>'),
      },
      { level: 0 },
    )
    const cleanRes = evaluateSurgicalSave(valueSpec, baseZip, cleanEdit, cleanEdit)
    expect(cleanRes.verdict).toBe('same')
    expect(cleanRes.untouchedPartsVerified).toEqual(['xl/styles.xml', 'xl/tables/table1.xml'])

    const strayTableEdit = zipSync(
      {
        'xl/worksheets/sheet1.xml': strToU8(
          '<worksheet><c r="A15"><v>BetaUpdated</v></c></worksheet>',
        ),
        'xl/tables/table1.xml': strToU8('<table name="Corrupted"/>'),
        'xl/styles.xml': strToU8('<styleSheet/>'),
      },
      { level: 0 },
    )
    const strayRes = evaluateSurgicalSave(valueSpec, baseZip, cleanEdit, strayTableEdit)
    expect(strayRes.verdict).toBe('different')
    expect(strayRes.reason).toContain('xl/tables/table1.xml')

    const missingContent = zipSync(
      {
        'xl/worksheets/sheet1.xml': strToU8('<worksheet><c r="A15"><v>Other</v></c></worksheet>'),
        'xl/tables/table1.xml': strToU8('<table name="SalesTable"/>'),
        'xl/styles.xml': strToU8('<styleSheet/>'),
      },
      { level: 0 },
    )
    const missingRes = evaluateSurgicalSave(valueSpec, baseZip, missingContent, missingContent)
    expect(missingRes.verdict).toBe('different')
    expect(missingRes.reason).toContain('missing expected edit')
  })

  it('flags expectedAbsent controls that still appear in browser', () => {
    const row = judgeSheetsRow(
      {
        id: 'qat:name-with-ai',
        surface: 'qat',
        category: 'qat',
        label: 'Name with AI',
        spec: {
          expectedAbsent: true,
          outOfScope: { bucket: 'built-in-ai', summary: 'AI disabled' },
        },
      },
      emptyObs('desktop', { controlPresent: true }),
      emptyObs('browser', { controlPresent: true }),
    )
    expect(row.verdict).toBe('different')
    expect(row.reason).toContain('expected absent')
  })

  it('diffs workbook snapshots and UI fields accurately', () => {
    const before = { activeSheet: 'Data', sheets: [{ name: 'Data', cells: { A1: { v: 1 } } }] }
    const after = { activeSheet: 'Data', sheets: [{ name: 'Data', cells: { A1: { v: 2 } } }] }
    const diff = summarizeWorkbookDiff(before, after)
    expect(diff.changed).toBe(true)

    const base: SheetsStateSnapshot = {
      hasWorkbook: true,
      canSave: false,
      workbookModel: null,
      activeCell: 'A1',
      selectionRange: 'A1',
      activeTab: 'Home',
      visibleTabs: ['Home', 'Insert'],
      ribbonCollapsed: false,
      zoomText: '100%',
      cellMode: 'Ready',
      statusMessage: '',
      statusStats: '',
      showingFormulas: false,
      formulaBarHidden: false,
      formulaBarHeight: 28,
      formatPainterActive: false,
      pageLayoutView: false,
      pageBreakPreview: false,
      splitActive: false,
      showRuler: false,
      crossHighlight: false,
      spellcheckOn: true,
      openPanes: [],
      chartCount: 0,
      imageCount: 0,
      shapeCount: 0,
      slicerCount: 0,
      timelineCount: 0,
      traceArrowCount: 0,
      noteMarkerCount: 0,
      notePopupCount: 0,
      hasDropdown: false,
      scrollPos: { top: 0, left: 0 },
      commentMarkerCount: 0,
      commentThreadCount: 0,
      modalTitle: null,
      modalButtons: [],
      hasContextMenu: false,
      activeControls: [],
      toastMessages: [],
    }
    const ui = diffSheetsUi(base, { ...base, showingFormulas: true, zoomText: '125%' })
    expect(Object.keys(ui).sort()).toEqual(['showingFormulas', 'zoomText'])
  })

  it('generates rich xlsx fixtures with all 9 artifact types and renders Markdown tables', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sheets-parity-fixtures-'))
    try {
      const f = createSheetsFixtures(dir)
      const parts = Object.keys(unzipSync(readFileSync(f.surgicalXlsx)))
      expect(parts).toContain('xl/worksheets/sheet1.xml')
      expect(parts).toContain('xl/charts/chart1.xml')
      expect(parts).toContain('xl/pivotTables/pivotTable1.xml')
      expect(parts).toContain('xl/comments1.xml')
      expect(parts).toContain('xl/threadedComments/threadedComment1.xml')
      expect(parts).toContain('xl/media/image1.png')
      expect(parts).toContain('xl/tables/table1.xml')
      expect(parts).toContain('customXml/item1.xml')
      expect(readFileSync(f.importCsv, 'utf8')).toContain('Seoul,9500000')
      expect(readFileSync(f.samplePng).subarray(1, 4).toString()).toBe('PNG')

      const row = judgeSheetsRow(
        { id: 'bold', surface: 'command', category: 'Font', label: 'bold', spec: {} },
        emptyObs('desktop', {
          docChanged: true,
          docDiffSummary: 'workbook model changed (+12 chars)',
          normalizedDocAfter: { bl: 1 },
        }),
        emptyObs('browser', {
          docChanged: true,
          docDiffSummary: 'workbook model changed (+12 chars)',
          normalizedDocAfter: { bl: 1 },
        }),
      )
      const report: SheetsParityReport = {
        generatedAt: '2026-12-27T00:00:00.000Z',
        genofficeCommit: '048c683ee3e4a91f4ebf571407eec458d5100c11',
        desktopVersion: 'Electron',
        browserVersion: 'Chromium',
        totalCommands: 1,
        totalExtras: 0,
        counts: { same: 1, different: 0, absent: 0 },
        surgical: [
          {
            id: 'value',
            description: 'Change one cell value',
            verdict: 'same',
            desktopChangedParts: ['xl/worksheets/sheet1.xml'],
            browserChangedParts: ['xl/worksheets/sheet1.xml'],
            untouchedPartsVerified: ['customXml/item1.xml'],
            desktopVsBrowserDiffs: [],
            reason: 'only [xl/worksheets/sheet1.xml] changed',
          },
        ],
        rows: [row],
      }
      const md = renderSheetsMarkdown(report)
      expect(md).toContain('npm run compare:commands:sheets')
      expect(md).toContain('Surgical Single-Edit Save Verification')
      expect(md).toContain('`bold`')
      expect(md).toContain('**same**')

      expect(
        sanitizeSheetsText('Saved /var/folders/ab/cd/T/reset-3-main.xlsx AutoSaved (9:30:41 PM)'),
      ).toBe('Saved <FILE>.xlsx AutoSaved (<TIME>)')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
