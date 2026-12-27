import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { repository } from '../../sides.ts'

export interface ExtractedInventory {
  menuActions: string[]
  appCommands: string[]
  shellCommands: string[]
  ribbonSwitchCases: string[]
  ribbonPrefixCommands: string[]
  tableCommands: string[]
  visualCommands: string[]
  pageLayoutCommands: string[]
  shortcutCommands: string[]
  formatShortcuts: string[]
  globalShortcutCommands: string[]
  contextMenuCommands: string[]
}

const read = (rel: string) => readFileSync(join(repository, rel), 'utf8')

function uniq(list: Iterable<string>): string[] {
  return [...new Set(list)].sort()
}

function mustIndexOf(src: string, marker: string, label: string, fromIndex = 0): number {
  const idx = src.indexOf(marker, fromIndex)
  if (idx === -1) {
    throw new Error(`Inventory anchor not found for ${label}: ${marker}`)
  }
  return idx
}

export function extractGenOfficeExcelInventory(): ExtractedInventory {
  const mainSrc = read('apps/sheets/src/main/sheets-main.ts')
  const appSrc = read('apps/sheets/src/renderer/App.tsx')
  const shellSrc = read('apps/sheets/src/renderer/ExcelShell.tsx')
  const ribbonSrc = read('apps/sheets/src/renderer/ribbon-actions.ts')
  const tableSrc = read('apps/sheets/src/renderer/table-design-actions.ts')
  const visualSrc = read('apps/sheets/src/renderer/visual-arrange-actions.ts')
  const pageLayoutSrc = read('apps/sheets/src/renderer/page-layout-actions.ts')
  const shortcutsSrc = read('apps/sheets/src/renderer/excel-shortcuts.ts')
  const jumpNavSrc = read('apps/sheets/src/renderer/excel-jump-nav.ts')
  const formatShortcutsSrc = read('apps/sheets/src/renderer/excel-format-shortcuts.ts')
  const globalShortcutsSrc = read('apps/sheets/src/renderer/global-shortcuts.ts')
  const ctxMenuSrc = read('apps/sheets/src/renderer/cell-context-menu.ts')
  const redactSrc = read('apps/sheets/src/renderer/redact-menu.ts')

  const menuSlice = mainSrc.slice(
    mustIndexOf(mainSrc, 'function installApplicationMenu()', 'sheets-main menu'),
  )
  const menuActions = uniq(
    [...menuSlice.matchAll(/sendMenuAction\('([^']+)'\)/g)].map((m) => `menu:${m[1]}`),
  )

  const appFnStart = mustIndexOf(
    appSrc,
    'function handleRibbonCommand(command: string): void {',
    'App.tsx handleRibbonCommand start',
  )
  const appFnEnd = mustIndexOf(
    appSrc,
    'handleRibbonCommandImpl(ribbonContext(), command)',
    'App.tsx handleRibbonCommand end',
    appFnStart,
  )
  const appFn = appSrc.slice(appFnStart, appFnEnd)
  const appCommands = uniq([
    ...[...appFn.matchAll(/command === '([^']+)'/g)].map((m) => m[1]!),
    ...[...appFn.matchAll(/command\.startsWith\('([^']+)'\)/g)].map((m) => m[1]!),
  ])

  const shellFnStart = mustIndexOf(
    shellSrc,
    'const dispatchCommand = (command: string): void => {',
    'ExcelShell dispatchCommand start',
  )
  const shellFnEnd = mustIndexOf(
    shellSrc,
    'else onCommand(command)',
    'ExcelShell dispatchCommand end',
    shellFnStart,
  )
  const shellFn = shellSrc.slice(shellFnStart, shellFnEnd)
  const shellCommands = uniq([
    ...[...shellFn.matchAll(/command === '([^']+)'/g)].map((m) => m[1]!),
    ...[...shellFn.matchAll(/command\.startsWith\('([^']+)'\)/g)].map((m) => m[1]!),
    ...(shellFn.includes('PASTE_SPECIAL_OPEN_SHELL_COMMAND') ? ['paste-special-open'] : []),
  ])

  const ribbonSwitchCases = uniq([...ribbonSrc.matchAll(/^\s*case '([^']+)':/gm)].map((m) => m[1]!))
  const ribbonFn = ribbonSrc.slice(
    mustIndexOf(ribbonSrc, 'export function handleRibbonCommand(', 'ribbon-actions handler'),
  )
  const ribbonPrefixCommands = uniq([
    ...[...ribbonFn.matchAll(/command === '([^']+)'/g)].map((m) => m[1]!),
    ...[...ribbonFn.matchAll(/command\.startsWith\('([^']+)'\)/g)]
      .map((m) => m[1]!)
      .filter((p) => !['table-', 'visual:', 'page-layout:', 'chart-', 'error:'].includes(p)),
    'shape-fill:',
    'shape-outline:',
  ])

  const tableFn = tableSrc.slice(
    mustIndexOf(tableSrc, 'export function handleTableDesignCommand(', 'table-design handler'),
  )
  const tableCommands = uniq([
    ...[...tableFn.matchAll(/command\.startsWith\('([^']+)'\)/g)].map((m) => m[1]!),
    ...[...tableFn.matchAll(/command === '([^']+)'/g)].map((m) => m[1]!),
  ])

  const visualFn = visualSrc.slice(
    mustIndexOf(visualSrc, 'export function handleVisualCommand(', 'visual-arrange handler'),
  )
  const visualSwitch = visualFn.slice(mustIndexOf(visualFn, 'switch (group)', 'visual switch'))
  const visualCommands = uniq([
    'visual:paste',
    ...[...visualSwitch.matchAll(/^\s*case '([^']+)':/gm)].map((m) => `visual:${m[1]}`),
  ])

  const plSwitch = pageLayoutSrc.slice(
    mustIndexOf(pageLayoutSrc, 'switch (key)', 'page-layout switch'),
  )
  const pageLayoutCommands = uniq(
    [...plSwitch.matchAll(/^\s*case '([^']+)':/gm)].map((m) => `page-layout:${m[1]}`),
  )

  const shortcutCommands = uniq([
    ...[...shortcutsSrc.matchAll(/const [A-Z0-9_]+_ID = '(genoffice\.command\.[^']+)'/g)].map(
      (m) => m[1]!,
    ),
    ...[...jumpNavSrc.matchAll(/const [A-Z0-9_]+_ID = '(genoffice\.command\.[^']+)'/g)].map(
      (m) => m[1]!,
    ),
  ])

  const formatShortcuts = uniq([
    ...[...formatShortcutsSrc.matchAll(/^\s*(Backquote|Digit\d|Minus):/gm)].map(
      (m) => `format-shortcut:${m[1]}`,
    ),
  ])

  const globalShortcutCommands = uniq([
    ...[...globalShortcutsSrc.matchAll(/command\('([^']+)'\)/g)].map((m) => m[1]!),
    'format-cells',
    'goto-open',
  ])

  const contextMenuCommands = uniq([
    ...[...ctxMenuSrc.matchAll(/export const [A-Z_]+_COMMAND_ID = '([^']+)'/g)]
      .map((m) => m[1]!)
      .filter((id) => id !== 'genoffice.ctx.shell-command'),
    ...[...redactSrc.matchAll(/export const HIDE_SELECTION_COMMAND_ID = '([^']+)'/g)].map(
      (m) => m[1]!,
    ),
  ])

  return {
    menuActions,
    appCommands,
    shellCommands,
    ribbonSwitchCases,
    ribbonPrefixCommands,
    tableCommands,
    visualCommands,
    pageLayoutCommands,
    shortcutCommands,
    formatShortcuts,
    globalShortcutCommands,
    contextMenuCommands,
  }
}

/**
 * Normalizes a command identifier to its family root for coverage assertions.
 */
export function commandCoverageKey(id: string): string {
  const bare = id.endsWith(':') ? id.slice(0, -1) : id
  if (bare.startsWith('chart-type-')) return 'chart-type-'
  const colonIdx = bare.indexOf(':')
  if (colonIdx > 0) {
    const prefix = bare.slice(0, colonIdx + 1)
    if (
      [
        'menu:',
        'visual:',
        'page-layout:',
        'format-shortcut:',
        'outline-group:',
        'outline-ungroup:',
        'outline-hide-detail:',
        'outline-show-detail:',
        'paste-special:',
        'create-names:',
        'calc-mode:',
        'format-painter:',
      ].includes(prefix)
    ) {
      const parts = bare.split(':')
      if (prefix === 'visual:' || prefix === 'page-layout:') {
        return `${parts[0]}:${parts[1]}`
      }
      return bare
    }
    return bare.slice(0, colonIdx)
  }
  return bare
}

export function allCanonicalExcelCommands(): string[] {
  const inv = extractGenOfficeExcelInventory()
  const keys = new Set<string>()
  for (const list of Object.values(inv)) {
    for (const item of list) keys.add(commandCoverageKey(item))
  }
  return [...keys].sort()
}
