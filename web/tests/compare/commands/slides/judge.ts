import { normalizeValue, sanitizePublicText } from '../judge.ts'
import type {
  OutputFileObservation,
  SlidesCommandSpec,
  SlidesExtraSpec,
  SlidesParityRow,
  SlidesSideObservation,
  SlidesStateSnapshot,
  Verdict,
} from './types.ts'

export { sanitizePublicText }

const SLIDES_UI_FIELDS: (keyof SlidesStateSnapshot)[] = [
  'dirty',
  'currentSlide',
  'selectedTypes',
  'activeTab',
  'visibleTabs',
  'ribbonCollapsed',
  'viewMode',
  'masterOpen',
  'slideShowOpen',
  'presenterOpen',
  'reorderOpen',
  'cropActive',
  'editPointsActive',
  'inkTool',
  'inkHidden',
  'showRuler',
  'showGrid',
  'showGuides',
  'smartGuides',
  'snapToGrid',
  'guideCount',
  'guideColors',
  'visibleThumbCount',
  'tableMergeEnabled',
  'tableGridlines',
  'autoCorrectPrefs',
  'notesOpen',
  'zoomText',
  'statusSlideText',
  'openPanes',
  'hasFindBar',
  'textEditing',
]

export function diffSlidesUi(
  before: SlidesStateSnapshot,
  after: SlidesStateSnapshot,
): Record<string, { before: unknown; after: unknown }> {
  const diff: Record<string, { before: unknown; after: unknown }> = {}
  for (const field of SLIDES_UI_FIELDS) {
    const a = JSON.stringify(before[field])
    const b = JSON.stringify(after[field])
    if (a !== b) diff[field] = { before: before[field], after: after[field] }
  }
  return diff
}

export function summarizeDeckDiff(
  beforeModel: unknown,
  afterModel: unknown,
): {
  changed: boolean
  summary: string
  normalizedAfter: unknown
} {
  const normBefore = normalizeValue(beforeModel)
  const normAfter = normalizeValue(afterModel)
  const a = JSON.stringify(normBefore)
  const b = JSON.stringify(normAfter)
  if (a === b) return { changed: false, summary: 'unchanged', normalizedAfter: normAfter }
  const delta = b.length - a.length
  const sign = delta >= 0 ? `+${delta}` : String(delta)
  return {
    changed: true,
    summary: `deck model changed (${sign} chars)`,
    normalizedAfter: normAfter,
  }
}

const TEMP_PPTX_RE =
  /\b(?:out-\d+|main|surgical|reset-\d+-\w+|reuse-source|init-main)\.(pptx|potx|pdf|png|jpg|webm|mp4|zip)\b/g

export function sanitizeSlidesText(text: string): string {
  return sanitizePublicText(text)
    .replace(TEMP_PPTX_RE, '<FILE>.$1')
    .replace(/\(\d+(?:\.\d+)?\s*[KMG]?B smaller\)/gi, '(<SIZE> smaller)')
}

function normalizeMessages(msgs: string[]): string[] {
  return msgs.map(sanitizeSlidesText).filter((m) => Boolean(m) && !/^AutoSaved \(<TIME>\)$/.test(m))
}

function normalizeComparableSideEffects(effects: string[]): string[] {
  return effects
    .filter((fx) => !fx.startsWith('download:'))
    .map(sanitizeSlidesText)
    .sort()
}

const TAB_ONLY_UI_KEYS = new Set(['activeTab', 'visibleTabs'])

function hasMeaningfulUiDiff(
  obs: SlidesSideObservation,
  id: string,
  surface: SlidesParityRow['surface'],
): boolean {
  const keys = Object.keys(obs.uiDiff)
  if (keys.length === 0) return false
  if (surface !== 'command' && id !== 'ribbon:tab-switch-and-collapse') {
    return keys.some((k) => !TAB_ONLY_UI_KEYS.has(k))
  }
  return true
}

const PRECONDITION_REJECTION_RE =
  /Select (?:a |an |at least |the )?(?:shape|object|picture|table|chart|text|slide)s? first|Cannot |No (?:text|selection|animations|ink|matches|slides|picture)|Nothing to /i

function isRejectionOnly(
  obs: SlidesSideObservation,
  msgs: string[],
  id: string,
  surface: SlidesParityRow['surface'],
): boolean {
  if (obs.docChanged || obs.outputFile || obs.sideEffects.length > 0) return false
  if (hasMeaningfulUiDiff(obs, id, surface)) return false
  return msgs.some((m) => PRECONDITION_REJECTION_RE.test(m))
}

function hasObservableEffect(
  obs: SlidesSideObservation,
  id: string,
  surface: SlidesParityRow['surface'],
  dialogReadOnly?: boolean,
): boolean {
  if (obs.docChanged) return true
  if (obs.messages.length > 0) return true
  if (obs.sideEffects.length > 0) return true
  if (obs.outputFile) return true
  if (hasMeaningfulUiDiff(obs, id, surface)) return true
  if (dialogReadOnly && obs.dialog.opened && !obs.dialog.cancelled) return true
  return false
}

