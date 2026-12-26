import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../../apps/docs/src/shared/commands'
import { EXTRA_CONTROLS } from './compare/commands/extras.ts'
import { createFixtures } from './compare/commands/fixtures.ts'
import {
  diffUi,
  judgeRow,
  normalizeValue,
  sanitizePublicText,
  summarizeDocDiff,
} from './compare/commands/judge.ts'
import { renderMarkdown } from './compare/commands/report.ts'
import { validateCommandSpecs } from './compare/commands/specs.ts'
import type {
  EditorStateSnapshot,
  ParityReport,
  SideObservation,
} from './compare/commands/types.ts'

const emptyObs = (
  side: 'desktop' | 'browser',
  overrides: Partial<SideObservation> = {},
): SideObservation => ({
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

describe('Word command parity harness', () => {
  it('covers every command in GenOffice COMMANDS with zero missing or duplicate entries', () => {
    const specs = validateCommandSpecs()
    expect(specs.length).toBe(Object.keys(COMMANDS).length)
    expect(specs.length).toBeGreaterThanOrEqual(388)
  })

  it('covers extra UI controls across ribbon, QAT, context menus, status bar, side panes, and app menu', () => {
    const surfaces = new Set(EXTRA_CONTROLS.map((c) => c.surface))
    expect([...surfaces].sort()).toEqual([
      'app-menu',
      'context-menu',
      'qat',
      'ribbon',
      'side-pane',
      'status-bar',
    ])
    const ids = EXTRA_CONTROLS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('requires every expectedAbsent entry to declare a #6 Out of scope bucket', () => {
    for (const spec of validateCommandSpecs()) {
      if (spec.expectedAbsent) {
        expect(spec.outOfScope, `${spec.id} must cite #6 out-of-scope reason`).toBeDefined()
      }
    }
    for (const extra of EXTRA_CONTROLS) {
      if (extra.expectedAbsent) {
        expect(extra.outOfScope, `${extra.id} must cite #6 out-of-scope reason`).toBeDefined()
      }
    }
  })

  it('rejects vacuous no-op matches so untested commands cannot be marked same', () => {
    const row = judgeRow(
      { id: 'bold', surface: 'command', category: 'Format', label: 'bold', spec: {} },
      emptyObs('desktop'),
      emptyObs('browser'),
    )
    expect(row.verdict).toBe('different')
    expect(row.reason).toContain('vacuous no-op')
  })

  it('marks identical document and dialog results as same while ignoring volatile ids', () => {
    const before = {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { id: 'a' }, content: [{ type: 'text', text: 'hi' }] }],
    }
    const afterDesktop = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: 'x1' },
          content: [{ type: 'text', text: 'hi', marks: [{ type: 'bold' }] }],
        },
      ],
    }
    const afterBrowser = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: 'y2' },
          content: [{ type: 'text', text: 'hi', marks: [{ type: 'bold' }] }],
        },
      ],
    }

    const d = summarizeDocDiff(before, afterDesktop)
    const b = summarizeDocDiff(before, afterBrowser)
    expect(d.changed).toBe(true)
    expect(b.changed).toBe(true)
    expect(normalizeValue(afterDesktop)).toEqual(normalizeValue(afterBrowser))

    const row = judgeRow(
      { id: 'bold', surface: 'command', category: 'Format', label: 'bold', spec: {} },
      emptyObs('desktop', {
        docChanged: true,
        docDiffSummary: d.summary,
        normalizedDocAfter: d.normalizedAfter,
      }),
      emptyObs('browser', {
        docChanged: true,
        docDiffSummary: b.summary,
        normalizedDocAfter: b.normalizedAfter,
      }),
    )
    expect(row.verdict).toBe('same')
  })

  it('catches document, dialog, and message differences', () => {
    const row = judgeRow(
      { id: 'font-dialog', surface: 'command', category: 'Format', label: 'font-dialog', spec: {} },
      emptyObs('desktop', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Font',
          buttons: ['OK'],
          usedAction: 'clicked OK',
          closedAfterUse: true,
        },
        docChanged: true,
        docDiffSummary: 'doc JSON changed (+10 chars)',
        normalizedDocAfter: { a: 1 },
      }),
      emptyObs('browser', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Font',
          buttons: ['OK'],
          usedAction: 'clicked OK',
          closedAfterUse: true,
        },
        docChanged: true,
        docDiffSummary: 'doc JSON changed (+10 chars)',
        normalizedDocAfter: { a: 2 },
        messages: ['Something failed'],
      }),
    )
    expect(row.verdict).toBe('different')
    expect(row.differences.some((d) => d.includes('resulting document differs'))).toBe(true)
    expect(row.differences.some((d) => d.includes('messages:'))).toBe(true)
  })

  it('diffs UI snapshot fields accurately', () => {
    const base: EditorStateSnapshot = {
      hasDoc: true,
      dirty: false,
      docJson: null,
      subDocJson: null,
      textPreview: '',
      selection: null,
      viewMode: 'print',
      zoom: '1',
      readMode: false,
      focusMode: false,
      darkMode: false,
      ruler: true,
      grid: false,
      showMarks: false,
      splitView: false,
      ribbonCollapsed: false,
      activeTab: 'home',
      openPanes: [],
      statusText: '',
      statusPage: '1/1',
      statusWordCount: '10',
      statusTrack: '',
      modalTitle: null,
      modalButtons: [],
      modalSelector: null,
      hasContextMenu: false,
      tableGridlines: false,
      spellDisabled: false,
      commentCount: 0,
      revisionCount: 0,
      textboxCount: 0,
      imageCount: 0,
      chartCount: 0,
      tableCount: 0,
      headerFooterEditing: false,
      drawCursor: false,
    }
    const diff = diffUi(base, { ...base, viewMode: 'web', zoom: '1.25' })
    expect(Object.keys(diff).sort()).toEqual(['viewMode', 'zoom'])
  })

  it('generates deterministic fixtures and renders Markdown tables', () => {
    const dir = mkdtempSync(join(tmpdir(), 'parity-fixtures-test-'))
    try {
      const f = createFixtures(dir)
      expect(readFileSync(f.mainDocx).subarray(0, 2).toString()).toBe('PK')
      expect(readFileSync(f.samplePng).subarray(1, 4).toString()).toBe('PNG')
      expect(readFileSync(f.recipientsCsv, 'utf8')).toContain('Alice,Seoul')

      const row = judgeRow(
        {
          id: 'view-web-layout',
          surface: 'command',
          category: 'View',
          label: 'view-web-layout',
          spec: {},
        },
        emptyObs('desktop', { uiDiff: { viewMode: { before: 'print', after: 'web' } } }),
        emptyObs('browser', { uiDiff: { viewMode: { before: 'print', after: 'web' } } }),
      )
      const report: ParityReport = {
        generatedAt: '2026-12-26T00:00:00.000Z',
        genofficeCommit: '048c683ee3e4a91f4ebf571407eec458d5100c11',
        desktopVersion: 'Electron',
        browserVersion: 'Chromium',
        totalCommands: 1,
        totalExtras: 0,
        counts: { same: 1, different: 0, absent: 0 },
        rows: [row],
      }
      const md = renderMarkdown(report)
      expect(md).toContain('npm run compare:commands')
      expect(md).toContain('`view-web-layout`')
      expect(md).toContain('**same**')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('catches cancelled dialogs, sub-editor diffs, sideEffects, outputFile parts, and expectedAbsent controls', () => {
    const cancelledRow = judgeRow(
      { id: 'print', surface: 'command', category: 'File', label: 'print', spec: {} },
      emptyObs('desktop', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Print',
          buttons: ['Cancel', 'Print'],
          usedAction: 'clicked Cancel',
          closedAfterUse: true,
          cancelled: true,
        },
      }),
      emptyObs('browser', {
        dialog: {
          opened: true,
          kind: 'modal',
          title: 'Print',
          buttons: ['Cancel', 'Print'],
          usedAction: 'clicked Cancel',
          closedAfterUse: true,
          cancelled: true,
        },
      }),
    )
    expect(cancelledRow.verdict).toBe('different')
    expect(cancelledRow.reason).toContain('cancelled')

    const subDocRow = judgeRow(
      {
        id: 'edit-header-footer',
        surface: 'command',
        category: 'Header',
        label: 'edit-header-footer',
        spec: {},
      },
      emptyObs('desktop', {
        docChanged: true,
        docDiffSummary: 'sub-editor doc JSON changed (+5 chars)',
        normalizedDocAfter: { same: true },
        normalizedSubDocAfter: { text: 'A' },
      }),
      emptyObs('browser', {
        docChanged: true,
        docDiffSummary: 'sub-editor doc JSON changed (+5 chars)',
        normalizedDocAfter: { same: true },
        normalizedSubDocAfter: { text: 'B' },
      }),
    )
    expect(subDocRow.verdict).toBe('different')
    expect(subDocRow.reason).toContain('sub-editor')

    const zipRow = judgeRow(
      {
        id: 'file-save-as-template',
        surface: 'command',
        category: 'File',
        label: 'file-save-as-template',
        spec: {},
      },
      emptyObs('desktop', {
        outputFile: {
          name: 'out-1.dotx',
          ext: '.dotx',
          bytes: 13000,
          zipParts: ['docProps/thumbnail.jpeg', 'word/document.xml'],
        },
      }),
      emptyObs('browser', {
        outputFile: {
          name: 'main.dotx',
          ext: '.dotx',
          bytes: 5900,
          zipParts: ['word/document.xml'],
        },
      }),
    )
    expect(zipRow.verdict).toBe('different')
    expect(zipRow.reason).toContain('docProps/thumbnail.jpeg')

    const fxRow = judgeRow(
      { id: 'copy', surface: 'command', category: 'Edit', label: 'copy', spec: {} },
      emptyObs('desktop', { sideEffects: ['clipboard:hello'] }),
      emptyObs('browser', { sideEffects: ['clipboard:wrong'] }),
    )
    expect(fxRow.verdict).toBe('different')
    expect(fxRow.reason).toContain('side effects')

    const absentControlRow = judgeRow(
      {
        id: 'ribbon:view-switch-tabs',
        surface: 'ribbon',
        category: 'ribbon',
        label: 'Switch Tabs',
        spec: {
          expectedAbsent: true,
          outOfScope: { bucket: 'browser-cannot', summary: 'windows' },
        },
      },
      emptyObs('desktop', { controlPresent: true }),
      emptyObs('browser', { controlPresent: true }),
    )
    expect(absentControlRow.verdict).toBe('different')

    expect(
      sanitizePublicText(
        'Template saved: /var/folders/hb/xyz/T/parity-desktop-1/out/out-106.dotx AutoSaved (오후 9:30:41)',
      ),
    ).toBe('Template saved: <FILE>.dotx AutoSaved (<TIME>)')
  })
})
