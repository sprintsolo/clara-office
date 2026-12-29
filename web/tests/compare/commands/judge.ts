import type {
  CommandSpec,
  EditorStateSnapshot,
  ExtraControlSpec,
  OutputFileObservation,
  ParityRow,
  SideObservation,
  Verdict,
} from './types.ts'

const VOLATILE_KEYS = new Set([
  'id',
  'revId',
  'commentId',
  'dataId',
  'uid',
  'timestamp',
  'date',
  'created',
  'modified',
  'relId',
  'rId',
  'blobUrl',
  'shapeId',
  'groupId',
])

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const ISO_DATE_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g
const BLOB_RE = /(?:blob|genoffice-docx-media):\/\/[^\s"']+/g
const TEMP_DIR_RE = /(?:\/var\/folders\/[^\s"']*\/|\/tmp\/[^\s"']*\/|\/work\/(?:\d+\/)?)/g
const TEMP_FILENAME_RE = /\b(?:out-\d+|main|reset-\d+-\w+|parity-\w+)\.(html|md|dotx|docx|thmx)\b/g
const TEMP_HTML_TITLE_RE = /<title>(?:reset-\d+-\w+|parity-\w+)<\/title>/g
const AUTOSAVE_TIME_RE = /AutoSaved\s*\([^)]*\)/g
const RANDOM_DOCPR_ID_RE = /(<(?:wp:docPr|pic:cNvPr|wps:cNvPr|c:cNvPr)\b[^>]*\bid=")\d+(")/g
const RANDOM_SHAPE_NAME_RE =
  /(\bname="(?:Text ?Box|WordArt|Shape|Picture|Chart|rect|ellipse|triangle|line|roundRect) )\d+(")/g
const RANDOM_REF_BM_RE = /\b_Ref\d+\b/g
const RANDOM_EALAYOUT_ID_RE = /("id":)\d+/g

export function sanitizePublicText(text: string): string {
  const cleaned = text
    .replace(TEMP_DIR_RE, '')
    .replace(TEMP_FILENAME_RE, '<FILE>.$1')
    .replace(TEMP_HTML_TITLE_RE, '<title>main</title>')
    .replace(AUTOSAVE_TIME_RE, 'AutoSaved (<TIME>)')
    .replace(/\s+/g, ' ')
    .trim()
  const dupToast = /^(.+?)\s*\|\s*—\s*\1$/.exec(cleaned)
  return dupToast ? dupToast[1]! : cleaned
}

export function normalizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(UUID_RE, '<UUID>')
      .replace(ISO_DATE_RE, '<ISO>')
      .replace(BLOB_RE, '<MEDIA_URL>')
      .replace(TEMP_DIR_RE, '<DIR>/')
      .replace(AUTOSAVE_TIME_RE, 'AutoSaved (<TIME>)')
      .replace(RANDOM_DOCPR_ID_RE, '$1<RAND_ID>$2')
      .replace(RANDOM_SHAPE_NAME_RE, '$1<RAND_ID>$2')
      .replace(RANDOM_REF_BM_RE, '_Ref<RAND>')
      .replace(RANDOM_EALAYOUT_ID_RE, '$1<RAND>')
  }
  if (Array.isArray(value)) return value.map(normalizeValue)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (VOLATILE_KEYS.has(k)) continue
      if (k === 'src' && typeof v === 'string' && v.startsWith('data:image/')) {
        out[k] = `<DATA_IMG:${v.slice(0, 32)}:${v.length}>`
        continue
      }
      out[k] = normalizeValue(v)
    }
    return out
  }
  return value
}

const UI_FIELDS: (keyof EditorStateSnapshot)[] = [
  'dirty',
  'viewMode',
  'zoom',
  'readMode',
  'focusMode',
  'darkMode',
  'ruler',
  'grid',
  'showMarks',
  'splitView',
  'ribbonCollapsed',
  'activeTab',
  'openPanes',
  'tableGridlines',
  'spellDisabled',
  'commentCount',
  'revisionCount',
  'textboxCount',
  'imageCount',
  'chartCount',
  'tableCount',
  'headerFooterEditing',
  'drawCursor',
  'appFlags',
  'activeControls',
  'collapsedCount',
  'findCount',
  'footerText',
  'fieldCodeCount',
  'modeLabel',
  'spellMarkCount',
  'selection',
]

export function diffUi(
  before: EditorStateSnapshot,
  after: EditorStateSnapshot,
): Record<string, { before: unknown; after: unknown }> {
  const diff: Record<string, { before: unknown; after: unknown }> = {}
  for (const field of UI_FIELDS) {
    const a = JSON.stringify(before[field])
    const b = JSON.stringify(after[field])
    if (a !== b) diff[field] = { before: before[field], after: after[field] }
  }
  return diff
}

export function summarizeDocDiff(
  beforeJson: unknown,
  afterJson: unknown,
): {
  changed: boolean
  summary: string
  normalizedAfter: unknown
} {
  const normBefore = normalizeValue(beforeJson)
  const normAfter = normalizeValue(afterJson)
  const a = JSON.stringify(normBefore)
  const b = JSON.stringify(normAfter)
  if (a === b) return { changed: false, summary: 'unchanged', normalizedAfter: normAfter }
  const delta = b.length - a.length
  const sign = delta >= 0 ? `+${delta}` : String(delta)
  return {
    changed: true,
    summary: `doc JSON changed (${sign} chars)`,
    normalizedAfter: normAfter,
  }
}

