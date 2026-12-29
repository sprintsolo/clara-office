import { allCanonicalExcelCommands, commandCoverageKey } from './inventory.ts'
import type { OutOfScopeReason, SheetsCommandSpec, SheetsContextId } from './types.ts'

const oos = (bucket: OutOfScopeReason['bucket'], summary: string): OutOfScopeReason => ({
  bucket,
  summary,
})

const cmd = (
  id: string,
  category: string,
  context: SheetsContextId,
  extra: Partial<Omit<SheetsCommandSpec, 'id' | 'category' | 'context'>> = {},
): SheetsCommandSpec => ({
  id,
  category,
  context,
  trigger: 'shell',
  ...extra,
})

const menuCmd = (
  id: string,
  menuAction: string,
  context: SheetsContextId,
  extra: Partial<Omit<SheetsCommandSpec, 'id' | 'category' | 'context'>> = {},
): SheetsCommandSpec => ({
  id,
  category: 'File & App Menu',
  context,
  trigger: 'menu',
  menuAction,
  ...extra,
})

const univerCmd = (
  id: string,
  category: string,
  context: SheetsContextId,
  univerParams?: Record<string, unknown>,
  extra: Partial<Omit<SheetsCommandSpec, 'id' | 'category' | 'context'>> = {},
): SheetsCommandSpec => ({
  id,
  category,
  context,
  trigger: 'univer',
  univerCommand: id,
  ...(univerParams ? { univerParams } : {}),
  ...extra,
})

const fmtShortcut = (id: string, shortcut: string, note: string): SheetsCommandSpec => ({
  id,
  category: 'Format Shortcuts',
  context: 'cell-number',
  trigger: 'shortcut',
  shortcut,
  note,
})

