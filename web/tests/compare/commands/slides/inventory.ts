import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { repository } from '../../sides.ts'

export interface ExtractedSlidesInventory {
  commands: string[]
  menuCommands: string[]
  menuPayloadCommands: string[]
  menuSlots: string[]
  menuRoles: string[]
  handlerCommands: string[]
  arrangeCommands: string[]
  shortcutKeys: string[]
  contextMenuKinds: string[]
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

export function extractGenOfficeSlidesInventory(): ExtractedSlidesInventory {
  const commandsSrc = read('apps/slides/src/shared/commands.ts')
  const menuLayoutSrc = read('apps/slides/src/shared/menu-layout.ts')
  const menuCmdsSrc = read('apps/slides/src/renderer/commands/menu-commands.ts')
  const arrangeSrc = read('apps/slides/src/renderer/commands/arrange-menu.ts')
  const keyboardSrc = read('apps/slides/src/renderer/keyboard-actions.ts')
  const ctxMenuSrc = read('apps/slides/src/renderer/context-menu-items.ts')

  const cmdsStart = mustIndexOf(commandsSrc, 'export const COMMANDS = {', 'commands.ts start')
  const cmdsEnd = mustIndexOf(
    commandsSrc,
    '} as const satisfies Record<string, CommandDef>',
    'commands.ts end',
    cmdsStart,
  )
  const cmdsSlice = commandsSrc.slice(cmdsStart, cmdsEnd)
  const commands = uniq(
    [...cmdsSlice.matchAll(/^ {2}(?:'([a-z0-9-]+)'|([a-z][a-z0-9]*)):\s*\{/gm)].map(
      (m) => (m[1] ?? m[2])!,
    ),
  )

  const layoutStart = mustIndexOf(
    menuLayoutSrc,
    'export const MENU_LAYOUT = [',
    'menu-layout.ts start',
  )
  const layoutEnd = mustIndexOf(
    menuLayoutSrc,
    '] as const satisfies readonly MenuTop[]',
    'menu-layout.ts end',
    layoutStart,
  )
  const layoutSlice = menuLayoutSrc.slice(layoutStart, layoutEnd)

  const knownCommands = new Set(commands)
  const menuCommands = uniq(
    [...layoutSlice.matchAll(/'([a-z0-9-]+)'/g)]
      .map((m) => m[1]!)
      .filter((id) => knownCommands.has(id)),
  )
  const menuPayloadCommands = uniq(
    [...layoutSlice.matchAll(/\{([^{}]*\bcmd:\s*'([a-z0-9-]+)'[^{}]*)\}/g)].map((m) => {
      const payload = /\bpayload:\s*'([^']+)'/.exec(m[1]!)?.[1]
      return payload ? `${m[2]}:${payload}` : m[2]!
    }),
  )
  const menuSlots = uniq([...layoutSlice.matchAll(/slot:\s*'([^']+)'/g)].map((m) => `slot:${m[1]}`))
  const menuRoles = uniq(
    [...layoutSlice.matchAll(/\{\s*role:\s*'([^']+)'\s*,\s*label:/g)].map((m) => `role:${m[1]}`),
  )

  const handlersStart = mustIndexOf(
    menuCmdsSrc,
    'export const MENU_HANDLERS: Record<CommandId, Handler> = {',
    'menu-commands.ts MENU_HANDLERS start',
  )
  const handlersEnd = mustIndexOf(
    menuCmdsSrc,
    '\n}\n\nconst MASTER_VIEWS',
    'menu-commands.ts MENU_HANDLERS end',
    handlersStart,
  )
  const handlersSlice = menuCmdsSrc.slice(handlersStart, handlersEnd)
  const handlerCommands = uniq(
    [...handlersSlice.matchAll(/^ {2}(?:'([a-z0-9-]+)'|([a-z][a-z0-9]*)):\s*/gm)].map(
      (m) => (m[1] ?? m[2])!,
    ),
  )

  const arrangeStart = mustIndexOf(
    arrangeSrc,
    'export const REORDER_ROWS',
    'arrange-menu.ts REORDER_ROWS start',
  )
  const arrangeEnd = mustIndexOf(
    arrangeSrc,
    'export const ARRANGE_SECTIONS',
    'arrange-menu.ts ARRANGE_SECTIONS end',
    arrangeStart,
  )
  const arrangeSlice = arrangeSrc.slice(arrangeStart, arrangeEnd)
  const arrangeCommands = uniq([
    ...[...arrangeSlice.matchAll(/row\('([a-z0-9-]+)'/g)].map((m) => m[1]!),
    ...[...arrangeSlice.matchAll(/align\('([a-z0-9-]+)'/g)].map((m) => `align-objects:${m[1]}`),
    ...[...arrangeSlice.matchAll(/cmd:\s*'([a-z0-9-]+)'(?:,\s*payload:\s*'([^']+)')?/g)].map((m) =>
      m[2] ? `${m[1]}:${m[2]}` : m[1]!,
    ),
  ])

  const kbStart = mustIndexOf(
    keyboardSrc,
    'export function handleGlobalKeydown(',
    'keyboard-actions.ts handleGlobalKeydown start',
  )
  const kbEnd = mustIndexOf(
    keyboardSrc,
    'async function commitTransforms(',
    'keyboard-actions.ts commitTransforms end',
    kbStart,
  )
  const kbSlice = keyboardSrc.slice(kbStart, kbEnd)
  const shortcutKeys = uniq([
    ...[...kbSlice.matchAll(/e\.key === '([^']+)'/g)].map((m) => `key:${m[1]}`),
    ...['l', 'e', 'r', 'j', 'b', 'i', 'u'].map((k) => `key:mod+${k}`),
  ])

  const ctxStart = mustIndexOf(
    ctxMenuSrc,
    'export function buildCtxItems(',
    'context-menu-items.ts buildCtxItems start',
  )
  const ctxEnd = mustIndexOf(
    ctxMenuSrc,
    'function lockItems(',
    'context-menu-items.ts lockItems end',
    ctxStart,
  )
  const ctxSlice = ctxMenuSrc.slice(ctxStart, ctxEnd)
  const contextMenuKinds = uniq([
    ...[...ctxSlice.matchAll(/ctxMenu\.kind === '([^']+)'/g)].map((m) => m[1]!),
    'table-cell',
    'object',
  ])

  return {
    commands,
    menuCommands,
    menuPayloadCommands,
    menuSlots,
    menuRoles,
    handlerCommands,
    arrangeCommands,
    shortcutKeys,
    contextMenuKinds,
  }
}

export function commandCoverageKey(id: string): string {
  const colonIdx = id.indexOf(':')
  return colonIdx > 0 ? id.slice(0, colonIdx) : id
}

export function allCanonicalSlidesCommands(): string[] {
  const inv = extractGenOfficeSlidesInventory()
  const keys = new Set<string>()
  for (const id of inv.commands) keys.add(id)
  for (const id of inv.handlerCommands) keys.add(id)
  for (const id of inv.menuCommands) keys.add(id)
  for (const id of inv.menuPayloadCommands) keys.add(commandCoverageKey(id))
  for (const id of inv.arrangeCommands) keys.add(commandCoverageKey(id))
  return [...keys].sort()
}
