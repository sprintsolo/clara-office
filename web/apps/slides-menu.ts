import { installSlidesMenu, setSlidesNewDeckHook } from '../../apps/slides/src/main/slides-main'
import type { CommandId } from '../../apps/slides/src/shared/commands'
import { MENU_LAYOUT, type MenuNode, type MenuSlot } from '../../apps/slides/src/shared/menu-layout'
import { leaveOut } from '../runtime/application-menu'
import { app, shell } from '../runtime/electron-main'

const BUILT_IN_AI: CommandId[] = ['name-with-ai', 'spelling', 'translate']
const NEEDS_THE_DESKTOP: (CommandId | MenuSlot)[] = [
  'open-new-window',
  'close',
  'file-move',
  'file-rename',
  'settings',
  'dev-tools',
  'window-items',
]
leaveOut(MENU_LAYOUT, [...BUILT_IN_AI, ...NEEDS_THE_DESKTOP])

/** A page cannot write a PDF file, but the browser's print dialog can. */
const printToPdf: MenuNode = { cmd: 'print', label: 'menuExportPdf', payload: 'pdf' }
const throughThePrintDialog = (nodes: readonly MenuNode[]): MenuNode[] =>
  nodes.map((node) => {
    if (node === 'export-pdf') return printToPdf
    return typeof node === 'object' && 'submenu' in node
      ? { ...node, items: throughThePrintDialog(node.items) }
      : node
  })
for (const top of MENU_LAYOUT as unknown as { items: readonly MenuNode[] }[])
  top.items = throughThePrintDialog(top.items)

export function showSlidesMenu(): void {
  setSlidesNewDeckHook(
    () => void shell.openExternal(`?lang=${encodeURIComponent(app.getLocale())}`),
  )
  installSlidesMenu()
}
