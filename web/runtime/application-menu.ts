import { appMenuLabels, type AppMenuLabels } from '@genoffice/electron-utils'
import { getUiLang } from '@genoffice/i18n'
import { app, ipcMain, post } from './electron-main'
import {
  acceleratorsOfApplicationMenu,
  chooseFromApplicationMenu,
  holdBack,
  offerApplicationMenu,
  onApplicationMenuSet,
  pressInApplicationMenu,
  MenuItem,
  type Menu,
} from './electron-menu'
import { isViewing, mayConnectAgents } from './host'
import { inChosenLanguage } from './language'
import { CONNECT_AGENT, FORGET, OPEN_RECENT } from './protocol'
import { placeInRecentFiles } from './recent-files'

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

export const greyWhileViewing = (changesTheDocument: (item: MenuItem) => boolean): void =>
  holdBack((item) => isViewing() && changesTheDocument(item))

const entriesOfTheShell: (keyof AppMenuLabels)[] = ['checkUpdates']
/** For entries that the editor puts into the menu itself, outside a layout. */
export const hideEntries = (...names: (keyof AppMenuLabels)[]): void =>
  void entriesOfTheShell.push(...names)

const labels = inChosenLanguage({
  en: { connectAgent: 'Connect an Agent…', forget: 'Forget My Settings…' },
  ko: { connectAgent: '에이전트 연결…', forget: '내 설정 지우기…' },
})
const entry = (label: string, channel: string): MenuItem =>
  new MenuItem({ label, click: () => post({ type: 'event', channel, args: [] }) })
const ourEntries = (): MenuItem[] => [
  ...(mayConnectAgents() ? [entry(labels.connectAgent, CONNECT_AGENT)] : []),
  entry(labels.forget, FORGET),
]

function openFromTheApplication(recentFiles: Menu): void {
  for (const item of recentFiles.items) {
    const place = placeInRecentFiles(item.toolTip)
    if (place === undefined) item.visible = false
    else item.click = () => post({ type: 'event', channel: OPEN_RECENT, args: [place] })
  }
}

const hiddenKeys: string[] = []
export const hideEntryWithKey = (accelerator: string): void => void hiddenKeys.push(accelerator)

const isAbout = ({ label, role }: MenuItem, aboutLabel: string): boolean =>
  label === aboutLabel && role === undefined

function prepare(menu: Menu, hidden: string[], aboutLabel: string): void {
  if (menu.items.some(({ toolTip }) => placeInRecentFiles(toolTip) !== undefined))
    return openFromTheApplication(menu)
  const about = menu.items.findIndex((item) => isAbout(item, aboutLabel))
  if (about >= 0) menu.items.splice(about + 1, 0, ...ourEntries())
  for (const item of menu.items) {
    if (item.submenu) prepare(item.submenu, hidden, aboutLabel)
    else if (hidden.includes(item.label) || hiddenKeys.includes(item.accelerator ?? ''))
      item.visible = false
    else if (isAbout(item, aboutLabel))
      item.click = () =>
        post({ type: 'event', channel: 'application-menu:about', args: [app.getVersion()] })
  }
}

onApplicationMenuSet((menu) => {
  const labels = appMenuLabels(getUiLang())
  prepare(
    menu,
    entriesOfTheShell.map((name) => labels[name]),
    labels.about,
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
