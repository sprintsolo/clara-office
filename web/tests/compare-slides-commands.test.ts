import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { SLIDES_EXTRA_CONTROLS } from './compare/commands/slides/extras.ts'
import { createSlidesFixtures } from './compare/commands/slides/fixtures.ts'
import {
  allCanonicalSlidesCommands,
  extractGenOfficeSlidesInventory,
} from './compare/commands/slides/inventory.ts'
import {
  diffSlidesUi,
  judgeSlidesRow,
  sanitizeSlidesText,
  summarizeDeckDiff,
} from './compare/commands/slides/judge.ts'
import { renderSlidesMarkdown } from './compare/commands/slides/report.ts'
import { validateSlidesCommandSpecs } from './compare/commands/slides/specs.ts'
import {
  evaluateSlidesSurgicalSave,
  SLIDES_SURGICAL_SPECS,
} from './compare/commands/slides/surgical.ts'
import type {
  SlidesParityReport,
  SlidesSideObservation,
  SlidesStateSnapshot,
} from './compare/commands/slides/types.ts'

const emptyObs = (
  side: 'desktop' | 'browser',
  overrides: Partial<SlidesSideObservation> = {},
): SlidesSideObservation => ({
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

describe('PowerPoint command parity harness', () => {
  it('covers every extracted GenOffice PowerPoint command with zero missing or duplicate entries', () => {
    const inv = extractGenOfficeSlidesInventory()
    for (const [bucket, items] of Object.entries(inv)) {
      expect(items.length, `inventory bucket ${bucket} must be non-empty`).toBeGreaterThan(0)
    }
    expect(inv.commands).toEqual(inv.handlerCommands)
    expect(inv.commands.length).toBeGreaterThanOrEqual(170)
    expect(inv.menuSlots).toContain('slot:settings')
    expect(inv.menuRoles).toContain('role:selectAll')

    const specs = validateSlidesCommandSpecs()
    const canonical = allCanonicalSlidesCommands()
    expect(specs.length).toBeGreaterThanOrEqual(canonical.length)
    expect(specs.length).toBeGreaterThanOrEqual(190)
  })

  it('covers extra UI controls across QAT, ribbon, context menus, status bar, side panes, and app menu', () => {
    const surfaces = new Set(SLIDES_EXTRA_CONTROLS.map((c) => c.surface))
    expect([...surfaces].sort()).toEqual([
      'app-menu',
      'context-menu',
      'qat',
      'ribbon',
      'side-pane',
      'status-bar',
    ])
    const ids = SLIDES_EXTRA_CONTROLS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('requires every expectedAbsent entry to declare a #28 Out of scope bucket', () => {
    const specs = validateSlidesCommandSpecs()
    for (const spec of specs) {
      if (spec.expectedAbsent) {
        expect(spec.outOfScope, `${spec.id} must cite #28 out-of-scope reason`).toBeDefined()
      }
    }
    for (const extra of SLIDES_EXTRA_CONTROLS) {
      if (extra.expectedAbsent) {
        expect(extra.outOfScope, `${extra.id} must cite #28 out-of-scope reason`).toBeDefined()
      }
    }
    expect(specs.find((s) => s.id === 'export-pdf')?.outOfScope?.bucket).toBe('browser-cannot')
    expect(SLIDES_EXTRA_CONTROLS.find((e) => e.id === 'qat:autosave')?.outOfScope?.bucket).toBe(
      'browser-cannot',
    )
    expect(
      SLIDES_EXTRA_CONTROLS.find((e) => e.id === 'app-menu:settings')?.outOfScope?.bucket,
    ).toBe('browser-cannot')
    expect(SLIDES_EXTRA_CONTROLS.find((e) => e.id === 'ctx:ai-translate')?.outOfScope?.bucket).toBe(
      'built-in-ai',
    )
    expect(SLIDES_EXTRA_CONTROLS.some((e) => e.id === 'ctx:path-point')).toBe(true)
    expect(SLIDES_EXTRA_CONTROLS.some((e) => e.id === 'ctx:slide-show')).toBe(true)
  })

  it('rejects vacuous no-op, cancelled dialogs, usedAction mismatches, unclosed modals, rejection toasts, and saved-part diffs', () => {
    const noop = judgeSlidesRow(
      {
        id: 'rotate-right',
        surface: 'command',
        category: 'Arrange',
        label: 'rotate-right',
        spec: {},
      },
      emptyObs('desktop'),
      emptyObs('browser'),
    )
    expect(noop.verdict).toBe('different')
    expect(noop.reason).toContain('vacuous no-op')

    const cancelled = judgeSlidesRow(
      { id: 'page-setup', surface: 'command', category: 'File', label: 'page-setup', spec: {} },
      emptyObs('desktop', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Custom Slide Size',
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
          title: 'Custom Slide Size',
          buttons: ['Cancel', 'OK'],
          usedAction: 'missing OK',
          closedAfterUse: true,
          cancelled: true,
        },
      }),
    )
    expect(cancelled.verdict).toBe('different')
    expect(cancelled.reason).toContain('cancelled')

    const actionMismatch = judgeSlidesRow(
      { id: 'font-dialog', surface: 'command', category: 'Format', label: 'font-dialog', spec: {} },
      emptyObs('desktop', {
        docChanged: true,
        docDiffSummary: 'deck model changed (+5 chars)',
        normalizedDocAfter: { ok: 1 },
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Font',
          buttons: ['OK'],
          usedAction: 'toggled font effect & clicked OK',
          closedAfterUse: true,
        },
      }),
      emptyObs('browser', {
        docChanged: true,
        docDiffSummary: 'deck model changed (+5 chars)',
        normalizedDocAfter: { ok: 1 },
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Font',
          buttons: ['OK'],
          usedAction: 'clicked Close',
          closedAfterUse: true,
        },
      }),
    )
    expect(actionMismatch.verdict).toBe('different')
    expect(actionMismatch.reason).toContain('dialog action')

    const unclosedModal = judgeSlidesRow(
      {
        id: 'insert-table',
        surface: 'command',
        category: 'Insert',
        label: 'insert-table',
        spec: {},
      },
      emptyObs('desktop', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Insert Table',
          buttons: ['Insert'],
          usedAction: 'set 2x3 & clicked Insert',
          closedAfterUse: false,
        },
      }),
      emptyObs('browser', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Insert Table',
          buttons: ['Insert'],
          usedAction: 'set 2x3 & clicked Insert',
          closedAfterUse: false,
        },
      }),
    )
    expect(unclosedModal.verdict).toBe('different')
    expect(unclosedModal.reason).toContain('remained open')

    const rejectionOnly = judgeSlidesRow(
      {
        id: 'ribbon:contextual-picture-format-compress',
        surface: 'ribbon',
        category: 'ribbon',
        label: 'Compress Pictures',
        spec: {},
      },
      emptyObs('desktop', { controlPresent: true, messages: ['No picture needed compressing'] }),
      emptyObs('browser', { controlPresent: true, messages: ['No picture needed compressing'] }),
    )
    expect(rejectionOnly.verdict).toBe('different')
    expect(rejectionOnly.reason).toContain('precondition rejection')

    const savedDiff = judgeSlidesRow(
      { id: 'save', surface: 'command', category: 'File', label: 'save', spec: {} },
      emptyObs('desktop', {
        docChanged: true,
        docDiffSummary: 'deck model changed (+4 chars)',
        normalizedDocAfter: { ok: 1 },
        savedPartsDiff: ['ppt/slides/slide1.xml: byte 42'],
      }),
      emptyObs('browser', {
        docChanged: true,
        docDiffSummary: 'deck model changed (+4 chars)',
        normalizedDocAfter: { ok: 1 },
      }),
    )
    expect(savedDiff.verdict).toBe('different')
    expect(savedDiff.reason).toContain('saved .pptx parts differ')

    const tabOnlyExtra = judgeSlidesRow(
      {
        id: 'ribbon:contextual-shape-format',
        surface: 'ribbon',
        category: 'ribbon',
        label: 'Shape Format tab',
        spec: {},
      },
      emptyObs('desktop', {
        controlPresent: true,
        uiDiff: { activeTab: { before: 'Home', after: 'Shape Format' } },
      }),
      emptyObs('browser', {
        controlPresent: true,
        uiDiff: { activeTab: { before: 'Home', after: 'Shape Format' } },
      }),
    )
    expect(tabOnlyExtra.verdict).toBe('different')
    expect(tabOnlyExtra.reason).toContain('vacuous no-op')

    const missingControl = judgeSlidesRow(
      {
        id: 'ribbon:home-font-bold-color',
        surface: 'ribbon',
        category: 'ribbon',
        label: 'Home font controls',
        spec: {},
      },
      emptyObs('desktop', { controlPresent: false }),
      emptyObs('browser', { controlPresent: false }),
    )
    expect(missingControl.verdict).toBe('different')
    expect(missingControl.reason).toContain('UI control not found')
  })

  it('flags expectedAbsent controls that still appear in browser', () => {
    const row = judgeSlidesRow(
      {
        id: 'qat:autosave',
        surface: 'qat',
        category: 'qat',
        label: 'QAT AutoSave toggle',
        spec: {
          expectedAbsent: true,
          outOfScope: { bucket: 'browser-cannot', summary: 'AutoSave is a download' },
        },
      },
      emptyObs('desktop', { controlPresent: true }),
      emptyObs('browser', { controlPresent: true }),
    )
    expect(row.verdict).toBe('different')
    expect(row.reason).toContain('expected absent')
  })

  it('enforces strict full-ZIP allowlist and XML content checks across all 10 surgical edit types', () => {
    expect(SLIDES_SURGICAL_SPECS.map((s) => s.id)).toEqual([
      'text',
      'shape',
      'picture',
      'table',
      'chart',
      'animation',
      'transition',
      'notes',
      'layout',
      'master',
    ])

    const textSpec = SLIDES_SURGICAL_SPECS.find((s) => s.id === 'text')!
    const baseZip = zipSync(
      {
        'ppt/slides/slide1.xml': strToU8('<p:sld><a:t>Old Title</a:t></p:sld>'),
        'ppt/slides/slide2.xml': strToU8('<p:sld><a:t>Keep Me</a:t></p:sld>'),
        'customXml/item1.xml': strToU8('<claraSentinel version="1">keep-untouched</claraSentinel>'),
      },
      { level: 0 },
    )
    const cleanEdit = zipSync(
      {
        'ppt/slides/slide1.xml': strToU8('<p:sld><a:t>Surgical Title Updated</a:t></p:sld>'),
        'ppt/slides/slide2.xml': strToU8('<p:sld><a:t>Keep Me</a:t></p:sld>'),
        'customXml/item1.xml': strToU8('<claraSentinel version="1">keep-untouched</claraSentinel>'),
      },
      { level: 0 },
    )
    const cleanRes = evaluateSlidesSurgicalSave(textSpec, baseZip, cleanEdit, cleanEdit)
    expect(cleanRes.verdict).toBe('same')
    expect(cleanRes.untouchedPartsVerified).toEqual([
      'customXml/item1.xml',
      'ppt/slides/slide2.xml',
    ])

    const straySentinelEdit = zipSync(
      {
        'ppt/slides/slide1.xml': strToU8('<p:sld><a:t>Surgical Title Updated</a:t></p:sld>'),
        'ppt/slides/slide2.xml': strToU8('<p:sld><a:t>Keep Me</a:t></p:sld>'),
        'customXml/item1.xml': strToU8('<claraSentinel version="1">corrupted</claraSentinel>'),
      },
      { level: 0 },
    )
    const strayRes = evaluateSlidesSurgicalSave(textSpec, baseZip, cleanEdit, straySentinelEdit)
    expect(strayRes.verdict).toBe('different')
    expect(strayRes.reason).toContain('customXml/item1.xml')

    const missingXml = zipSync(
      {
        'ppt/slides/slide1.xml': strToU8('<p:sld><a:t>Something Else</a:t></p:sld>'),
        'ppt/slides/slide2.xml': strToU8('<p:sld><a:t>Keep Me</a:t></p:sld>'),
        'customXml/item1.xml': strToU8('<claraSentinel version="1">keep-untouched</claraSentinel>'),
      },
      { level: 0 },
    )
    const missingRes = evaluateSlidesSurgicalSave(textSpec, baseZip, missingXml, missingXml)
    expect(missingRes.verdict).toBe('different')
    expect(missingRes.reason).toContain('missing expected edit')

    const layoutSpec = SLIDES_SURGICAL_SPECS.find((s) => s.id === 'layout')!
    const layoutBase = zipSync(
      {
        'ppt/slides/_rels/slide1.xml.rels': strToU8(
          '<Relationship Target="../slideLayouts/slideLayout1.xml"/>',
        ),
        'ppt/slides/slide1.xml': strToU8('<p:sld/>'),
        'customXml/item1.xml': strToU8('<claraSentinel/>'),
      },
      { level: 0 },
    )
    const layoutEdit = zipSync(
      {
        'ppt/slides/_rels/slide1.xml.rels': strToU8(
          '<Relationship Target="../slideLayouts/slideLayout2.xml"/>',
        ),
        'ppt/slides/slide1.xml': strToU8('<p:sld/>'),
        'customXml/item1.xml': strToU8('<claraSentinel/>'),
      },
      { level: 0 },
    )
    const layoutRes = evaluateSlidesSurgicalSave(layoutSpec, layoutBase, layoutEdit, layoutEdit)
    expect(layoutRes.verdict).toBe('same')
    expect(layoutRes.untouchedPartsVerified).toEqual([
      'customXml/item1.xml',
      'ppt/slides/slide1.xml',
    ])
  })

  it('diffs deck snapshots and UI fields accurately', () => {
    const before = { slideCount: 3, slides: [{ index: 0, hidden: false }] }
    const after = { slideCount: 3, slides: [{ index: 0, hidden: true }] }
    expect(summarizeDeckDiff(before, after).changed).toBe(true)

    const base: SlidesStateSnapshot = {
      dirty: false,
      deckModel: null,
      currentSlide: 0,
      selectedTypes: [],
      activeTab: 'Home',
      visibleTabs: ['Home', 'Insert'],
      ribbonCollapsed: false,
      viewMode: 'normal',
      masterOpen: false,
      slideShowOpen: false,
      presenterOpen: false,
      reorderOpen: false,
      cropActive: false,
      inkTool: 'select',
      inkHidden: false,
      showRuler: false,
      showGrid: false,
      showGuides: false,
      smartGuides: true,
      snapToGrid: true,
      guideCount: 0,
      guideColors: [],
      visibleThumbCount: 3,
      tableMergeEnabled: false,
      tableGridlines: false,
      autoCorrectPrefs: '',
      notesOpen: false,
      zoomText: '100%',
      statusSlideText: 'Slide 1 of 3',
      statusMessage: '',
      openPanes: [],
      hasFindBar: false,
      textEditing: false,
      toastMessages: [],
    }
    const ui = diffSlidesUi(base, { ...base, viewMode: 'sorter', notesOpen: true })
    expect(Object.keys(ui).sort()).toEqual(['notesOpen', 'viewMode'])
  })

  it('generates rich pptx fixtures with all required OOXML parts and renders Markdown reports cleanly', () => {
    const dir = mkdtempSync(join(tmpdir(), 'slides-parity-fixtures-'))
    try {
      const f = createSlidesFixtures(dir)
      const surgicalUnzipped = unzipSync(readFileSync(f.surgicalPptx))
      const parts = Object.keys(surgicalUnzipped)
      expect(parts).toContain('ppt/slides/slide1.xml')
      expect(parts).toContain('ppt/slides/slide2.xml')
      expect(parts).toContain('ppt/slides/slide3.xml')
      expect(parts).toContain('ppt/charts/chart1.xml')
      expect(parts).toContain('ppt/media/image1.png')
      expect(parts).toContain('ppt/notesSlides/notesSlide1.xml')
      expect(parts).toContain('ppt/notesMasters/notesMaster1.xml')
      expect(parts).toContain('ppt/slideMasters/slideMaster1.xml')
      expect(parts).toContain('ppt/slideLayouts/slideLayout1.xml')
      expect(parts).toContain('customXml/item1.xml')
      for (const spec of SLIDES_SURGICAL_SPECS) {
        for (const check of spec.expectedContent) {
          const raw = surgicalUnzipped[check.part]
          const xml = raw ? Buffer.from(raw).toString('utf8') : ''
          expect(
            check.pattern.test(xml),
            `surgical:${spec.id} expectedContent "${check.label}" must not already match unmodified surgical.pptx`,
          ).toBe(false)
        }
      }
      expect(readFileSync(f.samplePng).subarray(1, 4).toString()).toBe('PNG')
      expect(readFileSync(f.sampleWav).subarray(0, 4).toString()).toBe('RIFF')
      expect(readFileSync(f.sampleGlb).subarray(0, 4).toString()).toBe('glTF')

      const row = judgeSlidesRow(
        {
          id: 'rotate-right',
          surface: 'command',
          category: 'Arrange',
          label: 'rotate-right',
          spec: {},
        },
        emptyObs('desktop', {
          docChanged: true,
          docDiffSummary: 'deck model changed (+2 chars)',
          normalizedDocAfter: { rot: 90 },
        }),
        emptyObs('browser', {
          docChanged: true,
          docDiffSummary: 'deck model changed (+2 chars)',
          normalizedDocAfter: { rot: 90 },
        }),
      )
      const report: SlidesParityReport = {
        generatedAt: '2026-12-27T00:00:00.000Z',
        genofficeCommit: '048c683ee3e4a91f4ebf571407eec458d5100c11',
        desktopVersion: 'Electron',
        browserVersion: 'Chromium',
        totalCommands: 1,
        totalExtras: 0,
        counts: { same: 1, different: 0, absent: 0 },
        surgical: [
          {
            id: 'text',
            description: 'Edit slide 1 title text',
            verdict: 'same',
            desktopChangedParts: ['ppt/slides/slide1.xml'],
            browserChangedParts: ['ppt/slides/slide1.xml'],
            untouchedPartsVerified: ['customXml/item1.xml'],
            desktopVsBrowserDiffs: [],
            reason: 'only [ppt/slides/slide1.xml] changed',
          },
        ],
        rows: [row],
      }
      const md = renderSlidesMarkdown(report)
      expect(md).toContain('npm run compare:commands:slides')
      expect(md).toContain('Surgical Single-Edit Save Verification (10 Edit Types)')
      expect(md).toContain('`rotate-right`')
      expect(md).toContain('**same**')

      expect(
        sanitizeSlidesText(
          'Saved /var/folders/ab/cd/T/reset-3-main.pptx AutoSaved (9:30:41 PM) Compressed 1 pictures (501 KB smaller)',
        ),
      ).toBe('Saved <FILE>.pptx AutoSaved (<TIME>) Compressed 1 pictures (<SIZE> smaller)')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
