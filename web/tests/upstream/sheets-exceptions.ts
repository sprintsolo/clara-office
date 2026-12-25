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
          fails: ['sheets-edit-save.spec.ts:71'],
          tests: [
            'sheets-edit-save.spec.ts › sheets: edit and save an external workbook › cell edit round-trips through save and reopen',
          ],
        },
        {
          reason: 'a browser cannot do it',
          because:
            'on macOS the spec reads the host pasteboard via pbpaste, which a headless browser does not write to (it also fails in the desktop application on macOS at 0.75x zoom)',
          fails: ['sheets-xlsm.spec.ts:108'],
          tests: [
            'sheets-xlsm.spec.ts › sheets: macro-enabled workbook (.xlsm) › opens, edits, and saves with the VBA project preserved verbatim',
          ],
        },
        {
          reason: 'it does not pass in the desktop application either',
          because:
            'sends Control+ArrowRight on macOS, where Univer binds jump-arrow shortcuts to Meta',
          fails: ['sheets-arrow-collapse.spec.ts:148'],
          tests: [
            'sheets-arrow-collapse.spec.ts › sheets: arrow collapses a multi-cell selection to the active cell › after selecting two cells and cutting, ArrowRight lands next to the active cell',
          ],
        },
        {
          reason: 'it does not pass in the desktop application either',
          because:
            'sends Control+Shift+ArrowDown on macOS, where Univer binds jump-arrow shortcuts to Meta',
          fails: ['sheets-jump-scroll.spec.ts:102'],
          tests: [
            'sheets-jump-scroll.spec.ts › sheets: ctrl+shift+arrow scroll follow › extending the selection to the sheet edge scrolls the moving edge into view',
          ],
        },
        {
          reason: 'it does not pass in the desktop application either',
          because: 'sends Control+c and Control+v on macOS, where copy and paste use Meta',
          fails: ['sheets-paste-anchor-tile.spec.ts:107'],
          tests: [
            'sheets-paste-anchor-tile.spec.ts › sheets: paste repeats into an anchor-shaped target › a copied 1×3 row tiles down a 4×1 selection',
          ],
        },
        {
          reason: 'it does not pass in the desktop application either',
          because: 'sends Control+c and Control+v on macOS, where copy and paste use Meta',
          fails: ['sheets-paste-shared-formula-save.spec.ts:122'],
          tests: [
            'sheets-paste-shared-formula-save.spec.ts › sheets: tiled paste of formulas survives save › followers keep their (shifted) formula in the saved xlsx',
          ],
        },
      ] satisfies ExceptionGroup[])
    : []),
]