export const SHEETS_COMMAND_SPECS: readonly SheetsCommandSpec[] = [
  // File & App Menu
  menuCmd('menu:open', 'open', 'cell-number', { nativeFile: 'xlsx' }),
  menuCmd('menu:save', 'save', 'undo-ready', { verifySaved: true }),
  menuCmd('menu:save-as', 'save-as', 'cell-number', { nativeFile: 'save-xlsx', dialog: 'co-save' }),
  menuCmd('menu:print', 'print', 'cell-number', {
    dialog: 'print',
    outOfScope: oos(
      'browser-cannot',
      'desktop prints directly via OS CUPS printers; browser hides printer/copies/sides and opens the browser print dialog',
    ),
  }),
  menuCmd('menu:export-pdf', 'export-pdf', 'cell-number', {
    nativeFile: 'save-pdf',
    outOfScope: oos('browser-cannot', 'writing a PDF without the browser print dialog'),
  }),
  menuCmd('menu:export-csv', 'export-csv', 'cell-number', {
    nativeFile: 'save-csv',
    dialog: 'co-csv',
  }),
  menuCmd('menu:undo', 'undo', 'undo-ready'),
  menuCmd('menu:redo', 'redo', 'redo-ready'),
  menuCmd('menu:select-all', 'select-all', 'cell-number'),
  menuCmd('menu:name-with-ai', 'name-with-ai', 'cell-number', {
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI file naming is removed in browser'),
  }),
  cmd('export-pdf', 'File & App Menu', 'cell-number', {
    nativeFile: 'save-pdf',
    outOfScope: oos('browser-cannot', 'writing a PDF without the browser print dialog'),
  }),

  // Clipboard & History
  cmd('undo', 'Clipboard & History', 'undo-ready'),
  cmd('redo', 'Clipboard & History', 'redo-ready'),
  cmd('redo-or-repeat', 'Clipboard & History', 'redo-ready'),
  cmd('cut', 'Clipboard & History', 'cell-number'),
  cmd('copy', 'Clipboard & History', 'cell-number'),
  cmd('paste', 'Clipboard & History', 'clipboard-cell', {
    outOfScope: oos(
      'upstream-desktop-bug',
      'GenOffice desktop Paste button throws on missing parameter (#40); browser fixes it',
    ),
    note: 'Desktop GenOffice Paste button has upstream bug (#40); browser fixes it',
  }),
  cmd('paste-special-open', 'Clipboard & History', 'clipboard-cell', { dialog: 'paste-special' }),
  cmd('paste-special:value', 'Clipboard & History', 'clipboard-cell'),
  cmd('paste-special:formula', 'Clipboard & History', 'clipboard-cell'),
  cmd('paste-special:format', 'Clipboard & History', 'clipboard-cell'),
  cmd('paste-special:col-width', 'Clipboard & History', 'clipboard-cell'),
  cmd('paste-special:besides-border', 'Clipboard & History', 'clipboard-cell'),
  cmd('format-painter', 'Clipboard & History', 'cell-number'),
  cmd('format-painter:dblclick', 'Clipboard & History', 'cell-number'),

  // Font & Formatting
  cmd('bold', 'Font & Formatting', 'cell-text'),
  cmd('italic', 'Font & Formatting', 'cell-text'),
  cmd('underline', 'Font & Formatting', 'cell-text'),
  cmd('strike', 'Font & Formatting', 'cell-text'),
  cmd('superscript', 'Font & Formatting', 'cell-text'),
  cmd('subscript', 'Font & Formatting', 'cell-text'),
  cmd('font-family', 'Font & Formatting', 'cell-text', { wireCommand: 'font-family:Arial' }),
  cmd('font-size', 'Font & Formatting', 'cell-text', { wireCommand: 'font-size:16' }),
  cmd('font-size-step', 'Font & Formatting', 'cell-text', { wireCommand: 'font-size-step:1' }),
  cmd('font-color', 'Font & Formatting', 'cell-text', { wireCommand: 'font-color:#C00000' }),
  cmd('fill', 'Font & Formatting', 'cell-text', { wireCommand: 'fill:#FFF2CC' }),
  cmd('border', 'Font & Formatting', 'cell-range', { wireCommand: 'border:all:#000000' }),
  cmd('align', 'Font & Formatting', 'cell-text', { wireCommand: 'align:center' }),
  cmd('valign', 'Font & Formatting', 'cell-text', { wireCommand: 'valign:top' }),
  cmd('wrap', 'Font & Formatting', 'cell-text'),
  cmd('rotate', 'Font & Formatting', 'cell-text', { wireCommand: 'rotate:45' }),
  cmd('indent', 'Font & Formatting', 'cell-text', { wireCommand: 'indent:2' }),
  cmd('indent-step', 'Font & Formatting', 'cell-text', { wireCommand: 'indent-step:1' }),
  cmd('merge', 'Font & Formatting', 'sheet-summary', { wireCommand: 'merge:center' }),
  cmd('format', 'Font & Formatting', 'cell-number', { wireCommand: 'format:0.00%' }),
  cmd('decimal-inc', 'Font & Formatting', 'cell-number'),
  cmd('decimal-dec', 'Font & Formatting', 'cell-number'),
  cmd('cell-style', 'Font & Formatting', 'cell-text', { wireCommand: 'cell-style:good' }),
  cmd('cellprot', 'Font & Formatting', 'cell-text', {
    wireCommand: 'cellprot:locked-off:hidden-off',
  }),
  cmd('format-cells', 'Font & Formatting', 'cell-text', { dialog: 'format-cells' }),
  cmd('cf-open', 'Font & Formatting', 'cell-range', { dialog: 'cf-open' }),

  // Cells, Rows, Columns & Editing
  cmd('insert-cells', 'Cells & Structure', 'cell-number', { dialog: 'insert-cells' }),
  cmd('delete-cells', 'Cells & Structure', 'cell-number', { dialog: 'delete-cells' }),
  cmd('insert-row-here', 'Cells & Structure', 'cell-number'),
  cmd('delete-row-here', 'Cells & Structure', 'cell-unreferenced-row'),
  cmd('insert-col-here', 'Cells & Structure', 'cell-number'),
  cmd('delete-col-here', 'Cells & Structure', 'cell-unreferenced-col'),
  cmd('insert-sheet', 'Cells & Structure', 'cell-number'),
  cmd('row-height', 'Cells & Structure', 'cell-number', { wireCommand: 'row-height:36' }),
  cmd('row-height-open', 'Cells & Structure', 'cell-number', { dialog: 'row-height' }),
  cmd('col-width', 'Cells & Structure', 'cell-number', { wireCommand: 'col-width:22' }),
  cmd('col-width-open', 'Cells & Structure', 'cell-number', { dialog: 'col-width' }),
  cmd('autofit-row-height', 'Cells & Structure', 'cell-number'),
  cmd('autofit-col-width', 'Cells & Structure', 'cell-number'),
  cmd('clear-all', 'Cells & Structure', 'cell-number'),
  cmd('clear-formats', 'Cells & Structure', 'cell-number'),
  cmd('clear-contents', 'Cells & Structure', 'cell-number'),
  cmd('clear-comments', 'Cells & Structure', 'cell-note'),
  cmd('clear-hyperlinks', 'Cells & Structure', 'cell-hyperlink'),
  cmd('fill-down', 'Cells & Structure', 'cell-range'),
  cmd('fill-right', 'Cells & Structure', 'cell-range'),
  cmd('fill-up', 'Cells & Structure', 'cell-range'),
  cmd('fill-left', 'Cells & Structure', 'cell-range'),
  cmd('fill-series-open', 'Cells & Structure', 'cell-range', { dialog: 'fill-series' }),
  cmd('flash-fill', 'Cells & Structure', 'cell-flash-fill'),
  cmd('insert-now', 'Cells & Structure', 'cell-text', { wireCommand: 'insert-now:date' }),
  cmd('copy-above', 'Cells & Structure', 'cell-number', { wireCommand: 'copy-above:value' }),
  cmd('insert-checkbox', 'Cells & Structure', 'cell-text'),
  cmd('find', 'Cells & Structure', 'cell-number', { dialog: 'find', dialogReadOnly: true }),
  cmd('replace', 'Cells & Structure', 'cell-number', { dialog: 'replace' }),
  cmd('goto-open', 'Cells & Structure', 'cell-number', { dialog: 'goto' }),
  cmd('scroll-to-active', 'Cells & Structure', 'cell-number'),

  // Insert (Tables, Visuals, Charts, Links, Symbols, Sparklines, Pivots)
  cmd('format-as-table', 'Insert & Tables', 'cell-duplicates', {
    wireCommand: 'format-as-table:TableStyleMedium2',
  }),
  cmd('table-create-open', 'Insert & Tables', 'cell-duplicates', { dialog: 'table-create' }),
  cmd('table-create', 'Insert & Tables', 'cell-duplicates', {
    wireCommand: 'table-create:A12:B15:1',
  }),
  cmd('table-rename', 'Insert & Tables', 'cell-table', { wireCommand: 'table-rename:RenamedTbl' }),
  cmd('table-style', 'Insert & Tables', 'cell-table', {
    wireCommand: 'table-style:TableStyleDark1',
  }),
  cmd('table-option', 'Insert & Tables', 'cell-table', {
    wireCommand: 'table-option:totalsRow:1',
  }),
  cmd('table-resize-open', 'Insert & Tables', 'cell-table', { dialog: 'table-resize' }),
  cmd('table-resize', 'Insert & Tables', 'cell-table', { wireCommand: 'table-resize:A1:D6' }),
  cmd('table-convert-range', 'Insert & Tables', 'cell-table'),
  cmd('pivot-open', 'Insert & Tables', 'cell-range', { dialog: 'pivot-create' }),
  cmd('pivot-edit', 'Insert & Tables', 'cell-number'),
  cmd('slicer-open', 'Insert & Tables', 'cell-pivot', { dialog: 'slicer-picker' }),
  cmd('timeline-open', 'Insert & Tables', 'cell-pivot', { dialog: 'timeline-picker' }),
  cmd('insert-chart', 'Insert & Visuals', 'cell-range', { wireCommand: 'insert-chart:column' }),
  cmd('insert-pivot-chart', 'Insert & Visuals', 'cell-pivot', {
    wireCommand: 'insert-pivot-chart:column',
  }),
  cmd('recommended-charts-open', 'Insert & Visuals', 'cell-range', {
    dialog: 'recommended-charts',
  }),
  cmd('insert-picture', 'Insert & Visuals', 'cell-text', { nativeFile: 'image' }),
  cmd('insert-shape', 'Insert & Visuals', 'cell-text', { wireCommand: 'insert-shape:rect' }),
  cmd('insert-textbox', 'Insert & Visuals', 'cell-text'),
  cmd('insert-icons', 'Insert & Visuals', 'cell-text', { dialog: 'icons' }),
  cmd('insert-screenshot', 'Insert & Visuals', 'cell-text', {
    dialog: 'screenshot',
    outOfScope: oos(
      'browser-cannot',
      'desktop screen capture enumerates OS windows; browser uses display-capture permission',
    ),
  }),
  cmd('insert-symbol', 'Insert & Visuals', 'cell-text', { dialog: 'symbol' }),
  cmd('insert-equation', 'Insert & Visuals', 'cell-text', { dialog: 'equation' }),
  cmd('sparkline', 'Insert & Visuals', 'cell-range', { wireCommand: 'sparkline:line' }),
  cmd('link-open', 'Insert & Visuals', 'cell-text', { dialog: 'link' }),
  cmd('link-set', 'Insert & Visuals', 'cell-text', {
    wireCommand: 'link-set:https%3A%2F%2Fexample.com',
  }),
  cmd('link-remove', 'Insert & Visuals', 'cell-hyperlink'),
  cmd('header-footer-open', 'Insert & Visuals', 'cell-number', { dialog: 'header-footer' }),

  // Chart Design
  cmd('chart-type-', 'Chart Design', 'cell-chart', { wireCommand: 'chart-type-line' }),
  cmd('chart-legend', 'Chart Design', 'cell-chart', { wireCommand: 'chart-legend:bottom' }),
  cmd('chart-labels', 'Chart Design', 'cell-chart', { wireCommand: 'chart-labels:value' }),
  cmd('chart-grouping', 'Chart Design', 'cell-chart', { wireCommand: 'chart-grouping:stacked' }),
  cmd('chart-colors', 'Chart Design', 'cell-chart', { wireCommand: 'chart-colors:blue' }),
  cmd('chart-layout', 'Chart Design', 'cell-chart', { wireCommand: 'chart-layout:2' }),
  cmd('chart-title', 'Chart Design', 'cell-chart', { wireCommand: 'chart-title:Parity Chart' }),
  cmd('chart-axis-cat', 'Chart Design', 'cell-chart', { wireCommand: 'chart-axis-cat:Regions' }),
  cmd('chart-axis-val', 'Chart Design', 'cell-chart', { wireCommand: 'chart-axis-val:Amount' }),
  cmd('chart-element-title', 'Chart Design', 'cell-chart', { dialog: 'chart-text' }),
  cmd('chart-element-axis-cat', 'Chart Design', 'cell-chart', { dialog: 'chart-text' }),
  cmd('chart-element-axis-val', 'Chart Design', 'cell-chart', { dialog: 'chart-text' }),
  cmd('chart-switch-row-col', 'Chart Design', 'cell-chart'),
  cmd('chart-select-data', 'Chart Design', 'cell-chart', {
    dialog: 'readonly',
    dialogReadOnly: true,
  }),
  cmd('chart-format-pane', 'Chart Design', 'cell-chart'),
  cmd('chart-delete', 'Chart Design', 'cell-chart'),

  // Shape & Picture Format (Visual Arrange)
  cmd('shape-delete', 'Shape & Picture Format', 'cell-shape'),
  cmd('shape-fill', 'Shape & Picture Format', 'cell-shape', { wireCommand: 'shape-fill:#70AD47' }),
  cmd('shape-outline', 'Shape & Picture Format', 'cell-shape', {
    wireCommand: 'shape-outline:#C00000',
  }),
  cmd('visual:copy', 'Shape & Picture Format', 'cell-shape'),
  cmd('visual:cut', 'Shape & Picture Format', 'cell-shape'),
  cmd('visual:paste', 'Shape & Picture Format', 'clipboard-visual'),
  cmd('visual:delete', 'Shape & Picture Format', 'cell-shape'),
  cmd('visual:alt-text', 'Shape & Picture Format', 'cell-shape', { dialog: 'visual-alt-text' }),
  cmd('visual:size', 'Shape & Picture Format', 'cell-shape', { dialog: 'visual-size' }),
  cmd('visual:hyperlink', 'Shape & Picture Format', 'cell-shape', { dialog: 'visual-hyperlink' }),
  cmd('visual:view', 'Shape & Picture Format', 'cell-picture', {
    dialog: 'readonly',
    dialogReadOnly: true,
  }),
  cmd('visual:embed-in-cell', 'Shape & Picture Format', 'cell-picture'),
  cmd('visual:z', 'Shape & Picture Format', 'cell-shape', { wireCommand: 'visual:z:front' }),
  cmd('visual:align', 'Shape & Picture Format', 'cell-three-shapes', {
    wireCommand: 'visual:align:left',
  }),
  cmd('visual:distribute', 'Shape & Picture Format', 'cell-three-shapes', {
    wireCommand: 'visual:distribute:horizontal',
  }),
  cmd('visual:rotate', 'Shape & Picture Format', 'cell-shape', { wireCommand: 'visual:rotate:90' }),
  cmd('visual:flip', 'Shape & Picture Format', 'cell-shape', {
    wireCommand: 'visual:flip:horizontal',
  }),
  cmd('visual:open-object', 'Shape & Picture Format', 'cell-picture', {
    expectedAbsent: true,
    outOfScope: oos(
      'browser-cannot',
      'opening an embedded object in another application is not available in the browser',
    ),
  }),

  // Page Layout
  cmd('page-layout:orientation', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:orientation:landscape',
  }),
  cmd('page-layout:margins', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:margins:wide',
  }),
  cmd('page-layout:paper', 'Page Layout', 'cell-number', { wireCommand: 'page-layout:paper:9' }),
  cmd('page-layout:scale', 'Page Layout', 'cell-number', { wireCommand: 'page-layout:scale:85' }),
  cmd('page-layout:fit-width', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:fit-width:1',
  }),
  cmd('page-layout:fit-height', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:fit-height:1',
  }),
  cmd('page-layout:fit', 'Page Layout', 'cell-number', { wireCommand: 'page-layout:fit:1,1' }),
  cmd('page-layout:print-gridlines', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:print-gridlines:1',
  }),
  cmd('page-layout:print-headings', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:print-headings:1',
  }),
  cmd('page-layout:print-area', 'Page Layout', 'cell-range', {
    wireCommand: 'page-layout:print-area:set',
  }),
  cmd('page-layout:print-titles', 'Page Layout', 'cell-range', {
    wireCommand: 'page-layout:print-titles:first-row',
  }),
  cmd('page-layout:breaks', 'Page Layout', 'cell-formula', {
    wireCommand: 'page-layout:breaks:insert',
  }),
  cmd('page-layout:theme', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:theme:ember',
  }),
  cmd('page-layout:theme-colors', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:theme-colors:ember',
  }),
  cmd('page-layout:theme-fonts', 'Page Layout', 'cell-number', {
    wireCommand: 'page-layout:theme-fonts:georgia',
  }),

  // Formulas
  cmd('autofn', 'Formulas', 'cell-range', { wireCommand: 'autofn:SUM' }),
  cmd('insert-function-open', 'Formulas', 'cell-text', { dialog: 'insert-function' }),
  cmd('name-manager-open', 'Formulas', 'cell-number', { dialog: 'name-manager' }),
  cmd('use-in-formula', 'Formulas', 'cell-empty', { wireCommand: 'use-in-formula:SalesTotal' }),
  cmd('create-names:top', 'Formulas', 'cell-range'),
  cmd('create-names:left', 'Formulas', 'cell-range'),
  cmd('trace-precedents', 'Formulas', 'cell-formula'),
  cmd('trace-dependents', 'Formulas', 'cell-number'),
  cmd('remove-arrows', 'Formulas', 'cell-formula'),
  cmd('toggle-show-formulas', 'Formulas', 'cell-formula'),
  cmd('error-checking', 'Formulas', 'cell-number'),
  cmd('watch-window', 'Formulas', 'cell-formula'),
  cmd('calc-mode:manual', 'Formulas', 'cell-formula'),
  cmd('calc-mode:auto', 'Formulas', 'cell-formula'),
  cmd('calculate-now', 'Formulas', 'cell-formula'),
  cmd('calculate-sheet', 'Formulas', 'cell-formula'),

  // Data
  cmd('sort', 'Data', 'cell-range', { wireCommand: 'sort:asc', dialog: 'sort-warning' }),
  cmd('sort-custom-open', 'Data', 'cell-range', { dialog: 'sort-custom' }),
  cmd('sort-custom', 'Data', 'cell-range', { wireCommand: 'sort-custom:1:1d' }),
  cmd('filter-toggle', 'Data', 'cell-range'),
  cmd('filter-reapply', 'Data', 'cell-filtered'),
  cmd('filter-clear', 'Data', 'cell-filtered'),
  cmd('filter-advanced', 'Data', 'cell-range', { dialog: 'advanced-filter' }),
  cmd('text-to-columns', 'Data', 'cell-delimited', { wireCommand: 'text-to-columns:2' }),
  cmd('remove-duplicates-open', 'Data', 'cell-duplicates', { dialog: 'remove-duplicates' }),
  cmd('remove-duplicates', 'Data', 'cell-duplicates', { wireCommand: 'remove-duplicates:1' }),
  cmd('dv-open', 'Data', 'cell-number', { dialog: 'dv-open' }),
  cmd('dv-dropdown-open', 'Data', 'cell-dv'),
  cmd('consolidate-open', 'Data', 'cell-empty', { dialog: 'consolidate' }),
  cmd('goal-seek-open', 'Data', 'cell-formula', { dialog: 'goal-seek' }),
  cmd('data-table-open', 'Data', 'cell-data-table', { dialog: 'data-table' }),
  cmd('subtotal-open', 'Data', 'cell-range', { dialog: 'subtotal' }),
  cmd('outline-group:rows', 'Data', 'cell-range'),
  cmd('outline-group:cols', 'Data', 'cell-range'),
  cmd('outline-group:auto', 'Data', 'cell-range'),
  cmd('outline-ungroup:rows', 'Data', 'cell-outlined'),
  cmd('outline-ungroup:cols', 'Data', 'cell-range'),
  cmd('outline-ungroup:auto', 'Data', 'cell-outlined'),
  cmd('outline-hide-detail:rows', 'Data', 'cell-outlined'),
  cmd('outline-hide-detail:cols', 'Data', 'cell-range'),
  cmd('outline-show-detail:rows', 'Data', 'cell-outlined'),
  cmd('outline-show-detail:cols', 'Data', 'cell-range'),
  cmd('outline-clear', 'Data', 'cell-outlined'),
  cmd('outline-summary-below', 'Data', 'cell-outlined'),
  cmd('outline-summary-right', 'Data', 'cell-outlined'),
  cmd('import-csv', 'Data', 'cell-number', { nativeFile: 'csv' }),
  cmd('merge-workbooks', 'Data', 'cell-number', { nativeFile: 'xlsx-merge' }),
  cmd('refresh-all', 'Data', 'cell-pivot'),
  cmd('queries-open', 'Data', 'cell-number', { dialog: 'readonly', dialogReadOnly: true }),
  cmd('query-refresh', 'Data', 'cell-number', {
    wireCommand: 'query-refresh:1',
    outOfScope: oos(
      'browser-cannot',
      'refreshing external web query connections makes outbound HTTP requests',
    ),
  }),
  cmd('external-links-panel', 'Data', 'external-links'),

  // Review & Comments
  cmd('spell-check', 'Review & Comments', 'cell-misspelled', {
    dialog: 'spelling',
    outOfScope: oos(
      'browser-spelling',
      'browser bundles Hunspell WASM en+ko spelling; headless Electron has no OS dictionary findings',
    ),
  }),
  cmd('spellcheck-toggle', 'Review & Comments', 'cell-number'),
  cmd('workbook-statistics', 'Review & Comments', 'cell-number'),
  cmd('comment-new', 'Review & Comments', 'cell-text'),
  cmd('comment-reply', 'Review & Comments', 'cell-comment'),
  cmd('comment-resolve', 'Review & Comments', 'cell-comment'),
  cmd('comment-delete', 'Review & Comments', 'cell-comment'),
  cmd('comment-next', 'Review & Comments', 'cell-number'),
  cmd('comment-prev', 'Review & Comments', 'cell-comment'),
  cmd('comments-pane-toggle', 'Review & Comments', 'cell-comment'),
  cmd('note-open', 'Review & Comments', 'cell-text'),
  cmd('note-delete', 'Review & Comments', 'cell-note'),
  cmd('note-next', 'Review & Comments', 'cell-text'),
  cmd('note-prev', 'Review & Comments', 'cell-hyperlink'),
  cmd('note-show-toggle', 'Review & Comments', 'cell-note'),
  cmd('note-show-all', 'Review & Comments', 'cell-note'),
  cmd('note-insert-picture', 'Review & Comments', 'cell-note', { nativeFile: 'image' }),
  cmd('note-pictures-pane-toggle', 'Review & Comments', 'cell-note'),
  cmd('notes-convert', 'Review & Comments', 'cell-note'),
  cmd('sheet-protect', 'Review & Comments', 'cell-number', { dialog: 'protect-sheet' }),
  cmd('sheet-unprotect', 'Review & Comments', 'cell-protected'),
  cmd('workbook-protect', 'Review & Comments', 'cell-number', { dialog: 'workbook-protect' }),
  cmd('workbook-change-password', 'Review & Comments', 'cell-number', {
    allowNoOp: true,
    note: 'Preload drops passwordProtected on desktop too (#39); no-op on unencrypted files',
  }),
  cmd('allow-edit-ranges-open', 'Review & Comments', 'cell-number', {
    dialog: 'allow-edit-ranges',
  }),

  // View & Navigation
  cmd('view-normal', 'View & Navigation', 'cell-number'),
  cmd('view-page-layout', 'View & Navigation', 'cell-number', {
    outOfScope: oos(
      'upstream-desktop-bug',
      'GenOffice desktop index.html CSP omits font-src data: for Page Layout iframe fonts; browser enters Page Layout identically without CSP error',
    ),
  }),
  cmd('view-page-break-preview', 'View & Navigation', 'cell-number'),
  cmd('toggle-page-break-preview', 'View & Navigation', 'cell-number'),
  cmd('toggle-gridlines', 'View & Navigation', 'cell-number'),
  cmd('toggle-headings', 'View & Navigation', 'cell-number'),
  cmd('toggle-formula-bar', 'View & Navigation', 'cell-number'),
  cmd('formula-bar-toggle', 'View & Navigation', 'cell-number'),
  cmd('toggle-ruler', 'View & Navigation', 'cell-number'),
  cmd('toggle-split', 'View & Navigation', 'cell-formula'),
  cmd('toggle-cross-highlight', 'View & Navigation', 'cell-number'),
  cmd('toggle-right-to-left', 'View & Navigation', 'cell-number', {
    outOfScope: oos(
      'upstream-desktop-bug',
      'both desktop and browser throw the same upstream Univer CommandService promise error after toggling RTL identically',
    ),
  }),
  cmd('freeze-here', 'View & Navigation', 'cell-formula'),
  cmd('freeze-top-row', 'View & Navigation', 'cell-number'),
  cmd('freeze-first-col', 'View & Navigation', 'cell-number'),
  cmd('unfreeze', 'View & Navigation', 'cell-frozen'),
  cmd('zoom-in', 'View & Navigation', 'cell-number'),
  cmd('zoom-out', 'View & Navigation', 'cell-number'),
  cmd('zoom-reset', 'View & Navigation', 'cell-number'),
  cmd('zoom', 'View & Navigation', 'cell-number', { wireCommand: 'zoom:125' }),
  cmd('zoom-to-selection', 'View & Navigation', 'cell-range'),
  cmd('page-row', 'View & Navigation', 'cell-number', { wireCommand: 'page-row:1' }),
  cmd('page-col', 'View & Navigation', 'cell-number', { wireCommand: 'page-col:1' }),

  // Excel Shortcuts (Univer-registered commands in excel-shortcuts.ts)
  univerCmd('genoffice.command.activate-adjacent-sheet', 'Excel Shortcuts', 'cell-number', {
    step: 1,
  }),
  univerCmd('genoffice.command.select-sheet-home', 'Excel Shortcuts', 'cell-formula'),
  univerCmd('genoffice.command.select-sheet-end', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.select-row-home', 'Excel Shortcuts', 'cell-formula'),
  univerCmd('genoffice.command.select-whole-column', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.select-whole-row', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.hide-selected-rows', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.unhide-selected-rows', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.hide-selected-cols', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.unhide-selected-cols', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.insert-cells', 'Excel Shortcuts', 'cell-number', undefined, {
    dialog: 'insert-cells',
  }),
  univerCmd('genoffice.command.delete-cells', 'Excel Shortcuts', 'cell-number', undefined, {
    dialog: 'delete-cells',
  }),
  univerCmd('genoffice.command.expand-row-home', 'Excel Shortcuts', 'cell-formula'),
  univerCmd('genoffice.command.expand-sheet-home', 'Excel Shortcuts', 'cell-formula'),
  univerCmd('genoffice.command.expand-sheet-end', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.select-current-region', 'Excel Shortcuts', 'cell-number'),
  univerCmd('genoffice.command.move-selection-excel-jump', 'Excel Shortcuts', 'cell-text', {
    direction: 2,
  }),
  univerCmd('genoffice.command.expand-selection-excel-jump', 'Excel Shortcuts', 'cell-text', {
    direction: 2,
  }),

  // Format Shortcuts (excel-format-shortcuts.ts)
  fmtShortcut('format-shortcut:Backquote', 'ControlOrMeta+Shift+Backquote', 'General format'),
  fmtShortcut('format-shortcut:Digit1', 'ControlOrMeta+Shift+Digit1', 'Number format #,##0.00'),
  fmtShortcut('format-shortcut:Digit2', 'ControlOrMeta+Shift+Digit2', 'Time format h:mm AM/PM'),
  fmtShortcut('format-shortcut:Digit3', 'ControlOrMeta+Shift+Digit3', 'Date format d-mmm-yy'),
  fmtShortcut('format-shortcut:Digit4', 'ControlOrMeta+Shift+Digit4', 'Currency format'),
  fmtShortcut('format-shortcut:Digit5', 'ControlOrMeta+Shift+Digit5', 'Percent format 0%'),
  fmtShortcut('format-shortcut:Digit6', 'ControlOrMeta+Shift+Digit6', 'Scientific format 0.00E+00'),
  fmtShortcut('format-shortcut:Digit7', 'ControlOrMeta+Shift+Digit7', 'Outer border'),
  fmtShortcut('format-shortcut:Digit0', 'Meta+Alt+Digit0', 'Mac outer border'),
  fmtShortcut('format-shortcut:Minus', 'ControlOrMeta+Shift+Minus', 'No border'),

  // Context Menu Commands (cell-context-menu.ts & redact-menu.ts)
  univerCmd('sheets.paste-special.open', 'Context Menu Commands', 'clipboard-cell', undefined, {
    dialog: 'paste-special',
  }),
  univerCmd('genoffice.ctx.filter-by', 'Context Menu Commands', 'cell-text', { by: 'value' }),
  univerCmd('genoffice.ctx.pick-from-list', 'Context Menu Commands', 'cell-text'),
  univerCmd(
    'genoffice.sheets.command.hide-selection-from-ai',
    'Context Menu Commands',
    'cell-text',
    undefined,
    { dialog: 'redact' },
  ),

  // Built-in AI (Out of scope)
  cmd('ai-open-panel', 'Built-in AI', 'cell-number', {
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI sidebar is disabled in browser'),
  }),
  cmd('ai-toggle-panel', 'Built-in AI', 'cell-number', {
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI sidebar toggle is disabled in browser'),
  }),
]

export function validateSheetsCommandSpecs(): SheetsCommandSpec[] {
  const seen = new Set<string>()
  const specKeys = new Set<string>()
  for (const spec of SHEETS_COMMAND_SPECS) {
    if (seen.has(spec.id)) throw new Error(`Duplicate Excel command spec: ${spec.id}`)
    seen.add(spec.id)
    specKeys.add(commandCoverageKey(spec.id))
  }
  const canonical = allCanonicalExcelCommands()
  const missing = canonical.filter((k) => !specKeys.has(k))
  if (missing.length > 0) {
    throw new Error(
      `Excel command parity specs missing ${missing.length} GenOffice commands: ${missing.join(', ')}`,
    )
  }
  return [...SHEETS_COMMAND_SPECS]
}
