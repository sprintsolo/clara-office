/** The menu that GenOffice builds for the desktop, without what a page cannot do. */
import { appMenuLabels } from '@genoffice/electron-utils'
import { getUiLang } from '@genoffice/i18n'
import { ipcMain, post } from './electron-main'
import {
  acceleratorsOfApplicationMenu,
  chooseFromApplicationMenu,
  offerApplicationMenu,
  onApplicationMenuSet,
  pressInApplicationMenu,
  type Menu,
} from './electron-menu'

type LayoutNode =
  | string
  | { cmd: string }
  | { slot: string }
  | { role: string }
  | { submenu: string; items: readonly LayoutNode[] }

const nameOf = (node: Exclude<LayoutNode, { submenu: string }>): string => {
  if (typeof node === 'string') return node
  if ('cmd' in node) return node.cmd
  return 'slot' in node ? node.slot : node.role
}

export function leaveOut(
  layout: readonly { items: readonly LayoutNode[] }[],
  names: readonly string[],
): void {
  const rest = (nodes: readonly LayoutNode[]): LayoutNode[] =>
    nodes.flatMap((node): LayoutNode[] => {
      if (typeof node === 'object' && 'submenu' in node)
        return [{ ...node, items: rest(node.items) }]
      return names.includes(nameOf(node)) ? [] : [node]
    })
  for (const top of layout as { items: readonly LayoutNode[] }[]) top.items = rest(top.items)
}

function hideWhatTheShellDoes(menu: Menu): void {
  const { about, checkUpdates, settings, minimize, closeWindow } = appMenuLabels(getUiLang())
  const hidden = [about, checkUpdates, settings, minimize, closeWindow]
  for (const item of menu.items) {
    if (item.submenu) hideWhatTheShellDoes(item.submenu)
    else if (hidden.includes(item.label)) item.visible = false
  }
}

onApplicationMenuSet((menu) => {
  hideWhatTheShellDoes(menu)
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
