import type {
  DialogObservation,
  OutOfScopeBucket,
  OutOfScopeReason,
  OutputFileObservation,
  Surface,
  Verdict,
} from '../types.ts'

export type {
  DialogObservation,
  OutOfScopeBucket,
  OutOfScopeReason,
  OutputFileObservation,
  Surface,
  Verdict,
}

export type SheetsContextId =
  | 'cell-number'
  | 'cell-text'
  | 'cell-empty'
  | 'cell-unreferenced-col'
  | 'cell-unreferenced-row'
  | 'cell-range'
  | 'cell-formula'
  | 'cell-hyperlink'
  | 'cell-note'
  | 'cell-comment'
  | 'cell-misspelled'
  | 'cell-duplicates'
  | 'cell-delimited'
  | 'cell-flash-fill'
  | 'cell-data-table'
  | 'cell-dv'
  | 'cell-filtered'
  | 'cell-outlined'
  | 'cell-frozen'
  | 'cell-table'
  | 'cell-pivot'
  | 'cell-chart'
  | 'cell-shape'
  | 'cell-picture'
  | 'cell-three-shapes'
  | 'cell-protected'
  | 'sheet-summary'
  | 'undo-ready'
  | 'redo-ready'
  | 'clipboard-cell'
  | 'clipboard-visual'
  | 'external-links'

export type SheetsNativeFileKind =
  'xlsx' | 'xlsx-merge' | 'csv' | 'image' | 'save-xlsx' | 'save-pdf' | 'save-csv'

export interface SheetsCommandSpec {
  id: string
  category: string
  context: SheetsContextId
  wireCommand?: string
  trigger?: 'shell' | 'menu' | 'univer' | 'shortcut'
  univerCommand?: string
  univerParams?: Record<string, unknown>
  menuAction?: string
  shortcut?: string
  dialog?: string
  dialogReadOnly?: boolean
  nativeFile?: SheetsNativeFileKind
  outOfScope?: OutOfScopeReason
  expectedAbsent?: boolean
  allowNoOp?: boolean
  verifySaved?: boolean
  note?: string
}

export interface SheetsExtraSpec {
  id: string
  surface: Exclude<Surface, 'command'>
  label: string
  context: SheetsContextId
  action: string
  dialog?: string
  dialogReadOnly?: boolean
  nativeFile?: SheetsNativeFileKind
  outOfScope?: OutOfScopeReason
  expectedAbsent?: boolean
  allowNoOp?: boolean
  note?: string
}

export interface SheetsCellSnapshot {
  v: string | number | boolean | null
  f: string | null
  p?: string | null
  s: Record<string, unknown> | null
}

export interface SheetsSheetSnapshot {
  name: string
  hidden: boolean
  tabColor: string | null
  zoom: number
  gridlines: boolean
  rowHeaderHidden: boolean
  colHeaderHidden: boolean
  freeze: { xSplit: number; ySplit: number; startRow: number; startColumn: number }
  merges: string[]
  rowCount: number
  colCount: number
  rowHeights: Record<string, number>
  colWidths: Record<string, number>
  hiddenRows: number[]
  hiddenCols: number[]
  filteredOutRows: number[]
  shownNotes: string[]
  cfRuleCount: number
  cells: Record<string, SheetsCellSnapshot>
}

export interface SheetsWorkbookModel {
  activeSheet: string
  sheets: SheetsSheetSnapshot[]
  definedNames: Array<{ name: string; formula: string; localSheetId: string }>
}

export interface SheetsStateSnapshot {
  hasWorkbook: boolean
  canSave: boolean
  workbookModel: SheetsWorkbookModel | null
  activeCell: string
  selectionRange: string
  activeTab: string
  visibleTabs: string[]
  ribbonCollapsed: boolean
  zoomText: string
  cellMode: string
  statusMessage: string
  statusStats: string
  showingFormulas: boolean
  formulaBarHidden: boolean
  formulaBarHeight: number
  formatPainterActive: boolean
  pageLayoutView: boolean
  pageBreakPreview: boolean
  splitActive: boolean
  showRuler: boolean
  crossHighlight: boolean
  spellcheckOn: boolean
  openPanes: string[]
  chartCount: number
  imageCount: number
  shapeCount: number
  slicerCount: number
  timelineCount: number
  traceArrowCount: number
  noteMarkerCount: number
  notePopupCount: number
  hasDropdown: boolean
  scrollPos: { top: number; left: number }
  commentMarkerCount: number
  commentThreadCount: number
  modalTitle: string | null
  modalButtons: string[]
  hasContextMenu: boolean
  activeControls: string[]
  toastMessages: string[]
}

export interface SheetsSideObservation {
  side: 'desktop' | 'browser'
  menuPresent?: boolean
  menuEnabled?: boolean
  menuChecked?: boolean
  controlPresent?: boolean
  controlEnabled?: boolean
  dialog: DialogObservation
  messages: string[]
  docChanged: boolean
  docDiffSummary: string
  normalizedDocAfter?: unknown
  uiDiff: Record<string, { before: unknown; after: unknown }>
  sideEffects: string[]
  outputFile?: OutputFileObservation
  savedPartsDiff?: string[]
  errors: string[]
  durationMs: number
}

export interface SheetsParityRow {
  id: string
  surface: Surface
  category: string
  label: string
  verdict: Verdict
  reason: string
  outOfScope?: OutOfScopeReason
  desktop: SheetsSideObservation
  browser: SheetsSideObservation
  differences: string[]
}

export interface SurgicalEditResult {
  id: 'value' | 'formula' | 'format' | 'row' | 'chart' | 'pivot' | 'comment' | 'name' | 'picture'
  description: string
  verdict: 'same' | 'different'
  desktopChangedParts: string[]
  browserChangedParts: string[]
  untouchedPartsVerified: string[]
  desktopVsBrowserDiffs: string[]
  reason: string
}

export interface SheetsParityReport {
  generatedAt: string
  genofficeCommit: string
  desktopVersion: string
  browserVersion: string
  totalCommands: number
  totalExtras: number
  counts: Record<Verdict, number>
  surgical: SurgicalEditResult[]
  rows: SheetsParityRow[]
}
