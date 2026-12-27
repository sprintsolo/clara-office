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

export type SlidesContextId =
  | 'slide-canvas'
  | 'slide-title'
  | 'slide-text-editing'
  | 'slide-shape'
  | 'slide-two-shapes'
  | 'slide-three-shapes'
  | 'slide-group'
  | 'slide-ungrouped'
  | 'slide-picture'
  | 'slide-table'
  | 'slide-chart'
  | 'slide-smartart'
  | 'slide-smartart-org'
  | 'slide-smartart-pic'
  | 'slide-animated'
  | 'slide-ink'
  | 'slide-section'
  | 'slide-guide'
  | 'slide-clipboard'
  | 'slide-format-copied'
  | 'slide-undo-ready'
  | 'slide-redo-ready'
  | 'slide-model3d'

export type SlidesNativeFileKind =
  | 'pptx'
  | 'pptx-reuse'
  | 'outline-txt'
  | 'image'
  | 'audio'
  | 'video'
  | 'model3d'
  | 'save-pptx'
  | 'save-potx'
  | 'save-pdf'
  | 'save-video'
  | 'export-dir'

export interface SlidesCommandSpec {
  id: string
  commandId: string
  payload?: string
  category: string
  context: SlidesContextId
  dialog?: string
  nativeFile?: SlidesNativeFileKind
  outOfScope?: OutOfScopeReason
  expectedAbsent?: boolean
  allowNoOp?: boolean
  verifySaved?: boolean
  note?: string
}

export interface SlidesExtraSpec {
  id: string
  surface: Exclude<Surface, 'command'>
  label: string
  context: SlidesContextId
  action: string
  dialog?: string
  nativeFile?: SlidesNativeFileKind
  outOfScope?: OutOfScopeReason
  expectedAbsent?: boolean
  allowNoOp?: boolean
  note?: string
}

export interface SlidesTextRunSnapshot {
  bold: boolean
  italic: boolean
  underline: boolean
  strike?: boolean
  baselinePct?: number
  fontSizePx: number
  color: string
  noProof?: boolean
  lang?: string
  cap?: string
  srcFontFamily?: string
  letterSpacingPt?: number
}

export interface SlidesTableCellSnapshot {
  row: number
  col: number
  gridSpan?: number
  rowSpan?: number
  text: string
  anchor?: string
  insets?: { l: number; t: number; r: number; b: number }
  fill?: unknown
}

export interface SlidesNodeSnapshot {
  type: string
  name?: string
  x: number
  y: number
  w: number
  h: number
  rotationDeg: number
  flipH?: boolean
  flipV?: boolean
  locked: boolean
  hidden: boolean
  text: string
  align?: string
  textAnchor?: string
  textVert?: string
  textColumns?: { count: number; gapEmu: number }
  textPara?: unknown
  textRuns?: SlidesTextRunSnapshot[]
  fill?: unknown
  stroke?: unknown
  rows?: number
  cols?: number
  gridX?: number[]
  gridY?: number[]
  tableStyleFlags?: { firstRow: boolean; bandRow: boolean }
  cells?: SlidesTableCellSnapshot[]
  chartKind?: string
  smartArtLayout?: string
  smartArtRtl?: boolean
  smartArtColors?: string
  smartArtStyle?: string
  smartArtRecolor?: boolean
  smartArtItems?: unknown
  smartArtNodes?: Array<{ p: number[]; x: number; y: number }>
  model3dRot?: unknown
  childCount?: number
  childFills?: unknown[]
  childBold?: boolean[]
}

export interface SlidesSlideSnapshot {
  index: number
  hidden: boolean
  widthPx: number
  heightPx: number
  background?: unknown
  transition?: unknown
  animationCount: number
  notes: string
  commentCount: number
  nodes: SlidesNodeSnapshot[]
}

export interface SlidesDeckModel {
  slideCount: number
  slideSize: { cx: number; cy: number } | null
  readOnlyRecommended: boolean
  sections: Array<{ name: string; startIndex: number }>
  customShows: Array<{ name: string; slideCount: number }>
  showSetup: unknown
  properties: Record<string, unknown>
  slides: SlidesSlideSnapshot[]
}

export interface SlidesStateSnapshot {
  dirty: boolean
  deckModel: SlidesDeckModel | null
  currentSlide: number
  selectedTypes: string[]
  activeTab: string
  visibleTabs: string[]
  ribbonCollapsed: boolean
  viewMode: 'normal' | 'sorter' | 'notes' | 'outline' | 'reading'
  masterOpen: boolean
  slideShowOpen: boolean
  presenterOpen: boolean
  reorderOpen: boolean
  cropActive: boolean
  inkTool: string
  inkHidden: boolean
  showRuler: boolean
  showGrid: boolean
  showGuides: boolean
  smartGuides: boolean
  snapToGrid: boolean
  guideCount: number
  guideColors: string[]
  visibleThumbCount: number
  tableMergeEnabled: boolean
  tableGridlines: boolean
  autoCorrectPrefs: string
  notesOpen: boolean
  zoomText: string
  statusSlideText: string
  statusMessage: string
  openPanes: string[]
  hasFindBar: boolean
  textEditing: boolean
  toastMessages: string[]
}

export interface SlidesSideObservation {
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

export interface SlidesParityRow {
  id: string
  surface: Surface
  category: string
  label: string
  verdict: Verdict
  reason: string
  outOfScope?: OutOfScopeReason
  desktop: SlidesSideObservation
  browser: SlidesSideObservation
  differences: string[]
}

export type SlidesSurgicalEditId =
  | 'text'
  | 'shape'
  | 'picture'
  | 'table'
  | 'chart'
  | 'animation'
  | 'transition'
  | 'notes'
  | 'layout'
  | 'master'

export interface SlidesSurgicalEditResult {
  id: SlidesSurgicalEditId
  description: string
  verdict: 'same' | 'different'
  desktopChangedParts: string[]
  browserChangedParts: string[]
  untouchedPartsVerified: string[]
  desktopVsBrowserDiffs: string[]
  reason: string
}

export interface SlidesParityReport {
  generatedAt: string
  genofficeCommit: string
  desktopVersion: string
  browserVersion: string
  totalCommands: number
  totalExtras: number
  counts: Record<Verdict, number>
  surgical: SlidesSurgicalEditResult[]
  rows: SlidesParityRow[]
}