function compareOutputFiles(
  desktop?: OutputFileObservation,
  browser?: OutputFileObservation,
): string[] {
  if (Boolean(desktop) !== Boolean(browser)) {
    return [`output file: desktop=${desktop?.name ?? 'none'}, browser=${browser?.name ?? 'none'}`]
  }
  if (!desktop || !browser) return []
  const diffs: string[] = []
  if (desktop.ext !== browser.ext) {
    diffs.push(`output file ext: desktop=${desktop.ext}, browser=${browser.ext}`)
  }
  if (desktop.zipParts && browser.zipParts) {
    const dOnly = desktop.zipParts.filter((p) => !browser.zipParts!.includes(p))
    const bOnly = browser.zipParts.filter((p) => !desktop.zipParts!.includes(p))
    if (dOnly.length > 0 || bOnly.length > 0) {
      diffs.push(
        `output zip parts differ (desktop-only=[${dOnly.join(',')}], browser-only=[${bOnly.join(',')}])`,
      )
    }
  }
  return diffs
}

export function judgeSlidesRow(
  meta: {
    id: string
    surface: SlidesParityRow['surface']
    category: string
    label: string
    spec: Pick<
      SlidesCommandSpec | SlidesExtraSpec,
      'outOfScope' | 'expectedAbsent' | 'allowNoOp' | 'dialogReadOnly'
    >
  },
  desktop: SlidesSideObservation,
  browser: SlidesSideObservation,
): SlidesParityRow {
  const differences: string[] = []

  if (meta.spec.expectedAbsent) {
    const reason = meta.spec.outOfScope
      ? `${meta.spec.outOfScope.bucket}: ${meta.spec.outOfScope.summary}`
      : 'absent in browser'
    if (browser.menuPresent === true && meta.surface === 'command') {
      differences.push('expected absent from menu, but menu entry is present in browser')
    }
    if (browser.controlPresent === true && meta.surface !== 'command') {
      differences.push('expected absent from UI, but control is present in browser')
    }
    const verdict: Verdict = differences.length > 0 ? 'different' : 'absent'
    return {
      id: meta.id,
      surface: meta.surface,
      category: meta.category,
      label: meta.label,
      verdict,
      reason: verdict === 'absent' ? reason : differences.join('; '),
      outOfScope: meta.spec.outOfScope,
      desktop,
      browser,
      differences,
    }
  }

  if (browser.errors.length > 0 || desktop.errors.length > 0) {
    if (browser.errors.length > 0) differences.push(`browser errors: ${browser.errors.join(' | ')}`)
    if (desktop.errors.length > 0) differences.push(`desktop errors: ${desktop.errors.join(' | ')}`)
  }

  if (desktop.menuPresent === true && browser.menuPresent === false) {
    differences.push('menu item present on desktop, absent in browser')
  }
  if (meta.surface !== 'command') {
    if (desktop.controlPresent === true && browser.controlPresent === false) {
      differences.push('UI control present on desktop, absent in browser')
    } else if (desktop.controlPresent === false && browser.controlPresent === true) {
      differences.push('UI control absent on desktop, present in browser')
    } else if (desktop.controlPresent === false && browser.controlPresent === false) {
      differences.push('UI control not found on either side')
    }
  }

  if (desktop.dialog.opened !== browser.dialog.opened) {
    differences.push(
      `dialog: desktop=${desktop.dialog.opened ? desktop.dialog.title || desktop.dialog.kind : 'none'}, ` +
        `browser=${browser.dialog.opened ? browser.dialog.title || browser.dialog.kind : 'none'}`,
    )
  } else if (desktop.dialog.opened && browser.dialog.opened) {
    if (desktop.dialog.cancelled || browser.dialog.cancelled) {
      differences.push(
        `dialog cancelled/failed to submit (desktop=${desktop.dialog.usedAction}, browser=${browser.dialog.usedAction})`,
      )
    }
    if (
      desktop.dialog.kind === 'modal' &&
      browser.dialog.kind === 'modal' &&
      desktop.dialog.title &&
      browser.dialog.title &&
      sanitizeSlidesText(desktop.dialog.title) !== sanitizeSlidesText(browser.dialog.title)
    ) {
      differences.push(
        `dialog title: desktop="${sanitizeSlidesText(desktop.dialog.title)}", browser="${sanitizeSlidesText(browser.dialog.title)}"`,
      )
    }
    if (desktop.dialog.closedAfterUse !== browser.dialog.closedAfterUse) {
      differences.push(
        `dialog close after use: desktop=${desktop.dialog.closedAfterUse}, browser=${browser.dialog.closedAfterUse}`,
      )
    }
    if (
      !meta.spec.dialogReadOnly &&
      desktop.dialog.kind === 'modal' &&
      browser.dialog.kind === 'modal' &&
      !desktop.dialog.closedAfterUse &&
      !browser.dialog.closedAfterUse
    ) {
      differences.push(
        `modal dialog remained open after submit on both sides (${sanitizeSlidesText(desktop.dialog.usedAction)})`,
      )
    }
    if (desktop.dialog.kind === browser.dialog.kind) {
      const dAct = sanitizeSlidesText(desktop.dialog.usedAction)
      const bAct = sanitizeSlidesText(browser.dialog.usedAction)
      if (dAct !== bAct) {
        differences.push(`dialog action: desktop="${dAct}", browser="${bAct}"`)
      }
    }
  }

  if (desktop.docChanged !== browser.docChanged) {
    differences.push(`deck: desktop=${desktop.docDiffSummary}, browser=${browser.docDiffSummary}`)
  } else if (desktop.docChanged && browser.docChanged) {
    const dJson = JSON.stringify(desktop.normalizedDocAfter)
    const bJson = JSON.stringify(browser.normalizedDocAfter)
    if (dJson !== bJson) {
      differences.push(
        `resulting deck differs (desktop ${dJson.length} chars vs browser ${bJson.length} chars)`,
      )
    }
  }

  const uiKeys = new Set([...Object.keys(desktop.uiDiff), ...Object.keys(browser.uiDiff)])
  for (const key of uiKeys) {
    const dVal = desktop.uiDiff[key]?.after
    const bVal = browser.uiDiff[key]?.after
    if (JSON.stringify(dVal) !== JSON.stringify(bVal)) {
      differences.push(
        `state.${key}: desktop=${JSON.stringify(dVal)}, browser=${JSON.stringify(bVal)}`,
      )
    }
  }

  const dMsgs = normalizeMessages(desktop.messages)
  const bMsgs = normalizeMessages(browser.messages)
  if (JSON.stringify(dMsgs) !== JSON.stringify(bMsgs)) {
    differences.push(`messages: desktop=${JSON.stringify(dMsgs)}, browser=${JSON.stringify(bMsgs)}`)
  }

  const dFx = normalizeComparableSideEffects(desktop.sideEffects)
  const bFx = normalizeComparableSideEffects(browser.sideEffects)
  if (JSON.stringify(dFx) !== JSON.stringify(bFx)) {
    differences.push(`side effects: desktop=${JSON.stringify(dFx)}, browser=${JSON.stringify(bFx)}`)
  }

  differences.push(...compareOutputFiles(desktop.outputFile, browser.outputFile))

  if (desktop.savedPartsDiff && desktop.savedPartsDiff.length > 0) {
    differences.push(`saved .pptx parts differ: ${desktop.savedPartsDiff.slice(0, 3).join('; ')}`)
  }

  if (
    differences.length === 0 &&
    !meta.spec.allowNoOp &&
    !meta.spec.outOfScope &&
    (isRejectionOnly(desktop, dMsgs, meta.id, meta.surface) ||
      isRejectionOnly(browser, bMsgs, meta.id, meta.surface))
  ) {
    differences.push(
      `precondition rejection without effect (${dMsgs.join(' / ') || bMsgs.join(' / ')})`,
    )
  }

  if (
    differences.length === 0 &&
    !meta.spec.allowNoOp &&
    !hasObservableEffect(desktop, meta.id, meta.surface, meta.spec.dialogReadOnly) &&
    !hasObservableEffect(browser, meta.id, meta.surface, meta.spec.dialogReadOnly)
  ) {
    differences.push(
      desktop.dialog.opened
        ? 'dialog submitted without observable deck, state, or message effect'
        : 'vacuous no-op: neither side produced a deck, dialog, state, or message change',
    )
  }

  const verdict: Verdict = differences.length === 0 ? 'same' : 'different'
  const reason =
    verdict === 'same'
      ? describeMatch(desktop, browser)
      : meta.spec.outOfScope
        ? `${meta.spec.outOfScope.bucket}: ${meta.spec.outOfScope.summary} (${differences.join('; ')})`
        : differences.join('; ')

  return {
    id: meta.id,
    surface: meta.surface,
    category: meta.category,
    label: meta.label,
    verdict,
    reason: sanitizeSlidesText(reason),
    outOfScope: meta.spec.outOfScope,
    desktop,
    browser,
    differences,
  }
}

function describeMatch(desktop: SlidesSideObservation, browser: SlidesSideObservation): string {
  const parts: string[] = []
  if (desktop.dialog.opened) {
    parts.push(
      `dialog "${sanitizeSlidesText(desktop.dialog.title || desktop.dialog.kind)}" (${desktop.dialog.usedAction})`,
    )
  }
  if (desktop.docChanged) parts.push(desktop.docDiffSummary)
  const uiKeys = Object.keys(desktop.uiDiff)
  if (uiKeys.length > 0) parts.push(`state[${uiKeys.join(',')}]`)
  const dMsgs = normalizeMessages(desktop.messages)
  if (dMsgs.length > 0) parts.push(`msg="${dMsgs[0]}"`)
  if (desktop.outputFile && browser.outputFile) parts.push(`file(${desktop.outputFile.ext})`)
  const dFx = normalizeComparableSideEffects(desktop.sideEffects)
  if (dFx.length > 0) parts.push(dFx.join(','))
  return parts.join('; ') || 'matched (no-op)'
}
