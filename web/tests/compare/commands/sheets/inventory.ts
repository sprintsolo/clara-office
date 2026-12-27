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

/**
 * Extracts every command dispatched or handled in GenOffice's Excel source files.
 * Unit tests assert that the parity specification covers every extracted entry.
 */
export function extractGenOfficeExcelInventory(): ExtractedInventory {
  const mainSrc = read('apps/sheets/src/main/sheets-main.ts')
  const appSrc = read('apps/sheets/src/renderer/App.tsx')
  const shellSrc = read('apps/sheets/src/renderer/ExcelShell.tsx')
  const ribbonSrc = read('apps/sheets/src/renderer/ribbon-actions.ts')
  const tableSrc = read('apps/sheets/src/renderer/table-design-actions.ts')
  const visualSrc = read('apps/sheets/src/renderer/visual-arrange-actions.ts')
  const pageLayoutSrc = read('apps/sheets/src/renderer/page-layout-actions.ts')
  const shortcutsSrc = read('apps/sheets/src/renderer/excel-shortcuts.ts')
  const formatShortcutsSrc = read('apps/sheets/src/renderer/excel-format-shortcuts.ts')
  const globalShortcutsSrc = read('apps/sheets/src/renderer/global-shortcuts.ts')
  const ctxMenuSrc = read('apps/sheets/src/renderer/cell-context-menu.ts')
  const redactSrc = read('apps/sheets/src/renderer/redact-menu.ts')

  // 1. Menu actions sent from installApplicationMenu in sheets-main.ts
  const menuSlice = mainSrc.slice(mainSrc.indexOf('function installApplicationMenu()'))
  const menuActions = uniq(
    [...menuSlice.matchAll(/sendMenuAction\('([^']+)'\)/g)].map((m) => `menu:${m[1]}`),
  )

  // 2. App.tsx handleRibbonCommand early branches
  const appFnStart = appSrc.indexOf('function handleRibbonCommand(command: string): void {')
  const appFnEnd = appSrc.indexOf('handleRibbonCommandImpl(ribbonContext(), command)', appFnStart)
  const appFn = appSrc.slice(appFnStart, appFnEnd)
  const appCommands = uniq([
    ...[...appFn.matchAll(/command === '([^']+)'/g)].map((m) => m[1]!),
    ...[...appFn.matchAll(/command\.startsWith\('([^']+)'\)/g)].map((m) => m[1]!),
  ])

  // 3. ExcelShell.tsx dispatchCommand branches
  const shellFnStart = shellSrc.indexOf('const dispatchCommand = (command: string): void => {')
  const shellFnEnd = shellSrc.indexOf('else onCommand(command)', shellFnStart)
  const shellFn = shellSrc.slice(shellFnStart, shellFnEnd)
  const shellCommands = uniq([
    ...[...shellFn.matchAll(/command === '([^']+)'/g)].map((m) => m[1]!),
    ...[...shellFn.matchAll(/command\.startsWith\('([^']+)'\)/g)].map((m) => m[1]!),
    ...(shellFn.includes('PASTE_SPECIAL_OPEN_SHELL_COMMAND') ? ['paste-special-open'] : []),
  ])

  // 4. ribbon-actions.ts switch cases & prefix handlers
  const ribbonSwitchCases = uniq([...ribbonSrc.matchAll(/^\s*case '([^']+)':/gm)].map((m) => m[1]!))
  const ribbonFn = ribbonSrc.slice(ribbonSrc.indexOf('export function handleRibbonCommand('))
  const ribbonPrefixCommands = uniq([
    ...[...ribbonFn.matchAll(/command === '([^']+)'/g)].map((m) => m[1]!),
    ...[...ribbonFn.matchAll(/command\.startsWith\('([^']+)'\)/g)]
      .map((m) => m[1]!)
      .filter((p) => !['table-', 'visual:', 'page-layout:', 'chart-', 'error:'].includes(p)),
    'shape-fill:',
    'shape-outline:',
  ])

  // 5. table-design-actions.ts commands
  const tableFn = tableSrc.slice(tableSrc.indexOf('export function handleTableDesignCommand('))
  const tableCommands = uniq([
    ...[...tableFn.matchAll(/command\.startsWith\('([^']+)'\)/g)].map((m) => m[1]!),
    ...[...tableFn.matchAll(/command === '([^']+)'/g)].map((m) => m[1]!),
  ])

  // 6. visual-arrange-actions.ts commands
  const visualFn = visualSrc.slice(visualSrc.indexOf('export function handleVisualCommand('))
  const visualSwitch = visualFn.slice(visualFn.indexOf('switch (group)'))
  const visualCommands = uniq([
    'visual:paste',
    ...[...visualSwitch.matchAll(/^\s*case '([^']+)':/gm)].map((m) => `visual:${m[1]}`),
  ])

  // 7. page-layout-actions.ts commands
  const plSwitch = pageLayoutSrc.slice(pageLayoutSrc.indexOf('switch (key)'))
  const pageLayoutCommands = uniq(
    [...plSwitch.matchAll(/^\s*case '([^']+)':/gm)].map((m) => `page-layout:${m[1]}`),
  )

  // 8. excel-shortcuts.ts registered command IDs
  const shortcutCommands = uniq(
    [...shortcutsSrc.matchAll(/const [A-Z0-9_]+_ID = '(genoffice\.command\.[^']+)'/g)].map(
      (m) => m[1]!,
    ),
  )

  // 9. excel-format-shortcuts.ts number & border shortcut codes
  const formatShortcuts = uniq([
    ...[...formatShortcutsSrc.matchAll(/^\s*(Backquote|Digit\d|Minus):/gm)].map(
      (m) => `format-shortcut:${m[1]}`,
    ),
  ])

  // 10. global-shortcuts.ts actions
  const globalShortcutCommands = uniq([
    ...[...globalShortcutsSrc.matchAll(/command\('([^']+)'\)/g)].map((m) => m[1]!),
    'format-cells',
    'goto-open',
  ])

  // 11. cell-context-menu.ts + redact-menu.ts commands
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
