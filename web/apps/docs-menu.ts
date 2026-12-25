import { appMenuLabels } from '@genoffice/electron-utils'
import { getUiLang } from '@genoffice/i18n'
import type { WebContents } from 'electron'
import {
  buildDocsMenu,
  setActiveDocsResolver,
  setDocsMenuDecorator,
} from '../../apps/docs/src/main/docs-main'
import type { CommandId } from '../../apps/docs/src/shared/commands'
import { DOCS_MENU, type MenuNode, type MenuSlot } from '../../apps/docs/src/shared/menu-layout'
import { ipcMain, Menu, post } from '../runtime/electron-main'
import {
  acceleratorsOfApplicationMenu,
  chooseFromApplicationMenu,
  offerApplicationMenu,
  pressInApplicationMenu,
} from '../runtime/electron-menu'
import { AI_COMMANDS } from './docs-ai-commands'

const NEEDS_THE_DESKTOP: (CommandId | MenuSlot)[] = [
  'close',
  'file-move',
  'file-rename',
  'export-images',
  'paste',
  'paste-match-style',
  'edit-links',
  'window-head',
  'new-window',
  'view-arrange-all',
  'view-merge-windows',
  'window-tail',
]
const absent = new Set<string>([...AI_COMMANDS, ...NEEDS_THE_DESKTOP])

const nameOf = (node: Exclude<MenuNode, { submenu: string }>): string => {
  if (typeof node === 'string') return node
  if ('cmd' in node) return node.cmd
  return 'slot' in node ? node.slot : node.role
}
const withoutAbsent = (nodes: readonly MenuNode[]): MenuNode[] =>
  nodes.flatMap((node): MenuNode[] => {
    if (typeof node === 'object' && 'submenu' in node)
      return [{ ...node, items: withoutAbsent(node.items) }]
    return absent.has(nameOf(node)) ? [] : [node]
  })
for (const top of DOCS_MENU as unknown as { items: readonly MenuNode[] }[])
  top.items = withoutAbsent(top.items)

setDocsMenuDecorator(() => {
  const { about, checkUpdates } = appMenuLabels(getUiLang())
  for (const item of Menu.getApplicationMenu()!.items.at(-1)!.submenu!.items)
    if (item.label === about || item.label === checkUpdates) item.visible = false
  post({
    type: 'event',
    channel: 'application-menu:accelerators',
    args: [acceleratorsOfApplicationMenu()],
  })
})

ipcMain.handle('application-menu', offerApplicationMenu)
ipcMain.on('application-menu:choose', (_event, id: number) => chooseFromApplicationMenu(id))
ipcMain.on('application-menu:press', (_event, accelerator: string) =>
  pressInApplicationMenu(accelerator),
)

export function showDocsMenu(view: WebContents, onMac: boolean): void {
  if (onMac) Object.assign(process, { platform: 'darwin' })
  setActiveDocsResolver(() => view)
  buildDocsMenu()
}
