import { appMenuLabels, type AppMenuLabels } from '@genoffice/electron-utils'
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

const entriesOfTheShell: (keyof AppMenuLabels)[] = ['about', 'checkUpdates']
/** For entries that the editor puts into the menu itself, outside a layout. */
export const hideEntries = (...names: (keyof AppMenuLabels)[]): void =>
  void entriesOfTheShell.push(...names)

function hide(menu: Menu, labels: string[]): void {
  for (const item of menu.items) {
    if (item.submenu) hide(item.submenu, labels)
    else if (labels.includes(item.label)) item.visible = false
  }
}

onApplicationMenuSet((menu) => {
  const labels = appMenuLabels(getUiLang())
  hide(
    menu,
    entriesOfTheShell.map((name) => labels[name]),
  )
  post({
    type: 'event',
    channel: 'application-menu:accelerators',
    args: [acceleratorsOfApplicationMenu()],
  })
})
ipcMain.handle('application-menu', offerApplicationMenu)
ipcMain.on('application-menu:choose', (_event, id: number) => chooseFromApplicationMenu(id))
const idleInTextFields = new Set<string | undefined>()
export const idleWhileTypingInTextFields = (ids: readonly string[]): void =>
  ids.forEach((id) => idleInTextFields.add(id))
ipcMain.on('application-menu:press', (_event, accelerator: string, inTextField: boolean) =>
  pressInApplicationMenu(accelerator, (id) => !inTextField || !idleInTextFields.has(id)),
)
