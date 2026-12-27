import { allCanonicalSlidesCommands, commandCoverageKey } from './inventory.ts'
import type { OutOfScopeReason, SlidesCommandSpec, SlidesContextId } from './types.ts'

const oos = (bucket: OutOfScopeReason['bucket'], summary: string): OutOfScopeReason => ({
  bucket,
  summary,
})

const cmd = (
  id: string,
  category: string,
  context: SlidesContextId,
  extra: Partial<SlidesCommandSpec> = {},
): SlidesCommandSpec => {
  const colon = id.indexOf(':')
  const commandId = extra.commandId ?? (colon > 0 ? id.slice(0, colon) : id)
  const payload = extra.payload ?? (colon > 0 ? id.slice(colon + 1) : undefined)
  return {
    id,
    commandId,
    ...(payload !== undefined ? { payload } : {}),
    category,
    context,
    ...extra,
  }
}

export const SLIDES_COMMAND_SPECS: readonly SlidesCommandSpec[] = [
  cmd('open', 'File', 'slide-canvas', { nativeFile: 'pptx' }),
  cmd('open-recent', 'File', 'slide-canvas', {
    expectedAbsent: true,
    outOfScope: oos(
      'browser-cannot',
      'a standalone browser page cannot reopen arbitrary disk paths from Open Recent',
    ),
  }),
  cmd('save', 'File', 'slide-undo-ready', { verifySaved: true }),
  cmd('new-from-template', 'File', 'slide-canvas', {
    nativeFile: 'pptx',
    dialog: 'new-from-template',
  }),
  cmd('save-as', 'File', 'slide-canvas', { nativeFile: 'save-pptx', dialog: 'co-save' }),
  cmd('save-as-template', 'File', 'slide-canvas', {
    nativeFile: 'save-potx',
    dialog: 'co-template-save',
  }),
  cmd('name-with-ai', 'File', 'slide-canvas', {
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI file naming is removed in browser'),
  }),
  cmd('export-pdf', 'File', 'slide-canvas', {
    nativeFile: 'save-pdf',
    outOfScope: oos(
      'browser-cannot',
      'writing a PDF directly without the browser print dialog is not possible in browser',
    ),
  }),
  cmd('export-images', 'File', 'slide-canvas', {
    nativeFile: 'export-dir',
    outOfScope: oos(
      'browser-cannot',
      'desktop exports PNGs into a chosen folder; browser downloads them together as a ZIP archive',
    ),
  }),
  cmd('export-images-jpg', 'File', 'slide-canvas', {
    nativeFile: 'export-dir',
    outOfScope: oos(
      'browser-cannot',
      'desktop exports JPEGs into a chosen folder; browser downloads them together as a ZIP archive',
    ),
  }),
  cmd('export-video', 'File', 'slide-canvas', {
    nativeFile: 'save-video',
    dialog: 'export-video',
  }),
  cmd('file-move', 'File', 'slide-canvas', {
    expectedAbsent: true,
    outOfScope: oos('browser-cannot', 'a browser page cannot move a file on disk'),
  }),
  cmd('file-rename', 'File', 'slide-canvas', {
    expectedAbsent: true,
    outOfScope: oos('browser-cannot', 'a browser page cannot rename a file on disk'),
  }),
  cmd('always-read-only', 'File', 'slide-canvas'),
  cmd('page-setup', 'File', 'slide-canvas', { dialog: 'page-setup' }),
  cmd('print', 'File', 'slide-canvas', {
    dialog: 'print',
    outOfScope: oos(
      'browser-cannot',
      'desktop prints directly via OS printers; browser opens the browser print dialog',
    ),
  }),
  cmd('properties', 'File', 'slide-canvas', { dialog: 'properties' }),

  cmd('undo', 'Edit', 'slide-undo-ready'),
  cmd('redo', 'Edit', 'slide-redo-ready'),
  cmd('cut', 'Edit', 'slide-shape'),
  cmd('copy', 'Edit', 'slide-shape'),
  cmd('paste', 'Edit', 'slide-clipboard'),
  cmd('paste-special', 'Edit', 'slide-clipboard', { dialog: 'paste-special' }),
  cmd('paste-match-formatting', 'Edit', 'slide-clipboard'),
  cmd('clear', 'Edit', 'slide-shape'),
  cmd('duplicate', 'Edit', 'slide-shape'),
  cmd('delete-slide', 'Edit', 'slide-canvas'),
  cmd('remove-section', 'Edit', 'slide-section'),
  cmd('rename-section', 'Edit', 'slide-section', { dialog: 'rename-section' }),
  cmd('find', 'Edit', 'slide-canvas', { dialog: 'find' }),
  cmd('replace', 'Edit', 'slide-canvas', { dialog: 'replace' }),
  cmd('replace-fonts', 'Edit', 'slide-canvas', { dialog: 'replace-fonts' }),
  cmd('theme-colors', 'Edit', 'slide-canvas', { dialog: 'theme-colors' }),

  cmd('view-normal', 'View', 'slide-canvas'),
  cmd('view-sorter', 'View', 'slide-canvas'),
  cmd('view-notes', 'View', 'slide-canvas'),
  cmd('view-outline', 'View', 'slide-canvas'),
  cmd('view-reading', 'View', 'slide-canvas'),
  cmd('slide-master', 'View', 'slide-canvas'),
  cmd('handout-master', 'View', 'slide-canvas'),
  cmd('notes-master', 'View', 'slide-canvas'),
  cmd('header-footer', 'View', 'slide-canvas', { dialog: 'header-footer' }),
  cmd('toggle-ruler', 'View', 'slide-canvas'),
  cmd('toggle-guides', 'View', 'slide-canvas'),
  cmd('toggle-smart-guides', 'View', 'slide-canvas'),
  cmd('toggle-gridlines', 'View', 'slide-canvas'),
  cmd('toggle-snap-to-grid', 'View', 'slide-canvas'),
  cmd('grid-options', 'View', 'slide-canvas', { dialog: 'grid-options' }),
  cmd('add-guide:v', 'View', 'slide-canvas'),
  cmd('add-guide:h', 'View', 'slide-canvas'),
  cmd('delete-guide:0', 'View', 'slide-guide'),
  cmd('guide-color:0:#FF5500', 'View', 'slide-guide'),
  cmd('zoom-fit', 'View', 'slide-canvas'),
  cmd('zoom-in', 'View', 'slide-canvas'),
  cmd('zoom-out', 'View', 'slide-canvas'),
  cmd('zoom-reset', 'View', 'slide-canvas'),
  cmd('zoom-dialog', 'View', 'slide-canvas', { dialog: 'view-zoom' }),

  cmd('new-slide', 'Insert', 'slide-canvas'),
  cmd('duplicate-slide', 'Insert', 'slide-canvas'),
  cmd('reuse-slides', 'Insert', 'slide-canvas', { nativeFile: 'pptx-reuse' }),
  cmd('import-outline', 'Insert', 'slide-canvas', { nativeFile: 'outline-txt' }),
  cmd('add-section', 'Insert', 'slide-canvas'),
  cmd('new-comment', 'Insert', 'slide-canvas'),
  cmd('insert-text-box', 'Insert', 'slide-canvas'),
  cmd('insert-wordart', 'Insert', 'slide-canvas'),
  cmd('insert-date-time', 'Insert', 'slide-text-editing'),
  cmd('insert-slide-number', 'Insert', 'slide-text-editing'),
  cmd('insert-table', 'Insert', 'slide-canvas', { dialog: 'insert-table' }),
  cmd('insert-chart:bar', 'Insert', 'slide-canvas'),
  cmd('insert-chart:pie', 'Insert', 'slide-canvas'),
  cmd('insert-smartart:list', 'Insert', 'slide-canvas'),
  cmd('insert-smartart:process', 'Insert', 'slide-canvas'),
  cmd('insert-picture', 'Insert', 'slide-canvas', { nativeFile: 'image' }),
  cmd('insert-audio', 'Insert', 'slide-canvas', { nativeFile: 'audio' }),
  cmd('insert-video', 'Insert', 'slide-canvas', { nativeFile: 'video' }),
  cmd('insert-equation', 'Insert', 'slide-canvas', { dialog: 'insert-equation' }),
  cmd('insert-symbol', 'Insert', 'slide-text-editing', { dialog: 'insert-symbol' }),
  cmd('insert-shape:rect', 'Insert', 'slide-canvas'),
  cmd('insert-shape:ellipse', 'Insert', 'slide-canvas'),
  cmd('insert-3d-model', 'Insert', 'slide-canvas', { nativeFile: 'model3d' }),
  cmd('insert-zoom:summary', 'Insert', 'slide-canvas', { dialog: 'insert-zoom' }),
  cmd('insert-zoom:section', 'Insert', 'slide-section', { dialog: 'insert-zoom' }),
  cmd('insert-zoom:slide', 'Insert', 'slide-canvas', { dialog: 'insert-zoom' }),
  cmd('insert-action-button:actionButtonHome', 'Insert', 'slide-canvas'),
  cmd('action-settings', 'Insert', 'slide-shape', { dialog: 'action-settings' }),
  cmd('insert-object', 'Insert', 'slide-canvas', {
    dialog: 'insert-object',
  }),
  cmd('record-audio', 'Insert', 'slide-canvas', {
    dialog: 'record-audio',
  }),
  cmd('insert-screenshot', 'Insert', 'slide-canvas', {
    dialog: 'insert-screenshot',
    outOfScope: oos(
      'browser-cannot',
      'browser uses screen-sharing permission prompt instead of listing desktop OS window thumbnails',
    ),
  }),
  cmd('hyperlink', 'Insert', 'slide-shape', { dialog: 'hyperlink' }),

  cmd('font-dialog', 'Format', 'slide-title', { dialog: 'font-dialog' }),
  cmd('paragraph-dialog', 'Format', 'slide-title', { dialog: 'paragraph-dialog' }),
  cmd('columns-dialog', 'Format', 'slide-title', { dialog: 'columns-dialog' }),
  cmd('text-direction:vert', 'Format', 'slide-title'),
  cmd('text-anchor:bottom', 'Format', 'slide-title'),
  cmd('columns:2', 'Format', 'slide-title'),
  cmd('convert-to-smartart:list', 'Format', 'slide-title'),
  cmd('smartart-add-shape:after', 'SmartArt', 'slide-smartart'),
  cmd('smartart-right-to-left', 'SmartArt', 'slide-smartart'),
  cmd('smartart-add-bullet', 'SmartArt', 'slide-smartart'),
  cmd('smartart-text-pane', 'SmartArt', 'slide-smartart'),
  cmd('smartart-promote', 'SmartArt', 'slide-smartart'),
  cmd('smartart-demote', 'SmartArt', 'slide-smartart'),
  cmd('smartart-move-before', 'SmartArt', 'slide-smartart'),
  cmd('smartart-move-after', 'SmartArt', 'slide-smartart'),
  cmd('smartart-branch:leftHanging', 'SmartArt', 'slide-smartart-org'),
  cmd('smartart-layout:process', 'SmartArt', 'slide-smartart'),
  cmd('smartart-colors:accent2', 'SmartArt', 'slide-smartart'),
  cmd('smartart-recolor-pictures', 'SmartArt', 'slide-smartart-pic'),
  cmd('smartart-style:intense', 'SmartArt', 'slide-smartart'),
  cmd('smartart-reset', 'SmartArt', 'slide-smartart'),
  cmd('smartart-convert:shapes', 'SmartArt', 'slide-smartart'),
  cmd('smartart-convert:text', 'SmartArt', 'slide-smartart'),
  cmd('align-left', 'Format', 'slide-title'),
  cmd('align-center', 'Format', 'slide-title'),
  cmd('align-right', 'Format', 'slide-title'),
  cmd('align-justify', 'Format', 'slide-title'),
  cmd('pick-up-style', 'Format', 'slide-shape'),
  cmd('apply-style', 'Format', 'slide-format-copied'),
  cmd('animation-painter', 'Format', 'slide-animated'),
  cmd('slide-background', 'Format', 'slide-canvas'),
  cmd('crop', 'Format', 'slide-picture'),
  cmd('format-object', 'Format', 'slide-shape'),
  cmd('format-object:size', 'Format', 'slide-shape'),

  cmd('bring-to-front', 'Arrange', 'slide-shape'),
  cmd('send-to-back', 'Arrange', 'slide-shape'),
  cmd('bring-forward', 'Arrange', 'slide-shape'),
  cmd('send-backward', 'Arrange', 'slide-shape'),
  cmd('group', 'Arrange', 'slide-two-shapes'),
  cmd('ungroup', 'Arrange', 'slide-group'),
  cmd('regroup', 'Arrange', 'slide-ungrouped', {
    allowNoOp: true,
    note: 'Upstream GenOffice keeps Regroup disabled on desktop and browser (arrange-actions.ts / appendRawElements)',
  }),
  cmd('selection-pane', 'Arrange', 'slide-canvas'),
  cmd('rotate-left', 'Arrange', 'slide-shape'),
  cmd('rotate-right', 'Arrange', 'slide-shape'),
  cmd('flip-horizontal', 'Arrange', 'slide-shape'),
  cmd('flip-vertical', 'Arrange', 'slide-shape'),
  cmd('align-objects:left', 'Arrange', 'slide-two-shapes'),
  cmd('align-objects:center-h', 'Arrange', 'slide-two-shapes'),
  cmd('align-objects:right', 'Arrange', 'slide-two-shapes'),
  cmd('align-objects:top', 'Arrange', 'slide-two-shapes'),
  cmd('align-objects:center-v', 'Arrange', 'slide-two-shapes'),
  cmd('align-objects:bottom', 'Arrange', 'slide-two-shapes'),
  cmd('align-objects:distribute-h', 'Arrange', 'slide-three-shapes'),
  cmd('align-objects:distribute-v', 'Arrange', 'slide-three-shapes'),
  cmd('align-to-slide', 'Arrange', 'slide-two-shapes'),
  cmd('align-selected-objects', 'Arrange', 'slide-two-shapes'),
  cmd('reorder-objects', 'Arrange', 'slide-shape'),
  cmd('reorder-overlapping-objects', 'Arrange', 'slide-shape'),
  cmd('toggle-lock', 'Arrange', 'slide-shape'),
  cmd('ink-eraser:stroke', 'Draw', 'slide-ink'),
  cmd('ink-lasso', 'Draw', 'slide-ink'),
  cmd('hide-ink', 'Draw', 'slide-ink'),
  cmd('delete-ink:slide', 'Draw', 'slide-ink'),
  cmd('delete-ink:presentation', 'Draw', 'slide-ink'),

  cmd('spelling', 'Tools', 'slide-canvas', {
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI proofreading menu entry is removed in browser'),
  }),
  cmd('thesaurus', 'Tools', 'slide-text-editing'),
  cmd('translate', 'Tools', 'slide-canvas', {
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI translation is removed in browser'),
  }),
  cmd('proofing-language', 'Tools', 'slide-title', { dialog: 'proofing-language' }),
  cmd('autocorrect-options', 'Tools', 'slide-canvas', { dialog: 'autocorrect-options' }),

  cmd('play-from-start', 'Slide Show', 'slide-canvas'),
  cmd('play-from-current', 'Slide Show', 'slide-canvas'),
  cmd('custom-shows', 'Slide Show', 'slide-canvas', { dialog: 'custom-shows' }),
  cmd('presenter-view', 'Slide Show', 'slide-canvas', {
    outOfScope: oos(
      'browser-cannot',
      'desktop opens the audience window only when a second OS monitor is connected; browser opens the audience window in a child browser window',
    ),
  }),
  cmd('rehearse-timings', 'Slide Show', 'slide-canvas'),
  cmd('record-slide-show', 'Slide Show', 'slide-canvas'),
  cmd('hide-slide', 'Slide Show', 'slide-canvas'),
  cmd('set-up-show', 'Slide Show', 'slide-canvas', { dialog: 'set-up-show' }),
  cmd('reset-slide', 'Slide', 'slide-title'),
  cmd('preview-transition', 'Slide', 'slide-canvas'),
  cmd('remove-all-sections', 'Slide', 'slide-section'),
  cmd('collapse-sections', 'Slide', 'slide-section'),
  cmd('expand-sections', 'Slide', 'slide-section'),

  cmd('table-insert-row-above', 'Table', 'slide-table'),
  cmd('table-insert-row-below', 'Table', 'slide-table'),
  cmd('table-insert-col-left', 'Table', 'slide-table'),
  cmd('table-insert-col-right', 'Table', 'slide-table'),
  cmd('table-delete-row', 'Table', 'slide-table'),
  cmd('table-delete-col', 'Table', 'slide-table'),
  cmd('table-delete', 'Table', 'slide-table'),
  cmd('table-merge-cells', 'Table', 'slide-table'),
  cmd('table-split-cell', 'Table', 'slide-table', { dialog: 'table-split-cell' }),
  cmd('table-cell-top', 'Table', 'slide-table'),
  cmd('table-cell-middle', 'Table', 'slide-table'),
  cmd('table-cell-bottom', 'Table', 'slide-table'),
  cmd('table-cell-margins:narrow', 'Table', 'slide-table'),
  cmd('table-cell-margins:custom', 'Table', 'slide-table', { dialog: 'table-cell-margins' }),
  cmd('table-distribute-rows', 'Table', 'slide-table'),
  cmd('table-distribute-cols', 'Table', 'slide-table'),
  cmd('table-select:table', 'Table', 'slide-table'),
  cmd('table-select:rows', 'Table', 'slide-table'),
  cmd('table-select:cols', 'Table', 'slide-table'),
  cmd('table-view-gridlines', 'Table', 'slide-table'),
]

export function validateSlidesCommandSpecs(): readonly SlidesCommandSpec[] {
  const seen = new Set<string>()
  const covered = new Set<string>()
  for (const spec of SLIDES_COMMAND_SPECS) {
    if (seen.has(spec.id)) throw new Error(`Duplicate Slides command spec id: ${spec.id}`)
    seen.add(spec.id)
    covered.add(commandCoverageKey(spec.id))
    covered.add(spec.commandId)
  }
  const canonical = allCanonicalSlidesCommands()
  const missing = canonical.filter((id) => !covered.has(id))
  if (missing.length > 0) {
    throw new Error(
      `Slides command specs missing canonical GenOffice commands: ${missing.join(', ')}`,
    )
  }
  return SLIDES_COMMAND_SPECS
}
