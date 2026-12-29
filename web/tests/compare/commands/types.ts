export type Surface =
  'command' | 'qat' | 'ribbon' | 'context-menu' | 'status-bar' | 'side-pane' | 'app-menu'

export type Verdict = 'same' | 'different' | 'absent'

/**
 * Exact categories from issue #6 ("Out of scope") and "Not included" (built-in AI).
 */
export type OutOfScopeBucket =
  | 'built-in-ai'
  | 'later-spec'
  | 'browser-cannot'
  | 'not-planned'
  | 'branding'
  | 'browser-spelling'
  | 'upstream-desktop-bug'

export interface OutOfScopeReason {
  bucket: OutOfScopeBucket
  summary: string
}

export type ContextId =
  | 'body-caret'
  | 'body-selection'
  | 'short-selection'
  | 'cover-page'
  | 'body-two-paras'
  | 'heading-caret'
  | 'table-caret'
  | 'table-cells'
  | 'list-caret'
  | 'picture-inline'
  | 'picture-floating'
  | 'shape-selected'
  | 'two-shapes-selected'
  | 'grouped-shape'
  | 'icon-selected'
  | 'chart-present'
  | 'header-editing'
  | 'comment-doc'
  | 'comment-resolved'
  | 'revision-doc'
  | 'misspelled-word'
  | 'footnote-doc'
  | 'field-caret'
  | 'outline-view'
  | 'split-open'
  | 'mailings-ready'
  | 'mailings-labels'
  | 'toc-ready'
  | 'tof-ready'
  | 'index-ready'
  | 'toa-ready'
  | 'citation-ready'
  | 'undo-ready'
  | 'redo-ready'
  | 'clipboard-text'
  | 'clipboard-image'
  | 'hyperlink-caret'
  | 'custom-style-set'
  | 'custom-theme'
  | 'custom-list-style'
  | 'find-open'
  | 'section-two'
  | 'document-links'

export type NativeFileKind =
  | 'image'
  | 'docx'
  | 'docx-pair'
  | 'dotx'
  | 'csv'
  | 'concordance'
  | 'theme'
  | 'save-docx'
  | 'save-dotx'
  | 'save-html'
  | 'save-md'
  | 'save-thmx'

export interface CommandSpec {
  id: string
  category: string
  context: ContextId
  payload?: string
  trigger?: 'ipc' | 'role' | 'shortcut' | 'planned'
  shortcut?: string
  dialog?: string
  dialogReadOnly?: boolean
  nativeFile?: NativeFileKind
  outOfScope?: OutOfScopeReason
  expectedAbsent?: boolean
  allowNoOp?: boolean
  note?: string
}

export interface ExtraControlSpec {
  id: string
  surface: Exclude<Surface, 'command'>
  label: string
  context: ContextId
  outOfScope?: OutOfScopeReason
  expectedAbsent?: boolean
  action: string
  dialog?: string
  dialogReadOnly?: boolean
  nativeFile?: NativeFileKind
  allowNoOp?: boolean
  note?: string
}

export interface EditorStateSnapshot {
  hasDoc: boolean
  dirty: boolean
  docJson: unknown
  subDocJson: unknown
  textPreview: string
  selection: { from: number; to: number; empty: boolean; type: string } | null
  viewMode: string
  zoom: string
  readMode: boolean
  focusMode: boolean
  darkMode: boolean
  ruler: boolean
  grid: boolean
  showMarks: boolean
  splitView: boolean
  ribbonCollapsed: boolean
  activeTab: string
  openPanes: string[]
  statusText: string
  statusPage: string
  statusWordCount: string
  statusTrack: string
  modalTitle: string | null
  modalButtons: string[]
  modalSelector: string | null
  hasContextMenu: boolean
  tableGridlines: boolean
  spellDisabled: boolean
  commentCount: number
  revisionCount: number
  textboxCount: number
  imageCount: number
  chartCount: number
  tableCount: number
  headerFooterEditing: boolean
  drawCursor: boolean
  appFlags?: string
  activeControls?: string[]
  collapsedCount?: number
  findCount?: string
  footerText?: string
  fieldCodeCount?: number
  modeLabel?: string
  spellMarkCount?: number
}

export interface DialogObservation {
  opened: boolean
  kind: 'modal' | 'native-open' | 'native-save' | 'native-message' | 'pane' | 'preview' | 'none'
  title: string
  buttons: string[]
  usedAction: string
  closedAfterUse: boolean
  cancelled?: boolean
}

export interface OutputFileObservation {
  name: string
  ext: string
  bytes: number
  textHead?: string
  zipParts?: string[]
}

export interface SideObservation {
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
  normalizedSubDocAfter?: unknown
  uiDiff: Record<string, { before: unknown; after: unknown }>
  sideEffects: string[]
  outputFile?: OutputFileObservation
  errors: string[]
  durationMs: number
}

export interface ParityRow {
  id: string
  surface: Surface
  category: string
  label: string
  verdict: Verdict
  reason: string
  outOfScope?: OutOfScopeReason
  desktop: SideObservation
  browser: SideObservation
  differences: string[]
}

export interface ParityReport {
  generatedAt: string
  genofficeCommit: string
  desktopVersion: string
  browserVersion: string
  totalCommands: number
  totalExtras: number
  counts: Record<Verdict, number>
  rows: ParityRow[]
}