function normalizeMessages(msgs: string[]): string[] {
  return msgs
    .map(sanitizePublicText)
    .filter(
      (m) => Boolean(m) && !/^AutoSaved \(<TIME>\)(?:\s*\|\s*—\s*AutoSaved \(<TIME>\))?$/.test(m),
    )
}

function normalizeComparableSideEffects(effects: string[]): string[] {
  return effects
    .filter((fx) => !fx.startsWith('download:'))
    .map(sanitizePublicText)
    .sort()
}

const TAB_ONLY_UI_KEYS = new Set(['activeTab', 'activeControls'])

function hasMeaningfulUiDiff(
  obs: SideObservation,
  id: string,
  surface: ParityRow['surface'],
): boolean {
  const keys = Object.keys(obs.uiDiff)
  if (keys.length === 0) return false
  if (surface !== 'command' && id !== 'ribbon:tab-switch-and-collapse') {
    return keys.some((k) => !TAB_ONLY_UI_KEYS.has(k))
  }
  return true
}

function hasObservableEffect(
  obs: SideObservation,
  id: string,
  surface: ParityRow['surface'],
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

function isIgnorableUiDiff(
  key: string,
  id: string,
  desktop: SideObservation,
  browser: SideObservation,
): boolean {
  if (key === 'spellMarkCount') {
    return (
      (desktop.docChanged && browser.docChanged) ||
      (id !== 'spell-ignore-once' && id !== 'spell-ignore-all' && id !== 'spell-add-word')
    )
  }
  if (key !== 'selection') return false
  return (
    (desktop.docChanged && browser.docChanged) ||
    Boolean(desktop.uiDiff.fieldCodeCount && browser.uiDiff.fieldCodeCount)
  )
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
  if (desktop.textHead !== undefined || browser.textHead !== undefined) {
    const dHead = sanitizePublicText(desktop.textHead ?? '')
    const bHead = sanitizePublicText(browser.textHead ?? '')
    if (dHead !== bHead) {
      diffs.push(`output text differs (desktop ${desktop.bytes} B vs browser ${browser.bytes} B)`)
    }
  }
  return diffs
}

export function judgeRow(
  meta: {
    id: string
    surface: ParityRow['surface']
    category: string
    label: string
    spec: Pick<
      CommandSpec | ExtraControlSpec,
      'outOfScope' | 'expectedAbsent' | 'allowNoOp' | 'dialogReadOnly'
    >
  },
  desktop: SideObservation,
  browser: SideObservation,
): ParityRow {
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
      sanitizePublicText(desktop.dialog.title) !== sanitizePublicText(browser.dialog.title)
    ) {
      differences.push(
        `dialog title: desktop="${sanitizePublicText(desktop.dialog.title)}", browser="${sanitizePublicText(browser.dialog.title)}"`,
      )
    }
    if (desktop.dialog.closedAfterUse !== browser.dialog.closedAfterUse) {
      differences.push(
        `dialog close after use: desktop=${desktop.dialog.closedAfterUse}, browser=${browser.dialog.closedAfterUse}`,
      )
    }
  }

  if (desktop.docChanged !== browser.docChanged) {
    differences.push(
      `document: desktop=${desktop.docDiffSummary}, browser=${browser.docDiffSummary}`,
    )
  } else if (desktop.docChanged && browser.docChanged) {
    const dJson = JSON.stringify(desktop.normalizedDocAfter)
    const bJson = JSON.stringify(browser.normalizedDocAfter)
    if (dJson !== bJson) {
      differences.push(
        `resulting document differs (desktop ${dJson.length} chars vs browser ${bJson.length} chars)`,
      )
    }
    const dSub = JSON.stringify(desktop.normalizedSubDocAfter)
    const bSub = JSON.stringify(browser.normalizedSubDocAfter)
    if (dSub !== bSub) {
      differences.push(
        `resulting sub-editor document differs (desktop ${dSub.length} chars vs browser ${bSub.length} chars)`,
      )
    }
  }

  const uiKeys = new Set([...Object.keys(desktop.uiDiff), ...Object.keys(browser.uiDiff)])
  for (const key of uiKeys) {
    if (isIgnorableUiDiff(key, meta.id, desktop, browser)) continue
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

  if (
    differences.length === 0 &&
    !meta.spec.allowNoOp &&
    !hasObservableEffect(desktop, meta.id, meta.surface, meta.spec.dialogReadOnly) &&
    !hasObservableEffect(browser, meta.id, meta.surface, meta.spec.dialogReadOnly)
  ) {
    differences.push(
      desktop.dialog.opened
        ? 'dialog submitted without observable document, state, or message effect'
        : 'vacuous no-op: neither side produced a document, dialog, state, or message change',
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
    reason: sanitizePublicText(reason),
    outOfScope: meta.spec.outOfScope,
    desktop,
    browser,
    differences,
  }
}

function describeMatch(desktop: SideObservation, browser: SideObservation): string {
  const parts: string[] = []
  if (desktop.dialog.opened) {
    parts.push(
      `dialog "${sanitizePublicText(desktop.dialog.title || desktop.dialog.kind)}" (${desktop.dialog.usedAction})`,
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
