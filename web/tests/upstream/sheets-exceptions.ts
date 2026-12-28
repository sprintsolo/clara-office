import type { ExceptionGroup } from './exceptions'

export const sheetsExceptions: ExceptionGroup[] = [
  {
    reason: 'a browser cannot do it',
    because: 'a browser page cannot enumerate and capture windows of other applications',
    fails: ['the page gives a test no electron.desktopCapturer'],
    tests: [
      'sheets-insert-screenshot.spec.ts › sheets: Insert → Screenshot › captures a screen source and saves it into the workbook',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a browser page cannot open hidden print windows and write a multi-part PDF file directly without the print dialog',
    fails: ['the page gives a test no electron.app.on'],
    tests: [
      'sheets-pdf-export-parts.spec.ts › Sheets PDF export in parts › Export PDF of an 84,000-cell sheet writes one PDF of every page from several parts',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a standalone page cannot overwrite a file on disk, so AutoSave is off and hidden outside an embedding application',
    fails: ['sheets-autosave-keeps-grid.spec.ts:50'],
    tests: [
      'sheets-autosave-keeps-grid.spec.ts › sheets: AutoSave writes the file without rebuilding the grid or closing the cell editor',
      'sheets-autosave-keeps-grid.spec.ts › sheets: AutoSave leaves the grid and the cell editor of a new workbook alone, too',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a browser tab keeps no crash-recovery copy on disk and cannot overwrite files without an embedding application',
    fails: ['sheets-recover-new-workbook.spec.ts:53', 'Test timeout of 120000ms exceeded.'],
    tests: [
      'sheets-recover-new-workbook.spec.ts › sheets: a new workbook that was never saved comes back after a crash',
      'sheets-recover-new-workbook.spec.ts › sheets: a new workbook that was never saved comes back after quitting',
      'sheets-recover-new-workbook.spec.ts › sheets: Save on closing a new workbook after an AutoSave gives it a file',
      "sheets-recover-new-workbook.spec.ts › sheets: Don't Save on closing a new workbook also drops its recovery copy",
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a browser page cannot launch an external application to open an embedded object',
    fails: ['the page gives a test no electron.shell'],
    tests: [
      'sheets-open-embedded-object.spec.ts › sheets: embedded objects › double-click opens the embedded file, and says so when it cannot',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      "inspects GenOffice's Electron shell tab bar and Electron main-process dialog state via evaluateHandle",
    fails: ['the page gives a test no app.evaluateHandle'],
    tests: [
      'sheets-open-asks-first.spec.ts › sheets: File > Open asks about unsaved edits before it replaces the workbook',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because:
      'expects a 4x-zoomed 128px icon to reach the right edge of a 1000px window, which only happens when the built-in AI sidebar occupies the left side of the window',
    fails: ['sheets-picture-clear-of-scrollbars.spec.ts:108'],
    tests: [
      'sheets-picture-clear-of-scrollbars.spec.ts › sheets: floating objects and the scrollbars › a picture that reaches the window edge stops at the scrollbars',
    ],
  },
  ...(process.platform === 'darwin'
    ? ([
        {
          reason: 'a browser cannot do it',
          because:
            'on macOS the spec reads the host pasteboard via pbpaste, which a headless browser does not write to (it also fails in the desktop application on macOS at 0.75x zoom)',
          fails: ['sheets-edit-save.spec.ts:61'],
          tests: [
            'sheets-edit-save.spec.ts › sheets: edit and save an external workbook › cell edit round-trips through save and reopen',
          ],
        },
        {
          reason: 'a browser cannot do it',
          because:
            'on macOS the spec reads the host pasteboard via pbpaste, which a headless browser does not write to (it also fails in the desktop application on macOS at 0.75x zoom)',
          fails: ['sheets-xlsm.spec.ts:97'],
          tests: [
            'sheets-xlsm.spec.ts › sheets: macro-enabled workbook (.xlsm) › opens, edits, and saves with the VBA project preserved verbatim',
          ],
        },
      ] satisfies ExceptionGroup[])
    : []),
]
