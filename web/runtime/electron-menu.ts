import type { MenuEntry, PageRole } from './protocol'
import { unavailable } from './unavailable'

interface MenuItemOptions {
  id?: string
  label?: string
  role?: string
  type?: 'normal' | 'separator' | 'submenu' | 'checkbox'
  accelerator?: string
  enabled?: boolean
  checked?: boolean
  visible?: boolean
  submenu?: MenuItemOptions[]
  toolTip?: string
  click?(item: MenuItem, window: undefined, event: { triggeredByAccelerator: boolean }): void
}

export class MenuItem {
  readonly id
  readonly label
  readonly role
  readonly type
  readonly accelerator
  readonly submenu
  readonly toolTip
  enabled
  checked
  visible
  constructor(private readonly options: MenuItemOptions) {
    this.id = options.id
    this.label = options.label ?? ''
    this.role = options.role
    this.type = options.type ?? (options.submenu ? 'submenu' : 'normal')
    this.accelerator = options.accelerator
    this.submenu = options.submenu && Menu.buildFromTemplate(options.submenu)
    this.toolTip = options.toolTip
    this.enabled = options.enabled ?? true
    this.checked = options.checked ?? false
    this.visible = options.visible ?? true
  }
  click(triggeredByAccelerator = false): void {
    this.options.click?.(this, undefined, { triggeredByAccelerator })
  }
}

const listeners = new Set<(menu: Menu) => void>()
export const onApplicationMenuSet = (listener: (menu: Menu) => void): void =>
  void listeners.add(listener)

export class Menu {
  private static application: Menu | null = null
  readonly popup = unavailable('Menu.popup')
  private constructor(readonly items: MenuItem[]) {}
  static buildFromTemplate(template: MenuItemOptions[]): Menu {
    return new Menu(template.map((options) => new MenuItem(options)))
  }
  static setApplicationMenu(menu: Menu | null): void {
    Menu.application = menu
    if (menu) for (const listener of listeners) listener(menu)
  }
  static getApplicationMenu(): Menu | null {
    return Menu.application
  }
  getMenuItemById(id: string): MenuItem | null {
    for (const item of this.items) {
      const found = item.id === id ? item : item.submenu?.getMenuItemById(id)
      if (found) return found
    }
    return null
  }
}

const ACCELERATOR_OF_PAGE_ROLE: Record<PageRole, () => string> = {
  cut: () => 'CmdOrCtrl+X',
  copy: () => 'CmdOrCtrl+C',
  paste: () => 'CmdOrCtrl+V',
  selectAll: () => 'CmdOrCtrl+A',
  togglefullscreen: () => (process.platform === 'darwin' ? 'Ctrl+Cmd+F' : 'F11'),
}
const isPageRole = (role: string): role is PageRole => role in ACCELERATOR_OF_PAGE_ROLE

let isHeldBack = (_item: MenuItem): boolean => false
export const holdBack = (these: typeof isHeldBack): void => void (isHeldBack = these)
const isEnabled = (item: MenuItem): boolean => item.enabled && !isHeldBack(item)

let lastOffered: MenuItem[] = []

function entryOf(item: MenuItem): MenuEntry | null {
  const { type, label, role, submenu, accelerator } = item
  const enabled = isEnabled(item)
  if (!item.visible) return null
  if (type === 'separator') return { type }
  if (submenu) {
    const entries = entriesOf(submenu)
    return entries.length
      ? { type: 'submenu', label, ...(enabled ? {} : { enabled: false }), entries }
      : null
  }
  if (role !== undefined && !isPageRole(role)) return null
  return {
    type: 'command',
    label,
    enabled,
    ...(type === 'checkbox' ? { checked: item.checked } : {}),
    accelerator: accelerator ?? (role && ACCELERATOR_OF_PAGE_ROLE[role]()),
    action: role !== undefined ? { role } : { id: lastOffered.push(item) - 1 },
  }
}

function entriesOf(menu: Menu): MenuEntry[] {
  const entries: MenuEntry[] = []
  for (const item of menu.items) {
    const entry = entryOf(item)
    if (!entry) continue
    const afterSeparator = (entries.at(-1)?.type ?? 'separator') === 'separator'
    if (entry.type !== 'separator' || !afterSeparator) entries.push(entry)
  }
  if (entries.at(-1)?.type === 'separator') entries.pop()
  return entries
}

export function offerApplicationMenu(): MenuEntry[] {
  lastOffered = []
  const menu = Menu.getApplicationMenu()
  return menu ? entriesOf(menu) : []
}
export const chooseFromApplicationMenu = (id: number): void => lastOffered[id]!.click()

function commandsWithKeys(menu: Menu): MenuItem[] {
  return menu.items.flatMap((item) => {
    if (!item.visible) return []
    if (item.submenu) return commandsWithKeys(item.submenu)
    return item.accelerator && item.role === undefined ? [item] : []
  })
}
export const acceleratorsOfApplicationMenu = (): string[] =>
  commandsWithKeys(Menu.getApplicationMenu()!).map(({ accelerator }) => accelerator!)
export function pressInApplicationMenu(
  accelerator: string,
  mayRun: (id: string | undefined) => boolean = () => true,
): void {
  const item = commandsWithKeys(Menu.getApplicationMenu()!).find(
    (each) => each.accelerator === accelerator && isEnabled(each),
  )
  if (item && mayRun(item.id)) item.click(true)
}
